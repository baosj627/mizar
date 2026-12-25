// Adapted from the original Mizar updater; generalized configuration and host ownership.
// Copyright 2026 Mizar. All rights reserved.

import { bundleManager, common } from '@kit.AbilityKit';
import { MizarPolicy } from './MizarPolicy';
import { systemDateTime, zlib } from '@kit.BasicServicesKit';
import { fileIo } from '@kit.CoreFileKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { rcp } from '@kit.RemoteCommunicationKit';
import { util } from '@kit.ArkTS';
import { LLog, LynxContext } from '@lynx/lynx';
import { MizarHostConfig, MizarInlineSegment } from './MizarHostConfig';

const TAG = 'MizarBundleUpdater';
export const MIZAR_BUILTIN_BUNDLE_RAWFILE: string = 'main.lynx.bundle';
const ROOT_DIRECTORY = 'mizar-bundles';
const BUNDLE_FILE = 'main.lynx.bundle';
const MANIFEST_FILE = 'bundle-manifest.json';
const CHECK_INTERVAL_MS = 60 * 1000;
const STARTUP_UPDATE_BUDGET_MS = 5000;
const MAX_BUNDLE_BYTES = 64 * 1024 * 1024;
const MAX_INLINE_SEGMENTS = 128;
const MAX_MISSING_SEGMENTS = 4;
const MAX_STATE_BYTES = 128 * 1024;
const MAX_BAD_ENTRIES = 20;
/** 连续这么多次冷启动都没等到新包的启动确认（多半是闪退），下次启动直接回退。 */
const MAX_UNCONFIRMED_BOOTS = 2;

/** Index 页面实现：换包与回退都由它重建 LynxView。 */
export interface MizarBundleHost {
  startupConfirmed: boolean;
  ownsContext(context: LynxContext): boolean;
  applyPendingBundle(resumeStackJson: string, afterNavigation: boolean): Promise<boolean>;
  bundleBooted(context: LynxContext): void;
  startupReady(context: LynxContext): Promise<void>;
  startupPreview(context: LynxContext): Promise<void>;
  bundleReady(): void;
}

class MizarBundleState {
  schema: number = 2;
  // 只在候选已通过校验并持久化时递增。启动失败回滚也不退回旧水位。
  acceptedRevision: number = 0;
  acceptedSha: string = '';
  indexes: BundleIndex[] = [];
  hostStamp: string = '';
  current: string = '';
  previous: string = '';
  pending: string = '';
  etag: string = '';
  builtinSha: string = '';
  awaitingBoot: boolean = false;
  unconfirmedBoots: number = 0;
  bad: string[] = [];
}

interface MizarBundleStateShape {
  schema?: number;
  acceptedRevision?: number;
  acceptedSha?: string;
  indexes?: BundleIndex[];
  hostStamp?: string;
  current?: string;
  previous?: string;
  pending?: string;
  etag?: string;
  builtinSha?: string;
  awaitingBoot?: boolean;
  unconfirmedBoots?: number;
  bad?: string[];
}

interface MizarManifestBundle {
  file?: string;
  sha256?: string;
  size?: number;
}

interface BundleIndex {
  sha256: string;
  segments: MizarInlineSegment[];
}
interface InlineDelta extends BundleIndex {
  file: string;
  size: number;
}
interface MizarManifest {
  schema?: number;
  bundleRevision?: number;
  inlineDelta?: InlineDelta;
  bundle?: MizarManifestBundle;
  minHostVersion?: string;
}
interface BundleResponse { responseCode: number; result: string | ArrayBuffer; header: Record<string, string> }

