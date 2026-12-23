/* global require, module */
/* eslint-disable @typescript-eslint/no-require-imports -- Rspack's Node loader is intentionally CommonJS. */
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { basename, resolve } = require('node:path');
const { createListRuntime } = require('./list-runtime.cjs');

// vue-lynx 0.5.1 keeps item-key in C++ update-list-info, but drops it from
// the actual row node. iOS visibleCellsInfo therefore reports unknown/-1.
// Preserve that identity repair and complete the same adapter's ordered list
// contract. Both installed source files are pinned; upgrades must be re-audited.
const VERSION = '0.5.1';
const SOURCE_SHA256 = '7bc859b238c51abb8dfd4170c5d95ed7a0d478a58b1bfe8ed8229f7b6bc65d0f';
const OPS_SHA256 = '3977d68198fd9d0bd473ba25494bc09161a6cd2d420a9bc75e81c9654bd4ab19';
const REGISTRY = '__WEBPACK_EXTERNAL_MODULE__element_registry_js_05e5c264__';
const LIST = '__WEBPACK_EXTERNAL_MODULE__list_apply_js_59c834d8__';

function transform(source, version, filename = 'list-apply.js', ordered = true, android = false) {
    const expected = filename === 'list-apply.js' ? SOURCE_SHA256 : filename === 'ops-apply.js' ? OPS_SHA256 : '';
    if (version !== VERSION || createHash('sha256').update(source).digest('hex') !== expected) {
        throw new Error('MIZAR_LIST_IDENTITY_SOURCE_MISMATCH: audit vue-lynx list-apply before updating this compatibility loader');
    }
    if (filename === 'list-apply.js') {
        // H5 keeps the item-key repair, and places rows directly in the DOM at Vue's anchor.
        // Native PAPI detach semantics must not be imposed on the DOM-backed Web adapter.
        if (!ordered) return webListSource(source);
        return `import * as ${REGISTRY} from "./element-registry.js";
// MIZAR_ORDERED_LIST_RUNTIME: anchored inserts, native diffs and idempotent cell attachment.
const { createListElement, flushListUpdates, insertListItem, removeListItem, retireList, forgetList, forgetItem,
    canReleaseItem, setReleaseWake, isListParent, isPlatformInfoAttr, resetListState, setPlatformInfoProp } = (${createListRuntime.toString()})({
    elements: ${REGISTRY}.elements, pageId: () => ${REGISTRY}.pageUniqueId,
    createList: __CreateList, setCSSId: __SetCSSId, setAttribute: __SetAttribute,
    append: __AppendElement, remove: __RemoveElement, getParent: __GetParent,
    sameElement: __ElementIsEqual, uniqueId: __GetElementUniqueID, flush: __FlushElementTree,
    // 这里只在原生 enqueue 已确认后退到下一轮 MTS 任务，不拿延时长短判断回收。
    defer: callback => setTimeout(callback, 0), cancelDefer: task => clearTimeout(task),
    publish: (name, data) => __OnLifecycleEvent(['globalEventFromLepus', [name, [data]]])
});
export { createListElement, flushListUpdates, insertListItem, removeListItem, retireList, forgetList, forgetItem, canReleaseItem, setReleaseWake, isListParent, isPlatformInfoAttr, resetListState, setPlatformInfoProp };
`;
    }
    if (!ordered) {
        // H5 only needs the INSERT anchor forwarded to the list adapter; REMOVE is already a DOM removal.
        const webInsert = `(0, ${LIST}.insertListItem)(parentId, child, childId);`;
        if (source.split(webInsert).length !== 2) throw new Error('MIZAR_LIST_IDENTITY_OPS_MISMATCH');
        return source.replace(webInsert, `(0, ${LIST}.insertListItem)(parentId, child, childId, anchorId);`);
    }
    const oldInsert = `if (parent && child) if ((0, ${LIST}.isListParent)(parentId)) (0, ${LIST}.insertListItem)(parentId, child, childId);
                    else if (-1 === anchorId) __AppendElement(parent, child);
                    else {
                        const anchor = ${REGISTRY}.elements.get(anchorId);
                        if (anchor) __InsertElementBefore(parent, child, anchor);
                    }`;
    const newInsert = `if (parent && child) {${android ? '\n                        __mizarRetiring?.delete(childId);' : ''}
                        __mizarDetached.delete(childId);
                        __mizarPendingRelease.delete(childId);
                        if ((0, ${LIST}.isListParent)(parentId)) (0, ${LIST}.insertListItem)(parentId, child, childId, anchorId);
                        else {
                            const anchor = -1 === anchorId ? null : ${REGISTRY}.elements.get(anchorId);
                            if ((-1 === anchorId || anchor) && (!anchor || !__ElementIsEqual(child, anchor))) {
                                // DOM insertBefore moves implicitly; Fiber requires an explicit detach.
                                const oldParent = __GetParent(child);
                                if (oldParent) __RemoveElement(oldParent, child);
                                if (anchor) __InsertElementBefore(parent, child, anchor);
                                else __AppendElement(parent, child);
                            }
                        }
                    }`;
    const oldRemove = 'if (parent && child) __RemoveElement(parent, child);';
    const newRemove = `if (parentId === 0 && __mizarTextIds.delete(childId)) {
                        // cleanupIds 已确认逻辑卸载。只走晚一批的释放队列，不再从父节点移除。
                        __mizarPendingRelease.delete(childId);
                        __mizarDetached.add(childId);
                    } else if (parent && child) {
                        if ((0, ${LIST}.isListParent)(parentId)) (0, ${LIST}.removeListItem)(parentId, childId);
                        const oldParent = __GetParent(child);
                        if (oldParent && __ElementIsEqual(parent, oldParent)) ${android ? `{
                            if (flush && removedId < 0) (__mizarRetiring ??= new Map()).set(childId, { parent, child });
                            else __RemoveElement(parent, child);
                        }` : '__RemoveElement(parent, child);'}
                        __mizarDetached.add(childId);
                    }`;
    // MIZAR_RELEASE_REMOVED_SUBTREES: the installed adapter never prunes the
    // main-thread element registry, so every unmounted element keeps its C++
    // element alive together with its native view and decoded image until the
    // page resets (Element::~Element is what calls DestroyPlatformNode). Track
    // removed ids per batch and drop the ones no re-insert claimed before flush.
    const oldHeader = 'function createTypedElement(type, parentComponentUniqueId) {';
    const newHeader = `const __mizarUidToIds = new Map();
const __mizarTextIds = new Set();
let __mizarDetached = new Set();
let __mizarPendingRelease = new Set();${android ? `
const __mizarRetiredChildren = new Map();
// Android 的布局移除动作保存在父节点上；整个子树先摘根会使后代的动作被跳过。
// 只拆逻辑卸载且已挂载的子树。在同一 MTS 批次从叶向根合并，逐层提交动作，
// 不按节点跨桥、不做中间布局。保留引用直至布局回执或下一批更新，行仍等待原生 ACK。
let __mizarReleaseEpoch = 0;
function __mizarReleaseRetired(ids, epoch) {
    if (epoch !== __mizarReleaseEpoch) return;
    for (const id of ids) {
        if (!__mizarPendingRelease.has(id) || !(0, ${LIST}.canReleaseItem)(id)) continue;
        const el = ${REGISTRY}.elements.get(id);
        if (el && !__GetParent(el)) __mizarForget(el);
        __mizarPendingRelease.delete(id);
    }
}
// 递归入口放在批次外，显式传入 levels，避免 PrimJS 引用计数模式下
// 自引用的局部闭包把整批父子节点保留到下一次循环回收。
function __mizarCollectRetired(parent, depth, levels) {
    const uid = __GetElementUniqueID(parent);
    const handles = __mizarUidToIds.get(uid);
    if (handles) for (const id of handles) {
        if ((0, ${LIST}.isListParent)(id)) (0, ${LIST}.retireList)(id);
    }
    const children = __GetChildren(parent);
    if (!children || !children.length) return;
    __mizarRetiredChildren.set(uid, children);
    (levels[depth] ??= []).push({ parent, children });
    for (const child of children) __mizarCollectRetired(child, depth + 1, levels);
}
function __mizarRetire(roots) {
    const levels = [];
    // 同一批次先卸载局部组件、再卸载整页时，只从最外层开始，避免重复移除。
    if (roots.size > 1) {
        const ids = new Set();
        for (const { child } of roots.values()) ids.add(__GetElementUniqueID(child));
        for (const [key, { parent }] of roots) {
            let ancestor = parent;
            while (ancestor && !ids.has(__GetElementUniqueID(ancestor))) ancestor = __GetParent(ancestor);
            if (ancestor) roots.delete(key);
        }
    }
    for (const { child } of roots.values()) __mizarCollectRetired(child, 0, levels);
    for (let i = levels.length - 1; i >= 0; --i) {
        for (const { parent, children } of levels[i]) {
            for (let j = children.length - 1; j >= 0; --j) __RemoveElement(parent, children[j]);
        }
        __FlushElementTree(null, { triggerLayout: false });
    }
    for (const { parent, child } of roots.values()) __RemoveElement(parent, child);
}` : ''}
function __mizarRegister(id, el, isText = false) {
    ${REGISTRY}.elements.set(id, el);
    const uid = __GetElementUniqueID(el);
    let ids = __mizarUidToIds.get(uid);
    if (!ids) {
        ids = new Set();
        __mizarUidToIds.set(uid, ids);
    }
    ids.add(id);
    if (isText) __mizarTextIds.add(id);
}
function __mizarForget(el) {
    const uid = __GetElementUniqueID(el);
    ${android ? `const children = __mizarRetiredChildren.get(uid) ?? __GetChildren(el);
    __mizarRetiredChildren.delete(uid);` : 'const children = __GetChildren(el);'}
    if (Array.isArray(children)) for (const child of children) __mizarForget(child);
    const ids = __mizarUidToIds.get(uid);
    if (!ids) return;
    for (const id of ids) {
        if ((0, ${LIST}.isListParent)(id)) for (const item of (0, ${LIST}.forgetList)(id)) __mizarForget(item);
        (0, ${LIST}.forgetItem)(id);
        ${REGISTRY}.elements.delete(id);
        __mizarTextIds.delete(id);
    }
    __mizarUidToIds.delete(uid);
}
function __mizarReleaseDetached(advance = true) {
    if (!__mizarPendingRelease.size && (!advance || !__mizarDetached.size)) return;
    // 普通子树维持既有晚一批清理；原生请求过的 list cell 另外等待 enqueue ACK
    // 并退栈。一批 JS flush 不能证明原生 holder 已经不再使用这个 Element*。
    const waiting = new Set();
    for (const id of __mizarPendingRelease) {
        // An emptied text node is re-inserted by setText later; a move re-inserted
        // before the release already removed its id from the set. Anything still
        // parented was a stale remove and must stay registered.
        if (__mizarTextIds.has(id)) continue;
        if (!(0, ${LIST}.canReleaseItem)(id)) { waiting.add(id); continue; }
        const el = ${REGISTRY}.elements.get(id);
        if (el && !__GetParent(el)) __mizarForget(el);
    }
    __mizarPendingRelease = waiting;
    if (advance) {
        for (const id of __mizarDetached) __mizarPendingRelease.add(id);
        __mizarDetached = new Set();
    }
}
// ACK 唤醒不能推进尚未 flush 的普通 REMOVE 批次。
(0, ${LIST}.setReleaseWake)(() => __mizarReleaseDetached(false));
${oldHeader}`;
    const oldTextRegister = `const el = __CreateText(${REGISTRY}.pageUniqueId);
                    __SetCSSId([
                        el
                    ], 0);
                    ${REGISTRY}.elements.set(id, el);`;
    const newTextRegister = oldTextRegister.replace(`${REGISTRY}.elements.set(id, el);`, '__mizarRegister(id, el, true);');
    const oldRegister = `${REGISTRY}.elements.set(id, el);`;
    const oldRootRegister = `${REGISTRY}.elements.set(rootId, root);`;
    const oldHoleRegister = `${REGISTRY}.elements.set(rootId + k, null != (_handles_k = handles[k]) ? _handles_k : root);`;
    const oldFlush = `    (0, ${LIST}.flushListUpdates)();
    if (flush) __FlushElementTree();`;
    const oldReset = `    ${REGISTRY}.elements.clear();`;
    const applyHeader = 'function applyOps(ops, flush = true) {';
    const removeId = 'const childId = ops[i++];\n                    const parent =';
    const counts = [[applyHeader, 1], [removeId, 1], [oldInsert, 1], [oldRemove, 1], [oldHeader, 1], [oldTextRegister, 1], [oldRegister, 2], [oldRootRegister, 1], [oldHoleRegister, 1], [oldFlush, 1], [oldReset, 1]];
    if (counts.some(([needle, expected]) => source.split(needle).length !== expected + 1)) throw new Error('MIZAR_LIST_IDENTITY_OPS_MISMATCH');
    if (android) source = source.replace(applyHeader, applyHeader + '\n    let __mizarRetiring;')
        .replace(removeId, 'const removedId = ops[i++];\n                    const childId = Math.abs(removedId);\n                    const parent =');
    // The helper body itself contains `elements.set(id, el)`, so it must be
    // prepended only after every registration site has been rewritten.
    return source
        .replace(oldInsert, newInsert)
        .replace(oldRemove, newRemove)
        .replace(oldTextRegister, newTextRegister)
        .replace(oldRegister, '__mizarRegister(id, el);')
        .replace(oldRootRegister, '__mizarRegister(rootId, root);')
        .replace(oldHoleRegister, '__mizarRegister(rootId + k, null != (_handles_k = handles[k]) ? _handles_k : root);')
        // Release one flushed batch late: destroying an element whose layout node
        // is still attached logs DestroyLayoutNodeBeforeRemoveFromParent and
        // leaves layout cleanup to the engine's fallback.
        .replace(oldFlush, `${android ? '    if (__mizarRetiring?.size) __mizarRetire(__mizarRetiring);\n' : ''}    (0, ${LIST}.flushListUpdates)();
    if (flush) {
        ${android ? `if (__mizarRetiring?.size) {
            // 布局回执可能在管线内部送达，退栈后才清理本批退役项；不以时间推断布局已结束。
            const epoch = __mizarReleaseEpoch, ids = Array.from(__mizarRetiring.keys());
            __FlushElementTree(null, { triggerLayout: true, onLayoutReady: () => {
                setTimeout(() => __mizarReleaseRetired(ids, epoch), 0);
            } });
        } else ` : ''}__FlushElementTree();
        __mizarReleaseDetached();
    }`)
        .replace(oldReset, `${oldReset}
    __mizarUidToIds.clear();
    __mizarTextIds.clear();
    __mizarDetached = new Set();
    __mizarPendingRelease = new Set();${android ? '\n    __mizarRetiredChildren.clear();\n    __mizarReleaseEpoch++;' : ''}`)
        .replace(oldHeader, newHeader);
}

