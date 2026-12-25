// DOM-owned streaming downloads and real XHR upload progress; no synthetic timers/progress.
const MAX_BYTES = 50 * 1024 * 1024;
const RESPONSE_BYTES = 4 * 1024 * 1024;
const error = (code, message) => Object.assign(new Error(message), { code });
const safely = work => { try { Promise.resolve(work()).catch(() => {}); } catch { /* Isolate consumer errors. */ } };
export function createWebTransferRuntime(browser, resources, options = {}) {
  let disposed = false; let sequence = 0;
  const tasks = new Map();
  const supported = { downloadFile: !!browser?.fetch && !!browser?.ReadableStream && !!browser?.AbortController && !!browser?.Blob && !!browser?.URL?.createObjectURL,
    uploadFile: !!browser?.XMLHttpRequest && !!browser?.FormData, releaseFiles: !!browser?.URL?.revokeObjectURL };
  function validate(input, upload) {
    if (!input || typeof input !== 'object') throw error('INVALID_ARGUMENT', 'Transfer options must be an object');
    let url; try { url = new URL(input.url); } catch { throw error('INVALID_ARGUMENT', 'Invalid transfer URL'); }
    const local = input.allowInsecureLocalhost === true && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !local) || url.username || url.password || url.hash) throw error('INVALID_ARGUMENT', 'Transfer requires HTTPS');
    const timeout = input.timeout ?? 60000; const maxBytes = input.maxBytes === undefined ? 0 : input.maxBytes;
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600000 || !Number.isSafeInteger(maxBytes) || maxBytes < 0) throw error('INVALID_ARGUMENT', 'Invalid transfer limits');
    const headers = {};
    for (const [key, value] of Object.entries(input.headers ?? {})) {
      if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) || typeof value !== 'string' || /[\r\n\0]/.test(value)
        || ['host', 'content-length', 'cookie', 'referer', 'origin', 'connection', 'transfer-encoding', ...(upload ? ['content-type'] : [])].includes(key.toLowerCase())) throw error('INVALID_ARGUMENT', 'Invalid transfer header');
      headers[key] = value;
    }
    return { ...input, url: url.href, timeout, maxBytes, headers };
  }
  function start(raw, upload) {
    if (disposed) return Promise.reject(error('CANCELLED', 'Transfer runtime was disposed'));
    let input; try { input = validate(raw, upload); } catch (cause) { return Promise.reject(cause); }
    if (!supported[upload ? 'uploadFile' : 'downloadFile']) return Promise.reject(error('UNSUPPORTED', 'Browser transfer API is unavailable'));
    const taskId = input.taskId ?? `web-transfer-${++sequence}`;
    if (tasks.has(taskId)) return Promise.reject(error('INVALID_ARGUMENT', 'Duplicate transfer id'));
    if (tasks.size >= 4) return Promise.reject(error('RESOURCE_EXHAUSTED', 'At most four transfers may run concurrently'));
    return new Promise((resolve, reject) => {
      let settled = false; let transportCancel; let releaseLease; let last = -1;
      const cleanup = () => { clearTimeout(timer); tasks.delete(taskId); input.signal?.removeEventListener('abort', cancel); releaseLease?.(); releaseLease = undefined; };
      const fail = cause => { if (settled) return; settled = true; safely(() => transportCancel?.()); cleanup(); reject(cause?.code ? cause : error('NETWORK_ERROR', cause?.message ?? 'Transfer failed')); };
      const finish = value => { if (settled) return; settled = true; cleanup(); resolve(value); };
      const cancel = () => fail(error('CANCELLED', 'Transfer was cancelled'));
      const timer = setTimeout(() => fail(error('TIMEOUT', 'Transfer timed out')), input.timeout);
      tasks.set(taskId, cancel); input.signal?.addEventListener('abort', cancel, { once: true });
      const progress = (loaded, expected) => {
        if (settled || !Number.isSafeInteger(loaded) || loaded < 0 || loaded < last) return;
        last = loaded; const total = Number.isSafeInteger(expected) && expected > 0 && expected >= loaded ? expected : null;
        const event = { loaded, total, progress: total === null ? null : Math.min(100, loaded / total * 100) };
        safely(() => input.onProgress?.(event)); if (!settled) safely(() => options.onTransferProgress?.({ taskId, ...event }));
      };
      if (input.signal?.aborted) { cancel(); return; }
      if (!upload) {
        const controller = new browser.AbortController(); let reader;
        transportCancel = () => { controller.abort(); if (reader) safely(() => reader.cancel()); };
        void (async () => {
          const response = await browser.fetch(input.url, { method: 'GET', headers: input.headers, signal: controller.signal, credentials: 'omit', redirect: 'error' });
          if (settled) { safely(() => response.body?.cancel()); return; }
          if (response.status < 100) throw error('NETWORK_ERROR', 'Opaque responses are not downloadable');
          const declared = Number(response.headers.get('content-length'));
          if (input.maxBytes > 0 && declared > input.maxBytes) throw error('RESOURCE_EXHAUSTED', 'Download exceeds maxBytes');
          if (!response.body && [204, 205, 304].includes(response.status)) {
            const headers = Object.fromEntries(response.headers.entries());
            finish({ statusCode: response.status, headers, file: resources.register(new browser.Blob([])) }); return;
          }
          if (!response.body?.getReader) throw error('UNSUPPORTED', 'Streaming response body is unavailable');
          reader = response.body.getReader(); const chunks = []; let loaded = 0;
          while (!settled) {
            const packet = await reader.read(); if (settled) return; if (packet.done) break;
            const length = packet.value.byteLength;
            // Never retain a chunk that crosses the caller's bound, even if Content-Length lies.
            if (!Number.isSafeInteger(loaded + length) || input.maxBytes > 0 && loaded + length > input.maxBytes) throw error('RESOURCE_EXHAUSTED', 'Download exceeds maxBytes');
            chunks.push(packet.value); loaded += length; progress(loaded, declared);
          }
          if (settled) return;
          const headers = Object.fromEntries(response.headers.entries());
          const blob = new browser.Blob(chunks, { type: headers['content-type'] ?? 'application/octet-stream' });
          const file = resources.register(blob);
          finish({ statusCode: response.status, headers, file });
        })().catch(fail);
        return;
      }
      try {
        const name = input.name ?? 'file';
        if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(name)) throw error('INVALID_ARGUMENT', 'Invalid multipart field name');
        if(input.additionalFiles!==undefined&&(!Array.isArray(input.additionalFiles)||input.additionalFiles.length>8))throw error('INVALID_ARGUMENT','At most nine multipart files are supported');
        const parts=[{fileId:input.fileId,name},...(input.additionalFiles??[])];const leases=[];let fileBytes=0;
        releaseLease=()=>{for(const lease of leases)lease.release();leases.length=0;};
        for(const part of parts){if(!part||typeof part.fileId!=='string'||!part.fileId||typeof part.name!=='string'||!/^[a-zA-Z0-9_.-]{1,100}$/.test(part.name))throw error('INVALID_ARGUMENT','Invalid multipart file');const lease=resources.acquire(part.fileId);leases.push(lease);fileBytes+=lease.file.size;}
        const videoBudget = input.maxVideoBytes;
        if (videoBudget !== undefined && (!Number.isSafeInteger(videoBudget) || videoBudget < 1 || videoBudget > 100 * 1024 * 1024 || parts.length !== 1 || !/^video\//i.test(leases[0].file.type))) throw error('INVALID_ARGUMENT','单视频预算需要一个受管视频，最大 100 MiB');
        if (fileBytes > (videoBudget ?? MAX_BYTES)) throw error('RESOURCE_EXHAUSTED', 'Upload exceeds its byte budget');
        const form = new browser.FormData(); let formSize = 0;
        for (const [key, value] of Object.entries(input.formData ?? {})) {
          if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(key) || parts.some(part=>part.name===key) || typeof value !== 'string') throw error('INVALID_ARGUMENT', 'Invalid multipart text field');
          formSize += (key.length + value.length) * 3; if (formSize > 65536) throw error('INVALID_ARGUMENT', 'Multipart fields exceed 64KiB');
          form.append(key, value);
        }
        for (const [index, part] of parts.entries()) {
          const file = leases[index].file;
          // Canvas 裁剪和合成返回无名 Blob。只补表单文件名，不改文件内容和分片类型。
          const type = file.type.toLowerCase().split(';')[0].trim();
          let fileName = file.name;
          if (!fileName && videoBudget !== undefined) {
            fileName = { 'video/mp4': 'capture.mp4', 'video/webm': 'capture.webm', 'video/quicktime': 'capture.mov' }[type] ?? 'video';
          }
          if (!fileName && type === 'image/jpeg') fileName = 'image.jpg';
          if (!fileName && type === 'image/png') fileName = 'image.png';
          form.append(part.name, file, (fileName || 'file').replace(/[\r\n\0"/\\]/g, '_').slice(0, 128));
        }
        const xhr = new browser.XMLHttpRequest(); transportCancel = () => xhr.abort();
        xhr.upload.onprogress = event => progress(event.loaded, event.lengthComputable ? event.total : null);
        xhr.onprogress = event => { if (event.loaded > RESPONSE_BYTES) fail(error('RESOURCE_EXHAUSTED', 'Upload response exceeds 4MiB')); };
        xhr.onreadystatechange = () => { if (xhr.readyState === 2 && Number(xhr.getResponseHeader('content-length')) > RESPONSE_BYTES) fail(error('RESOURCE_EXHAUSTED', 'Upload response exceeds 4MiB')); };
        xhr.onerror = () => fail(error('NETWORK_ERROR', 'Upload network error'));
        xhr.onabort = cancel; xhr.ontimeout = () => fail(error('TIMEOUT', 'Upload timed out'));
        xhr.onload = () => {
          if (settled) return;
          const data = xhr.responseText;
          if (new browser.Blob([data]).size > RESPONSE_BYTES) { fail(error('RESOURCE_EXHAUSTED', 'Upload response exceeds 4MiB')); return; }
          const headers = {};
          for (const line of xhr.getAllResponseHeaders().trim().split(/[\r\n]+/)) { const colon = line.indexOf(':'); if (colon > 0) headers[line.slice(0, colon).toLowerCase()] = line.slice(colon + 1).trim(); }
          if (!xhr.status) { fail(error('NETWORK_ERROR', 'Upload returned no HTTP status')); return; }
          finish({ statusCode: xhr.status, headers, data });
        };
        xhr.open('POST', input.url, true); xhr.timeout = input.timeout; xhr.withCredentials = false;
        for (const [key, value] of Object.entries(input.headers)) xhr.setRequestHeader(key, value);
        xhr.send(form);
      } catch (cause) { fail(cause); }
    });
  }
  return {
    supported,
    downloadFile: input => start(input, false), uploadFile: input => start(input, true),
    async invoke(action, payload) {
      if (action === 'cancelTransfer') { tasks.get(payload.taskId)?.(); return; }
      if (action === 'releaseFiles') {
        // NativeRuntime transports the successful void receipt as explicit
        // null. Do not acknowledge before the real registry call completes:
        // revoke failures still reject, while borrowed Blobs retain their
        // original registry lease/deferred retirement until that work ends.
        for (const id of payload.ids) resources.release(id);
        return null;
      }
      return start(payload, action === 'uploadFile');
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...tasks.values()]) cancel(); },
  };
}
