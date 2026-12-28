/* global module */
// Injected only into the hash-checked vue-lynx 0.5.1 main-thread list adapter.
// Keep this factory self-contained: the build loader serializes it, not a host
// runtime polyfill. The engine owns cell layout/recycling; we own ordered data.
function createListRuntime(host) {
    const lists = new Map();
    const itemLists = new Map();
    const dirtyLists = new Set();
    const platformInfo = new Map();
    const appliedFullSpan = new Map();
    const rowLifecycles = new Map();
    const nativePins = new Map();
    let releaseWake;
    let lifecycleSequence = 0;
    const platformAttrs = new Set([
        'item-key', 'estimated-main-axis-size-px', 'estimated-height-px',
        'estimated-height', 'reuse-identifier', 'full-span', 'sticky-top',
        'sticky-bottom', 'recyclable', 'mizar-list-token', 'mizar-list-reset-anchor',
        'mizar-lazy', 'mizar-list-row-token', 'mizar-list-visible-confirmation'
    ]);

    function rowLifecycle(bgId) {
        let value = rowLifecycles.get(bgId);
        if (!value) {
            value = { lazy: false, token: '', present: false, owner: null, delivered: null, relocation: false, uncertain: false, heldRecycle: false };
            rowLifecycles.set(bgId, value);
        }
        return value;
    }

    function publishPresence(bgId, row, uncertain = false) {
        const state = row.owner;
        if (!row.lazy || !state?.token || !row.token || !state.byId.has(bgId) || typeof host.publish !== 'function') return;
        // 常驻行不会收到回收卸载指令。只上报已知的实际请求状态，注册不能凭空制造一次 false。
        if ((!row.present || uncertain) && (!row.delivered || platformInfo.get(bgId)?.recyclable === false)) return;
        const itemKey = String(platformInfo.get(bgId)?.['item-key'] ?? state.byId.get(bgId).position ?? 0);
        const next = { listToken: state.token, rowToken: row.token, itemKey, present: uncertain ? false : row.present,
            ...(uncertain ? { uncertain: true } : {}) };
        const previous = row.delivered;
        if (previous && previous.uncertain === next.uncertain && Object.keys(next).every(key => previous[key] === next[key])) return;
        row.delivered = { ...next, sequence: ++lifecycleSequence };
        host.publish('MizarListItemLifecycle', row.delivered);
    }

    // 原生 holder 只保存 Element*，不是 JS 强引用。请求过的节点必须活到 enqueue
    // 返回之后：SDK 在调用 enqueue 后还会用它发送 nodedisappear。
    function pinNativeItem(state, item, sign, operationID) {
        let queue = state.nativeSigns.get(sign);
        // 同一 Element 可在旧 holder enqueue 前再次绑定；SDK 每轮绑定的 operationID
        // 才是代次，不能以 item 身份合并。重复回调同一代次则保持幂等。
        if (queue?.some(pin => pin.operationID === operationID)) return;
        const pin = { state, item, sign, operationID, acknowledged: false, released: false };
        (item.nativePins ??= new Set()).add(pin);
        state.pins.add(pin);
        if (!queue) state.nativeSigns.set(sign, queue = []);
        queue.push(pin);
        let pins = nativePins.get(item.bgId);
        if (!pins) nativePins.set(item.bgId, pins = new Set());
        pins.add(pin);
    }

    function releaseNativePin(pin) {
        if (pin.released) return;
        pin.released = true;
        pin.state.pins.delete(pin);
        const queue = pin.state.nativeSigns.get(pin.sign);
        if (queue) {
            const index = queue.indexOf(pin);
            if (index >= 0) queue.splice(index, 1);
            if (!queue.length) pin.state.nativeSigns.delete(pin.sign);
        }
        const pins = nativePins.get(pin.item.bgId);
        pins?.delete(pin);
        if (!pins?.size) nativePins.delete(pin.item.bgId);
        pin.item.nativePins?.delete(pin);
        if (!pin.item.nativePins?.size && pin.state.byId.get(pin.item.bgId) !== pin.item
            && pin.state.signs.get(pin.sign) === pin.item) pin.state.signs.delete(pin.sign);
    }

    function acknowledgeNativeItem(state, sign) {
        // 同一节点重插时，旧 holder 的 enqueue 可晚于新的请求；按 owner 的请求顺序
        // 确认旧 pin，不能把旧 owner 的回执作用到新 owner 或其新一轮请求上。
        const pin = state.nativeSigns.get(sign)?.find(value => !value.acknowledged);
        if (!pin) return;
        pin.acknowledged = true;
        // 同一列表同一轮回收只唤醒一次。仍逐代持有 pin 到回调退栈，
        // 清理前先摘下队列，重入的 enqueue 必须等下一轮。
        if (state.ackBatch) state.ackBatch.pins.push(pin);
        else {
            const batch = { pins: [pin] };
            state.ackBatch = batch;
            batch.task = host.defer(() => {
                if (state.ackBatch !== batch || state.disposed) return;
                state.ackBatch = undefined;
                for (const pending of batch.pins) releaseNativePin(pending);
                releaseWake?.();
            });
        }
        return pin;
    }

    function disposePins(state) {
        state.disposed = true;
        const batch = state.ackBatch;
        state.ackBatch = undefined;
        if (batch) host.cancelDefer(batch.task);
        for (const pin of state.pins) releaseNativePin(pin);
    }

    function requestRow(state, item, operationID) {
        const row = rowLifecycle(item.bgId), sign = host.uniqueId(item.el);
        pinNativeItem(state, item, sign, operationID);
        // 官方协议允许 move 的 componentAtIndex 早于旧 enqueue。本适配器保留原节点，不假装有跨数据 hydrate 池。
        // 无法凭 sign 区分旧回收与新回收时交给 BG 做候选校验；下一次请求必须以 true 撤销候选，不能按次数猜。
        if (row.heldRecycle) { row.relocation = row.uncertain = row.heldRecycle = false; }
        else if (row.present && row.relocation) row.uncertain = true;
        else row.relocation = false;
        row.owner = state;
        row.present = true;
        state.signs.set(sign, item);
        publishPresence(item.bgId, row);
    }

    function recycleRow(state, sign) {
        if (state.disposed) return;
        const acknowledged = acknowledgeNativeItem(state, sign);
        const item = acknowledged?.item ?? state.signs.get(sign);
        if (!item || state.byId.get(item.bgId) !== item) return;
        const row = rowLifecycles.get(item.bgId);
        if (!row || row.owner !== state || !row.present) return;
        if (row.uncertain || row.heldRecycle) {
            row.heldRecycle = true;
            // 不静默吞掉歧义回收，也不把候选当成确定离屏；BG 仅对这批候选查验真实可见 key。
            publishPresence(item.bgId, row, true);
            return;
        }
        row.present = false;
        row.relocation = false;
        publishPresence(item.bgId, row);
    }

    function syncFullSpan(list, item, reattached = false) {
        // Data-source full-span metadata alone does not set the row's layout
        // type. FiberElement recognizes this attribute only with a list parent.
        const value = platformInfo.get(item.bgId)?.['full-span'] === true;
        const applied = appliedFullSpan.get(item.bgId);
        if (!reattached && applied && host.sameElement(applied.el, item.el)
            && host.sameElement(applied.list, list) && applied.value === value) return;
        host.setAttribute(item.el, 'full-span', value);
        appliedFullSpan.set(item.bgId, { el: item.el, list, value });
    }

    function attach(list, item) {
        const parent = host.getParent(item.el);
        // Native may request the same visible cell more than once. Re-appending
        // it is not a no-op in FiberElement and detaches its rendered subtree.
        const reattached = !parent || !host.sameElement(parent, list);
        if (reattached) {
            if (parent) host.remove(parent, item.el);
            host.append(list, item.el);
        }
        // This must precede FlushElementTree in both native cell callbacks.
        syncFullSpan(list, item, reattached);
    }

    function createListElement(id) {
        const state = { items: [], reported: [], byId: new Map(), signs: new Map(), nativeSigns: new Map(), pins: new Set(),
            structureDirty: false, dirtyInfo: new Set(), token: '', anchorRevision: 0, resetAnchor: false, disposed: false };
        lists.set(id, state);
        const atIndex = (list, listID, index, operationID) => {
            if (state.disposed || state.retiring) return;
            const item = state.items[index];
            if (!item) return;
            attach(list, item);
            requestRow(state, item, operationID);
            const sign = host.uniqueId(item.el);
            host.flush(item.el, { triggerLayout: true, operationID, elementID: sign, listID });
            return sign;
        };
        const atIndexes = (list, listID, indexes, operationIDs) => {
            if (state.disposed || state.retiring) return;
            const elementIDs = indexes.map((index, position) => {
                const item = state.items[index];
                if (!item) return -1;
                attach(list, item);
                requestRow(state, item, operationIDs[position]);
                return host.uniqueId(item.el);
            });
            host.flush(list, { triggerLayout: true, operationIDs, elementIDs, listID });
        };
        const list = host.createList(host.pageId(), atIndex, (_list, _listID, sign) => recycleRow(state, sign), {}, atIndexes);
        host.setCSSId([list], 0);
        return list;
    }

    function itemIndex(state, bgId) {
        // 新节点以及缺失锚点不需要扫描。分页通常插在常驻 footer 前，首尾锚点同样直接定位，
        // 避免连续插入 n 个单元时在主线程重复遍历已有列表；中间移动仍保留原有顺序语义。
        if (!state.byId.has(bgId)) return -1;
        const last = state.items.length - 1;
        if (state.items[last]?.bgId === bgId) return last;
        if (state.items[0]?.bgId === bgId) return 0;
        return state.items.findIndex(item => item.bgId === bgId);
    }

    function insertListItem(parentId, el, bgId, anchorId = -1) {
        const state = lists.get(parentId);
        if (!state || bgId === anchorId) return;
        const current = itemIndex(state, bgId);
        const previous = state.byId.get(bgId);
        if (current >= 0 && previous && host.sameElement(previous.el, el)) {
            const anchor = itemIndex(state, anchorId);
            const destination = anchor < 0 ? state.items.length - 1 : anchor - (current < anchor ? 1 : 0);
            if (current === destination) return;
        }
        if (current >= 0) state.items.splice(current, 1);
        const anchor = itemIndex(state, anchorId);
        const item = previous && host.sameElement(previous.el, el) ? previous : { el, bgId };
        state.byId.set(bgId, item);
        itemLists.set(bgId, parentId);
        state.items.splice(anchor < 0 ? state.items.length : anchor, 0, item);
        state.structureDirty = true;
        dirtyLists.add(parentId);
    }

    function removeListItem(parentId, bgId) {
        const state = lists.get(parentId);
        if (!state) return;
        const index = state.items.findIndex(item => item.bgId === bgId);
        if (index >= 0) { state.items.splice(index, 1); state.structureDirty = true; dirtyLists.add(parentId); }
        const item = state.byId.get(bgId);
        state.byId.delete(bgId);
        if (itemLists.get(bgId) === parentId) itemLists.delete(bgId);
        // REMOVE 只更新数据源；native pin 由真实 enqueue 回执释放，不按 JS flush 次数猜。
        if (item && !item.nativePins?.size) state.signs.delete(host.uniqueId(item.el));
        const row = rowLifecycles.get(bgId);
        if (row?.owner === state) { row.owner = null; row.present = false; row.delivered = null; row.relocation = row.uncertain = row.heldRecycle = false; }
        appliedFullSpan.delete(bgId);
        // REMOVE also represents a cross-parent move in Vue. Preserve the
        // element's props until global reset; INSERT does not resend them.
    }

    function setPlatformInfoProp(id, key, value) {
        if (key === 'mizar-list-reset-anchor') {
            const state = lists.get(id);
            if (state && Number.isSafeInteger(value) && value > state.anchorRevision) {
                state.anchorRevision = value;
                state.resetAnchor = true;
                // 属性和行插入的顺序不固定；即使只有属性也要在本批消费，不能误伤下次前插。
                dirtyLists.add(id);
            }
            return;
        }
        if (key === 'mizar-list-visible-confirmation') {
            const row = rowLifecycles.get(id), previous = row?.delivered, state = row?.owner;
            // BG 已用完整可见快照确认这一个候选仍可见。精确匹配 token + 最近 false 序号，不能确认后来的回收周期。
            if (!row?.lazy || !row.token || !state?.byId.has(id) || !previous || previous.present !== false
                || previous.listToken !== state.token || value !== `${row.token}:${previous.sequence}`
                || previous.itemKey !== String(platformInfo.get(id)?.['item-key'] ?? state.byId.get(id).position ?? 0)) return;
            row.present = true;
            row.relocation = row.uncertain = row.heldRecycle = false;
            publishPresence(id, row);
            return;
        }
        if (key === 'mizar-list-token') {
            const state = lists.get(id);
            if (state) {
                const token = typeof value === 'string' ? value : '';
                if (state.token === token) return;
                state.token = token;
                for (const [bgId, row] of rowLifecycles) if (row.owner === state && row.present) publishPresence(bgId, row);
            }
            return;
        }
        if (key === 'mizar-lazy' || key === 'mizar-list-row-token') {
            const row = rowLifecycle(id);
            if (key === 'mizar-lazy') {
                const lazy = value === true;
                if (row.lazy === lazy) return;
                row.lazy = lazy;
            } else {
                const token = typeof value === 'string' ? value : '';
                if (row.token === token) return;
                row.token = token; row.delivered = null;
            }
            if (row.present) publishPresence(id, row);
            return;
        }
        const info = platformInfo.get(id) || {};
        if (Object.prototype.hasOwnProperty.call(info, key) && Object.is(info[key], value)) return;
        info[key] = value;
        platformInfo.set(id, info);
        const ownerId = itemLists.get(id);
        if (ownerId !== undefined) {
            const state = lists.get(ownerId);
            // item-key 是原生数据源的身份，不可当成普通属性原地更新。
            if (state) { if (key === 'item-key') state.structureDirty = true; else state.dirtyInfo.add(id); }
            dirtyLists.add(ownerId);
        }
        if (key === 'item-key') {
            // Preserve the existing iOS visibleCellsInfo identity repair and
            // platform reset semantics.
            const el = host.elements.get(id);
            if (el) host.setAttribute(el, key, value);
        } else if (key === 'full-span') {
            // Already-materialized rows also need dynamic true/false/reset.
            // Removed/moved rows defer until their next owned list attachment.
            const applied = appliedFullSpan.get(id);
            const el = host.elements.get(id);
            const parent = el && host.getParent(el);
            if (applied && parent && host.sameElement(applied.el, el)
                && host.sameElement(applied.list, parent)) syncFullSpan(parent, { el, bgId: id });
        }
    }

    // Longest common ordered subset via increasing old positions, O(n log n).
    // The remaining old positions are removed; new positions are inserted.
    // This uses native's old-index removals / final-index insertions contract.
    function retainedIds(previous, current) {
        const oldPositions = new Map(previous.map((item, i) => [item.bgId, i]));
        const sequence = [];
        let ordered = true, last = -1;
        for (const item of current) {
            const old = oldPositions.get(item.bgId);
            if (old !== undefined && previous[old].info['item-key'] === item.info['item-key']) {
                if (old < last) ordered = false;
                last = old;
                sequence.push(old);
            }
        }
        // 分页追加、前插和删除通常不改变旧行的相对顺序；只在真正重排时求 LIS。
        if (ordered) return new Set(sequence.map(index => previous[index].bgId));
        const tails = [];
        const predecessors = [];
        for (let i = 0; i < sequence.length; i++) {
            let low = 0;
            let high = tails.length;
            while (low < high) {
                const middle = (low + high) >>> 1;
                if (sequence[tails[middle]] < sequence[i]) low = middle + 1;
                else high = middle;
            }
            predecessors[i] = low ? tails[low - 1] : -1;
            tails[low] = i;
        }
        const kept = new Set();
        for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = predecessors[i]) {
            kept.add(previous[sequence[i]].bgId);
        }
        return kept;
    }

    function equalInfo(a, b) {
        const keys = Object.keys(a);
        return keys.length === Object.keys(b).length && keys.every(key => Object.is(a[key], b[key]));
    }

    function flushListUpdates() {
        // 图片完成、倒计时、lazy slot 挂载等普通子树更新不改变 list 数据源，不能每次都全量跑 LIS。
        const pending = Array.from(dirtyLists);
        dirtyLists.clear();
        for (const id of pending) {
            const state = lists.get(id);
            if (!state) continue;
            const resetAnchor = state.resetAnchor;
            state.resetAnchor = false;
            const list = host.elements.get(id);
            if (!list) continue;
            if (!state.structureDirty) {
                // 估高、跨度、常驻等局部属性变更不改变位置，不能为一个单元复制并比较整个长列表。
                const dirty = [...state.dirtyInfo];
                state.dirtyInfo.clear();
                const updates = [];
                for (const bgId of dirty) {
                    const item = state.byId.get(bgId), position = item?.position;
                    const previous = state.reported[position];
                    if (!item || !previous || previous.bgId !== bgId) continue;
                    const info = { 'item-key': String(position), ...platformInfo.get(bgId) };
                    if (!equalInfo(previous.info, info)) updates.push({ item: { ...item, info }, position });
                }
                if (updates.length) {
                    updates.sort((a, b) => a.position - b.position);
                    host.setAttribute(list, 'update-list-info', { insertAction: [], removeAction: [],
                        updateAction: updates.map(({ item, position }) => ({ ...item.info, from: position, to: position, flush: false, type: 'list-item' })) });
                    for (const { item, position } of updates) state.reported[position] = item;
                }
                continue;
            }
            state.structureDirty = false;
            state.dirtyInfo.clear();
            const next = state.items.map((item, position) => {
                // 位置只在数据批次更新；原生请求/回收热路径不扫描列表。
                item.position = position;
                return { ...item, info: { 'item-key': String(position), ...platformInfo.get(item.bgId) } };
            });
            const kept = retainedIds(state.reported, next);
            // 首批数据前插时，不让旧尾部占位成为原生保位锚点。仅重报数据源，
            // 沿用下方 move 的节点身份、绑定代次和 enqueue 机制，不拆实际子树。
            if (resetAnchor && kept.size && !kept.has(next[0].bgId)) kept.clear();
            const old = new Map(state.reported.map(item => [item.bgId, item]));
            const removeAction = [];
            const insertAction = [];
            const updateAction = [];
            state.reported.forEach((item, i) => { if (!kept.has(item.bgId)) removeAction.push(i); });
            next.forEach((item, position) => {
                const previous = old.get(item.bgId), row = rowLifecycles.get(item.bgId);
                // 只有实际进入 remove + insert 的现有行才有 move 回调歧义；追加、前插导致的索引平移不算回收。
                if (row?.present && previous && !kept.has(item.bgId)) row.relocation = true;
                if (!kept.has(item.bgId)) insertAction.push({ position, type: 'list-item', ...item.info });
                else if (!equalInfo(old.get(item.bgId).info, item.info)) {
                    updateAction.push({ ...item.info, from: position, to: position, flush: false, type: 'list-item' });
                }
            });
            if (!removeAction.length && !insertAction.length && !updateAction.length) continue;
            host.setAttribute(list, 'update-list-info', { insertAction, removeAction, updateAction });
            state.reported = next;
        }
    }

    /** 整个 list 被卸载：交出它还持有的行元素（含从未实体挂载过的），让调用方一并释放。 */
    function forgetList(id) {
        const state = lists.get(id);
        if (!state) return [];
        const list = host.elements.get(id);
        const retired = [...state.pins].filter(({ item }) => {
            const owner = itemLists.get(item.bgId), parent = host.getParent(item.el);
            return (owner === undefined || owner === id) && (!parent || host.sameElement(parent, list));
        });
        const items = [...new Set([...state.items.map(item => item.el), ...retired.map(pin => pin.item.el)])];
        disposePins(state);
        for (const item of state.items) forgetItem(item.bgId);
        state.items = [];
        state.reported = [];
        state.byId.clear();
        state.dirtyInfo.clear();
        state.signs.clear();
        state.token = '';
        dirtyLists.delete(id);
        lists.delete(id);
        return items;
    }

    /** 某个元素已被释放：它的平台元数据不再需要（移动场景不会走到这里）。 */
    function forgetItem(bgId) {
        platformInfo.delete(bgId);
        appliedFullSpan.delete(bgId);
        rowLifecycles.delete(bgId);
        itemLists.delete(bgId);
    }

    function resetListState() {
        // Invalidate already-captured callbacks too, not only the lookup map.
        for (const state of lists.values()) {
            disposePins(state);
            state.items = []; state.reported = []; state.byId.clear(); state.dirtyInfo.clear(); state.signs.clear(); state.nativeSigns.clear(); state.token = '';
        }
        lists.clear();
        itemLists.clear();
        dirtyLists.clear();
        platformInfo.clear();
        appliedFullSpan.clear();
        rowLifecycles.clear();
        nativePins.clear();
    }

    return {
        createListElement, insertListItem, removeListItem, setPlatformInfoProp,
        flushListUpdates, resetListState, forgetList, forgetItem,
        canReleaseItem: id => !nativePins.has(id),
        // 整表退出挂载树时停止新请求，不阻断已经在途的原生回收 ACK。
        retireList: id => {
            const state = lists.get(id);
            if (state) { state.retiring = true; dirtyLists.delete(id); }
        },
        setReleaseWake: listener => { releaseWake = listener; },
        isListParent: id => lists.has(id),
        isPlatformInfoAttr: key => platformAttrs.has(key)
    };
}

module.exports = { createListRuntime };
