import { common, Configuration, ConfigurationConstant } from '@kit.AbilityKit';
import { i18n } from '@kit.LocalizationKit';
import { commonEventManager, BusinessError } from '@kit.BasicServicesKit';

export interface SystemPreferencesSnapshot {
  theme: string | null;
  language: string | null;
  region: string | null;
  timeZone: string | null;
  utcOffsetMinutes: number | null;
  fontScale: number | null;
  source: string;
  timestamp: number;
}
export interface SystemPreferencesEvent extends SystemPreferencesSnapshot { subscriptionId: string }
export class MizarSystemPreferencesError extends Error {
  code: string;
  constructor(code: string) { super('System preferences are unavailable.'); this.code = code; }
}

/** Own UIAbility configuration, real locale/time-zone common events, no polling. */
export class MizarSystemPreferences {
  static readonly operations: string[] = ['getSystemPreferences', 'startSystemPreferencesListener', 'stopSystemPreferencesListener'];
  private static owners: Set<MizarSystemPreferences> = new Set();
  private context: common.UIAbilityContext;
  private configuration: Configuration;
  private subscriptions: Map<string, string | null> = new Map();
  private subscriber: commonEventManager.CommonEventSubscriber | null = null;
  private subscriberRetired: boolean = false;
  private generation: number = 0;
  private queue: Promise<void> = Promise.resolve();
  private disposed: boolean = false;
  private publish: (event: SystemPreferencesEvent) => void;

