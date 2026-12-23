import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// 该版本与 Lynx 官方 V8 bridge ABI 匹配。升级必须一起校验 bridge/provider。
export const V8_PROVIDER = Object.freeze({
  coordinate: 'org.lynxsdk.lynx:v8so:11.1.277.4',
  aarSha256: '5ca3704b3952112a24332bf666f2463ab38d3d1ba09156de28d9bc4a4539336d',
  library: 'libv8_libfull.cr.so',
});
export const ANDROID_RUNTIME_ASSET = 'mizar-android-runtime.json';
export const V8_NOTICE_ASSET = 'mizar-v8-notices.txt';

export function normalizeAndroidRuntime(value) {
  if (value !== undefined && (!value || typeof value !== 'object' || Array.isArray(value)))
    throw new Error('mizar.config.ts native.android must be an object');
  if (value && Object.keys(value).some(key => key !== 'javascriptEngine'))
    throw new Error('Unknown native.android option; supported: javascriptEngine');
  const javascriptEngine = value?.javascriptEngine ?? 'v8';
  if (!['primjs', 'v8'].includes(javascriptEngine))
    throw new Error('native.android.javascriptEngine must be primjs or v8');
  const payload = { schema: 1, javascriptEngine, mainThreadEngine: 'primjs',
    v8Provider: javascriptEngine === 'v8' ? V8_PROVIDER : null };
  return Object.freeze({ ...payload, fingerprint: createHash('sha256').update(JSON.stringify(payload)).digest('hex') });
}

export async function readAndroidRuntimeConfig(root) {
  // 与其他原生配置生成器一致：读取项目声明，不扫描环境变量或全局开关。
  const application = (await import(pathToFileURL(resolve(root, 'mizar.config.ts')).href)).default;
  return normalizeAndroidRuntime(application?.native?.android);
}
