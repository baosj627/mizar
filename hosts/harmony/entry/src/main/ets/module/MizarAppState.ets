import { common } from '@kit.AbilityKit';
export interface AppStateSnapshot { state: string; source: string; timestamp: number }
export interface AppStateEvent extends AppStateSnapshot { subscriptionId: string }
export class MizarAppStateError extends Error {
  code: string;
  constructor(code: string) { super('Application state is unavailable.'); this.code = code; }
}
/** Ability lifecycle only. Page hooks and permission-sheet visibility are not foreground events. */
class AbilityStateSource {
  state: string = 'unknown';
  owners: Set<MizarAppState> = new Set();
}
export class MizarAppState {
  static readonly operations: string[] = ['getAppState', 'startAppStateListener', 'stopAppStateListener'];
  private static sources: Map<common.UIAbilityContext, AbilityStateSource> = new Map();
  private source: AbilityStateSource;
  private subscriptions: Set<string> = new Set();
  private disposed: boolean = false;
  private publish: (event: AppStateEvent) => void;
  constructor(context: common.UIAbilityContext, publish: (event: AppStateEvent) => void) {
    this.publish = publish; MizarAppState.created(context); this.source = MizarAppState.sources.get(context)!; this.source.owners.add(this);
  }
  static created(context: common.UIAbilityContext): void { if (!MizarAppState.sources.has(context)) MizarAppState.sources.set(context, new AbilityStateSource()); }
  static transition(context: common.UIAbilityContext, state: string): void {
    const source = MizarAppState.sources.get(context);
    if (!source || !['foreground', 'background', 'unknown'].includes(state) || source.state === state) return;
    source.state = state;
    for (const owner of source.owners) owner.deliver();
  }
  static retire(context: common.UIAbilityContext): void {
    const source = MizarAppState.sources.get(context); if (!source) return;
    MizarAppState.transition(context, 'unknown'); const owners: MizarAppState[] = []; source.owners.forEach((owner: MizarAppState): void => { owners.push(owner); }); for (const owner of owners) owner.dispose(); MizarAppState.sources.delete(context);
  }
  private snapshot(): AppStateSnapshot { return { state: this.source.state, source: 'harmony-ability', timestamp: Date.now() }; }
  private deliver(id?: string): void {
    if (this.disposed) return;
    for (const key of this.subscriptions) {
      if (id !== undefined && id !== key) continue;
      const value = this.snapshot();
      try { this.publish({ subscriptionId: key, state: value.state, source: value.source, timestamp: value.timestamp }); }
      catch (_) { /* Observer failure does not change OS state or its peers. */ }
    }
  }
  invoke(action: string, json: string): Object | null {
    if (this.disposed) throw new MizarAppStateError('CANCELLED');
    let args: Record<string, string>;
    try { args = JSON.parse(json) as Record<string, string>; }
    catch (_) { throw new MizarAppStateError('INVALID_ARGUMENT'); }
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new MizarAppStateError('INVALID_ARGUMENT');
    const keys = Object.keys(args);
    if (action === 'getAppState') { if (keys.length) throw new MizarAppStateError('INVALID_ARGUMENT'); return this.snapshot(); }
    if (keys.length !== 1 || keys[0] !== 'subscriptionId' || typeof args.subscriptionId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(args.subscriptionId)) throw new MizarAppStateError('INVALID_ARGUMENT');
    if (action === 'stopAppStateListener') { this.subscriptions.delete(args.subscriptionId); return null; }
    if (action !== 'startAppStateListener') throw new MizarAppStateError('UNSUPPORTED');
    if (!this.subscriptions.has(args.subscriptionId) && this.subscriptions.size >= 32) throw new MizarAppStateError('RESOURCE_EXHAUSTED');
    this.subscriptions.add(args.subscriptionId); this.deliver(args.subscriptionId); return null;
  }
  dispose(): void { if (this.disposed) return; this.disposed = true; this.subscriptions.clear(); this.source.owners.delete(this); }
}