function isSha256(value: string | undefined): boolean {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

function validSha(value: string | undefined): string {
  return value !== undefined && isSha256(value) ? value : '';
}

// 不将远端任意字段写入状态；所有偏移均指向最终完整模板，不能重叠。
function verifiedSegments(input: MizarInlineSegment[] | undefined, limit: number): MizarInlineSegment[] {
  if (!Array.isArray(input) || input.length > MAX_INLINE_SEGMENTS) return [];
  const segments: MizarInlineSegment[] = [];
  const ranges = MizarPolicy.available && input.length > 0 && limit <= 2147483647 ? new Int32Array(input.length * 2) : undefined;
  let end = 0;
  for (const item of input) {
    if (!item || !isSha256(item.sha256) || !Number.isSafeInteger(item.offset) ||
      !Number.isSafeInteger(item.size)) return [];
    if (ranges) {
      if (item.offset < 0 || item.size < 0 || item.offset > limit || item.size > limit) return [];
      ranges[segments.length * 2] = item.offset;
      ranges[segments.length * 2 + 1] = item.size;
    } else if (item.offset < end || item.size < 16384 || item.offset > limit - item.size) return [];
    end = item.offset + item.size;
    segments.push({ offset: item.offset, size: item.size, sha256: item.sha256 });
  }
  if (ranges && MizarPolicy.segments(ranges, limit) < 0) return [];
  return segments;
}

function verifiedDelta(input: InlineDelta | undefined, size: number, sha: string): InlineDelta | undefined {
  if (!input || input.file !== 'main.' + shortSha(sha) + '.lite.bundle' || !isSha256(input.sha256) ||
    !Number.isSafeInteger(input.size) || input.size <= 0 || input.size >= size) return undefined;
  const segments = verifiedSegments(input.segments, size);
  let total = input.size;
  for (const segment of segments) total += segment.size;
  if (total !== size) return undefined;
  return { file: input.file, sha256: input.sha256, size: input.size, segments: segments };
}

function shortSha(sha: string): string {
  return sha.length >= 12 ? sha.substring(0, 12) : sha;
}

function sha256Hex(bytes: Uint8Array): string {
  if (!(bytes instanceof Uint8Array)) throw new Error('Bundle digest input unavailable.');
  const digest = cryptoFramework.createMd('SHA256');
  // Empty trust configuration reached an invalid Md update at actual launch.
  // An empty message still has a real digest: leave the new OS Md unupdated,
  // then finish, rather than passing empty/undefined encoder output to update.
  if (bytes.byteLength > 0) digest.updateSync({ data: bytes });
  const out = digest.digestSync().data;
  let hex = '';
  for (let index = 0; index < out.length; index += 1) {
    hex += (out[index] < 16 ? '0' : '') + out[index].toString(16);
  }
  return hex;
}

async function sha256HexAsync(bytes: Uint8Array): Promise<string> {
  const digest = cryptoFramework.createMd('SHA256');
  // 大包分块交给系统异步摘要接口，避免前台检查更新时连续占用 UI 事件循环。
  for (let offset = 0; offset < bytes.byteLength; offset += 65536) {
    await digest.update({ data: bytes.subarray(offset, Math.min(offset + 65536, bytes.byteLength)) });
  }
  const result = await digest.digest();
  return Array.from(result.data).map((value: number): string => value.toString(16).padStart(2, '0')).join('');
}

export function compareMizarVersions(left: string, right: string): number {
  if (!validHostVersion(left) || !validHostVersion(right)) throw new Error('Invalid numeric host version');
  const order = MizarPolicy.compare(left, right);
  if (order >= -1 && order <= 1) return order;
  const a = left.split('.');
  const b = right.split('.');
  const count = Math.max(a.length, b.length);
  for (let index = 0; index < count; index += 1) {
    const x = index < a.length ? a[index].replace(/^0+(?!$)/, '') : '0';
    const y = index < b.length ? b[index].replace(/^0+(?!$)/, '') : '0';
    if (x.length !== y.length) return x.length < y.length ? -1 : 1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

function validHostVersion(value: string): boolean {
  return typeof value === 'string' && value.length <= 64 && /^[0-9]+(?:\.[0-9]+){0,3}$/.test(value);
}

/**
 * 业务包热更新（内置兜底 + 远程包），设计见 docs/app-update.md。
 *
 * filesDir/mizar-bundles/：state.json 记录 current / previous / pending（sha256，空串表示 rawfile 里的内置包）、
 * 坏包名单、清单 ETag 和启动确认状态；每个校验通过的包放在 <sha>/main.lynx.bundle。
 * 只从打包时配置的 HTTPS 目录拉取。构建修订号决定新旧，SHA-256 用于去重和完整性校验。
 */
export class MizarBundleUpdater {
  private static instance?: MizarBundleUpdater;
  private context?: common.UIAbilityContext;
  private root: string = '';
  private state: MizarBundleState = new MizarBundleState();
  private builtinRevision: number = 0;
  private builtinSegments: MizarInlineSegment[] = [];
  private baseURL: string = '';
  private firstLaunch: boolean = false;
  private firstScreenChecked: boolean = false;
  private startupResolved: boolean = false;
  private inFlightCheck?: Promise<void>;
  private startupPreparation?: Promise<void>;
  private startupWaiting: boolean = false;
  private countedBootSha: string = '';
  /** 启动超时后迟到的包留给下次冷启动或真正的后台 -> 前台，不抢当前首屏。 */
  private pendingDeferredUntilForeground: boolean = false;
  private lastCheckAt: number = 0;
  private host?: MizarBundleHost;
  private quarantinedTransport?: rcp.Session;
  private quarantinedIO?: fileIo.File;
  private failedCleanup: Set<string> = new Set();
  private failedDirectoryCleanup: Set<string> = new Set();
  private cleanupScanFailed: boolean = false;
  /** Real download/write owner, separate from durable pending publication. */
  private stagingSha: string = '';
  private blockedRemoteBoot: boolean = false;
  /** 换包 / 回退重建时交给新包的路由栈，新包确认启动后清掉。 */
  private resumeStackJson: string = '';

  static shared(): MizarBundleUpdater {
    if (MizarBundleUpdater.instance === undefined) {
      MizarBundleUpdater.instance = new MizarBundleUpdater();
    }
    return MizarBundleUpdater.instance;
  }
  enabled(): boolean { return this.context !== undefined && this.builtinRevision > 0 && this.manifestBaseUrl().length > 0; }

  /** The reused second argument is intentionally ignored; no runtime trust override. */
  attach(context: common.UIAbilityContext, _baseUrlOverride: string, justAccepted: boolean = false): void {
    // No Want/query/runtime URL override can expand native trust. This argument
    // is retained only for the reused caller shape; Mizar always passes ''.
    // 协议与 OTA 的存储相互独立。协议重新确认时可能仍有上一次的待启用包。
    if (justAccepted) this.firstLaunch = true;
    if (this.context !== undefined) {
      return;
    }
    this.context = context;
    this.root = `${context.filesDir}/${ROOT_DIRECTORY}`;
    const config = MizarHostConfig.configuration(context);
    const revision = config.bundleRevision;
    this.builtinRevision = typeof revision === 'number' && Number.isSafeInteger(revision) && revision > 0 ? revision : 0;
    this.builtinSegments = verifiedSegments(config.inlineSegments, MAX_BUNDLE_BYTES);
    this.baseURL = MizarHostConfig.bundleBaseURL(context);
    this.loadState();
    this.syncHostStamp(validSha(config.builtinSha));
  }

  setHost(host: MizarBundleHost | undefined): void {
    this.host = host;
  }

  get startupConfirmed(): boolean {
    return this.host?.startupConfirmed === true;
  }

  getHost(): MizarBundleHost | undefined {
    return this.host;
  }

  // ------------------------------------------------------------------------------------------
  // 启动与换包

  /** 进程内第一次加载业务包之前调用（可重复调用）：pending 转正；上次换上的新包连续起不来就回退。 */
  resolveStartup(): void {
    if (this.context === undefined || this.startupResolved || !this.enabled()) {
      return;
    }
    this.startupResolved = true;
    if (this.state.awaitingBoot && this.state.unconfirmedBoots >= MAX_UNCONFIRMED_BOOTS) {
      LLog.w(TAG, `new bundle never confirmed boot, rolling back: ${shortSha(this.state.current)}`);
      this.rollbackState();
    } else if (!this.firstLaunch && this.state.pending.length > 0) {
      this.promotePendingState();
    }
  }

  /** 固定一次冷启动的总截止时间；清单、下载、哈希校验和落盘共用这 5 秒。 */
  prepareStartup(): Promise<void> {
    if (this.startupPreparation !== undefined) {
      return this.startupPreparation;
    }
    // 首装或刚同意协议只用本地页，等业务首屏实际显示并撤窗后再静默检查。
    if (this.firstLaunch) {
      this.resolveStartup();
      this.startupPreparation = Promise.resolve();
      return this.startupPreparation;
    }
    // STARTUP uptime 包含休眠时间，且不受用户校时/系统墙钟回拨影响。
    const deadline = systemDateTime.getUptime(systemDateTime.TimeType.STARTUP, false) + STARTUP_UPDATE_BUDGET_MS;
    this.startupWaiting = true;
    // 先锁定本来就能启动的本地包。后续迟到下载只能写 pending，不能再触发 resolveStartup。
    this.resolveStartup();
    this.startupPreparation = new Promise<void>((resolve): void => {
      let settled = false;
      const finish = (checkCompleted: boolean): void => {
        if (settled) {
          return;
        }
        settled = true;
        this.startupWaiting = false;
        clearTimeout(timer);
        const withinBudget = systemDateTime.getUptime(systemDateTime.TimeType.STARTUP, false) < deadline;
        if (!checkCompleted || !withinBudget) {
          this.pendingDeferredUntilForeground = true;
        }
        // 同步校验/落盘可能占住事件循环，使 Promise 比超时 timer 先被调度；必须再核截止时间。
        try {
          if (checkCompleted && withinBudget && this.state.pending.length > 0 && !this.quarantinedIO) {
            this.promotePendingState();
          }
        } catch (error) {
          LLog.w(TAG, 'startup update selection could not be committed');
        }
        resolve();
      };
      const timer = setTimeout((): void => finish(false), Math.max(0,
        deadline - systemDateTime.getUptime(systemDateTime.TimeType.STARTUP, false)));
      this.checkForUpdate('launch', true).then((): void => finish(true));
    });
    return this.startupPreparation;
  }

  /** 只能由真正的 LynxView onCreate 调用，等待资源期间不计作一次新包启动。 */
  markBundleLoadStarted(): boolean {
    if (this.state.current.length === 0 || this.countedBootSha === this.state.current) {
      return true;
    }
    if (!this.countBootAttempt()) return false;
    this.countedBootSha = this.state.current; return true;
  }

  /** 首屏放行后异步查一次；窗口重建、页面重复显示都不能重发或解除首屏保护。 */
  checkAfterFirstScreen(): void {
    if (!this.firstLaunch || !this.startupConfirmed) return;
    const owner = this.host;
    // 脱离启动回执链，检查/清理失败不能让已显示的首页进入启动失败页。
    void Promise.resolve().then(async (): Promise<void> => {
      if (this.host !== owner || !this.startupConfirmed || !this.firstLaunch || !this.enabled()) return;
      if (this.hasNavigationPending()) owner?.bundleReady();
      if (this.firstScreenChecked) return;
      this.firstScreenChecked = true;
      await this.checkForUpdate('first-screen');
    }).catch((_error: Error): void => {
      LLog.w(TAG, 'first screen update check failed; active bundle is unchanged');
    });
  }

  /** 初次 onForeground 不调用；仅恢复真实后台周期后的安全切页更新。 */
  resumePendingAfterBackground(): void {
    if (!this.startupConfirmed || this.startupWaiting) return;
    this.firstLaunch = false;
    this.pendingDeferredUntilForeground = false;
    if (this.hasPending()) {
      this.host?.bundleReady();
    }
    void this.checkForUpdate('foreground', true);
  }

  /** 内置包请求实际要加载的字节；undefined 表示用 rawfile 里的内置包。 */
  dataForBuiltinBundleRequest(): ArrayBuffer | undefined {
    if (this.context === undefined || !this.enabled()) {
      return undefined;
    }
    this.resolveStartup();
    const bytes = this.readCurrent();
    if (bytes === undefined) return undefined;
    if (!this.markBundleLoadStarted()) { this.blockedRemoteBoot = true; return undefined; }
    this.blockedRemoteBoot = false; return bytes;
  }

  /** 前端 applyPendingBundle：pending 转正，之后的模板请求读到的就是新包。返回 false 表示没有可用的新包。 */
  promotePendingForApply(afterNavigation: boolean = false): boolean {
    if (!this.hasPending() && !(afterNavigation && this.hasNavigationPending())) {
      return false;
    }
    if (!this.promotePendingState()) return false;
    if (this.state.current.length === 0 || !this.exists(this.bundlePath(this.state.current))) {
      return false;
    }
    this.firstLaunch = false;
    return true;
  }

  private countBootAttempt(): boolean {
    if (this.state.awaitingBoot && this.state.current.length > 0) {
      this.state.unconfirmedBoots += 1;
      if (!this.saveState()) { this.state.unconfirmedBoots -= 1; return false; }
    }
    return true;
  }

  private pendingAvailable(): boolean {
    return this.state.pending.length > 0 && !this.startupWaiting && !this.pendingDeferredUntilForeground &&
      !this.quarantinedIO && !this.cleanupScanFailed && this.failedCleanup.size === 0 && this.failedDirectoryCleanup.size === 0 && this.enabled();
  }

  hasPending(): boolean {
    return !this.firstLaunch && this.pendingAvailable();
  }

  /** 首次进入的候选包仅限真实首屏后的安全导航，不能让静置/手动或超时冷启越过门禁。 */
  hasNavigationPending(): boolean {
    return this.firstLaunch && this.startupConfirmed && this.pendingAvailable();
  }

  isAwaitingBoot(): boolean {
    return this.state.awaitingBoot;
  }

  currentLabel(): string {
    return this.state.current.length === 0 ? 'builtin' : shortSha(this.state.current);
  }

  setResumeStack(json: string): void {
    this.resumeStackJson = json;
  }

  resumeStack(): string {
    return this.resumeStackJson;
  }

  reportBooted(): boolean {
    if (this.blockedRemoteBoot) return false;
    if (!this.state.awaitingBoot && this.state.unconfirmedBoots === 0) {
      this.resumeStackJson = ''; return true;
    }
    LLog.i(TAG, `bundle boot confirmed: ${shortSha(this.state.current)}`);
    const oldBoots = this.state.unconfirmedBoots, oldAwaiting = this.state.awaitingBoot;
    this.state.awaitingBoot = false;
    this.state.unconfirmedBoots = 0;
    if (!this.saveState()) { this.state.awaitingBoot = oldAwaiting; this.state.unconfirmedBoots = oldBoots; return false; }
    this.resumeStackJson = ''; return true;
  }

  /** 新包起不来：拉黑并回到上一版或内置包。返回 true 表示确实换了包，需要重建页面。 */
  rollbackUnbootedBundle(reason: string): boolean {
    if (!this.state.awaitingBoot || this.state.current.length === 0) {
      return false;
    }
    LLog.w(TAG, `rolling back bundle ${shortSha(this.state.current)}: ${reason}`);
    return this.rollbackState();
  }

  private promotePendingState(): boolean {
    if (this.quarantinedIO || this.cleanupScanFailed || this.failedCleanup.size > 0 || this.failedDirectoryCleanup.size > 0) return false;
    const oldCurrent = this.state.current, oldPrevious = this.state.previous, oldPending = this.state.pending;
    const oldAwaiting = this.state.awaitingBoot, oldBoots = this.state.unconfirmedBoots;
    const next = this.state.pending;
    this.state.pending = '';
    const verified = this.readFile(this.bundlePath(next), MAX_BUNDLE_BYTES);
    if (next === this.state.current || verified === undefined || sha256Hex(new Uint8Array(verified)) !== next) {
      if (!this.saveState()) this.state.pending = oldPending;
      return false;
    }
    if (this.state.current.length > 0) {
      this.state.previous = this.state.current;
    }
    this.state.current = next;
    this.state.awaitingBoot = true;
    this.state.unconfirmedBoots = 0;
    LLog.i(TAG, `promoted bundle ${shortSha(next)}`);
    if (!this.saveState()) { this.state.current = oldCurrent; this.state.previous = oldPrevious; this.state.pending = oldPending; this.state.awaitingBoot = oldAwaiting; this.state.unconfirmedBoots = oldBoots; return false; }
    this.cleanup();
    return true;
  }

  private rollbackState(): boolean {
    const before = JSON.stringify(this.state);
    if (this.state.current.length > 0) {
      this.addBad(this.state.current);
    }
    let fallback = '';
    const previous = this.state.previous;
    if (previous.length > 0 && this.state.bad.indexOf(previous) < 0) {
      const bytes = this.readFile(this.bundlePath(previous), MAX_BUNDLE_BYTES);
      if (bytes !== undefined && sha256Hex(new Uint8Array(bytes)) === previous) fallback = previous;
    }
    this.state.current = fallback;
    this.state.previous = '';
    if (this.state.bad.indexOf(this.state.pending) >= 0) {
      this.state.pending = '';
    }
    this.state.awaitingBoot = false;
    this.state.unconfirmedBoots = 0;
    if (!this.saveState()) { this.state = JSON.parse(before) as MizarBundleState; return false; }
    this.cleanup();
    return true;
  }

  private readCurrent(): ArrayBuffer | undefined {
    if (this.state.current.length === 0) {
      return undefined;
    }
    const data = this.readFile(this.bundlePath(this.state.current), MAX_BUNDLE_BYTES);
    if (data === undefined || data.byteLength === 0 || sha256Hex(new Uint8Array(data)) !== this.state.current) {
      LLog.w(TAG, 'current bundle unreadable, using builtin');
      this.state.current = '';
      this.state.awaitingBoot = false;
      this.state.unconfirmedBoots = 0;
      this.saveState();
      return undefined;
    }
    return data;
  }

  // ------------------------------------------------------------------------------------------
  // 检测与下载

  /** 手动和轮询保留 60 秒节流；冷启动和真实回前台绕过节流，同一时间只执行一次检查。 */
  checkForUpdate(reason: string, force: boolean = false): Promise<void> {
    if (this.inFlightCheck !== undefined) {
      return this.inFlightCheck;
    }
    if (this.firstLaunch && !this.startupConfirmed) return Promise.resolve();
    const now = Date.now();
    const hadCleanup = this.cleanupScanFailed || this.failedCleanup.size > 0 || this.failedDirectoryCleanup.size > 0;
    this.retryCleanup();
    if (hadCleanup && (this.hasPending() || this.hasNavigationPending())) this.host?.bundleReady();
    if (this.context === undefined || this.builtinRevision === 0 || this.quarantinedIO || this.cleanupScanFailed || this.failedCleanup.size > 0 || this.failedDirectoryCleanup.size > 0 || (!force &&
      this.lastCheckAt !== 0 && now - this.lastCheckAt < CHECK_INTERVAL_MS)) {
      return Promise.resolve();
    }
    const base = this.manifestBaseUrl();
    if (base.length === 0) {
      return Promise.resolve();
    }
    this.lastCheckAt = now;
    const check = this.runCheck(base, reason).catch((error: Error): void => {
      LLog.w(TAG, 'update check failed; active bundle is unchanged');
    }).finally((): void => {
      if (!this.quarantinedTransport) this.inFlightCheck = undefined;
    });
    this.inFlightCheck = check;
    return check;
  }

  private async runCheck(base: string, reason: string): Promise<void> {
    const headers: Record<string, string> = { 'Cache-Control': 'no-cache' };
    if (this.state.etag.length > 0) {
      headers['If-None-Match'] = this.state.etag;
    }
    const manifestResponse = await this.request(base + MANIFEST_FILE, true, 256 * 1024, headers);
    if (manifestResponse.responseCode === 304) {
      return;
    }
    if (manifestResponse.responseCode !== 200 || typeof manifestResponse.result !== 'string') {
      LLog.i(TAG, `manifest unavailable (${reason}): HTTP ${manifestResponse.responseCode}`);
      return;
    }
    const newEtag = this.headerValue(manifestResponse, 'etag');
    const manifest = JSON.parse(manifestResponse.result as string) as MizarManifest;
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) || manifest.schema !== 1) {
      throw new Error('unsupported manifest');
    }
    const revision = manifest.bundleRevision;
    // SHA 只能判等，不能判新旧。没有构建修订号的老清单也不允许替换内置包。
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision <= 0) return;
    if (revision <= this.builtinRevision || revision <= this.state.acceptedRevision) {
      // 旧版不会再被接受；保留 ETag，避免每次唤醒都重传未变的图片索引。
      if (newEtag !== this.state.etag) this.commitEtag(newEtag);
      return;
    }
    const bundle = manifest.bundle;
    if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) throw new Error('Invalid manifest');
    if (typeof bundle.file !== 'string' || typeof bundle.sha256 !== 'string' || typeof bundle.size !== 'number' || !Number.isSafeInteger(bundle.size) || manifest.minHostVersion !== undefined && (typeof manifest.minHostVersion !== 'string' || manifest.minHostVersion.length > 0 && !validHostVersion(manifest.minHostVersion))) throw new Error('Invalid manifest field types.');
    const file = bundle.file;
    const sha = bundle.sha256.toLowerCase();
    const size = bundle.size;
    const nameMatch = /^main\.([0-9a-f]{12})\.lynx\.bundle$/.exec(file);
    if (!isSha256(sha) || nameMatch === null || !sha.startsWith(nameMatch[1]) || size <= 0 ||
      size > MAX_BUNDLE_BYTES) {
      throw new Error('invalid manifest bundle entry');
    }
    const minHost = manifest.minHostVersion ?? '';
    const hostVersion = this.hostVersion();
    if (minHost.length > 0 && compareMizarVersions(hostVersion, minHost) < 0) {
      LLog.i(TAG, `remote bundle needs host ${minHost}, current host ${hostVersion}`);
      this.commitEtag(newEtag);
      return;
    }
    if (this.state.bad.includes(sha)) {
      this.commitEtag(newEtag);
      return;
    }
    const builtinSha = await this.resolveBuiltinSha();
    const delta = verifiedDelta(manifest.inlineDelta, size, sha);
    if (sha === this.state.current || sha === this.state.pending ||
      (this.state.current.length === 0 && sha === builtinSha)) {
      // 同内容重发不下载、不重载；若重发的是当前内容，撤销被它取代的旧 pending。
      this.commitRevision(revision, sha, newEtag, delta);
      this.cleanup();
      return;
    }

    // Another warm pending promotion can clean up while this request awaits
    // the real transport. Preserve the complete candidate until publication or
    // actual finally; directory release failures cannot fake new disk budget.
    this.retryCleanup();
    if (this.quarantinedIO || this.cleanupScanFailed || this.failedCleanup.size > 0 || this.failedDirectoryCleanup.size > 0) throw new Error('Bundle cleanup has not finished.');
    this.stagingSha = sha;
    try {
      const target = this.bundlePath(sha);
      if (!await this.matchesBundleFile(target, size, sha)) {
        const body = await this.fetchBundle(base, file, size, sha, delta);
        // A foreground promotion may have discovered a failed old artifact
        // release during the awaited download. Retry it before consuming disk.
        this.retryCleanup();
        if (this.quarantinedIO || this.cleanupScanFailed || this.failedCleanup.size > 0 || this.failedDirectoryCleanup.size > 0) throw new Error('Bundle cleanup has not finished.');
        await this.writeBundleAtomically(target, body);
      }
      if (this.state.bad.indexOf(sha) >= 0 || (this.state.current.length === 0 && sha === builtinSha)) {
        return;
      }
      this.commitRevision(revision, sha, newEtag, delta);
    } finally {
      // No timeout or logical cancel clears this owner before fetch/write
      // settlement. The published SHA is now protected by pending/current.
      this.stagingSha = '';
      this.cleanup();
    }
    LLog.i(TAG, `bundle ready: ${shortSha(sha)} (${reason})`);
    if (this.hasPending() || this.hasNavigationPending()) {
      this.host?.bundleReady();
    }
  }

  private commitRevision(revision: number, sha: string, etag: string, delta: InlineDelta | undefined): void {
    const before = JSON.stringify(this.state);
    const active = this.state.current || this.state.builtinSha;
    this.state.pending = sha === active ? '' : sha;
    this.state.acceptedRevision = revision;
    this.state.acceptedSha = sha;
    this.state.etag = etag;
    // 只保留当前、上一个及待启用包的可选偏移索引；缺失或错误均可退回整包。
    this.state.indexes = this.state.indexes.filter((index: BundleIndex): boolean =>
      this.keepDirectory(index.sha256) && (!delta || index.sha256 !== sha));
    if (delta && sha !== this.state.builtinSha) {
      this.state.indexes.push({ sha256: sha, segments: delta.segments });
    }
    if (!this.saveState()) {
      this.state = JSON.parse(before) as MizarBundleState;
      throw new Error('Bundle state could not be committed');
    }
  }

  private async fetchVerified(address: string, size: number, sha: string): Promise<ArrayBuffer> {
    if (this.quarantinedTransport || this.quarantinedIO || this.cleanupScanFailed ||
      this.failedCleanup.size > 0 || this.failedDirectoryCleanup.size > 0) throw new Error('Bundle resources unavailable.');
    const response = await this.request(address, false, size, {});
    const body = response.result;
    if (response.responseCode !== 200 || !(body instanceof ArrayBuffer) || body.byteLength !== size ||
      await sha256HexAsync(new Uint8Array(body)) !== sha) throw new Error('Bundle checksum mismatch.');
    return body;
  }

  private async fetchBundle(base: string, file: string, size: number, sha: string, delta: InlineDelta | undefined): Promise<ArrayBuffer> {
    if (delta) {
      try {
        const assembled = await this.assembleDelta(base, size, delta);
        if (assembled && await sha256HexAsync(new Uint8Array(assembled)) === sha) return assembled;
      } catch (_) {
        LLog.w(TAG, 'Incremental bundle unavailable, trying verified full template.');
      }
    }
    return this.fetchVerified(base + file, size, sha);
  }

  private async readSegment(file: fileIo.File, source: MizarInlineSegment, target: Uint8Array): Promise<void> {
    let copied = 0;
    while (copied < source.size) {
      const chunk = new ArrayBuffer(Math.min(source.size - copied, 65536));
      const count = await fileIo.read(file.fd, chunk, { offset: source.offset + copied });
      if (!Number.isSafeInteger(count) || count <= 0 || count > chunk.byteLength) throw new Error('Incomplete local segment.');
      target.set(new Uint8Array(chunk, 0, count), copied);
      copied += count;
    }
  }

  /** 只读回本次要用到的图片；下载前先计算缺段，重复段仅取一次。 */
  private async assembleDelta(base: string, size: number, delta: InlineDelta): Promise<ArrayBuffer | undefined> {
    const current = this.state.current;
    const index = this.state.indexes.find((item: BundleIndex): boolean => item.sha256 === current);
    const missing: MizarInlineSegment[] = [];
    const targets = new Map<string, MizarInlineSegment>();
    for (const part of delta.segments) targets.set(part.sha256, part);
    for (const target of targets.values()) {
      if (!this.builtinSegments.some((item: MizarInlineSegment): boolean => item.sha256 === target.sha256 && item.size === target.size) &&
        !index?.segments.some((item: MizarInlineSegment): boolean => item.sha256 === target.sha256 && item.size === target.size)) {
        missing.push(target);
      }
    }
    if (missing.length > MAX_MISSING_SEGMENTS) return undefined;
    const output = new Uint8Array(size);
    let builtin: Uint8Array | undefined = undefined;
    let file: fileIo.File | undefined = undefined;
    try {
      for (const target of targets.values()) {
        if (missing.includes(target)) continue;
        const dest = output.subarray(target.offset, target.offset + target.size);
        const local = index?.segments.find((item: MizarInlineSegment): boolean =>
          item.sha256 === target.sha256 && item.size === target.size);
        if (local) {
          if (!file) file = await fileIo.open(this.bundlePath(current), fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
          await this.readSegment(file, local, dest);
        } else {
          const source = this.builtinSegments.find((item: MizarInlineSegment): boolean =>
            item.sha256 === target.sha256 && item.size === target.size);
          if (!this.context || !source) return undefined;
          if (!builtin) builtin = await this.context.resourceManager.getRawFileContent(MIZAR_BUILTIN_BUNDLE_RAWFILE);
          if (source.offset + source.size > builtin.byteLength) return undefined;
          dest.set(builtin.subarray(source.offset, source.offset + source.size));
        }
        if (await sha256HexAsync(dest) !== target.sha256) return undefined;
      }
    } finally {
      if (file) {
        try { await fileIo.close(file); }
        catch (_) { this.quarantinedIO = file; throw new Error('Local segment file could not be released.'); }
      }
      builtin = undefined;
    }
    const lite = new Uint8Array(await this.fetchVerified(base + delta.file, delta.size, delta.sha256));
    for (const target of missing) {
      const image = await this.fetchVerified(base + 'static/inline/' + target.sha256 + '.bundle', target.size, target.sha256);
      output.set(new Uint8Array(image), target.offset);
    }
    let destAt = 0;
    let sourceAt = 0;
    for (const part of delta.segments) {
      const target = targets.get(part.sha256);
      if (!target || part.size !== target.size) return undefined;
      const count = part.offset - destAt;
      output.set(lite.subarray(sourceAt, sourceAt + count), destAt);
      if (target.offset !== part.offset) output.copyWithin(part.offset, target.offset, target.offset + target.size);
      sourceAt += count;
      destAt = part.offset + part.size;
    }
    output.set(lite.subarray(sourceAt), destAt);
    return output.buffer as ArrayBuffer;
  }

  // 部分 RCP 版本已自动解码；仅当收到的仍是 gzip 流时才走有界系统解压。
  private async decodeBody(bytes: Uint8Array, encoding: string, limit: number): Promise<Uint8Array> {
    if (encoding !== 'gzip' || bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
    const codec = await zlib.createZip();
    const stream = await codec.getZStream();
    if (await codec.inflateInit2(stream, 15 + 16) !== zlib.ReturnStatus.OK) throw new Error('Invalid gzip stream.');
    try {
      const output = new ArrayBuffer(limit);
      stream.nextIn = bytes.buffer as ArrayBuffer;
      stream.availableIn = bytes.byteLength;
      stream.nextOut = output;
      stream.availableOut = limit;
      if (await codec.inflate(stream, zlib.CompressFlushMode.FINISH) !== zlib.ReturnStatus.STREAM_END ||
        stream.totalIn !== bytes.byteLength || typeof stream.totalOut !== 'number' ||
        !Number.isSafeInteger(stream.totalOut) || stream.totalOut <= 0 || stream.totalOut > limit) {
        throw new Error('Invalid or oversized gzip response.');
      }
      return new Uint8Array(output, 0, stream.totalOut);
    } finally {
      await codec.inflateEnd(stream);
    }
  }

  private async request(address: string, text: boolean, maxBytes: number, headers: Record<string, string>): Promise<BundleResponse> {
    // NetworkKit maxRedirects is API23+. RCP's real autoRedirect:false is
    // supported since API11, including this host's API20 minimum. No new
    // credentials, remote redirects, URL overrides or unbounded buffered body.
    const session = rcp.createSession();
    const chunks: ArrayBuffer[] = []; let received = 0, overBudget = false;
    try {
      headers['accept-encoding'] = 'gzip';
      const request = new rcp.Request(address, 'GET', headers);
      request.configuration = {
      transfer: { autoRedirect: false, timeout: { connectMs: 10000, transferMs: 60000 } },
      processing: { validateResponse: (_response: rcp.Response): boolean => true },
      tracing: { httpEventsHandler: { onDataReceive: (chunk: ArrayBuffer): number => {
        if (overBudget) return 0;
        if (chunk.byteLength > maxBytes - received || chunks.length >= 4096) {
          overBudget = true; try { session.cancel(request); } catch (_) {} return 0;
        }
        received += chunk.byteLength; if (chunk.byteLength > 0) chunks.push(chunk.slice(0)); return chunk.byteLength;
      } } }
      };
      const response = await session.fetch(request);
      if (overBudget) throw new Error('Bundle response exceeds the bounded acceptance limit.');
      if (response.statusCode >= 300 && response.statusCode !== 304 && response.statusCode < 400) throw new Error('Bundle update redirects are not permitted.');
      const body = new Uint8Array(received); let offset = 0;
      for (const chunk of chunks) { body.set(new Uint8Array(chunk), offset); offset += chunk.byteLength; }
      chunks.length = 0;
      const normalized: Record<string, string> = {};
      for (const name of Object.keys(response.headers)) { const value = response.headers[name]; if (value !== undefined) normalized[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value; }
      const encoding = (normalized['content-encoding'] ?? '').trim().toLowerCase();
      const decoded = await this.decodeBody(body, encoding, maxBytes);
      if (!text && decoded.byteLength !== maxBytes) throw new Error('Invalid template length.');
      return { responseCode: response.statusCode, result: text ? util.TextDecoder.create('utf-8').decodeToString(decoded) : decoded.buffer as ArrayBuffer, header: normalized };
    } finally {
      // A budget cancellation is logical; keep inFlightCheck through the real
      // fetch settlement and close. Unknown native close is quarantined.
      chunks.length = 0;
      try { session.close(); } catch (_) { this.quarantinedTransport = session; throw new Error('Bundle transport resources could not be released.'); }
    }
  }

  private headerValue(response: BundleResponse, name: string): string {
    const header = response.header as Record<string, string>;
    if (header === undefined || header === null) {
      return '';
    }
    const keys = Object.keys(header);
    for (let index = 0; index < keys.length; index += 1) {
      if (keys[index].toLowerCase() === name) {
        const value = String(header[keys[index]]); return value.length <= 4096 && !/[\r\n\0]/.test(value) ? value : '';
      }
    }
    return '';
  }

  /** Only the trusted staged App HTTPS directory, never Want/query overrides. */
  private manifestBaseUrl(): string {
    let base = this.baseURL;
    base = base.trim();
    if (!base.startsWith('https://')) {
      return '';
    }
    return base.endsWith('/') ? base : `${base}/`;
  }

  // ------------------------------------------------------------------------------------------
  // 状态文件

  private loadState(): void {
    const path = `${this.root}/state.json`;
    if (!this.exists(path)) {
      return;
    }
    try {
      const bytes = this.readFile(path, MAX_STATE_BYTES); if (!bytes) throw new Error('Invalid state size');
      const parsed = JSON.parse(util.TextDecoder.create('utf-8').decodeToString(new Uint8Array(bytes))) as MizarBundleStateShape;
      if (!parsed || parsed.schema !== 2 || typeof parsed.acceptedRevision !== 'number' ||
        !Number.isSafeInteger(parsed.acceptedRevision) || parsed.acceptedRevision < this.builtinRevision) {
        throw new Error('Missing or invalid bundle revision');
      }
      this.state.acceptedRevision = parsed.acceptedRevision;
      this.state.acceptedSha = validSha(parsed.acceptedSha);
      this.state.hostStamp = typeof parsed.hostStamp === 'string' ? parsed.hostStamp : '';
      this.state.current = validSha(parsed.current);
      this.state.previous = validSha(parsed.previous);
      this.state.pending = validSha(parsed.pending);
      if ((parsed.acceptedRevision === this.builtinRevision &&
        (this.state.current || this.state.previous || this.state.pending)) ||
        (parsed.acceptedRevision > this.builtinRevision && !this.state.acceptedSha) ||
        (this.state.pending && this.state.pending !== this.state.acceptedSha)) throw new Error('Invalid bundle order');
      if (Array.isArray(parsed.indexes)) {
        for (const index of parsed.indexes.slice(0, 3)) {
          if (!index || !isSha256(index.sha256) || !this.keepDirectory(index.sha256)) continue;
          const segments = verifiedSegments(index.segments, MAX_BUNDLE_BYTES);
          if (segments.length > 0) this.state.indexes.push({ sha256: index.sha256, segments: segments });
        }
      }
      this.state.etag = typeof parsed.etag === 'string' && parsed.etag.length <= 4096 && !/[\r\n\0]/.test(parsed.etag) ? parsed.etag : '';
      this.state.builtinSha = validSha(parsed.builtinSha);
      this.state.awaitingBoot = parsed.awaitingBoot === true;
      this.state.unconfirmedBoots = Number.isSafeInteger(parsed.unconfirmedBoots) && (parsed.unconfirmedBoots as number) >= 0 ? Math.min(parsed.unconfirmedBoots as number, 2) : 0;
      const bad = parsed.bad;
      this.state.bad = Array.isArray(bad) ? bad.filter((sha: string): boolean => isSha256(sha)).slice(-MAX_BAD_ENTRIES) : [];
    } catch (error) {
      LLog.w(TAG, 'bundle state unreadable; starting from builtin');
      this.state = new MizarBundleState();
    }
  }

  /** 安装包升级（或重装）后内置包变了：丢掉为旧安装包下载的包，回到新的内置包。 */
  private syncHostStamp(builtinSha: string): void {
    let stamp = '';
    try {
      const info = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT);
      stamp = `${info.versionCode}:${info.updateTime}`;
    } catch (error) {
      stamp = 'unknown';
    }
    const baseURL = this.baseURL;
    // Empty staged configuration is valid (remote updates are disabled). Avoid
    // the observed empty-string encoder edge without treating a failed nonempty
    // conversion as empty or bypassing the trust-configuration digest.
    const trustBytes = baseURL.length === 0 ? new Uint8Array(0) : new util.TextEncoder().encodeInto(baseURL);
    if (!(trustBytes instanceof Uint8Array) || baseURL.length > 0 && trustBytes.byteLength === 0) throw new Error('Bundle trust encoding unavailable.');
    stamp += `:${sha256Hex(trustBytes)}:${this.builtinRevision}:${builtinSha}`;
    if (stamp === this.state.hostStamp) {
      if (builtinSha) this.state.builtinSha = builtinSha;
      return;
    }
    LLog.i(TAG, 'host or bundle trust configuration changed; resetting downloaded bundles');
    this.state = new MizarBundleState();
    this.state.hostStamp = stamp;
    this.state.acceptedRevision = this.builtinRevision;
    this.state.builtinSha = builtinSha;
    this.firstLaunch = true;
    if (this.saveState()) this.cleanup();
  }
  private commitEtag(etag: string): void { const old = this.state.etag; this.state.etag = etag; if (!this.saveState()) this.state.etag = old; }

  private saveState(): boolean {
    if (this.quarantinedIO) return false;
    try {
      this.writeFileAtomically(`${this.root}/state.json`, JSON.stringify(this.state));
      return true;
    } catch (error) {
      LLog.w(TAG, 'bundle state not saved; previous durable state preserved');
      return false;
    }
  }

  private addBad(sha: string): void {
    if (this.state.bad.indexOf(sha) < 0) {
      this.state.bad.push(sha);
    }
    while (this.state.bad.length > MAX_BAD_ENTRIES) {
      this.state.bad.shift();
    }
  }

  private keepDirectory(sha: string): boolean {
    return sha === this.state.current || sha === this.state.previous || sha === this.state.pending || sha === this.stagingSha;
  }
  /** Only validated current / previous / pending / actually staging owners. */
  private cleanup(): void {
    // An unknown live descriptor must not be unlinked underneath its owner.
    if (this.quarantinedIO) return;
    if (!this.exists(this.root)) {
      return;
    }
    let names: string[] = [];
    try {
      names = fileIo.listFileSync(this.root);
    } catch (_) {
      this.cleanupScanFailed = true;
      return;
    }
    this.cleanupScanFailed = false;
    for (const name of names) {
      if (!isSha256(name) || this.keepDirectory(name)) {
        continue;
      }
      try {
        fileIo.rmdirSync(`${this.root}/${name}`);
        this.failedDirectoryCleanup.delete(name);
      } catch (error) {
        this.failedDirectoryCleanup.add(name);
        LLog.w(TAG, 'old bundle cleanup failed; artifact retained');
      }
    }
  }

  private async resolveBuiltinSha(): Promise<string> {
    if (this.state.builtinSha.length > 0 || this.context === undefined) {
      return this.state.builtinSha;
    }
    try {
      const data = await this.context.resourceManager.getRawFileContent(MIZAR_BUILTIN_BUNDLE_RAWFILE);
      this.state.builtinSha = await sha256HexAsync(data);
      this.saveState();
    } catch (error) {
      LLog.w(TAG, 'builtin bundle hash unavailable');
    }
    return this.state.builtinSha;
  }

  private hostVersion(): string {
    try {
      return bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT).versionName;
    } catch (_) {
      return '0';
    }
  }

  private bundlePath(sha: string): string {
    return `${this.root}/${sha}/${BUNDLE_FILE}`;
  }

  private exists(path: string): boolean {
    try {
      return fileIo.accessSync(path);
    } catch (_) {
      return false;
    }
  }

  private readFile(path: string, maxBytes: number): ArrayBuffer | undefined {
    if (!this.exists(path)) {
      return undefined;
    }
    let file: fileIo.File | undefined = undefined;
    try {
      const size = fileIo.statSync(path).size;
      if (!Number.isSafeInteger(size) || size <= 0 || size > maxBytes) {
        return undefined;
      }
      file = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
      const target = new Uint8Array(size);
      let offset = 0;
      while (offset < size) {
        // ReadOptions.offset 是文件位置；每次读进一块新缓冲再拷到目标位置。
        const chunk = new ArrayBuffer(Math.min(size - offset, 65536));
        const read = fileIo.readSync(file.fd, chunk, { offset: offset });
        if (!Number.isSafeInteger(read) || read <= 0 || read > chunk.byteLength) {
          break;
        }
        target.set(new Uint8Array(chunk, 0, read), offset);
        offset += read;
      }
      return offset === size ? target.buffer : undefined;
    } catch (error) {
      LLog.w(TAG, 'bundle file could not be read');
      return undefined;
    } finally {
      if (file !== undefined) {
        try { fileIo.closeSync(file); } catch (_) { this.quarantinedIO = file; return undefined; }
      }
    }
  }

  /** 已有候选只流式校验，不再同时保留完整旧包与下载中的新包。 */
  private async matchesBundleFile(path: string, size: number, sha: string): Promise<boolean> {
    let file: fileIo.File | undefined = undefined;
    try {
      const info = await fileIo.stat(path);
      if (!info.isFile() || info.size !== size) return false;
      file = await fileIo.open(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
      const digest = cryptoFramework.createMd('SHA256');
      let offset = 0;
      while (offset < size) {
        const chunk = new ArrayBuffer(Math.min(65536, size - offset));
        const count = await fileIo.read(file.fd, chunk, { offset: offset });
        if (!Number.isSafeInteger(count) || count <= 0 || count > chunk.byteLength) return false;
        await digest.update({ data: new Uint8Array(chunk, 0, count) });
        offset += count;
      }
      const result = await digest.digest();
      return Array.from(result.data).map((value: number): string => value.toString(16).padStart(2, '0')).join('') === sha;
    } catch (_) {
      return false;
    } finally {
      if (file !== undefined) {
        try { await fileIo.close(file); }
        catch (_) { this.quarantinedIO = file; throw new Error('Bundle file descriptor could not be released.'); }
      }
    }
  }

  /** 下载包异步分块落盘；小状态文件仍使用原同步提交，保留启动与回退的原子语义。 */
  private async writeBundleAtomically(path: string, bytes: ArrayBuffer): Promise<void> {
    if (this.quarantinedIO) throw new Error('Bundle file resources are quarantined.');
    const directory = path.substring(0, path.lastIndexOf('/'));
    if (!this.exists(directory)) await fileIo.mkdir(directory, true);
    const temp = `${path}.tmp`;
    const file = await fileIo.open(temp, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC | fileIo.OpenMode.NOFOLLOW);
    let closed = false;
    try {
      try {
        let offset = 0;
        while (offset < bytes.byteLength) {
          const chunk = bytes.slice(offset, Math.min(bytes.byteLength, offset + 65536));
          const written = await fileIo.write(file.fd, chunk, { offset: offset });
          if (!Number.isSafeInteger(written) || written <= 0 || written > chunk.byteLength) throw new Error('write returned 0');
          offset += written;
        }
        await fileIo.fsync(file.fd);
      } finally {
        try { await fileIo.close(file); closed = true; }
        catch (_) { this.quarantinedIO = file; throw new Error('Bundle file descriptor could not be released.'); }
      }
      await fileIo.rename(temp, path);
      this.failedCleanup.delete(temp);
    } catch (_) {
      if (closed) { this.failedCleanup.add(temp); this.retryCleanup(); }
      throw new Error('Bundle data could not be committed.');
    }
  }

  private writeFileAtomically(path: string, data: ArrayBuffer | string): void {
    if (this.quarantinedIO) throw new Error('Bundle file resources are quarantined.');
    const directory = path.substring(0, path.lastIndexOf('/'));
    if (!this.exists(directory)) {
      fileIo.mkdirSync(directory, true);
    }
    const temp = `${path}.tmp`;
    const file = fileIo.openSync(temp, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC | fileIo.OpenMode.NOFOLLOW);
    let closed = false;
    try {
      try {
        const bytes: ArrayBuffer = typeof data === 'string' ? new util.TextEncoder().encodeInto(data).buffer as ArrayBuffer : data;
        let offset = 0;
        while (offset < bytes.byteLength) {
          // WriteOptions.offset 是文件位置，缓冲区总是从头写，所以每次切出剩下的部分。
          const written = fileIo.writeSync(file.fd, bytes.slice(offset, Math.min(bytes.byteLength, offset + 65536)), { offset: offset });
          if (!Number.isSafeInteger(written) || written <= 0 || written > Math.min(bytes.byteLength - offset, 65536)) {
            throw new Error('write returned 0');
          }
          offset += written;
        }
        fileIo.fsyncSync(file.fd);
      } finally {
        try { fileIo.closeSync(file); closed = true; } catch (_) { this.quarantinedIO = file; throw new Error('Bundle file descriptor could not be released.'); }
      }
      fileIo.renameSync(temp, path);
      this.failedCleanup.delete(temp);
    } catch (error) {
      if (closed) { this.failedCleanup.add(temp); this.retryCleanup(); }
      // Do not forward an arbitrary OS exception (or its private path) across
      // the update boundary. ArkTS also requires a concrete Error here.
      throw new Error('Bundle state could not be committed.');
    }
  }
  private retryCleanup(): void {
    if (this.quarantinedIO) return;
    for (const path of Array.from(this.failedCleanup)) { try { if (this.exists(path)) fileIo.unlinkSync(path); this.failedCleanup.delete(path); } catch (_) {} }
    for (const sha of Array.from(this.failedDirectoryCleanup)) {
      // If it became a legitimate live/staging owner, it is no longer a failed
      // orphan release. Never remove another operation's physical artifact.
      if (this.keepDirectory(sha)) { this.failedDirectoryCleanup.delete(sha); continue; }
      try { const directory = `${this.root}/${sha}`; if (this.exists(directory)) fileIo.rmdirSync(directory); this.failedDirectoryCleanup.delete(sha); } catch (_) {}
    }
    if (this.cleanupScanFailed) this.cleanup();
  }
}