/**
 * H5 list adapter. The installed one appends every row to its data source and attaches rows in
 * list order through update-list-info, ignoring Vue's anchor: a row added before a trailing footer
 * (消息中心「暂无更多消息」, load-more hints) or a keyed move lands at the end. Web x-list renders
 * its DOM children directly, so insert each row where Vue asks, exactly like runtime-dom.
 */
function webListSource(source) {
    const oldKey = "    if ('item-key' === key) itemKeyMap.set(id, String(value));";
    const oldInsert = `function insertListItem(parentId, child, childId) {
    const items = listItems.get(parentId);
    if (items) items.push({
        el: child,
        bgId: childId
    });
}`;
    if ([oldKey, oldInsert].some(needle => source.split(needle).length !== 2)) {
        throw new Error('MIZAR_LIST_IDENTITY_SOURCE_MISMATCH: audit vue-lynx list-apply before updating this compatibility loader');
    }
    return source
        .replace(oldKey, `    if ('item-key' === key) {
        itemKeyMap.set(id, String(value));
        // MIZAR_REAL_LIST_ITEM_KEY: preserve the platform's value/reset semantics.
        const el = ${REGISTRY}.elements.get(id);
        if (el) __SetAttribute(el, key, value);
    }`)
        .replace(oldInsert, `function insertListItem(parentId, child, childId, anchorId = -1) {
    // MIZAR_WEB_ANCHORED_LIST_ITEMS: never enters the data source, so update-list-info stays empty.
    const list = ${REGISTRY}.elements.get(parentId);
    if (!list || !listItems.has(parentId) || childId === anchorId) return;
    const anchor = -1 === anchorId ? null : ${REGISTRY}.elements.get(anchorId);
    const anchorParent = anchor ? __GetParent(anchor) : null;
    if (anchor && anchorParent && __ElementIsEqual(anchorParent, list)) {
        __InsertElementBefore(list, child, anchor);
    } else __AppendElement(list, child);
}`);
}

function validateInstalled(resourcePath, source = readFileSync(resourcePath, 'utf8'), ordered = true, android = false) {
    const packageRoot = resolve(resourcePath, '../../..');
    const manifest = JSON.parse(readFileSync(resolve(packageRoot, 'package.json'), 'utf8'));
    const filename = basename(resourcePath);
    if (!['list-apply.js', 'ops-apply.js'].includes(filename) || manifest.name !== 'vue-lynx' ||
        resolve(packageRoot, 'main-thread/dist', filename) !== resourcePath) {
        throw new Error('MIZAR_LIST_IDENTITY_WRONG_TARGET');
    }
    return transform(source, manifest.version, filename, ordered, android);
}

module.exports = function listIdentityLoader(source) {
    this.cacheable?.();
    this.addDependency(resolve(this.resourcePath, '../../../package.json'));
    this.addDependency(require.resolve('./list-runtime.cjs'));
    const options = this.getOptions?.();
    return validateInstalled(this.resourcePath, source, options?.ordered !== false, options?.android === true);
};
module.exports.transform = transform;
module.exports.validateInstalled = validateInstalled;
