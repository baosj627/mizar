import { common, Want, AbilityConstant } from '@kit.AbilityKit';
import { uri } from '@kit.ArkTS';

type EntryValue = string | number | boolean | null;
type EntryParameters = Record<string, EntryValue>;
export interface AppEnterReceipt {
  kind: string; source: string; sequence: number; timestamp: number;
  url: string | null; action: string | null; path: string | null; scene: string | number | null;
  parameters: EntryParameters | null; parametersComplete: boolean;
}
export interface AppEnterEvent extends AppEnterReceipt { subscriptionId: string }
interface EntryDelivery { owner: MizarAppEnter; id: string; generation: number; receipt: AppEnterReceipt }
interface EntryArgs { subscriptionId?: string }
export class MizarAppEnterError extends Error {
  code: string;
  constructor(code: string) { super('Application entry operation unavailable.'); this.code = code; }
}
function text(value: string, characters: number, bytes: number): boolean {
  if (typeof value !== 'string' || value.length > characters) return false;
  // The actual Ability launch crashed when encodeInto returned undefined. Count
  // UTF-8 bytes while validating scalar values instead of trusting that native
  // allocation's result; this does not accept invalid surrogates or widen limits.
  let encodedBytes: number = 0;
  for (let index = 0; index < value.length; index++) {
    const c = value.charCodeAt(index);
    if (c >= 0xD800 && c <= 0xDBFF) {
      const low = value.charCodeAt(++index); if (!(low >= 0xDC00 && low <= 0xDFFF)) return false;
      encodedBytes += 4;
    }
    else if (c >= 0xDC00 && c <= 0xDFFF) return false;
    else encodedBytes += c <= 0x7F ? 1 : c <= 0x7FF ? 2 : 3;
    if (encodedBytes > bytes) return false;
  }
  return encodedBytes <= bytes;
}
function number(value: number): boolean { return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)); }
function clone(value: AppEnterReceipt): AppEnterReceipt { return JSON.parse(JSON.stringify(value)) as AppEnterReceipt; }

/** One actual Ability source; independent of its Lynx contexts and page lifecycle. */
class AbilityEntrySource {
  initial: AppEnterReceipt | null = null;
  latest: AppEnterReceipt | null = null;
  owners: Set<MizarAppEnter> = new Set();
  private sequence: number = 0;
  private retired: boolean = false;
  private draining: boolean = false;
  private deliveries: EntryDelivery[] = [];
  ready(): boolean { return !this.retired && this.initial !== null; }
  capture(launch: boolean, want: Want | null, reason: number | null): void {
    if (this.retired || launch && this.initial !== null || !launch && this.initial === null) return;
    let url: string | null = null; let action: string | null = null; let path: string | null = null;
    let scene: number | null = reason; let complete = want !== null; let parameters: EntryParameters | null = null;
    if (scene !== null && !number(scene)) { scene = null; complete = false; }
    if (want !== null) {
      if (want.uri !== undefined) {
        if (typeof want.uri === 'string' && text(want.uri, 8192, 8192) && !/[\u0000-\u0020\u007f]/.test(want.uri)) {
          url = want.uri;
          try { const actual = new uri.URI(url).path; if (actual && text(actual, 8192, 8192)) path = actual; }
          catch (_) { complete = false; }
        } else complete = false;
      }
      if (want.action !== undefined) { if (typeof want.action === 'string' && text(want.action, 1024, 4096)) action = want.action; else complete = false; }
      const raw = want.parameters;
      if (raw === undefined) parameters = {};
      else if (raw && typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length <= 64) {
        const records = raw as Record<string, Object>; const fragments: string[] = [];
        for (const key of Object.keys(records)) {
          const value = records[key];
          if (!text(key, 64, 256) || !(value === null || typeof value === 'boolean' || typeof value === 'number' && number(value) || typeof value === 'string' && text(value, 1024, 4096))) { complete = false; continue; }
          const encoded = JSON.stringify(key) + ':' + JSON.stringify(value);
          const candidate = '{' + fragments.concat([encoded]).join(',') + '}';
          if (!text(candidate, 65536, 16384)) { complete = false; continue; }
          fragments.push(encoded);
        }
        // JSON parsing preserves '__proto__' as an own data key; direct dynamic
        // assignment into {} could otherwise lose/alter a real OS parameter.
        parameters = JSON.parse('{' + fragments.join(',') + '}') as EntryParameters;
      } else complete = false;
    }
    const timestamp = Date.now();
    if (!Number.isSafeInteger(timestamp) || timestamp < 0 || this.sequence >= Number.MAX_SAFE_INTEGER) return;
    const receipt: AppEnterReceipt = { kind: launch ? 'launch' : 'reenter', source: 'harmony-ability', sequence: launch ? 0 : ++this.sequence,
      timestamp: timestamp, url: url, action: action, path: path, scene: scene, parameters: parameters, parametersComplete: complete };
    this.latest = clone(receipt); if (launch) this.initial = clone(receipt);
    for (const owner of this.owners) owner.enqueue(receipt);
    this.drain();
  }
  enqueue(owner: MizarAppEnter, id: string, generation: number, receipt: AppEnterReceipt): void { this.deliveries.push({ owner: owner, id: id, generation: generation, receipt: clone(receipt) }); }
  drain(): void {
    if (this.draining) return; this.draining = true;
    while (this.deliveries.length && !this.retired) { const item = this.deliveries.shift(); if (item) item.owner.deliver(item.id, item.generation, item.receipt); }
    this.draining = false;
  }
  retire(): void { if (this.retired) return; this.retired = true; for (const owner of this.owners) owner.dispose(); this.owners.clear(); this.deliveries = []; this.initial = null; this.latest = null; }
}

