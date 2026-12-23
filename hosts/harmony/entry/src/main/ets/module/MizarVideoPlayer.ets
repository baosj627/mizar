import { media } from '@kit.MediaKit';
import { fileIo } from '@kit.CoreFileKit';
import { Router } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { url } from '@kit.ArkTS';
import { IContext } from '@lynx/lynx';
import { DocumentFileLease } from './MizarDocumentAccess';
import { MizarVideoSurfaceRegistry, VideoSurfacePort } from './MizarVideoSurface';
import { VideoFiles } from './MizarMediaContracts';
import { MizarVideoFullscreen, FullscreenVideoPort, FullscreenVideoState } from '../component/MizarVideoFullscreen';

interface VideoArgs {
  requestId?: string; fileId?: string; src?: string; autoplay?: boolean;
  muted?: boolean; loop?: boolean; objectFit?: string; viewId?: string;
  command?: string; value?: number | boolean | string;
}
interface VideoState {
  id: string; state: string; currentTime: number; duration: number;
  width: number; height: number; playbackRate: number; muted: boolean; loop: boolean;
}
interface VideoEvent { event: string; state: VideoState }
interface VideoErrorEvent { event: string; requestId: string; code: string }
interface VideoFullscreenEvent { event: string; fullscreen: boolean; state: VideoState }

export class MizarVideoError extends Error {
  code: string;
  constructor(code: string) { super('System video player did not complete.'); this.code = code; }
}

