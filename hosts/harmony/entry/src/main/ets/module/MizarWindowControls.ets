import { common } from '@kit.AbilityKit';
import { window, display } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';

export class MizarWindowControlError extends Error {
  code: string;
  constructor(code: string) { super('Owned window request or restoration did not complete.'); this.code = code; }
}
interface BarRequest { style?: string; hidden?: boolean; color?: string }
interface WindowRequest { ownerId?: string; statusBar?: BarRequest; navigationBar?: BarRequest; orientation?: string }
interface BarCapabilities { styles: string[]; visibility: boolean; color: boolean }
interface BarCapabilityGroup { statusBar: BarCapabilities; navigationBar: BarCapabilities }
interface OrientationCapability { policies: string[]; immediateRotation: boolean }
interface ControlCapabilities { scope: string; source: string; systemBars: BarCapabilityGroup; orientation: OrientationCapability; edgeToEdge: string }
interface BarState { style: string | null; hidden: boolean | null; color: string | null }
interface BarsState { scope: string; source: string; statusBar: BarState; navigationBar: BarState; edgeToEdge: string }
interface OrientationState { scope: string; source: string; orientation: string | null; policy: string | null; immediateRotation: boolean }
interface RequestReceipt { requested: boolean; scope: string; source: string }
interface RestoreReceipt { restored: boolean; scope: string; source: string }

function hasBars(value: window.SystemBarProperties): boolean { return value.statusBarColor !== undefined || value.statusBarContentColor !== undefined || value.navigationBarColor !== undefined || value.navigationBarContentColor !== undefined; }
function mergeBars(target: window.SystemBarProperties, value: window.SystemBarProperties): void {
  if (value.statusBarColor !== undefined) target.statusBarColor = value.statusBarColor;
  if (value.statusBarContentColor !== undefined) target.statusBarContentColor = value.statusBarContentColor;
  if (value.navigationBarColor !== undefined) target.navigationBarColor = value.navigationBarColor;
  if (value.navigationBarContentColor !== undefined) target.navigationBarContentColor = value.navigationBarContentColor;
}
function copyBars(value: window.SystemBarProperties): window.SystemBarProperties { const result: window.SystemBarProperties = {}; mergeBars(result, value); return result; }
function rawColor(value: string | undefined): boolean { return typeof value === 'string' && /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(value); }
function publicColor(value: string | undefined): string | null { if (!rawColor(value)) return null; if (value!.length === 7) return value!.toUpperCase(); return value!.slice(1, 3).toUpperCase() === 'FF' ? '#' + value!.slice(3).toUpperCase() : null; }
function publicStyle(value: string | undefined): string | null {
  if (!rawColor(value)) return null;
  const rgb = value!.slice(value!.length - 6).toUpperCase();
  return rgb === 'FFFFFF' ? 'light' : rgb === '000000' ? 'dark' : null;
}
function validPolicy(value: window.Orientation | undefined): boolean { return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 16; }
function policyName(value: window.Orientation | undefined): string | null { return value === window.Orientation.PORTRAIT || value === window.Orientation.PORTRAIT_INVERTED ? 'portrait' : value === window.Orientation.LANDSCAPE || value === window.Orientation.LANDSCAPE_INVERTED ? 'landscape' : null; }
function safeError(error: Error): MizarWindowControlError {
  if (error instanceof MizarWindowControlError) return error;
  const nativeCode = error ? (error as BusinessError).code : undefined;
  return new MizarWindowControlError(nativeCode === 801 ? 'UNSUPPORTED' : nativeCode === 201 || nativeCode === 1300004 ? 'PERMISSION_DENIED' : nativeCode === 1300002 ? 'CANCELLED' : 'SYSTEM_ERROR');
}
class AbilityWindowSource { foreground: boolean = false; retired: boolean = false; binding: PhysicalWindow | undefined = undefined; }
class WindowLease {
  runtime: MizarWindowControls; source: AbilityWindowSource; ownerId: string;
  bars: window.SystemBarProperties = {}; orientation: window.Orientation | undefined = undefined;
  barsOrder: number = 0; orientationOrder: number = 0; retiring: boolean = false;
  failedBars: boolean = false; failedOrientation: boolean = false;
  constructor(runtime: MizarWindowControls, source: AbilityWindowSource, ownerId: string) { this.runtime = runtime; this.source = source; this.ownerId = ownerId; }
}
class PhysicalWindow {
  host: window.Window; queue: Promise<void> = Promise.resolve(); pending: number = 0; sequence: number = 0;
  leases: WindowLease[] = []; baseline: window.SystemBarProperties = {}; orientationBaseline: window.Orientation | undefined = undefined;
  cleanupQueued: boolean = false;
  owners: Set<MizarWindowControls> = new Set();
  constructor(host: window.Window) { this.host = host; }
}