export class MizarAppEnter {
  static readonly operations: string[] = ['getLaunchOptions', 'getEnterOptions', 'startAppEnterListener', 'stopAppEnterListener'];
  private static sources: Map<common.UIAbilityContext, AbilityEntrySource> = new Map();
  private context: common.UIAbilityContext;
  private source: AbilityEntrySource | null = null;
  private publish: (event: AppEnterEvent) => void;
  private ids: Map<string, number> = new Map();
  private generation: number = 0;
  private disposed: boolean = false;
  constructor(context: common.UIAbilityContext, publish: (event: AppEnterEvent) => void) { this.context = context; this.publish = publish; }
  static launch(context: common.UIAbilityContext, want: Want, launchParam: AbilityConstant.LaunchParam): void {
    if (MizarAppEnter.sources.has(context)) return;
    const source = new AbilityEntrySource(); MizarAppEnter.sources.set(context, source); source.capture(true, want, launchParam.launchReason);
  }
  static reenter(context: common.UIAbilityContext, want: Want, launchParam: AbilityConstant.LaunchParam): void { MizarAppEnter.sources.get(context)?.capture(false, want, launchParam.launchReason); }
  static resume(context: common.UIAbilityContext): void { MizarAppEnter.sources.get(context)?.capture(false, null, null); }
  static retire(context: common.UIAbilityContext): void { const source = MizarAppEnter.sources.get(context); source?.retire(); MizarAppEnter.sources.delete(context); }
  available(): boolean { return !this.disposed && MizarAppEnter.sources.get(this.context)?.ready() === true; }
  private owned(): AbilityEntrySource {
    if (this.disposed) throw new MizarAppEnterError('CANCELLED');
    const source = MizarAppEnter.sources.get(this.context);
    if (!source || !source.ready() || this.source !== null && this.source !== source) throw new MizarAppEnterError('UNSUPPORTED');
    if (this.source === null) {
      if (source.owners.size >= 32) throw new MizarAppEnterError('RESOURCE_EXHAUSTED');
      this.source = source; source.owners.add(this);
    }
    return source;
  }
  invoke(action: string, json: string): Object | null {
    const source = this.owned(); let args: EntryArgs;
    if (typeof json !== 'string' || json.length > 4096) throw new MizarAppEnterError('INVALID_ARGUMENT');
    try { args = JSON.parse(json) as EntryArgs; } catch (_) { throw new MizarAppEnterError('INVALID_ARGUMENT'); }
    if (!args || typeof args !== 'object' || Array.isArray(args) || !MizarAppEnter.operations.includes(action)) throw new MizarAppEnterError('INVALID_ARGUMENT');
    if (action === 'getLaunchOptions' || action === 'getEnterOptions') {
      if (Object.keys(args).length) throw new MizarAppEnterError('INVALID_ARGUMENT');
      const receipt = action === 'getLaunchOptions' ? source.initial : source.latest;
      if (receipt === null) throw new MizarAppEnterError('NOT_INITIALIZED'); return clone(receipt);
    }
    if (Object.keys(args).length !== 1 || typeof args.subscriptionId !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(args.subscriptionId)) throw new MizarAppEnterError('INVALID_ARGUMENT');
    const id = args.subscriptionId;
    if (action === 'stopAppEnterListener') { this.ids.delete(id); return null; }
    if (this.ids.has(id)) throw new MizarAppEnterError('INVALID_ARGUMENT'); if (this.ids.size >= 32) throw new MizarAppEnterError('RESOURCE_EXHAUSTED');
    const generation = ++this.generation; this.ids.set(id, generation);
    if (source.latest !== null) source.enqueue(this, id, generation, source.latest); source.drain(); return null;
  }
  enqueue(receipt: AppEnterReceipt): void { if (!this.source || this.disposed) return; for (const entry of this.ids) this.source.enqueue(this, entry[0], entry[1], receipt); }
  deliver(id: string, generation: number, receipt: AppEnterReceipt): void {
    if (this.disposed || this.ids.get(id) !== generation || !this.source?.ready()) return;
    const event = clone(receipt) as AppEnterEvent; event.subscriptionId = id;
    try { this.publish(event); } catch (_) { /* A failed consumer cannot leak payload or stop peers. */ }
  }
  dispose(): void { if (this.disposed) return; this.disposed = true; this.ids.clear(); this.source?.owners.delete(this); this.source = null; this.publish = (_event: AppEnterEvent): void => {}; }
}