/** Network sources do not grant arbitrary file or credential access. */
function remoteSource(value: string): string {
  if (!value || value.length > 4096 || /[\s\\\x00-\x1f\x7f]/.test(value) || /%(?![0-9a-fA-F]{2})/.test(value)) throw new MizarVideoError('INVALID_ARGUMENT');
  try {
    const parsed = url.URL.parseURL(value);
    if (!['https:', 'http:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) throw new Error();
    return value;
  } catch (_) { throw new MizarVideoError('INVALID_ARGUMENT'); }
}
function scaleType(value: string): media.VideoScaleType {
  if (value === 'cover') return media.VideoScaleType.VIDEO_SCALE_TYPE_FIT_CROP;
  if (value === 'fill') return media.VideoScaleType.VIDEO_SCALE_TYPE_FIT;
  return media.VideoScaleType.VIDEO_SCALE_TYPE_SCALED_ASPECT;
}

export class MizarVideoSession {
  static current: MizarVideoSession | undefined = undefined;
  id: string; route: Router; lease: DocumentFileLease | undefined;
  src: string = ''; muted: boolean = false; loop: boolean = false; objectFit: string = 'contain';
  player: media.AVPlayer | undefined = undefined; file: fileIo.File | undefined = undefined;
  rate: number = 1; ready: boolean = false; closed: boolean = false;
  uiClosed: boolean = false; released: boolean = false;
  closing: Promise<void> | undefined = undefined; dismiss: (() => boolean) | undefined = undefined;
  embedded: VideoSurfacePort | undefined = undefined; creating: Promise<media.AVPlayer> | undefined = undefined;
  timer: number = -1; private lastTimeEvent: number = 0;
  fullscreen: MizarVideoFullscreen | undefined = undefined;
  resolve: (value: Object | null) => void; reject: (error: MizarVideoError) => void;
  private owner: MizarVideoPlayer;
  constructor(owner: MizarVideoPlayer, id: string, route: Router, lease: DocumentFileLease | undefined,
    resolve: (value: Object | null) => void, reject: (error: MizarVideoError) => void) {
    this.owner = owner; this.id = id; this.route = route; this.lease = lease; this.resolve = resolve; this.reject = reject;
  }
  state(): VideoState {
    const p = this.player;
    if (!p || !this.ready || this.closed) throw new MizarVideoError('CANCELLED');
    return { id: this.id, state: p.state === 'completed' ? 'ended' : p.state === 'playing' ? 'playing' : 'paused',
      currentTime: Math.max(0, p.currentTime) / 1000, duration: p.duration / 1000,
      width: p.width, height: p.height, playbackRate: this.rate, muted: this.muted, loop: this.loop };
  }
  emit(event: string): void {
    if (!this.ready || this.closed) return;
    const detail: VideoEvent = { event, state: this.state() };
    this.embedded?.emit(detail);
  }
  async enterFullscreen(): Promise<void> {
    if (!this.embedded || !this.ready || this.closed) throw new MizarVideoError('UNSUPPORTED');
    if (!this.fullscreen) {
      const session = this;
      const port: FullscreenVideoPort = {
        active: (): boolean => session.ready && !session.closed,
        state: (): FullscreenVideoState => {
          const value = session.state();
          const state: FullscreenVideoState = { playing: value.state === 'playing', currentTime: value.currentTime, duration: value.duration,
            rate: value.playbackRate, muted: value.muted, width: value.width, height: value.height };
          return state;
        },
        bind: (id: string): void => {
          if (!id || session.closed || !session.player) throw new MizarVideoError('CANCELLED');
          session.player.surfaceId = id;
        },
        restore: async (): Promise<void> => {
          const id = await session.embedded?.ready();
          if (!id || session.closed || !session.player) throw new MizarVideoError('CANCELLED');
          session.player.surfaceId = id;
        },
        command: async (name: string, value?: number | boolean): Promise<void> => {
          const args: VideoArgs = { requestId: session.id, command: name };
          if (value !== undefined) args.value = value;
          await session.owner.invoke('controlVideoPlayer', JSON.stringify(args));
        },
        changed: (fullscreen: boolean): void => {
          if (!session.closed && session.ready) {
            const event: VideoFullscreenEvent = { event: 'fullscreenchange', fullscreen, state: session.state() };
            session.embedded?.emit(event);
          }
        },
        failed: (): void => session.fail('MEDIA_ERROR')
      };
      this.fullscreen = new MizarVideoFullscreen(this.id, port);
    }
    try { await this.fullscreen.enter(); }
    catch (error) {
      const code = (error as Error).message;
      throw new MizarVideoError(this.closed || code === 'CANCELLED' ? 'CANCELLED' : code === 'UNSUPPORTED' ? 'UNSUPPORTED' : code === 'TIMEOUT' ? 'TIMEOUT' : 'MEDIA_ERROR');
    }
  }
  async exitFullscreen(): Promise<void> {
    try { await this.fullscreen?.exit(); }
    catch (_) { this.fail('MEDIA_ERROR'); throw new MizarVideoError('MEDIA_ERROR'); }
  }
  static consumeFullscreenBack(): boolean {
    const session = MizarVideoSession.current;
    if (!session?.fullscreen?.isOpen()) return false;
    session.exitFullscreen().catch((): void => {}); return true;
  }
  fail(code: string): void {
    if (this.closed) return;
    const detail: VideoErrorEvent = { event: 'error', requestId: this.id, code };
    this.embedded?.emit(detail);
    this.reject(new MizarVideoError(code));
    this.close().catch((): void => {});
  }
  async surface(id: string): Promise<void> {
    try {
      if (this.closed) return;
      this.creating = media.createAVPlayer();
      const p = this.player = await this.creating;
      this.creating = undefined;
      if (this.closed) return; // release() also awaits the same creation promise.
      p.on('error', (_error: BusinessError): void => this.fail('MEDIA_ERROR'));
      p.on('timeUpdate', (_position: number): void => {
        if (!this.ready || this.closed || Date.now() - this.lastTimeEvent < 250) return;
        this.lastTimeEvent = Date.now(); this.emit('timeupdate');
      });
      p.on('stateChange', (state: string, _reason: media.StateChangeReason): void => {
        if (this.closed) return;
        if (state === 'initialized') {
          p.surfaceId = id;
          p.prepare().catch((_error: Error): void => this.fail('MEDIA_ERROR'));
        } else if (state === 'prepared') {
          if (p.duration <= 0 || p.width <= 0 || p.height <= 0) { this.fail('MEDIA_ERROR'); return; }
          try {
            p.setVolume(this.muted ? 0 : 1); p.loop = this.loop; p.videoScaleType = scaleType(this.objectFit);
            this.embedded?.configure(p.width, p.height, this.objectFit);
            this.ready = true; clearTimeout(this.timer); this.timer = -1;
            this.resolve(this.state()); this.emit('ready');
          } catch (_) { this.fail('MEDIA_ERROR'); }
        } else if (state === 'playing') this.emit('play');
        else if (state === 'paused') this.emit('pause');
        else if (state === 'completed') this.emit('ended');
      });
      if (this.src) p.url = this.src;
      else {
        const file = this.file;
        if (!file) throw new MizarVideoError('INVALID_ARGUMENT');
        p.fdSrc = { fd: file.fd, offset: 0, length: fileIo.statSync(file.fd).size };
      }
    } catch (_) { this.fail('MEDIA_ERROR'); }
  }
  close(): Promise<void> {
    if (this.closing) return this.closing;
    this.closed = true;
    this.fullscreen?.cancel();
    if (this.timer !== -1) clearTimeout(this.timer);
    this.timer = -1; this.reject(new MizarVideoError('CANCELLED'));
    this.dismiss?.(); this.embedded?.cancelWait();
    const work = this.owner.release(this); this.closing = work;
    work.catch((): void => { if (this.closing === work) this.closing = undefined; });
    return work;
  }
  finishUI(): void { this.uiClosed = true; this.close().then((): void => this.owner.retire(this)).catch((): void => {}); }
}

/** AVPlayer with an owned XComponent. A local lease is held through decoder release and fd close. */
export class MizarVideoPlayer {
  static operations: string[] = ['createVideoPlayer', 'controlVideoPlayer', 'closeVideoPlayer'];
  private files: VideoFiles; private route: () => Router | undefined; private active: () => boolean;
  private scope: IContext | undefined; private session: MizarVideoSession | undefined = undefined; private disposed: boolean = false;
  constructor(files: VideoFiles, route: () => Router | undefined, active: () => boolean, scope?: IContext) {
    this.files = files; this.route = route; this.active = active; this.scope = scope;
  }
  static handles(action: string): boolean { return MizarVideoPlayer.operations.includes(action); }
  retire(session: MizarVideoSession): void {
    if (!session.uiClosed || !session.released) return;
    if (this.session === session) this.session = undefined;
    if (MizarVideoSession.current === session) MizarVideoSession.current = undefined;
  }
  async release(session: MizarVideoSession): Promise<void> {
    if (session.creating) { try { session.player = await session.creating; } catch (_) {} session.creating = undefined; }
    if (session.player) { await session.player.release(); session.player = undefined; }
    if (session.fullscreen) { await session.fullscreen.close(); session.fullscreen = undefined; }
    if (session.embedded) { session.embedded.invalidated = undefined; session.embedded = undefined; }
    if (session.file) { fileIo.closeSync(session.file); session.file = undefined; }
    if (!session.released && session.lease && !this.files.releaseDocumentFileLease(session.lease.token)) throw new MizarVideoError('MEDIA_ERROR');
    session.released = true; this.retire(session);
  }
  async invoke(action: string, json: string): Promise<Object | null> {
    let args: VideoArgs;
    try { if (json.length > 8192) throw new Error(); args = JSON.parse(json) as VideoArgs; }
    catch (_) { throw new MizarVideoError('INVALID_ARGUMENT'); }
    const allowed = action === 'createVideoPlayer'
      ? ['requestId', 'fileId', 'src', 'autoplay', 'viewId', 'muted', 'loop', 'objectFit']
      : action === 'controlVideoPlayer' ? ['requestId', 'command', 'value'] : ['requestId'];
    if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some((key: string): boolean => !allowed.includes(key))
      || typeof args.requestId !== 'string' || !/^[A-Za-z0-9_.:-]{1,256}$/.test(args.requestId)) throw new MizarVideoError('INVALID_ARGUMENT');
    if (action === 'closeVideoPlayer') { if (this.session?.id === args.requestId) await this.session.close(); return null; }
    if (this.disposed || !this.active()) throw new MizarVideoError('CANCELLED');
    if (action === 'createVideoPlayer') return this.create(args);
    const session = this.session, p = session?.player;
    if (!session || session.id !== args.requestId || !p || !session.ready || session.closed) throw new MizarVideoError('CANCELLED');
    if (args.command === 'play') await p.play();
    else if (args.command === 'pause') await p.pause();
    else if (args.command === 'seek') {
      const position = args.value;
      if (typeof position !== 'number' || !Number.isFinite(position) || position < 0 || position > p.duration / 1000) throw new MizarVideoError('INVALID_ARGUMENT');
      await new Promise<void>((resolve: () => void, reject: (error: MizarVideoError) => void): void => {
        const done = (_position: number): void => { clearTimeout(timer); p.off('seekDone', done); resolve(); };
        const timer = setTimeout((): void => { p.off('seekDone', done); reject(new MizarVideoError('TIMEOUT')); }, 5000);
        p.on('seekDone', done); p.seek(Math.round(position * 1000), media.SeekMode.SEEK_CLOSEST);
      });
    } else if (args.command === 'rate') {
      const rate = args.value;
      if (typeof rate !== 'number' || ![.5, .75, 1, 1.25, 1.5, 2].includes(rate)) throw new MizarVideoError('INVALID_ARGUMENT');
      const speed = rate === .5 ? media.PlaybackSpeed.SPEED_FORWARD_0_50_X : rate === .75 ? media.PlaybackSpeed.SPEED_FORWARD_0_75_X
        : rate === 1 ? media.PlaybackSpeed.SPEED_FORWARD_1_00_X : rate === 1.25 ? media.PlaybackSpeed.SPEED_FORWARD_1_25_X
        : rate === 1.5 ? media.PlaybackSpeed.SPEED_FORWARD_1_50_X : media.PlaybackSpeed.SPEED_FORWARD_2_00_X;
      await new Promise<void>((resolve: () => void, reject: (error: MizarVideoError) => void): void => {
        const done = (_speed: number): void => { clearTimeout(timer); p.off('speedDone', done); session.rate = rate; resolve(); };
        const timer = setTimeout((): void => { p.off('speedDone', done); reject(new MizarVideoError('TIMEOUT')); }, 5000);
        p.on('speedDone', done); p.setSpeed(speed);
      });
    } else if (args.command === 'muted') {
      if (typeof args.value !== 'boolean') throw new MizarVideoError('INVALID_ARGUMENT');
      p.setVolume(args.value ? 0 : 1); session.muted = args.value;
    } else if (args.command === 'loop') {
      if (typeof args.value !== 'boolean') throw new MizarVideoError('INVALID_ARGUMENT');
      p.loop = args.value; session.loop = args.value;
    } else if (args.command === 'objectFit') {
      if (typeof args.value !== 'string' || !['contain', 'cover', 'fill'].includes(args.value)) throw new MizarVideoError('INVALID_ARGUMENT');
      p.videoScaleType = scaleType(args.value); session.objectFit = args.value;
      session.embedded?.configure(p.width, p.height, args.value);
    } else if (args.command === 'fullscreen') {
      await session.enterFullscreen();
    } else if (args.command === 'exitFullscreen') {
      await session.exitFullscreen();
    } else if (args.command !== 'state') throw new MizarVideoError('INVALID_ARGUMENT');
    return session.state();
  }
  private create(args: VideoArgs): Promise<Object | null> {
    const hasFile = args.fileId !== undefined, hasSrc = args.src !== undefined;
    if (hasFile === hasSrc || hasFile && (typeof args.fileId !== 'string' || !args.fileId)
      || hasSrc && typeof args.src !== 'string' || typeof args.autoplay !== 'boolean'
      || args.muted !== undefined && typeof args.muted !== 'boolean' || args.loop !== undefined && typeof args.loop !== 'boolean'
      || args.objectFit !== undefined && !['contain', 'cover', 'fill'].includes(args.objectFit)
      || args.viewId !== undefined && (typeof args.viewId !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(args.viewId))) throw new MizarVideoError('INVALID_ARGUMENT');
    const src = hasSrc ? remoteSource(args.src!) : '';
    if (MizarVideoSession.current) throw new MizarVideoError('RESOURCE_EXHAUSTED');
    const route = this.route(); if (!route) throw new MizarVideoError('UNSUPPORTED');
    const embedded = args.viewId && this.scope ? MizarVideoSurfaceRegistry.resolve(this.scope, args.viewId) : undefined;
    if (args.viewId && !embedded) throw new MizarVideoError('CANCELLED');
    const lease = hasFile ? this.files.acquireDocumentFileLease(args.fileId!) : undefined;
    if (hasFile && !lease) throw new MizarVideoError('INVALID_ARGUMENT');
    return new Promise<Object | null>((resolve: (value: Object | null) => void, reject: (error: MizarVideoError) => void): void => {
      const session = new MizarVideoSession(this, args.requestId!, route, lease, (value: Object | null): void => {
        if (args.autoplay) session.player!.play().then((): void => resolve(session.state())).catch((_error: Error): void => session.fail('MEDIA_ERROR'));
        else resolve(value);
      }, reject);
      session.src = src; session.muted = args.muted ?? false; session.loop = args.loop ?? false; session.objectFit = args.objectFit ?? 'contain';
      this.session = session; MizarVideoSession.current = session;
      try {
        if (lease) {
          const before = fileIo.lstatSync(lease.path);
          if (!before.isFile() || before.isSymbolicLink() || before.size <= 0 || before.size > 52428800) throw new Error();
          session.file = fileIo.openSync(lease.path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
          const actual = fileIo.statSync(session.file.fd);
          if (actual.ino !== before.ino || actual.size !== before.size) throw new Error();
        }
        session.timer = setTimeout((): void => session.fail('TIMEOUT'), 30000);
        if (embedded) {
          session.uiClosed = true; session.embedded = embedded;
          embedded.invalidated = (): void => { session.close().catch((): void => {}); };
          embedded.ready().then((id: string): void => {
            if (!id || session.closed) { session.close().catch((): void => {}); return; }
            void session.surface(id);
          });
        } else route.pushUrl({ url: 'pages/VideoPreview', params: { mizarVideoSession: session.id } })
          .catch((_error: Error): void => { reject(new MizarVideoError('MEDIA_ERROR')); session.finishUI(); });
      } catch (_) { reject(new MizarVideoError('MEDIA_ERROR')); session.finishUI(); }
    });
  }
  background(): void { this.session?.close().catch((): void => {}); }
  dispose(): void { this.disposed = true; this.background(); }
}
