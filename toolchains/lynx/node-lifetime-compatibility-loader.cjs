/* global require, module */
/* eslint-disable @typescript-eslint/no-require-imports -- Rspack build loader. */
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

// vue-lynx 0.5.1（保留上游许可）：在构建副本中补齐逻辑卸载和原生事件类型的替换、释放，
// 不修改 node_modules、不提前释放原生 Element，也不影响移动/KeepAlive 的 insert 路径。
const VERSION = '0.5.1';
const SOURCE_SHA256 = 'e4a841b05f78d7e6d1dedc20c57f3d0d1aadb8d32e2c89c5513f209cff1bbb5a';
const REGISTRY = '__WEBPACK_EXTERNAL_MODULE__event_registry_js_10968c87__';
const OPS = '__WEBPACK_EXTERNAL_MODULE__ops_js_e08da98b__';
const original = `function cleanupIds(el) {
    if (el._id) idRegistry.delete(el._id);
    let child = el.firstChild;
    while(child){
        cleanupIds(child);
        child = child.next;
    }
}`;
const replacement = `function cleanupIds(el) {
    if (el._id) idRegistry.delete(el._id);
    // MIZAR_LOGICAL_NODE_EVENT_RELEASE: 已卸载行的闭包不得留到整个 LynxView 销毁。
    const signs = elementEventSigns.get(el.id);
    if (signs) {
        for (const sign of signs.values()) {
            (0, ${REGISTRY}.unregister)(sign);
            onceWrappers.delete(sign);
        }
        elementEventSigns.delete(el.id);
    }
    // Element Template 的洞节点不在 firstChild 链上，但也持有真实事件闭包。
    if (el._tplHoles) for (const hole of el._tplHoles) cleanupIds(hole);
    let child = el.firstChild;
    while(child){
        cleanupIds(child);
        child = child.next;
    }
}`;
// 上游按 handler._lynxCatch 注册、却只按 prop 名移除。记录改写过类型的键；
// 已注册的普通/once 都复用 sign，切换类型不重置“已触发”状态，不增加分发开销。
const beforeUpdate = '            const oldSign = signs?.get(key);';
const withEventType = beforeUpdate + `
            const oldType = el._mizarCatchKeys?.has(key) ? 'catchEvent' : event.type;
            const nextType = nextValue?._lynxCatch ? 'catchEvent' : event.type;
            if (nextType !== event.type) (el._mizarCatchKeys ??= new Set()).add(key);
            else el._mizarCatchKeys?.delete(key);
            if (oldSign && nextValue != null && oldType !== nextType) {
                (0, ${OPS}.pushOp)(${OPS}.OP.REMOVE_EVENT, el.id, oldType, event.name);
                (0, ${OPS}.pushOp)(${OPS}.OP.SET_EVENT, el.id, nextType, event.name, oldSign);
            }`;
const removeListener = `                signs.delete(key);
                (0, ${OPS}.pushOp)(${OPS}.OP.REMOVE_EVENT, el.id, event.type, event.name);`;
// 仅原生注册表需要区分“临时清空”和“真正卸载”。根 ID 是 1，分配从 2 开始，
// 因此 REMOVE(0, id) 是回收通知，不执行物理移除。仍挂在卸载子树内的文本由整树回收。
const releaseText = `    if ('#text' === el.type && el._mtCreated && (!el._mtInserted || !el.parent)) {
        (0, ${OPS}.pushOp)(${OPS}.OP.REMOVE, 0, el.id);
        if (!el._mtInserted) (0, __WEBPACK_EXTERNAL_MODULE__flush_js_a3609ebe__.scheduleFlush)();
    }`;
function transform(source, version, android = false, ordered = true) {
    if (version !== VERSION || createHash('sha256').update(source).digest('hex') !== SOURCE_SHA256
        || [original, beforeUpdate, removeListener].some(anchor => source.split(anchor).length !== 2)) {
        throw new Error('MIZAR_NODE_LIFETIME_SOURCE_MISMATCH: audit vue-lynx node-ops before upgrading');
    }
    // 保持 REMOVE 指令长度不变，以负号标注真正的整棵卸载。ShadowElement.id 自 2 递增；
    // 移动/KeepAlive、临时清空文本不会走 cleanupIds，仍沿用可重插的正 ID。
    if (android) {
        for (const parent of ['el.id', 'parentId']) {
            const remove = `${OPS}.OP.REMOVE, ${parent}, child.id);`;
            if (source.split(remove).length !== 2) throw new Error('MIZAR_NODE_LIFETIME_REMOVE_MISMATCH');
            source = source.replace(remove, `${OPS}.OP.REMOVE, ${parent}, '#text' === child.type ? child.id : -child.id);`);
        }
    }
    const cleanup = ordered ? replacement.replace('    let child = el.firstChild;', releaseText + '\n    let child = el.firstChild;') : replacement;
    return source.replace(original, cleanup).replace(beforeUpdate, withEventType)
        .replace(removeListener, removeListener.replace('event.type, event.name', 'oldType, event.name'));
}

function validateInstalled(resourcePath, source = readFileSync(resourcePath, 'utf8'), android = false, ordered = true) {
    const packageRoot = resolve(resourcePath, '../../..');
    const manifest = JSON.parse(readFileSync(resolve(packageRoot, 'package.json'), 'utf8'));
    if (manifest.name !== 'vue-lynx' || resolve(packageRoot, 'runtime/dist/node-ops.js') !== resourcePath) {
        throw new Error('MIZAR_NODE_LIFETIME_WRONG_TARGET');
    }
    return transform(source, manifest.version, android, ordered);
}

module.exports = function nodeLifetimeLoader(source) {
    this.cacheable?.();
    this.addDependency(resolve(this.resourcePath, '../../../package.json'));
    const options = this.getOptions?.();
    return validateInstalled(this.resourcePath, source, options?.android === true, options?.ordered !== false);
};
module.exports.transform = transform;
module.exports.validateInstalled = validateInstalled;
