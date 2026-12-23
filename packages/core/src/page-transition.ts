import { MizarError } from './errors.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import type { MizarErrorCode, PageInfo } from './types.ts';
export interface PageTransitionCapabilities { play: boolean; kinds: ('fade' | 'slide')[]; source: 'lynx-ui' | null }
export interface PageTransitionOptions { pageKey?: string; kind: 'fade' | 'slide'; duration?: number }
export interface PageTransitionResult { completed: true; pageKey: string; kind: 'fade' | 'slide'; source: 'lynx-ui'; timestamp: number }
export interface PageTransitionAPI { getPageTransitionCapabilities(): PageTransitionCapabilities; playPageTransition(options: PageTransitionOptions): Promise<PageTransitionResult> }
export interface PageTransitionPort { getPageTransitionCapabilities?(): PageTransitionCapabilities; playPageTransition?(options: Required<PageTransitionOptions>): PageTransitionResult | Promise<PageTransitionResult> }
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
function fields(input: unknown, keys: string[], code: MizarErrorCode) { try { return sandboxFields(input, keys); } catch { throw new MizarError(code, 'Page transition fields are invalid'); } }
function key(input: unknown, code: MizarErrorCode): string { try { if (typeof input !== 'string' || !input || sandboxUtf8Size(input) > 256 || /[\u0000-\u001f\u007f]/.test(input)) throw 0; return input; } catch { throw new MizarError(code, 'A live owned page key is required'); } }
export function createPageTransitionAPI(port: PageTransitionPort | undefined, currentPage: () => PageInfo | undefined, run: Runner, assertActive: () => void): PageTransitionAPI {
  return {
    getPageTransitionCapabilities() {
      assertActive(); if (!port?.getPageTransitionCapabilities || !port.playPageTransition) return { play: false, kinds: [], source: null };
      const value = fields(port.getPageTransitionCapabilities(), ['play', 'kinds', 'source'], 'NAVIGATION_ERROR');
      if (typeof value.play !== 'boolean' || !Array.isArray(value.kinds) || value.kinds.length > 2) throw new MizarError('NAVIGATION_ERROR', 'Invalid rendered page transition capabilities');
      const kinds: ('fade' | 'slide')[] = [];
      for (let i = 0; i < value.kinds.length; i++) { const descriptor = Object.getOwnPropertyDescriptor(value.kinds, String(i)), kind = descriptor && 'value' in descriptor ? descriptor.value : undefined; if (kind !== 'fade' && kind !== 'slide' || kinds.includes(kind)) throw new MizarError('NAVIGATION_ERROR', 'Invalid page transition style'); kinds.push(kind); }
      if (value.play ? value.source !== 'lynx-ui' || kinds.length === 0 : value.source !== null || kinds.length !== 0) throw new MizarError('NAVIGATION_ERROR', 'Page transition capabilities must match a real backend');
      return { play: value.play, kinds, source: value.source as 'lynx-ui' | null };
    },
    async playPageTransition(input) {
      assertActive(); const value = fields(input, ['pageKey', 'kind', 'duration'], 'INVALID_ARGUMENT');
      if (value.kind !== 'fade' && value.kind !== 'slide') throw new MizarError('INVALID_ARGUMENT', 'Page transition kind must be fade or slide');
      const pageKey = key(value.pageKey === undefined ? currentPage()?.key : value.pageKey, value.pageKey === undefined ? 'UNSUPPORTED' : 'INVALID_ARGUMENT'), kind = value.kind, duration = value.duration === undefined ? 180 : value.duration;
      if (!Number.isSafeInteger(duration) || Number(duration) < 1 || Number(duration) > 1000) throw new MizarError('INVALID_ARGUMENT', 'Page transition duration must be 1..1000ms');
      return run('playPageTransition', 'NAVIGATION_ERROR', async () => {
        if (!port?.playPageTransition) throw new MizarError('UNSUPPORTED', 'This renderer has no event-confirmed page transition backend');
        const raw = fields(await port.playPageTransition({ pageKey, kind, duration: duration as number }), ['completed', 'pageKey', 'kind', 'source', 'timestamp'], 'NAVIGATION_ERROR'); assertActive();
        if (raw.completed !== true || raw.pageKey !== pageKey || raw.kind !== kind || raw.source !== 'lynx-ui' || !Number.isSafeInteger(raw.timestamp) || Number(raw.timestamp) < 0) throw new MizarError('NAVIGATION_ERROR', 'Page transition was not confirmed by its actual owned renderer');
        return { completed: true, pageKey, kind, source: 'lynx-ui', timestamp: raw.timestamp as number };
      });
    },
  };
}