/** The only mutable OS queue is keyed by the actual main Window object.
 * Baselines retain the OS's original ARGB content/background values. No global
 * storage, width/height inference or visibility default is a control source.
 */
export class MizarWindowControls {
  static operations: string[] = ['getWindowControlCapabilities', 'getSystemBars', 'getScreenOrientation', 'setSystemBars', 'restoreSystemBars', 'lockScreenOrientation', 'restoreScreenOrientation'];
  private static sources: Map<common.UIAbilityContext, AbilityWindowSource> = new Map();
  private static windows: Map<window.Window, PhysicalWindow> = new Map();
  private context: common.UIAbilityContext; private source: AbilityWindowSource | undefined; private disposed: boolean = false;
  private bound: Set<PhysicalWindow> = new Set();
  constructor(context: common.UIAbilityContext) { this.context = context; this.source = MizarWindowControls.sources.get(context); }
  static created(context: common.UIAbilityContext): void { if (context && !MizarWindowControls.sources.has(context)) MizarWindowControls.sources.set(context, new AbilityWindowSource()); }
  static ownedCaptureWindow(context:common.UIAbilityContext):window.Window|undefined{const source=MizarWindowControls.sources.get(context);return source&&!source.retired&&source.foreground?source.binding?.host:undefined;}
  static attach(context: common.UIAbilityContext, host: window.Window): void {
    const source = MizarWindowControls.sources.get(context); if (!source || source.retired || !host) return;
    if (source.binding?.host === host) return;
    MizarWindowControls.detach(context);
    let physical = MizarWindowControls.windows.get(host);
    if (!physical) { physical = new PhysicalWindow(host); MizarWindowControls.windows.set(host, physical); }
    source.binding = physical;
  }
  static foreground(context: common.UIAbilityContext): void { const source = MizarWindowControls.sources.get(context); if (source && !source.retired) { source.foreground = true; if (source.binding) MizarWindowControls.scheduleCleanup(source.binding); } }
  static background(context: common.UIAbilityContext): void { const source = MizarWindowControls.sources.get(context); if (!source) return; source.foreground = false; if (source.binding) MizarWindowControls.retireSource(source.binding, source); }
  static detach(context: common.UIAbilityContext): void { const source = MizarWindowControls.sources.get(context); if (!source || !source.binding) return; const physical = source.binding; source.binding = undefined; MizarWindowControls.retireSource(physical, source); MizarWindowControls.trimWindow(physical); }
  static retire(context: common.UIAbilityContext): void { const source = MizarWindowControls.sources.get(context); if (!source) return; source.retired = true; source.foreground = false; MizarWindowControls.detach(context); MizarWindowControls.sources.delete(context); }
  private static retireSource(physical: PhysicalWindow, source: AbilityWindowSource): void { for (const lease of physical.leases) if (lease.source === source) lease.retiring = true; MizarWindowControls.scheduleCleanup(physical); }
  private static trimWindow(physical: PhysicalWindow): void {
    const owners: MizarWindowControls[] = [];
    physical.owners.forEach((owner: MizarWindowControls): void => { owners.push(owner); });
    for (const owner of owners) if (owner.disposed && !physical.leases.some((lease: WindowLease): boolean => lease.runtime === owner)) { owner.bound.delete(physical); physical.owners.delete(owner); }
    let boundSource: boolean = false;
    MizarWindowControls.sources.forEach((source: AbilityWindowSource): void => { if (source.binding === physical) boundSource = true; });
    if (physical.pending || physical.leases.length || boundSource) return;
    for (const owner of physical.owners) owner.bound.delete(physical);
    physical.owners.clear();
    if (MizarWindowControls.windows.get(physical.host) === physical) MizarWindowControls.windows.delete(physical.host);
  }
  private static enqueue(physical: PhysicalWindow, work: () => Promise<Object>, internal: boolean = false): Promise<Object> {
    // One slot is reserved for coalesced physical retirement/restoration.
    if (physical.pending >= (internal ? 128 : 127)) return Promise.reject(new MizarWindowControlError('RESOURCE_EXHAUSTED'));
    physical.pending++;
    const task = physical.queue.then(work);
    physical.queue = task.then((): void => {}, (): void => {});
    return task.finally((): void => { physical.pending--; MizarWindowControls.trimWindow(physical); });
  }
  private static poisoned(physical: PhysicalWindow): boolean { return physical.leases.some((lease: WindowLease): boolean => lease.failedBars || lease.failedOrientation); }
  private static prune(physical: PhysicalWindow): void {
    physical.leases = physical.leases.filter((lease: WindowLease): boolean => hasBars(lease.bars) || lease.orientation !== undefined);
    if (!physical.leases.some((lease: WindowLease): boolean => lease.bars.statusBarColor !== undefined)) physical.baseline.statusBarColor = undefined;
    if (!physical.leases.some((lease: WindowLease): boolean => lease.bars.statusBarContentColor !== undefined)) physical.baseline.statusBarContentColor = undefined;
    if (!physical.leases.some((lease: WindowLease): boolean => lease.bars.navigationBarColor !== undefined)) physical.baseline.navigationBarColor = undefined;
    if (!physical.leases.some((lease: WindowLease): boolean => lease.bars.navigationBarContentColor !== undefined)) physical.baseline.navigationBarContentColor = undefined;
    if (!physical.leases.some((lease: WindowLease): boolean => lease.orientation !== undefined)) physical.orientationBaseline = undefined;
  }
  private static effectiveBars(physical: PhysicalWindow, omit?: WindowLease): window.SystemBarProperties {
    const result = copyBars(physical.baseline), leases = physical.leases.filter((lease: WindowLease): boolean => lease !== omit && !lease.retiring).sort((a: WindowLease, b: WindowLease): number => a.barsOrder - b.barsOrder);
    for (const lease of leases) mergeBars(result, lease.bars); return result;
  }
  private static effectiveOrientation(physical: PhysicalWindow, omit?: WindowLease): window.Orientation | undefined {
    let result = physical.orientationBaseline, order = -1;
    for (const lease of physical.leases) if (lease !== omit && !lease.retiring && lease.orientation !== undefined && lease.orientationOrder > order) { result = lease.orientation; order = lease.orientationOrder; }
    return result;
  }
  private static async restoreBars(physical: PhysicalWindow, lease: WindowLease): Promise<boolean> {
    if (!hasBars(lease.bars)) return false;
    const target = MizarWindowControls.effectiveBars(physical, lease);
    try { await physical.host.setWindowSystemBarProperties(target); }
    catch (error) { lease.failedBars = true; throw safeError(error as Error); }
    lease.bars = {}; lease.failedBars = false; MizarWindowControls.prune(physical); return true;
  }
  private static async restoreOrientation(physical: PhysicalWindow, lease: WindowLease): Promise<boolean> {
    if (lease.orientation === undefined) return false;
    const target = MizarWindowControls.effectiveOrientation(physical, lease);
    if (!validPolicy(target)) { lease.failedOrientation = true; throw new MizarWindowControlError('UNSUPPORTED'); }
    try { await physical.host.setPreferredOrientation(target!); }
    catch (error) { lease.failedOrientation = true; throw safeError(error as Error); }
    lease.orientation = undefined; lease.failedOrientation = false; MizarWindowControls.prune(physical); return true;
  }
  private static async cleanRetiring(physical: PhysicalWindow): Promise<void> {
    for (const lease of [...physical.leases]) if (lease.retiring) {
      // A failed bar restoration does not abandon a separate direction lease.
      try { await MizarWindowControls.restoreBars(physical, lease); } catch (_) { /* Failed obligation remains poisoned and retryable. */ }
      try { await MizarWindowControls.restoreOrientation(physical, lease); } catch (_) { /* Do not fabricate restored:false after an OS failure. */ }
    }
  }
  private static scheduleCleanup(physical: PhysicalWindow): void {
    if (physical.cleanupQueued || !physical.leases.some((lease: WindowLease): boolean => lease.retiring)) return;
    physical.cleanupQueued = true;
    void MizarWindowControls.enqueue(physical, async (): Promise<Object> => { try { await MizarWindowControls.cleanRetiring(physical); const result: window.SystemBarProperties = {}; return result; } finally { physical.cleanupQueued = false; } }, true).catch((): void => { physical.cleanupQueued = false; });
  }
  private capture(): PhysicalWindow {
    if (this.disposed) throw new MizarWindowControlError('CANCELLED');
    const current = MizarWindowControls.sources.get(this.context);
    if (!this.source || current !== this.source || this.source.retired || !this.source.binding) throw new MizarWindowControlError('UNSUPPORTED');
    const physical = this.source.binding; this.bound.add(physical); physical.owners.add(this); return physical;
  }
  private active(physical: PhysicalWindow): void { if (this.disposed || !this.source || this.source.retired || !this.source.foreground || this.source.binding !== physical || MizarWindowControls.sources.get(this.context) !== this.source) throw new MizarWindowControlError('CANCELLED'); }
  private lease(physical: PhysicalWindow, ownerId: string, create: boolean): WindowLease | undefined {
    let lease = physical.leases.find((value: WindowLease): boolean => value.runtime === this && value.ownerId === ownerId);
    if (!lease && create) {
      for (const prior of this.bound) if (prior !== physical && prior.leases.some((value: WindowLease): boolean => value.runtime === this && value.ownerId === ownerId)) throw new MizarWindowControlError('CANCELLED');
      if (physical.leases.length >= 32) throw new MizarWindowControlError('RESOURCE_EXHAUSTED'); lease = new WindowLease(this, this.source!, ownerId); physical.leases.push(lease);
    }
    return lease;
  }
  private restorationTarget(action: string, ownerId: string): PhysicalWindow {
    if (this.disposed) throw new MizarWindowControlError('CANCELLED');
    for (const physical of this.bound) if (physical.leases.some((lease: WindowLease): boolean => lease.runtime === this && lease.ownerId === ownerId && (action === 'restoreSystemBars' ? hasBars(lease.bars) : lease.orientation !== undefined))) return physical;
    return this.capture();
  }
  private readBars(physical: PhysicalWindow): window.SystemBarProperties {
    if (typeof physical.host.getWindowSystemBarProperties !== 'function') throw new MizarWindowControlError('UNSUPPORTED');
    const value = physical.host.getWindowSystemBarProperties(); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MizarWindowControlError('SYSTEM_ERROR'); return value;
  }
  private capabilities(physical: PhysicalWindow): ControlCapabilities {
    const raw: window.SystemBarProperties = typeof physical.host.getWindowSystemBarProperties === 'function' ? this.readBars(physical) : {}, mutable = !!this.source?.foreground && typeof physical.host.setWindowSystemBarProperties === 'function';
    const status: BarCapabilities = { styles: mutable && rawColor(raw.statusBarContentColor) ? ['light', 'dark'] : [], visibility: false, color: mutable && rawColor(raw.statusBarColor) };
    const navigation: BarCapabilities = { styles: mutable && rawColor(raw.navigationBarContentColor) ? ['light', 'dark'] : [], visibility: false, color: mutable && rawColor(raw.navigationBarColor) };
    let preferred: window.Orientation | undefined = undefined; if (typeof physical.host.getPreferredOrientation === 'function') preferred = physical.host.getPreferredOrientation();
    const value: ControlCapabilities = { scope: 'window', source: 'harmony-window', systemBars: { statusBar: status, navigationBar: navigation }, orientation: { policies: !!this.source?.foreground && validPolicy(preferred) && typeof physical.host.setPreferredOrientation === 'function' ? ['portrait', 'landscape'] : [], immediateRotation: false }, edgeToEdge: 'host-managed' }; return value;
  }
  availableOperations(): string[] {
    let physical: PhysicalWindow; try { physical = this.capture(); } catch (_) { return []; }
    const result = ['getWindowControlCapabilities'];
    if (typeof physical.host.getWindowSystemBarProperties === 'function') result.push('getSystemBars');
    if (typeof physical.host.getPreferredOrientation === 'function' || typeof physical.host.getWindowProperties === 'function' && typeof display.getDisplayByIdSync === 'function') result.push('getScreenOrientation');
    try { const caps = this.capabilities(physical); if (caps.systemBars.statusBar.styles.length || caps.systemBars.statusBar.color || caps.systemBars.navigationBar.styles.length || caps.systemBars.navigationBar.color) result.push('setSystemBars'); if (caps.orientation.policies.length) result.push('lockScreenOrientation'); } catch (_) { /* Query errors are not fabricated capability values. */ }
    if (typeof physical.host.setWindowSystemBarProperties === 'function') result.push('restoreSystemBars');
    if (typeof physical.host.setPreferredOrientation === 'function') result.push('restoreScreenOrientation');
    return result;
  }
  dispose(): void { if (!this.disposed) this.disposed = true; const bound: PhysicalWindow[] = []; this.bound.forEach((physical: PhysicalWindow): void => { bound.push(physical); }); for (const physical of bound) { for (const lease of physical.leases) if (lease.runtime === this) lease.retiring = true; MizarWindowControls.scheduleCleanup(physical); MizarWindowControls.trimWindow(physical); } }
  private validate(action: string, json: string): WindowRequest {
    let value: Object;
    try { if (!MizarWindowControls.operations.includes(action) || typeof json !== 'string' || json.length > 4096) throw new Error(); value = JSON.parse(json) as Object; if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); }
    catch (_) { throw new MizarWindowControlError('INVALID_ARGUMENT'); }
    const fields = action === 'setSystemBars' ? ['ownerId', 'statusBar', 'navigationBar'] : action === 'lockScreenOrientation' ? ['ownerId', 'orientation'] : action.startsWith('restore') ? ['ownerId'] : [];
    if (Object.keys(value).some((key: string): boolean => !fields.includes(key))) throw new MizarWindowControlError('INVALID_ARGUMENT');
    const args = value as WindowRequest;
    if (fields.length && (typeof args.ownerId !== 'string' || !/^[a-z0-9_-]{1,128}$/i.test(args.ownerId))) throw new MizarWindowControlError('INVALID_ARGUMENT');
    if (action === 'lockScreenOrientation' && args.orientation !== 'portrait' && args.orientation !== 'landscape') throw new MizarWindowControlError('INVALID_ARGUMENT');
    if (action === 'setSystemBars') {
      if (args.statusBar === undefined && args.navigationBar === undefined) throw new MizarWindowControlError('INVALID_ARGUMENT');
      for (const bar of [args.statusBar, args.navigationBar]) if (bar !== undefined) {
        if (!bar || typeof bar !== 'object' || Array.isArray(bar) || !Object.keys(bar).length || Object.keys(bar).some((key: string): boolean => !['style', 'hidden', 'color'].includes(key)) || bar.style !== undefined && bar.style !== 'light' && bar.style !== 'dark' || bar.hidden !== undefined && typeof bar.hidden !== 'boolean' || bar.color !== undefined && (typeof bar.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(bar.color))) throw new MizarWindowControlError('INVALID_ARGUMENT');
      }
    }
    return args;
  }
  private desiredBars(args: WindowRequest, raw: window.SystemBarProperties): window.SystemBarProperties {
    const desired: window.SystemBarProperties = {};
    // No public visibility getter exists; a combined hidden request is atomic
    // Unsupported, before capturing a lease or changing any OS field.
    if (args.statusBar?.hidden !== undefined || args.navigationBar?.hidden !== undefined) throw new MizarWindowControlError('UNSUPPORTED');
    if (args.statusBar?.style !== undefined) { if (!rawColor(raw.statusBarContentColor)) throw new MizarWindowControlError('UNSUPPORTED'); desired.statusBarContentColor = args.statusBar.style === 'light' ? '#FFFFFF' : '#000000'; }
    if (args.statusBar?.color !== undefined) { if (!rawColor(raw.statusBarColor)) throw new MizarWindowControlError('UNSUPPORTED'); desired.statusBarColor = args.statusBar.color.toUpperCase(); }
    if (args.navigationBar?.style !== undefined) { if (!rawColor(raw.navigationBarContentColor)) throw new MizarWindowControlError('UNSUPPORTED'); desired.navigationBarContentColor = args.navigationBar.style === 'light' ? '#FFFFFF' : '#000000'; }
    if (args.navigationBar?.color !== undefined) { if (!rawColor(raw.navigationBarColor)) throw new MizarWindowControlError('UNSUPPORTED'); desired.navigationBarColor = args.navigationBar.color.toUpperCase(); }
    return desired;
  }
  private captureBars(physical: PhysicalWindow, raw: window.SystemBarProperties, desired: window.SystemBarProperties): void {
    if (desired.statusBarColor !== undefined && physical.baseline.statusBarColor === undefined) physical.baseline.statusBarColor = raw.statusBarColor;
    if (desired.statusBarContentColor !== undefined && physical.baseline.statusBarContentColor === undefined) physical.baseline.statusBarContentColor = raw.statusBarContentColor;
    if (desired.navigationBarColor !== undefined && physical.baseline.navigationBarColor === undefined) physical.baseline.navigationBarColor = raw.navigationBarColor;
    if (desired.navigationBarContentColor !== undefined && physical.baseline.navigationBarContentColor === undefined) physical.baseline.navigationBarContentColor = raw.navigationBarContentColor;
  }
  private async setBars(physical: PhysicalWindow, args: WindowRequest): Promise<Object> {
    this.active(physical); if (MizarWindowControls.poisoned(physical)) throw new MizarWindowControlError('SYSTEM_ERROR');
    if (typeof physical.host.setWindowSystemBarProperties !== 'function') throw new MizarWindowControlError('UNSUPPORTED');
    const raw = this.readBars(physical), desired = this.desiredBars(args, raw), lease = this.lease(physical, args.ownerId!, true)!;
    if (lease.retiring) throw new MizarWindowControlError('CANCELLED');
    const before = copyBars(lease.bars), order = lease.barsOrder;
    this.captureBars(physical, raw, desired); mergeBars(lease.bars, desired); lease.barsOrder = ++physical.sequence;
    try { await physical.host.setWindowSystemBarProperties(MizarWindowControls.effectiveBars(physical)); }
    catch (error) {
      const attempted = copyBars(lease.bars); lease.bars = before; lease.barsOrder = order;
      try { await physical.host.setWindowSystemBarProperties(MizarWindowControls.effectiveBars(physical)); MizarWindowControls.prune(physical); }
      catch (_) { lease.bars = attempted; lease.failedBars = true; }
      if (lease.retiring) await MizarWindowControls.cleanRetiring(physical);
      if (lease.failedBars) throw new MizarWindowControlError('SYSTEM_ERROR');
      if (this.disposed || lease.retiring) throw new MizarWindowControlError('CANCELLED'); throw safeError(error as Error);
    }
    if (this.disposed || lease.retiring || this.source?.binding !== physical || !this.source?.foreground) { lease.retiring = true; await MizarWindowControls.restoreBars(physical, lease); throw new MizarWindowControlError('CANCELLED'); }
    const receipt: RequestReceipt = { requested: true, scope: 'window', source: 'harmony-window' }; return receipt;
  }
  private async setOrientation(physical: PhysicalWindow, args: WindowRequest): Promise<Object> {
    this.active(physical); if (MizarWindowControls.poisoned(physical)) throw new MizarWindowControlError('SYSTEM_ERROR');
    if (typeof physical.host.getPreferredOrientation !== 'function' || typeof physical.host.setPreferredOrientation !== 'function') throw new MizarWindowControlError('UNSUPPORTED');
    const raw = physical.host.getPreferredOrientation(); if (!validPolicy(raw)) throw new MizarWindowControlError('UNSUPPORTED');
    const lease = this.lease(physical, args.ownerId!, true)!; if (lease.retiring) throw new MizarWindowControlError('CANCELLED');
    const before = lease.orientation, order = lease.orientationOrder;
    if (physical.orientationBaseline === undefined) physical.orientationBaseline = raw;
    lease.orientation = args.orientation === 'portrait' ? window.Orientation.PORTRAIT : window.Orientation.LANDSCAPE; lease.orientationOrder = ++physical.sequence;
    try { await physical.host.setPreferredOrientation(MizarWindowControls.effectiveOrientation(physical)!); }
    catch (error) {
      const attempted = lease.orientation; lease.orientation = before; lease.orientationOrder = order;
      try { await physical.host.setPreferredOrientation(MizarWindowControls.effectiveOrientation(physical)!); MizarWindowControls.prune(physical); }
      catch (_) { lease.orientation = attempted; lease.failedOrientation = true; }
      if (lease.retiring) await MizarWindowControls.cleanRetiring(physical);
      if (lease.failedOrientation) throw new MizarWindowControlError('SYSTEM_ERROR');
      if (this.disposed || lease.retiring) throw new MizarWindowControlError('CANCELLED'); throw safeError(error as Error);
    }
    if (this.disposed || lease.retiring || this.source?.binding !== physical || !this.source?.foreground) { lease.retiring = true; await MizarWindowControls.restoreOrientation(physical, lease); throw new MizarWindowControlError('CANCELLED'); }
    const receipt: RequestReceipt = { requested: true, scope: 'window', source: 'harmony-window' }; return receipt;
  }
  async invoke(action: string, json: string): Promise<Object> {
    const args = this.validate(action, json), physical = action.startsWith('restore') ? this.restorationTarget(action, args.ownerId!) : this.capture();
    return MizarWindowControls.enqueue(physical, async (): Promise<Object> => {
      if (this.disposed) throw new MizarWindowControlError('CANCELLED');
      try {
        if (action.startsWith('get') && (this.source?.retired || this.source?.binding !== physical || MizarWindowControls.sources.get(this.context) !== this.source)) throw new MizarWindowControlError('CANCELLED');
        if (action === 'getWindowControlCapabilities') return this.capabilities(physical);
        if (action === 'getSystemBars') { const raw = this.readBars(physical); const status: BarState = { style: publicStyle(raw.statusBarContentColor), hidden: null, color: publicColor(raw.statusBarColor) }, navigation: BarState = { style: publicStyle(raw.navigationBarContentColor), hidden: null, color: publicColor(raw.navigationBarColor) }; const state: BarsState = { scope: 'window', source: 'harmony-window', statusBar: status, navigationBar: navigation, edgeToEdge: 'host-managed' }; return state; }
        if (action === 'getScreenOrientation') {
          if (typeof physical.host.getPreferredOrientation !== 'function' && (typeof physical.host.getWindowProperties !== 'function' || typeof display.getDisplayByIdSync !== 'function')) throw new MizarWindowControlError('UNSUPPORTED');
          let orientation: string | null = null, policy: string | null = null;
          if (typeof physical.host.getPreferredOrientation === 'function') policy = policyName(physical.host.getPreferredOrientation());
          if (typeof physical.host.getWindowProperties === 'function' && typeof display.getDisplayByIdSync === 'function') {
            const id = physical.host.getWindowProperties().displayId;
            if (typeof id === 'number' && Number.isInteger(id) && id >= 0) { const actual = display.getDisplayByIdSync(id).orientation; orientation = actual === display.Orientation.PORTRAIT || actual === display.Orientation.PORTRAIT_INVERTED ? 'portrait' : actual === display.Orientation.LANDSCAPE || actual === display.Orientation.LANDSCAPE_INVERTED ? 'landscape' : null; }
          }
          const state: OrientationState = { scope: 'window', source: 'harmony-window', orientation, policy, immediateRotation: false }; return state;
        }
        if (action === 'setSystemBars') return await this.setBars(physical, args);
        if (action === 'lockScreenOrientation') return await this.setOrientation(physical, args);
        const lease = this.lease(physical, args.ownerId!, false);
        const restored = lease ? action === 'restoreSystemBars' ? await MizarWindowControls.restoreBars(physical, lease) : await MizarWindowControls.restoreOrientation(physical, lease) : false;
        const receipt: RestoreReceipt = { restored, scope: 'window', source: 'harmony-window' }; return receipt;
      } catch (error) { throw safeError(error as Error); }
    });
  }
}
