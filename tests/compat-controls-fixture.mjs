import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import * as Vue from 'vue';
import { parse, compileScript } from '@vue/compiler-sfc';
import ts from 'typescript';
import { createConditionalContext, preprocessConditional } from '../toolchains/conditional/transform.mjs';
import { createTaroNativeScrollTestModule } from './taro-native-scroll-port.mjs';
import { MizarError } from '../packages/core/src/errors.ts';
import { withNavigationSource } from '../packages/core/src/navigation-source-lock.ts';

export { Vue };
const base = fileURLToPath(new URL('../packages/ui/src/', import.meta.url));
const require = createRequire(import.meta.url);
const node = tag => ({ tag, props: {}, parent: null, children: [] });
const walk = root => [root, ...root.children.flatMap(walk)];
export const one = (root, name) => walk(root).find(el => String(el.props.class ?? '').split(' ').includes(name));
export const tick = async () => { for (let n = 0; n < 6; n++) await Vue.nextTick(); };

// 挂载条件编译后的真实组件，采集传给原生节点的属性和事件，不模拟设备键盘。
export function controls(platform, { modules = {}, appPlatform } = {}) {
  const root = node('root'), cache = new Map(), facade = { ...Vue };
  const context = createConditionalContext({ target: platform === 'taro' ? 'mp-weixin' : 'app', platform: appPlatform, mode: 'production' });
  const renderer = Vue.createRenderer({
    createElement: node, createText: () => node('#text'), createComment: () => node('#comment'),
    setText() {}, setElementText(el) { el.children = []; },
    patchProp(el, key, old, value) { el.props[key] = value; },
    insert(el, parent, anchor) {
      if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1);
      el.parent = parent;
      const index = parent.children.indexOf(anchor);
      if (index < 0) parent.children.push(el); else parent.children.splice(index, 0, el);
    },
    remove(el) { if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1); el.parent = null; },
    parentNode: el => el.parent, nextSibling: el => el.parent?.children[el.parent.children.indexOf(el) + 1],
  });
  const taro = { getEnv: () => 'WEAPP', getCurrentInstance: () => ({ page: {} }), nextTick: Vue.nextTick };
  function load(file) {
    if (!path.extname(file)) file += '.ts';
    if (cache.has(file)) return cache.get(file);
    const source = fs.readFileSync(file, 'utf8');
    const processed = preprocessConditional(source, { filename: file, context });
    let code = typeof processed === 'string' ? processed : processed?.code ?? source;
    if (file.endsWith('.vue')) {
      const compilerOptions = { isCustomElement: tag => ['view', 'text', 'input', 'textarea', 'image', 'x-input', 'x-textarea'].includes(tag) };
      const { descriptor } = parse(code, { filename: file, templateParseOptions: compilerOptions });
      code = compileScript(descriptor, { id: path.basename(file), inlineTemplate: true,
        fs: { fileExists: fs.existsSync, readFile: name => fs.readFileSync(name, 'utf8') },
        templateOptions: { compilerOptions } }).content;
    }
    const compiled = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } });
    const exports = {};
    cache.set(file, exports);
    const resolve = name => {
      if (Object.hasOwn(modules, name)) return modules[name];
      if (name === '@mizar/vue' || name === 'vue') return facade;
      if (name === '@mizar/core') return { MizarError, withNavigationSource, mz: modules.mz };
      if (name === '@tarojs/taro') return taro;
      if (name === '@tarojs/shared') return require(name);
      if (name.endsWith('/taro-native-scroll.ts')) return createTaroNativeScrollTestModule();
      return load(path.resolve(path.dirname(file), name));
    };
    vm.runInNewContext(compiled.outputText, { require: resolve, exports, console, setTimeout, clearTimeout, __MIZAR_TARGET__: platform }, { filename: file });
    return exports;
  }
  const module = name => load(path.resolve(base, name + '.ts'));
  const component = name => load(path.resolve(base, name + '.vue')).default;
  Object.assign(facade, module('../../vue/src/page-context'), module('../../vue/src/page-context-core'));
  const page = facade.createPageContext({ key: 'controls', path: '/pages/controls' });
  const windows = module('window-context');
  const viewport = windows.createWindowController();
  viewport.update({ windowWidth: 375, windowHeight: 780, pixelRatio: 2, safeAreaInsets: { top: 24, right: 0, bottom: 12, left: 0 } });
  let app;
  function mountNativePage(render) {
    page.emit('load'); page.emit('show');
    app = renderer.createApp({ setup() { facade.providePageContext(page); windows.provideWindowContext(viewport); return render; } });
    app.mount(root);
    return page;
  }
  return { root, component, module, mountNativePage, stop() { app.unmount(); page.emit('unload'); } };
}
