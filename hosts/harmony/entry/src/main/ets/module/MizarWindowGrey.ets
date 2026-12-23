// Public ArkUI grayscale composition; OS windows and surface video are excluded.
export interface MizarWindowGreyState { enabled: boolean; scope: string; coversVideo: boolean }
interface MizarWindowGreyArgs { ownerId: string; enabled: boolean }
export class MizarWindowGreyError extends Error { code: string; constructor(code: string) { super('Window grayscale operation failed.'); this.code = code; } }
export class MizarWindowGrey {
  private static owners: Map<Object, Set<string>> = new Map();
  static operations: string[] = ['setWindowGrey', 'getWindowGreyState'];
  static handles(action: string): boolean { return MizarWindowGrey.operations.includes(action); }
  private static publish(): MizarWindowGreyState {
    const enabled = MizarWindowGrey.owners.size > 0;
    AppStorage.setOrCreate<number>('mizarWindowGrey', enabled ? 1 : 0);
    return { enabled: enabled, scope: 'host-content', coversVideo: false };
  }
  static invoke(runtime: Object, action: string, json: string): MizarWindowGreyState {
    if (action === 'getWindowGreyState') return MizarWindowGrey.publish();
    if (json.length > 4096) throw new MizarWindowGreyError('INVALID_ARGUMENT');
    let parsed: Object;
    try { parsed = JSON.parse(json) as Object; } catch (_) { throw new MizarWindowGreyError('INVALID_ARGUMENT'); }
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object' || Object.keys(parsed).some((key: string): boolean => !['ownerId', 'enabled'].includes(key))) throw new MizarWindowGreyError('INVALID_ARGUMENT');
    const args = parsed as MizarWindowGreyArgs;
    if (typeof args.ownerId !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(args.ownerId) || typeof args.enabled !== 'boolean') throw new MizarWindowGreyError('INVALID_ARGUMENT');
    let ids = MizarWindowGrey.owners.get(runtime);
    if (args.enabled) {
      if (!ids) { ids = new Set(); MizarWindowGrey.owners.set(runtime, ids); }
      if (ids.size >= 64 && !ids.has(args.ownerId)) throw new MizarWindowGreyError('RESOURCE_EXHAUSTED');
      ids.add(args.ownerId);
    } else if (ids) { ids.delete(args.ownerId); if (ids.size === 0) MizarWindowGrey.owners.delete(runtime); }
    return MizarWindowGrey.publish();
  }
  static dispose(runtime: Object): void { MizarWindowGrey.owners.delete(runtime); MizarWindowGrey.publish(); }
}
