// DOM-owned persistent image sources. This cache is deliberately separate from
// browser HTTP caches, temporary managed media, and renderer-wide SDK caches.
const DATABASE = 'mizar-component-image-source-v1';
const DATABASE_VERSION = 2;
const IMAGE_LIMIT = 16 * 1024 * 1024;
const DOWNLOAD_TIMEOUT = 15000;
const failure = (code, message) => Object.assign(new Error(message), { code });
const storageFailure = cause => failure(cause?.name === 'QuotaExceededError' ? 'RESOURCE_EXHAUSTED' : 'STORAGE_ERROR', 'Persistent image cache operation failed');

function options(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['url', 'maxCount', 'maxAge'].includes(key))) throw failure('INVALID_ARGUMENT', 'Invalid image cache options');
  const { url, maxCount, maxAge } = input;
  if (typeof url !== 'string' || !url || url.length > 16384 || /[\u0000-\u001f\u007f]/.test(url)) throw failure('INVALID_ARGUMENT', 'Invalid image cache URL');
  let parsed; try { parsed = new URL(url); } catch { throw failure('INVALID_ARGUMENT', 'Invalid image cache URL'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw failure('INVALID_ARGUMENT', 'Only HTTP image sources can be cached');
  if (!Number.isInteger(maxCount) || maxCount < 1 || maxCount > 1000 || !Number.isSafeInteger(maxAge) || maxAge < 1 || maxAge > 30 * 86400000) throw failure('INVALID_ARGUMENT', 'Invalid image cache policy');
  // Do not canonicalize or strip query/fragment data: the actual src is the key.
  return { url, maxCount, maxAge, group: `${maxCount}:${maxAge}` };
}

/** Inject the DOM's Window, never the Lynx worker global. Each resolve creates
 * an independent object-URL lease; physical eviction cannot revoke a displayed
 * image. Transactions serialize quota, LRU, TTL, and invalidation across tabs. */
export function createWebImageSourceCache(browser) {
  let indexedDB;
  try { indexedDB = browser?.indexedDB; } catch { /* Private browsing may deny access. */ }
  const supported = typeof indexedDB?.open === 'function' && typeof browser?.fetch === 'function'
    && typeof browser?.Blob === 'function' && typeof browser?.AbortController === 'function'
    && typeof browser?.URL?.createObjectURL === 'function' && typeof browser?.URL?.revokeObjectURL === 'function';
  let opening, database, disposed = false, sequence = 0;
  const leases = new Map(), pending = new Map(), controllers = new Set(), transactions = new Set();
  let downloading = 0;
  const waiters = [];
  const active = () => { if (disposed) throw failure('CANCELLED', 'Image cache owner was disposed'); if (!supported) throw failure('UNSUPPORTED', 'Persistent browser image cache is unavailable'); };
  function open() {
    active(); if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      let finished = false, request;
      try { request = indexedDB.open(DATABASE, DATABASE_VERSION); } catch (error) { reject(storageFailure(error)); return; }
      request.onupgradeneeded = event => {
        if (event.oldVersion < 1) {
          const images = request.result.createObjectStore('images', { keyPath: ['group', 'url'] });
          images.createIndex('group', 'group');
          request.result.createObjectStore('groups', { keyPath: 'group' });
        }
        if (event.oldVersion < 2) {
          // 轻量索引独立存储：查命中和淘汰时不再把整池 Blob 读入 JS。
          const entries = request.result.createObjectStore('entries', { keyPath: ['group', 'url'] });
          entries.createIndex('group', 'group');
          if (event.oldVersion === 1) {
            // 旧缓存逐条迁移，并与建表处于同一个升级事务；失败时整体回滚。
            const cursor = request.transaction.objectStore('images').openCursor();
            cursor.onsuccess = () => {
              const next = cursor.result; if (!next) return;
              const row = next.value;
              entries.put({ group: row.group, url: row.url, createdAt: row.createdAt, lastUsedAt: row.lastUsedAt, order: row.order, size: row.blob?.size, type: row.blob?.type });
              next.continue();
            };
          }
        }
      };
      request.onerror = () => { finished = true; reject(storageFailure(request.error)); };
      request.onblocked = () => { finished = true; reject(failure('STORAGE_ERROR', 'Persistent image cache upgrade is blocked')); };
      request.onsuccess = () => {
        const connection = request.result;
        if (finished || disposed) { connection.close(); if (!finished) reject(failure('CANCELLED', 'Image cache owner was disposed')); return; }
        database = connection;
        connection.onversionchange = () => { connection.close(); if (database === connection) { database = undefined; opening = undefined; } };
        resolve(connection);
      };
    });
    const work = opening; void work.catch(() => { if (opening === work) opening = undefined; });
    return work;
  }
  async function transaction(policy, operation, incoming, generation) {
    const connection = await open(); active();
    return new Promise((resolve, reject) => {
      let tx; try { tx = connection.transaction(['images', 'groups', 'entries'], 'readwrite'); } catch (error) { reject(storageFailure(error)); return; }
      transactions.add(tx);
      const store = tx.objectStore('images'), groups = tx.objectStore('groups'), entries = tx.objectStore('entries');
      const rowsRequest = entries.index('group').getAll(policy.group, 1002), metaRequest = groups.get(policy.group);
      const imageRequest = operation === 'remove' ? undefined : store.get([policy.group, policy.url]);
      let rowsReady = false, metaReady = false, imageReady = !imageRequest, result, cause;
      tx.oncomplete = () => { transactions.delete(tx); if (disposed) reject(failure('CANCELLED', 'Image cache owner was disposed')); else resolve(result); };
      tx.onabort = () => { transactions.delete(tx); reject(cause ?? (disposed ? failure('CANCELLED', 'Image cache owner was disposed') : storageFailure(tx.error))); };
      tx.onerror = event => { cause ??= storageFailure(event?.target?.error ?? tx.error); };
      const execute = () => {
        if (!rowsReady || !metaReady || !imageReady) return;
        try {
          active(); const now = Date.now(), metadata = metaRequest.result;
          const revision = Number.isSafeInteger(metadata?.generation) && metadata.generation >= 0 ? metadata.generation : 0;
          if (!Array.isArray(rowsRequest.result) || rowsRequest.result.length > 1001) throw failure('STORAGE_ERROR', 'Invalid persistent image cache group');
          const discard = url => { const key = [policy.group, url]; store.delete(key); entries.delete(key); };
          let rows = [];
          for (const row of rowsRequest.result) {
            if (row.group !== policy.group || typeof row.url !== 'string') throw failure('STORAGE_ERROR', 'Invalid persistent image identity');
            const valid = Number.isSafeInteger(row.size) && row.size > 0 && row.size <= IMAGE_LIMIT && typeof row.type === 'string' && /^image\//i.test(row.type)
              && Number.isSafeInteger(row.createdAt) && row.createdAt >= 0 && row.createdAt <= now
              && Number.isSafeInteger(row.lastUsedAt) && row.lastUsedAt >= row.createdAt && row.lastUsedAt <= now && now - row.lastUsedAt < policy.maxAge
              && Number.isSafeInteger(row.order) && row.order > 0;
            if (valid) rows.push(row); else discard(row.url);
          }
          rows.sort((a, b) => a.lastUsedAt - b.lastUsedAt || a.order - b.order || a.url.localeCompare(b.url));
          while (rows.length > policy.maxCount) discard(rows.shift().url);
          let previous = rows.find(row => row.url === policy.url);
          if (operation === 'remove') {
            discard(policy.url);
            // Persist an epoch separately, so an old download from another tab
            // cannot repopulate a URL after explicit invalidation.
            groups.put({ group: policy.group, generation: revision + 1 });
            result = { removed: !!previous }; return;
          }
          const image = imageRequest.result;
          const validImage = image?.group === policy.group && image.url === policy.url && image.blob instanceof browser.Blob
            && image.blob.size === previous?.size && image.blob.type === previous?.type;
          if (previous && !validImage) { discard(policy.url); rows = rows.filter(row => row !== previous); previous = undefined; }
          const touch = row => {
            // 递增序号用于同毫秒内的访问排序；命中只写索引，不重写图片字节。
            const order = Math.max(0, ...rows.map(value => value.order)) + 1;
            if (!Number.isSafeInteger(order)) throw failure('STORAGE_ERROR', 'Image cache access order is exhausted');
            entries.put({ ...row, lastUsedAt: now, order });
          };
          if (operation === 'commit') {
            if (revision !== generation) throw failure('CANCELLED', 'Image cache request was invalidated');
            if (previous) { touch(previous); result = { blob: image.blob, generation: revision }; return; }
            while (rows.length >= policy.maxCount) discard(rows.shift().url);
            const row = { group: policy.group, url: policy.url, createdAt: now, lastUsedAt: now, order: 1 };
            touch({ ...row, size: incoming.size, type: incoming.type });
            store.put({ ...row, blob: incoming }); result = { blob: incoming, generation: revision }; return;
          }
          if (previous) touch(previous);
          result = { blob: previous ? image.blob : undefined, generation: revision };
        } catch (error) { cause = error; tx.abort(); }
      };
      rowsRequest.onsuccess = () => { rowsReady = true; execute(); };
      metaRequest.onsuccess = () => { metaReady = true; execute(); };
      if (imageRequest) imageRequest.onsuccess = () => { imageReady = true; execute(); };
    });
  }
  async function slot() {
    active();
    if (downloading >= 4) await new Promise((resolve, reject) => waiters.push({ resolve, reject }));
    else downloading++;
    active();
  }
  function freeSlot() {
    const waiter = waiters.shift();
    if (waiter) waiter.resolve(); else downloading--;
  }
  async function download(url) {
    await slot(); let timer, controller;
    try {
      active(); controller = new browser.AbortController(); controllers.add(controller);
      const timeout = new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(failure('TIMEOUT', 'Image cache download timed out')); }, DOWNLOAD_TIMEOUT); });
      const work = (async () => {
        const response = await browser.fetch(url, { mode: 'cors', credentials: 'omit', cache: 'no-store', signal: controller.signal }); active();
        if (!response.ok || response.type === 'opaque' || response.type === 'opaqueredirect') throw failure('NETWORK_ERROR', 'Image cache response is not readable');
        const type = response.headers?.get?.('content-type') ?? '';
        if (!/^image\//i.test(type)) throw failure('MEDIA_ERROR', 'Image cache response is not an image');
        const length = Number(response.headers?.get?.('content-length'));
        if (Number.isFinite(length) && length > IMAGE_LIMIT) throw failure('RESOURCE_EXHAUSTED', 'Cached image exceeds 16 MiB');
        let blob;
        if (response.body?.getReader) {
          const reader = response.body.getReader(), chunks = []; let bytes = 0;
          try {
            for (;;) { const next = await reader.read(); active(); if (next.done) break; bytes += next.value.byteLength; if (bytes > IMAGE_LIMIT) throw failure('RESOURCE_EXHAUSTED', 'Cached image exceeds 16 MiB'); chunks.push(next.value); }
            blob = new browser.Blob(chunks, { type });
          } catch (error) { try { await reader.cancel(); } catch {} throw error; }
          finally { reader.releaseLock?.(); }
        } else blob = await response.blob();
        active(); if (!(blob instanceof browser.Blob) || !blob.size || blob.size > IMAGE_LIMIT || !/^image\//i.test(blob.type)) throw failure('MEDIA_ERROR', 'Invalid cached image bytes');
        return blob;
      })();
      return await Promise.race([work, timeout]);
    } catch (error) { controller?.abort(); throw error; }
    finally { clearTimeout(timer); controllers.delete(controller); freeSlot(); }
  }
  async function source(policy) {
    const found = await transaction(policy, 'read');
    if (found.blob) return found.blob;
    const blob = await download(policy.url); active();
    return (await transaction(policy, 'commit', blob, found.generation)).blob;
  }
  function lease(blob) {
    active();
    if (!blob) return { src: null, token: null };
    const src = browser.URL.createObjectURL(blob), token = `image-source-${Date.now().toString(36)}-${++sequence}-${Math.random().toString(36).slice(2)}`;
    leases.set(token, src); return { src, token };
  }
  return {
    supported,
    async lookup(input) {
      const policy = options(input); active();
      // 本地命中不加入下载队列，也不等待同地址尚未完成的网络请求。
      return lease((await transaction(policy, 'read')).blob);
    },
    async resolve(input) {
      const policy = options(input); active();
      const identity = JSON.stringify([policy.group, policy.url]);
      let work = pending.get(identity);
      if (!work) { work = source(policy); pending.set(identity, work); void work.finally(() => { if (pending.get(identity) === work) pending.delete(identity); }).catch(() => {}); }
      return lease(await work);
    },
    async remove(input) {
      const policy = options(input); active();
      // Detach local deduplication immediately. A later request may start anew,
      // while the persisted generation prevents the old one from committing.
      pending.delete(JSON.stringify([policy.group, policy.url]));
      return transaction(policy, 'remove');
    },
    async release(input) {
      if (!input || typeof input !== 'object' || Object.keys(input).some(key => key !== 'token') || typeof input.token !== 'string') throw failure('INVALID_ARGUMENT', 'Image cache release requires its token');
      const src = leases.get(input.token); if (!src) return { released: false };
      browser.URL.revokeObjectURL(src); leases.delete(input.token); return { released: true };
    },
    dispose() {
      if (disposed) return; disposed = true;
      for (const controller of controllers) controller.abort();
      for (const waiter of waiters.splice(0)) waiter.reject(failure('CANCELLED', 'Image cache owner was disposed'));
      for (const tx of transactions) { try { tx.abort(); } catch {} }
      for (const src of leases.values()) { try { browser.URL.revokeObjectURL(src); } catch {} }
      leases.clear(); pending.clear(); database?.close();
    },
  };
}
