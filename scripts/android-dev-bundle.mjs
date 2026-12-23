/** Match TemplateBundleReader and the existing packaged/OTA bundle budget.
 * This is not a request/media API quota and must not change those limits. */
export const ANDROID_BUNDLE_MAX_BYTES = 64 * 1024 * 1024;

function tooLarge() {
  return Object.assign(new Error('开发 Bundle 超过 64 MiB，无法交给 Android 基座。'), { code: 'MIZAR_BUNDLE_TOO_LARGE' });
}

/** Inspect the actual decoded stream without retaining another bundle copy.
 * Content-Length is only an early rejection, never permission to skip counting. */
async function consumeAndroidDevBundle(response, { signal, retain = false, maxBytes = ANDROID_BUNDLE_MAX_BYTES } = {}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > ANDROID_BUNDLE_MAX_BYTES) throw new Error('Invalid Android bundle read bound');
  const exceedsReadBound = () => maxBytes === ANDROID_BUNDLE_MAX_BYTES ? tooLarge()
    : Object.assign(new Error('开发产物字节数与当前编译清单不符。'), { code: 'MIZAR_COMPILE_SNAPSHOT_CHANGED' });
  if (signal?.aborted) {
    await response.body?.cancel();
    signal.throwIfAborted();
  }
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > ANDROID_BUNDLE_MAX_BYTES) {
    await response.body?.cancel();
    throw tooLarge();
  }
  if (Number.isFinite(declared) && declared > maxBytes && !response.headers.get('content-encoding')) {
    await response.body?.cancel();
    throw exceedsReadBound();
  }
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    return retain ? null : false;
  }
  const reader = response.body.getReader();
  let bytes = 0;
  const chunks = retain ? [] : null;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    while (true) {
      signal?.throwIfAborted();
      const item = await reader.read();
      signal?.throwIfAborted();
      if (item.done) break;
      if (item.value.byteLength > maxBytes - bytes) throw exceedsReadBound();
      bytes += item.value.byteLength;
      chunks?.push(Buffer.from(item.value));
    }
    return retain ? bytes ? Buffer.concat(chunks, bytes) : null : bytes > 0;
  } finally {
    signal?.removeEventListener('abort', cancel);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export const verifyAndroidDevBundle = (response, options) => consumeAndroidDevBundle(response, options);
/** Retain only a successfully completed, bounded decoded body for immutable serving. */
export const readAndroidDevBundle = (response, options) => consumeAndroidDevBundle(response, { ...options, retain: true });
