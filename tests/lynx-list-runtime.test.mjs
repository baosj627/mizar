import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as Vue from 'vue';
import { compileScript, parse } from 'vue/compiler-sfc';
import { createConditionalContext, preprocessConditional } from '../toolchains/conditional/transform.mjs';
import { OP } from 'vue-lynx/internal/ops';

const require = createRequire(import.meta.url);
const loader = require('../toolchains/lynx/list-compatibility-loader.cjs');
const mt = dirname(require.resolve('vue-lynx/main-thread'));
const installedList = readFileSync(resolve(mt, 'list-apply.js'), 'utf8');
const installedOps = readFileSync(resolve(mt, 'ops-apply.js'), 'utf8');
const background = resolve(mt, '../../runtime/dist');
const installedGlobalEvents = readFileSync(resolve(background, 'global-events.js'), 'utf8');
const installedEntry = readFileSync(resolve(background, 'entry-background.js'), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

// Models verified native data-source/PAPI and width-type contracts, not device
// rendering: metadata does not set FiberElement's parent-dependent LIST_ROW.
function engine(original = false, android = false) {
    const elements = new Map();
    const batches = [];
    const flushes = [];
    const layoutCallbacks = [];
    const events = [];
    const lifecycleListeners = new Set();
    const tasks = new Map(); let taskSequence = 0;
    let uid = 0;
    let reinserts = 0;
    let invalidRemovals = 0;
    const create = kind => ({ kind, uid: ++uid, parent: null, children: [], attrs: {}, keys: [], widthType: 'column' });
    const remove = (parent, child) => {
        if (child.parent !== parent) { invalidRemovals++; return; }
        parent.children.splice(parent.children.indexOf(child), 1);
        child.parent = null;
        events.push({ type: 'remove', el: child, parent });
    };
    const insert = (parent, child, anchor = null) => {
        if (child.parent) { reinserts++; remove(child.parent, child); }
        child.parent = parent;
        parent.children.splice(anchor ? parent.children.indexOf(anchor) : parent.children.length, 0, child);
        events.push({ type: 'attach', el: child, parent });
    };
    const registry = { elements, pageUniqueId: 1, setPageUniqueId: () => {} };
    const globals = {
        console,
        setTimeout(callback) { const id = ++taskSequence; tasks.set(id, callback); return id; },
        clearTimeout(id) { tasks.delete(id); },
        __mizarListIndexVisits: 0,
        __mizarListDataVisits: 0,
        __mizarListInfoComparisons: 0,
        __mizarListLisVisits: 0,
        lynxCoreInject: { tt: {} },
        lynx: { getJSModule: name => name === 'GlobalEventEmitter' ? { trigger: (eventName, params) => {
            for (const listener of lifecycleListeners) listener(eventName, ...params);
        } } : undefined },
        __OnLifecycleEvent: value => globals.lynxCoreInject.tt.OnLifecycleEvent(value),
        __WEBPACK_EXTERNAL_MODULE__element_registry_js_05e5c264__: registry,
        __WEBPACK_EXTERNAL_MODULE_vue_lynx_internal_ops_dc871e34__: { OP },
        __WEBPACK_EXTERNAL_MODULE__element_templates_js_c1639686__: { getTemplate: () => null },
        __WEBPACK_EXTERNAL_MODULE__worklet_apply_js_d7370049__: { resetWorkletState: () => {} },
        __CreateList: (_page, atIndex, enqueue, _config, atIndexes) => Object.assign(create('list'), { atIndex, enqueue, atIndexes }),
        __CreateView: () => create('view'), __CreateText: () => create('text'),
        __CreateImage: () => create('image'), __CreateRawText: () => create('raw-text'),
        __CreateScrollView: () => create('scroll-view'), __CreateElement: type => create(type),
        __GetParent: el => el.parent, __ElementIsEqual: (a, b) => a === b, __GetChildren: el => el.children.slice(),
        __AppendElement: insert, __InsertElementBefore: insert, __RemoveElement: remove,
        __GetElementUniqueID: el => el.uid,
        __SetCSSId: () => {}, __AddEvent: () => {}, __SetInlineStyles: () => {},
        __SetClasses: (el, value) => { el.attrs.class = value; }, __SetID: () => {},
        __FlushElementTree: (el, options) => {
            if (options?.onLayoutReady) layoutCallbacks.push(options.onLayoutReady);
            events.push({ type: 'flush', el, widthType: el?.widthType });
            flushes.push({ el, options: options && plain(options) });
        },
        __SetAttribute: (el, key, value) => {
            events.push({ type: 'attribute', el, parent: el.parent, key, value });
            el.attrs[key] = value;
            // fiber_element.cc full-span branch: no parent => no layout type.
            if (key === 'full-span' && el.parent?.kind === 'list') el.widthType = value === true ? 'row' : 'column';
            if (key !== 'update-list-info') return;
            const diff = plain(value);
            batches.push({ el, diff });
            const removed = new Set(diff.removeAction);
            el.keys = el.keys.filter((_key, index) => !removed.has(index));
            for (const action of diff.insertAction) {
                assert.ok(action.position >= 0 && action.position <= el.keys.length);
                el.keys.splice(action.position, 0, action['item-key']);
            }
            for (const action of diff.updateAction) el.keys[action.from] = action['item-key'];
            assert.equal(new Set(el.keys).size, el.keys.length, 'native metadata must never contain duplicate item-key');
        }
    };
    const evaluate = (source, result) => runInNewContext(`(() => {${source.replace(/^import .*;$/gm, '').replace(/^export \{.*\};\s*$/m, `return ${result};`)} })()`, globals);
    // 使用已安装渲染器的 BG 生命周期入口，真实回传原生请求/回收事件给 Vue slot。
    globals.__WEBPACK_EXTERNAL_MODULE__global_events_js_d4568d0a__ = evaluate(installedGlobalEvents, '{ onLifecycleEvent }');
    globals.__WEBPACK_EXTERNAL_MODULE__event_registry_js_10968c87__ = { publishEvent: () => {} };
    evaluate(installedEntry, '{}');
    const patchedList = loader.validateInstalled(resolve(mt, 'list-apply.js'));
    const scanSite = 'state.items.map((item, position) => {';
    assert.equal(patchedList.split(scanSite).length, 2);
    // 只统计比较次数，不改变查找结果；性能回归不依赖测试机的墙钟速度。
    const countedList = patchedList.replace(/state\.items\.findIndex\(item => item\.bgId === (\w+)\)/g,
        (_match, id) => `state.items.findIndex(item => { __mizarListIndexVisits++; return item.bgId === ${id}; })`)
        .replace('function equalInfo(a, b) {', 'function equalInfo(a, b) { __mizarListInfoComparisons++;')
        .replace('for (let i = 0; i < sequence.length; i++) {', 'for (let i = 0; i < sequence.length; i++) { __mizarListLisVisits++;');
    assert.notEqual(countedList, patchedList, '列表索引查找探针必须覆盖实际运行代码');
    // Import the real transformed module namespace, including removeListItem.
    globals.__WEBPACK_EXTERNAL_MODULE__list_apply_js_59c834d8__ = evaluate(original ? installedList : countedList.replace(scanSite, scanSite + '\n __mizarListDataVisits++;'),
        original ? '{ createListElement, insertListItem, isListParent, isPlatformInfoAttr, setPlatformInfoProp, flushListUpdates, resetListState }' : '{ createListElement, insertListItem, removeListItem, retireList, forgetList, forgetItem, canReleaseItem, setReleaseWake, isListParent, isPlatformInfoAttr, setPlatformInfoProp, flushListUpdates, resetListState }');
    const ops = evaluate(original ? installedOps : loader.validateInstalled(resolve(mt, 'ops-apply.js'), installedOps, true, android), '{ applyOps, resetMainThreadState }');
    const createList = id => ops.applyOps([OP.CREATE, id, 'list']);
    const rowOps = (id, key, parentId = 1, anchor = -1) => [OP.CREATE, id, 'list-item', OP.SET_PROP, id, 'item-key', key, OP.INSERT, parentId, id, anchor];
    return { ...ops, elements, batches, flushes, events, createList, rowOps,
        pendingTasks: () => tasks.size,
        layoutReady() { for (const callback of layoutCallbacks.splice(0)) callback(); },
        drainTasks() { for (const [id, callback] of [...tasks]) if (tasks.delete(id)) callback(); },
        listRuntime: globals.__WEBPACK_EXTERNAL_MODULE__list_apply_js_59c834d8__,
        indexVisits: () => globals.__mizarListIndexVisits,
        dataVisits: () => globals.__mizarListDataVisits,
        infoComparisons: () => globals.__mizarListInfoComparisons,
        lisVisits: () => globals.__mizarListLisVisits,
        listen: listener => { lifecycleListeners.add(listener); return () => lifecycleListeners.delete(listener); },
        detach: id => { const el = elements.get(id); remove(el.parent, el); },
        // StaggeredGridLayoutAlgorithm::UpdateChildSize/isHeaderFooter, width:100%.
        width: (id, container = 702, gap = 16, columns = 2) => elements.get(id).widthType === 'row' ? container : (container - (columns - 1) * gap) / columns,
        keys: (id = 1) => elements.get(id).keys,
        reinserts: () => reinserts, invalidRemovals: () => invalidRemovals };
}

test('首批占位行修正与真实 Vue 数据插入在同一批提交', async () => {
    globalThis.__DEV__ = false;
    globalThis.__VUE_LYNX_AUTO_PIXEL_UNIT__ = false;
    const Lynx = await import('vue-lynx');
    const r = engine();
    const previousLynx = globalThis.lynx;
    globalThis.lynx = { getNativeApp: () => ({ callLepusMethod: (_name, args, callback) => { r.applyOps(JSON.parse(args.data)); callback(); } }) };
    const context = createConditionalContext({ target: 'app', mode: 'development' });
    const project = fileURLToPath(new URL('../', import.meta.url)), modules = new Map();
    const facade = { ...Vue, onHide: () => {}, onShow: () => {}, onUnload: () => {}, usePageContext: () => ({ visible: true }) };
    const listeners = new Map();
    const emitter = {
        addListener(name, listener) { listeners.set(listener, r.listen((eventName, value) => { if (eventName === name) listener(value); })); },
        removeListener(_name, listener) { listeners.get(listener)?.(); listeners.delete(listener); },
    };
    // 兼容组件已是公开列表的转导出；递归编译真实源码，不能再剥除 import 后注入旧实现。
    function load(input) {
        const file = resolve(input);
        if (modules.has(file)) return modules.get(file);
        const raw = readFileSync(file, 'utf8');
        let source = preprocessConditional(raw, { filename: file, context })?.code ?? raw;
        if (file.endsWith('.vue')) {
            const isCustomElement = tag => ['view', 'text', 'list', 'list-item', 'scroll-view', 'refresh', 'refresh-header'].includes(tag);
            source = compileScript(parse(source, { filename: file, templateParseOptions: { isCustomElement } }).descriptor, {
                id: file, inlineTemplate: true, fs: { fileExists: existsSync, readFile: file => readFileSync(file, 'utf8') },
                templateOptions: { compilerOptions: { isCustomElement } },
            }).content;
        }
        const code = ts.transpileModule(source, { compilerOptions: {
            target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
        } }).outputText;
        const module = { exports: {} }; modules.set(file, module.exports);
        runInNewContext(code, { module, exports: module.exports, console, setTimeout: () => 0, clearTimeout: () => {},
            require(request) {
                if (request === 'vue' || request === '@mizar/vue') return facade;
                if (request === '@mizar/core') return load(resolve(project, 'packages/core/src/errors.ts'));
                if (request.endsWith('/adapters/src/shared.ts')) return { getRuntimeEventEmitter: () => emitter };
                if (request.endsWith('/use-rpx-renderer.ts')) return { useRpxRenderer: () => ({ attrs: value => value }) };
                if (request.endsWith('/use-navigation-event.ts')) return { useNavigationEvent: () => action => action() };
                if (request.endsWith('/use-window-info.ts')) return { useWindowInfo: () => Vue.ref({ windowWidth: 360, windowHeight: 800 }) };
                if (request.endsWith('/scroll-query.ts')) return { queryLynxRects: () => Promise.resolve([]) };
                return load(resolve(dirname(file), request));
            },
        }, { filename: file });
        return module.exports;
    }
    const components = {};
    for (const name of ['MzCompatList', 'MzCompatListItem']) {
        components[name] = load(resolve(project, 'packages/ui-compat/src/primitives/' + name + '.vue')).default;
    }
    try {
        // 从实际 Vue 行树经 BG 序列化到 MT，确保放弃尾锚点与首批插入在同一个 diff 内。
        const entries = Vue.ref([]), row = key => Vue.h(components.MzCompatListItem, { key, 'item-key': key });
        const probe = Vue.createRenderer(Lynx.nodeOps).createApp({ render() {
            return Vue.h(components.MzCompatList, {}, { default: () => [
                Vue.h(Vue.Fragment, entries.value.map(row)), row('inset')
            ] });
        } });
        try {
            probe.mount(Lynx.nodeOps.createElement('view')); await Vue.nextTick();
            assert.deepEqual(r.batches.at(-1).diff.insertAction.map(item => item['item-key']), ['inset']);
            const before = r.batches.length;
            entries.value = ['one', 'two']; await Vue.nextTick();
            assert.equal(r.batches.length, before + 1);
            assert.deepEqual(r.batches.at(-1).diff.removeAction, [0]);
            assert.deepEqual(r.batches.at(-1).diff.insertAction.map(item => item['item-key']), ['one', 'two', 'inset']);
            entries.value.push('three'); await Vue.nextTick();
            assert.deepEqual(r.batches.at(-1).diff.removeAction, []);
            assert.deepEqual(r.batches.at(-1).diff.insertAction.map(item => item['item-key']), ['three']);
        } finally { probe.unmount(); await Vue.nextTick(); }
    } finally {
        globalThis.lynx = previousLynx;
    }
});

const resetAnchor = revision => [OP.SET_PROP, 1, 'mizar-list-reset-anchor', revision];
for (const platform of ['android', 'ios', 'harmony']) {
    test(platform + '：首批数据到达时仅本批解除尾行锚点，复用元素并按代次回收', () => {
        const r = engine(false, platform === 'android');
        r.createList(1);
        const info = platform === 'ios';
        r.applyOps([...(info ? r.rowOps(2, 'info') : []), ...r.rowOps(3, 'footer'),
            OP.SET_PROP, 3, 'recyclable', false, ...(info ? [] : resetAnchor(0))]);
        const list = r.elements.get(1), footer = r.elements.get(3);
        list.atIndex(list, 1, info ? 1 : 0, 10);
        const keys = Array.from({ length: 49 }, (_, i) => 'item-' + i);
        const change = [...(info ? [OP.REMOVE, 1, 2] : []), ...keys.flatMap((key, i) => r.rowOps(10 + i, key, 1, 3))];
        r.applyOps(info ? [...resetAnchor(1), ...change] : [...change, ...resetAnchor(1)]);
        const diff = r.batches.at(-1).diff;
        assert.deepEqual(diff.removeAction, info ? [0, 1] : [0]);
        assert.deepEqual(diff.insertAction.map(row => row['item-key']), [...keys, 'footer']);
        assert.equal(diff.insertAction.at(-1).recyclable, false);
        assert.deepEqual(diff.updateAction, []);
        assert.deepEqual(r.keys(), [...keys, 'footer']);
        assert.equal(r.events.some(event => event.key === 'mizar-list-reset-anchor'), false);
        assert.equal(list.atIndex(list, 1, 49, 11), footer.uid);
        assert.equal(r.reinserts(), 0);
        list.enqueue(list, 1, footer.uid); r.drainTasks();
        assert.equal(r.listRuntime.canReleaseItem(3), false, '旧回执不能释放已再次请求的尾行');
        list.enqueue(list, 1, footer.uid); r.drainTasks();
        assert.equal(r.listRuntime.canReleaseItem(3), true);
        r.applyOps(r.rowOps(60, 'page-2', 1, 3));
        assert.deepEqual(r.batches.at(-1).diff.removeAction, []);
        assert.deepEqual(r.keys(), [...keys, 'page-2', 'footer']);
        r.applyOps([...resetAnchor(1), ...r.rowOps(61, 'history', 1, 10)]);
        assert.deepEqual(r.batches.at(-1).diff.removeAction, [], '重复版本不能扰动历史前插');
    });
}

test('初建合批、首行未移动和无结构变更的信号不重报数据源，也不延迟至下一批', () => {
    const r = engine();
    r.applyOps([OP.CREATE, 1, 'list', ...r.rowOps(2, 'footer'), ...resetAnchor(1), ...r.rowOps(3, 'head', 1, 2)]);
    assert.equal(r.batches.length, 1);
    assert.deepEqual(r.keys(), ['head', 'footer']);
    assert.deepEqual(r.batches[0].diff.removeAction, []);
    r.applyOps([...resetAnchor(2), ...r.rowOps(4, 'middle', 1, 2)]);
    assert.deepEqual(r.batches.at(-1).diff.removeAction, []);
    const visits = r.dataVisits();
    r.applyOps(resetAnchor(3));
    assert.equal(r.batches.length, 2);
    assert.equal(r.dataVisits(), visits);
    r.applyOps([...resetAnchor(0), ...resetAnchor(2), ...r.rowOps(5, 'history', 1, 3)]);
    assert.deepEqual(r.batches.at(-1).diff.removeAction, []);
    assert.deepEqual(r.keys(), ['history', 'head', 'middle', 'footer']);
});