  constructor(context: common.UIAbilityContext, publish: (event: SystemPreferencesEvent) => void) {
    this.context = context;
    this.configuration = context.config;
    this.publish = publish;
    MizarSystemPreferences.owners.add(this);
  }
  static configurationChanged(context: common.UIAbilityContext, configuration: Configuration): void {
    for (const owner of MizarSystemPreferences.owners) {
      if (owner.context !== context || owner.disposed) continue;
      // The SDK Configuration fields are optional; a changed-field receipt must
      // not erase another field's last actual configuration value.
      owner.configuration = { colorMode: configuration.colorMode === undefined ? owner.configuration?.colorMode : configuration.colorMode,
        fontSizeScale: configuration.fontSizeScale === undefined ? owner.configuration?.fontSizeScale : configuration.fontSizeScale };
      owner.deliver();
    }
  }
  static foreground(context: common.UIAbilityContext): void {
    for (const owner of MizarSystemPreferences.owners) {
      if (owner.context !== context || owner.disposed) continue;
      owner.refreshConfiguration();
      owner.deliver();
    }
  }
  private refreshConfiguration(): void {
    try { this.configuration = this.context.config; } catch (_) { /* Preserve the last actual Ability receipt. */ }
  }
  private snapshot(): SystemPreferencesSnapshot {
    const value: SystemPreferencesSnapshot = { theme: null, language: null, region: null, timeZone: null,
      utcOffsetMinutes: null, fontScale: null, source: 'harmony-configuration', timestamp: Date.now() };
    try {
      const mode = this.configuration?.colorMode;
      if (mode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK) value.theme = 'dark';
      else if (mode === ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT) value.theme = 'light';
    } catch (_) { /* An unexposed field is null, never a guessed light theme. */ }
    try {
      const scale = this.configuration?.fontSizeScale;
      if (typeof scale === 'number' && Number.isFinite(scale) && scale > 0 && scale <= 10) value.fontScale = scale;
    } catch (_) { /* Do not substitute an assumed 1.0 font scale. */ }
    try {
      const language = i18n.System.getSystemLanguage();
      if (typeof language === 'string' && language.length <= 128 && /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(language) && !/[^A-Za-z0-9-]/.test(language)) value.language = language;
    } catch (_) { /* Locale APIs can be unavailable independently of configuration. */ }
    try {
      const region = i18n.System.getSystemRegion();
      if (typeof region === 'string' && /^(?:[A-Za-z]{2}|[0-9]{3})$/.test(region) && !/[^A-Za-z0-9]/.test(region)) value.region = region.toUpperCase();
    } catch (_) { /* Region is not inferred from the language or device SIM. */ }
    try {
      const zone = i18n.getTimeZone();
      const id = zone.getID();
      if (typeof id === 'string' && id.length <= 128 && /^[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)*$/.test(id) && !/[^A-Za-z0-9_+\/-]/.test(id)) value.timeZone = id;
      // The SDK offset includes current DST and is milliseconds east of UTC.
      const milliseconds = zone.getOffset(value.timestamp);
      if (typeof milliseconds === 'number' && Number.isFinite(milliseconds)) {
        const offset = milliseconds / 60000;
        if (Number.isInteger(offset) && offset >= -840 && offset <= 840) value.utcOffsetMinutes = offset;
      }
    } catch (_) { /* No hardcoded time-zone or JavaScript-host offset fallback. */ }
    return value;
  }
  private deliver(id?: string): void {
    if (this.disposed || !this.subscriptions.size) return;
    const value = this.snapshot();
    const signature = JSON.stringify([value.theme, value.language, value.region, value.timeZone, value.utcOffsetMinutes, value.fontScale]);
    for (const entry of this.subscriptions.entries()) {
      if (this.disposed) return;
      if ((id !== undefined && id !== entry[0]) || entry[1] === signature) continue;
      this.subscriptions.set(entry[0], signature);
      const event: SystemPreferencesEvent = { subscriptionId: entry[0], theme: value.theme, language: value.language,
        region: value.region, timeZone: value.timeZone, utcOffsetMinutes: value.utcOffsetMinutes, fontScale: value.fontScale,
        source: value.source, timestamp: value.timestamp };
      try { this.publish(event); } catch (_) { /* A subscriber cannot corrupt its peers or OS state. */ }
    }
  }
  private serialize(task: () => Promise<void>): Promise<void> {
    const result = this.queue.then(task);
    this.queue = result.catch((): void => {});
    return result;
  }
  private async start(): Promise<void> {
    if (this.subscriber && this.subscriberRetired) await this.stop();
    if (this.subscriber) return;
    const generation = this.generation;
    const info: commonEventManager.CommonEventSubscribeInfo = { events: [
      commonEventManager.Support.COMMON_EVENT_TIMEZONE_CHANGED, commonEventManager.Support.COMMON_EVENT_LOCALE_CHANGED
    ] };
    let subscriber: commonEventManager.CommonEventSubscriber;
    try { subscriber = await commonEventManager.createSubscriber(info); }
    catch (_) { throw new MizarSystemPreferencesError('SYSTEM_ERROR'); }
    this.subscriber = subscriber;
    if (this.disposed || generation !== this.generation) {
      this.subscriberRetired = true;
      await this.stop();
      throw new MizarSystemPreferencesError('CANCELLED');
    }
    try {
      commonEventManager.subscribe(subscriber, (error: BusinessError, data: commonEventManager.CommonEventData): void => {
        if (this.disposed || generation !== this.generation || this.subscriber !== subscriber || this.subscriberRetired || error) return;
        if (!data || !info.events.includes(data.event)) return;
        this.refreshConfiguration();
        this.deliver();
      });
    } catch (_) {
      this.subscriberRetired = true;
      await this.stop();
      throw new MizarSystemPreferencesError('SYSTEM_ERROR');
    }
  }
  private async stop(): Promise<void> {
    const subscriber = this.subscriber;
    if (!subscriber) return;
    this.subscriberRetired = true;
    this.generation++;
    try {
      await new Promise<void>((resolve: () => void, reject: (error: Error) => void): void => {
        commonEventManager.unsubscribe(subscriber, (error: BusinessError): void => { if (error) reject(error); else resolve(); });
      });
      if (this.subscriber === subscriber) { this.subscriber = null; this.subscriberRetired = false; }
    } catch (_) {
      // Keep the fenced physical owner for retry; never create a second observer.
      throw new MizarSystemPreferencesError('SYSTEM_ERROR');
    }
  }
  async invoke(action: string, json: string): Promise<Object | null> {
    if (this.disposed) throw new MizarSystemPreferencesError('CANCELLED');
    let args: Record<string, string>;
    try { args = JSON.parse(json) as Record<string, string>; } catch (_) { throw new MizarSystemPreferencesError('INVALID_ARGUMENT'); }
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new MizarSystemPreferencesError('INVALID_ARGUMENT');
    const keys = Object.keys(args);
    if (action === 'getSystemPreferences') {
      if (keys.length) throw new MizarSystemPreferencesError('INVALID_ARGUMENT');
      this.refreshConfiguration();
      return this.snapshot();
    }
    if (!MizarSystemPreferences.operations.includes(action)) throw new MizarSystemPreferencesError('UNSUPPORTED');
    if (keys.length !== 1 || keys[0] !== 'subscriptionId' || typeof args.subscriptionId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(args.subscriptionId) || /[^A-Za-z0-9._:-]/.test(args.subscriptionId)) throw new MizarSystemPreferencesError('INVALID_ARGUMENT');
    const id = args.subscriptionId;
    await this.serialize(async (): Promise<void> => {
      if (this.disposed) throw new MizarSystemPreferencesError('CANCELLED');
      if (action === 'stopSystemPreferencesListener') {
        this.subscriptions.delete(id);
        if (!this.subscriptions.size) await this.stop();
        return;
      }
      if (this.subscriptions.has(id)) return;
      if (this.subscriptions.size >= 32) throw new MizarSystemPreferencesError('RESOURCE_EXHAUSTED');
      await this.start();
      if (this.disposed) throw new MizarSystemPreferencesError('CANCELLED');
      this.subscriptions.set(id, null);
      this.deliver(id);
    });
    if (this.disposed) throw new MizarSystemPreferencesError('CANCELLED');
    return null;
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.generation++; this.subscriptions.clear();
    MizarSystemPreferences.owners.delete(this);
    this.serialize(async (): Promise<void> => { await this.stop(); }).catch((): void => {});
  }
}
