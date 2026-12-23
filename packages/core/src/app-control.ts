import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import type { MizarAdapter, MizarErrorCode } from './types.ts';
export interface AppControlReceipt { requested: true; operation: 'exit' | 'minimize'; source: 'android-activity' | 'harmony-ability' }
export interface AppControlAPI {
  /** Accepted current-host OS request only; the host may retire before JS receives it. */
  exitApp(options?: Record<string, never>): Promise<AppControlReceipt>;
  minimizeApp(options?: Record<string, never>): Promise<AppControlReceipt>;
}
export const appControlOperations = ['exitApp', 'minimizeApp'] as const;
export function createAppControlAPI(adapter: MizarAdapter | undefined, run: <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>): AppControlAPI {
  async function invoke(operation: typeof appControlOperations[number], input: unknown) {
    try { sandboxFields(input ?? {}, []); } catch { throw new MizarError('INVALID_ARGUMENT', 'Application control accepts no options'); }
    return run(operation, 'SYSTEM_ERROR', async () => {
      const method = adapter?.[operation];
      if (!method) throw new MizarError('UNSUPPORTED', 'This host does not expose current-application control');
      const raw = await method.call(adapter, {}); let value: Record<string, unknown>;
      try { value = sandboxFields(raw, ['requested', 'operation', 'source']); } catch { throw new MizarError('SYSTEM_ERROR', 'Invalid application-control receipt'); }
      if (value.requested !== true || value.operation !== (operation === 'exitApp' ? 'exit' : 'minimize') || !['android-activity', 'harmony-ability'].includes(value.source as string)) throw new MizarError('SYSTEM_ERROR', 'Invalid application-control receipt');
      return { requested: true as const, operation: value.operation as AppControlReceipt['operation'], source: value.source as AppControlReceipt['source'] };
    });
  }
  return { exitApp(input?: unknown) { return invoke('exitApp', input); }, minimizeApp(input?: unknown) { return invoke('minimizeApp', input); } };
}
