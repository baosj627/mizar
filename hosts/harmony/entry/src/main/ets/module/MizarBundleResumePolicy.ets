import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { MizarHostConfig } from './MizarHostConfig';
export interface BundleResumeEntry { url: string; pane?: string }
export interface BundleResumeStack { v: number; appId: string; environment: string; stack: BundleResumeEntry[]; state?: Record<string, string> }
export class MizarBundleBridgeError extends Error { code: string; constructor(code: string, message: string) { super(message); this.code = code; } }
export function validateBundleResume(input: Object, context: common.UIAbilityContext): BundleResumeStack {
  const value = input as BundleResumeStack, config = MizarHostConfig.configuration(context);
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some((key: string): boolean => !['v', 'appId', 'environment', 'stack', 'state'].includes(key)) || value.v !== 1 || typeof config.appId !== 'string' || !config.appId || typeof config.environment !== 'string' || !config.environment || value.appId !== config.appId || value.environment !== config.environment || !Array.isArray(value.stack) || value.stack.length < 1 || value.stack.length > 50) throw new MizarBundleBridgeError('INVALID_ARGUMENT', 'Invalid bundle resume owner or stack.');
  const stack: BundleResumeEntry[] = [];
  for (const entry of value.stack) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).some((key: string): boolean => !['url', 'pane'].includes(key)) || typeof entry.url !== 'string' || entry.url.length > 4096 || !/^\/(?!\/)/.test(entry.url) || /[#\u0000-\u001f\\]/.test(entry.url) || entry.pane !== undefined && !['auto', 'single', 'detail'].includes(entry.pane)) throw new MizarBundleBridgeError('INVALID_ARGUMENT', 'Bundle resume accepts local application routes only.');
    stack.push({ url: entry.url, pane: entry.pane });
  }
  const result: BundleResumeStack = { v: 1, appId: value.appId, environment: value.environment, stack: stack };
  if (value.state !== undefined) {
    if (!value.state || typeof value.state !== 'object' || Array.isArray(value.state) || Object.keys(value.state).length > 16) throw new MizarBundleBridgeError('INVALID_ARGUMENT', 'Invalid lightweight bundle UI state.');
    for (const key of Object.keys(value.state)) { const entry = value.state[key]; if (!/^[A-Za-z0-9_.:-]{1,64}$/.test(key) || typeof entry !== 'string' || new util.TextEncoder().encodeInto(entry).byteLength > 1024) throw new MizarBundleBridgeError('INVALID_ARGUMENT', 'Invalid lightweight bundle UI state.'); }
    // Preserve valid own keys such as '__proto__' without invoking a plain
    // object's prototype setter. The input is already parsed, bounded JSON.
    const cloned = JSON.parse(JSON.stringify(value.state)) as Record<string, string>;
    if (new util.TextEncoder().encodeInto(JSON.stringify(cloned)).byteLength > 8192) throw new MizarBundleBridgeError('RESOURCE_EXHAUSTED', 'Lightweight UI state exceeds 8 KiB.');
    result.state = cloned;
  }
  if (new util.TextEncoder().encodeInto(JSON.stringify(result)).byteLength > 65536) throw new MizarBundleBridgeError('RESOURCE_EXHAUSTED', 'Bundle resume exceeds 64 KiB.');
  return result;
}
