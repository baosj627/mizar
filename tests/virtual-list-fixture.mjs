import { createTaroNativeScrollTestModule } from './taro-native-scroll-port.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import * as Vue from 'vue';
import { parse, compileScript } from '@vue/compiler-sfc';
import ts from 'typescript';
import { createConditionalContext, preprocessConditional } from '../toolchains/conditional/transform.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const base = path.join(root, 'packages/ui-compat/src/primitives');
const flush = async () => { for (let n = 0; n < 8; n++) await Vue.nextTick(); };
const walk = node => [node, ...node.children.flatMap(walk)];
const rect = (top, height) => ({ top, height, left: 0, width: 360 });

export function createVirtualListFixture(target = 'app', initial = {}, count = 1000, options = {}) {
  const cache = new Map(), queries = [], commands = [], timers = new Map(), hides = [], shows = [], unloads = [], events = [];
  const nativeListeners = new Set(), rowRegistrations = new Set();
  const nativeEvent = value => { for (const listener of [...nativeListeners]) listener(value); };
  const emitter = { addListener(name, listener) { assert.equal(name, 'MizarListItemLifecycle'); nativeListeners.add(listener); }, removeListener(_name, listener) { nativeListeners.delete(listener); } };
  let timerId = 0, time = 0, scrollTop = 0, mounted = 0, unmounted = 0, rowSlots = 0, visibleResult;
  let rowUpdates = 0, rowPatches = 0, rowVnodes = 0, lifecycleDeliveries = 0;
  const rowOwners = new WeakMap();
  const page = { visible: true, unloaded: false, hides, shows, unloads }, pageKey = Symbol('test-page');
  const currentPage = () => Vue.inject(pageKey, page);
  const facade = { ...Vue, h(type, props, ...children) {
    if (type?.name === 'MzVirtualListItem' && props?.dataRow) rowVnodes++;
    return Vue.h(type, props, ...children);
  }, onBeforeUpdate(fn) {
    const instance = Vue.getCurrentInstance(), isRow = instance?.type.name === 'MzVirtualListItem';
    if (isRow && options.observeRowVnodes) Vue.onMounted(() => rowOwners.set(instance.subTree.el, instance));
    Vue.onBeforeUpdate(() => { if (isRow) rowUpdates++; fn(); });
  }, usePageContext: currentPage, useOptionalPageContext: () => undefined, onReady() {}, onHide: fn => currentPage().hides.push(fn), onShow: fn => currentPage().shows.push(fn), onUnload: fn => currentPage().unloads.push(fn) };
  const make = (tag, text = '') => ({ tag, text, props: {}, children: [], parent: null,
    invoke(command) { return { exec() {
      commands.push(command); if (command.method === 'scrollTo') scrollTop = command.params.offset;
      if (command.method === 'scrollToPosition') {
        scrollTop = options.paddingTop ?? 4;
        if (options.deferTop) return;
      }
      if (command.method === 'getScrollInfo') { command.success?.({ scrollY: scrollTop }); return; }
      if (command.method === 'scrollBy') scrollTop = Math.max(0, scrollTop + command.params.offset);
      if (command.method === 'getVisibleCells') { if (!options.deferVisible) command.success?.(visibleResult ?? {}); }
      else command.success?.({});
    } }; },
  });
  const renderer = Vue.createRenderer({
    createElement: make, createText: text => make('#text', text), createComment: text => make('#comment', text),
    setText(node, text) { node.text = text; }, setElementText(node, text) { node.text = text; },
    patchProp(node, key, previous, next) {
      if (node.tag === 'list-item') rowPatches++;
      node.props[key] = next;
      if (options.presentBeforeMounted && key === 'mizar-list-token') {
        for (const row of walk(node).filter(item => item.props['mizar-lazy']).slice(0, 3)) nativeEvent({ listToken: next,
          rowToken: row.props['mizar-list-row-token'], itemKey: row.props['item-key'], present: true, sequence: 1 });
      }
    },
    insert(node, parent, anchor) { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1); node.parent = parent; parent.children.splice(anchor ? parent.children.indexOf(anchor) : parent.children.length, 0, node); },
    remove(node) { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1); node.parent = null; },
    parentNode: node => node.parent, nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1],
  });
  const tree = make('root');
  const primitives = Object.fromEntries(['View', 'Text'].map(name => ['Mz' + name, Vue.defineComponent({ inheritAttrs: false, setup(_, { attrs, slots }) { return () => Vue.h(name === 'View' ? 'view' : 'text', attrs, slots.default?.()); } })]));
  function query(ids, signal) {
    queries.push(ids);
    if (options.nativeRects) return Promise.resolve(options.nativeRects(ids.map(id => walk(tree).find(item => item.props.id === id)), signal));
    return Promise.resolve(ids.map(id => {
      const node = walk(tree).find(item => item.props.id === id);
      if (!node) return null;
      if (node.tag === 'scroll-view') return rect(0, 400);
      if (String(id).includes('list-flow-cell')) return { ...rect(0, 80), width: 80 };
      if (String(node.props.class ?? '').includes('mz-compat-scroll__origin')) return rect(-scrollTop, 0);
      if (String(node.props.class ?? '').includes('mz-virtual-list--estimated')) return rect(-scrollTop, parseFloat(node.props.style.height));
      if (String(node.props.class ?? '').includes('mz-virtual-list__natural')) {
        const row = node.parent, window = row.parent;
        const offset = row.props.style?.position === 'absolute' ? parseFloat(row.props.style.top)
          : String(window?.props.class ?? '').includes('mz-virtual-list__estimated-window')
          ? parseFloat(window.props.style.top) + window.children.filter(item => item.props.class === 'mz-virtual-list__estimated-row').indexOf(row) * 80
          : parseFloat(row.props.style?.top ?? '0');
        return rect(offset - scrollTop, 80);
      }
      return null;
    }));
  }
  function load(input) {
    const file = path.resolve(input); if (cache.has(file)) return cache.get(file);
    let source = fs.readFileSync(file, 'utf8');
    source = preprocessConditional(source, { filename: file, context: createConditionalContext({ target, mode: 'development' }) })?.code ?? source;
    if (file.endsWith('.vue')) source = compileScript(parse(source, { filename: file, templateParseOptions: { isCustomElement: tag => ['view', 'list', 'list-item', 'text', 'scroll-view'].includes(tag) } }).descriptor, {
      id: path.basename(file), inlineTemplate: true, fs: { fileExists: fs.existsSync, readFile: file => fs.readFileSync(file, 'utf8') }, templateOptions: { compilerOptions: { isCustomElement: tag => ['view', 'list', 'list-item', 'text', 'scroll-view'].includes(tag) } },
    }).content;
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
    const module = { exports: {} }; cache.set(file, module.exports);
    vm.runInNewContext(code, { module, exports: module.exports, console, SystemInfo: { platform: options.platform ?? 'iOS' },
      setTimeout(fn, delay) { const id = ++timerId; timers.set(id, { fn, at: time + Math.max(1, delay) }); return id; }, clearTimeout(id) { timers.delete(id); },
      require(request) {
        if (request.endsWith('/taro-native-scroll.ts')) return createTaroNativeScrollTestModule();
        if (request === '@mizar/vue' || request === 'vue') return facade;
        if (request === '@mizar/ui-platform') return primitives;
        if (request === '@mizar/core') return load(path.join(root, 'packages/core/src/errors.ts'));
        if (request === '../runtime.ts') return { readCompatViewport: () => ({ windowWidth: 360, windowHeight: 800 }),
          useCompatGlobalEvent(name, listener) { emitter.addListener(name, listener); Vue.onScopeDispose(() => emitter.removeListener(name, listener)); } };
        if (request === '@mizar/ui') return { useWindowInfo: () => Vue.ref() };
        if (request.endsWith('/adapters/src/shared.ts')) return { getRuntimeEventEmitter: () => options.eventEmitter?.() ?? emitter };
        if (request.endsWith('/use-rpx-renderer.ts')) return { useRpxRenderer: () => ({ attrs: value => value }) };
        if (request.endsWith('/use-window-info.ts')) return { useWindowInfo: () => Vue.ref({ windowWidth: 360, windowHeight: 800 }) };
        if (request.endsWith('/use-navigation-event.ts')) return { useNavigationEvent: () => action => action() };
        if (request.endsWith('/scroll-query.ts')) return { queryLynxRects: query };
        if (request.endsWith('/taro-scroll-query.ts')) return { queryTaroRects: query };
        if (request.endsWith('/taro-scroll-snapshot.ts')) return { bindTaroScrollSnapshot: () => () => {} };
        return load(path.resolve(path.dirname(file), request));
      },
    }, { filename: file });
    if (file.endsWith('/virtual-list/native-list.ts')) {
      const create = module.exports.createCompatNativeListController;
      module.exports.createCompatNativeListController = (...args) => {
        const controller = create(...args), register = controller.register, receive = controller.receive;
        controller.receive = value => { lifecycleDeliveries++; return receive(value); };
        controller.register = (...rowArgs) => {
          const registration = {}; rowRegistrations.add(registration);
          const unregister = register(...rowArgs);
          return () => { rowRegistrations.delete(registration); unregister(); };
        };
        return controller;
      };
    }
    return module.exports;
  }
  const List = load(options.standard ? path.join(root, 'packages/ui/src/MzVirtualList.vue') : path.join(base, 'MzCompatList.vue')).default, Item = load(path.join(base, 'MzCompatListItem.vue')).default;
  const rows = options.rows ?? Vue.shallowRef(Array.from({ length: count }, (_, id) => ({ id, text: `row-${id}` }))), attrs = Vue.reactive(initial), instance = Vue.ref();
  const Card = Vue.defineComponent({ props: ['row', 'snapshot', 'index'], setup(props) { mounted++; Vue.onUnmounted(() => unmounted++); return () => Vue.h('image', { 'data-row': props.row.id, 'data-index': props.index, 'data-label': props.row.text + (props.snapshot ?? ''), src: `${props.row.id}.jpg` }); } });
  let stableSnapshot = '';
  const stableDataSlot = ({ item }) => { rowSlots++; return Vue.h(Card, { row: item, snapshot: stableSnapshot }); };
  const createApp = (rows, attrs, instance, owner = page) => renderer.createApp({ setup() {
    Vue.provide(pageKey, owner);
    if (options.refresh) load(path.join(base, 'taro-refresh.ts')).provideTaroCompatRefresh(() => ({ 'enable-refresh': true, onStartrefresh: () => events.push('refresh') }));
  }, render() {
    const snapshot = options.slotSnapshot ? String(attrs['data-slot-snapshot'] ?? '') : '';
    stableSnapshot = snapshot;
    return Vue.h(List, { ...attrs, ...(options.data ? { items: rows.value, itemKey: attrs.itemKey ?? 'id', estimatedItemHeight: attrs.estimatedItemHeight ?? 80 } : {}), ref: instance, onScroll: event => events.push(event), onScrolltolower: () => events.push('lower') }, {
    ...(options.header ? { header: () => Vue.h('text', { class: 'public-header' }, attrs['data-header'] ?? '表头') } : {}),
    ...(options.footer ? { footer: () => Vue.h('text', { class: 'public-footer' }, attrs['data-footer'] ?? '表尾') } : {}),
    default: options.data ? options.stableSlot ? stableDataSlot : ({ item, index } = {}) => { rowSlots++; return Vue.h(Card, { row: options.itemData ? options.itemData(item) : item ?? { id: -1, text: 'declared' }, index, snapshot }); } : () => [Vue.h(Vue.Fragment, {}, rows.value.map(row => Vue.h(Item, { key: row.id, 'item-key': `item-${row.id}`, 'estimated-main-axis-size-px': 80, ...options.rowProps?.(row) }, { default: () => { rowSlots++; return Vue.h(Card, { row }); } })))],
  }); } });
  const app = createApp(rows, attrs, instance);
  app.mount(tree);
  return { tree, rows, attrs, instance, queries, commands, timers, events, load, nativeEvent, nativeListeners, rowRegistrations,
    cards: () => walk(tree).filter(node => node.tag === 'image'), counts: () => ({ mounted, unmounted, rowSlots }), scrollTop: () => scrollTop,
    performanceCounts: () => ({ rowUpdates, rowPatches, rowVnodes }),
    lifecycleDeliveries: () => lifecycleDeliveries,
    mountedRowVNode: element => rowOwners.get(element)?.vnode,
    addRetainedPage(initial = {}, count = 1000) {
      const owner = { visible: false, unloaded: false, hides: [], shows: [], unloads: [] };
      const rows = Vue.shallowRef(Array.from({ length: count }, (_, id) => ({ id, text: `row-${id}` }))), attrs = Vue.reactive(initial), instance = Vue.ref(), tree = make('root');
      const app = createApp(rows, attrs, instance, owner); app.mount(tree);
      return { tree, rows, attrs, instance, cards: () => walk(tree).filter(node => node.tag === 'image'),
        hide() { owner.visible = false; owner.hides.forEach(fn => fn()); }, show() { owner.visible = true; owner.shows.forEach(fn => fn()); },
        stop() { app.unmount(); } };
    },
    scroll(value) { scrollTop = value; walk(tree).find(node => node.tag === 'scroll-view' || node.tag === 'list').props.onScroll({ detail: attrs['scroll-orientation'] === 'horizontal' ? { scrollTop: 0, scrollLeft: value } : { scrollTop: value } }); },
    idle() { walk(tree).find(node => node.tag === 'list').props.onScrollstatechange({ detail: { state: 1 } }); },
    visible(value) { visibleResult = value; },
    hide() { page.visible = false; hides.forEach(fn => fn()); }, show() { page.visible = true; shows.forEach(fn => fn()); }, unload() { page.unloaded = true; unloads.forEach(fn => fn()); },
    async advance(ms = 32) { const targetTime = time + ms; let guard = 100; await flush(); while (guard--) { const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0]; if (!next || next[1].at > targetTime) break; time = next[1].at; timers.delete(next[0]); next[1].fn(); await flush(); } assert.ok(guard > 0, 'no runaway measurement loop'); time = targetTime; await flush(); },
    stop() { app.unmount(); },
  };
}
