import { media } from '@kit.MediaKit';
import { audio } from '@kit.AudioKit';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { MizarAudioRouting, AudioRoutingNativeEvent, AudioRoutingOwner } from './MizarAudioRouting';
import { MizarAudioFiles } from './MizarMediaContracts';
export class MizarAudioError extends Error { code: string; constructor(code: string) { super('Owned audio operation did not complete.'); this.code = code; } }
interface AudioArgs { contextId: string; kind?: string; action?: string; fileId?: string; volume?: number; loop?: boolean; mixWithOthers?: boolean; seconds?: number; maxDuration?: number }
interface AudioSnapshot { state: string; currentTime: number; duration: number; volume: number; loop: boolean }
interface AudioReceipt { snapshot: AudioSnapshot }
interface AudioCreated { created:boolean }
interface AudioClosed { closed:boolean }
interface AudioCancelled { cancelled:boolean }
interface AudioRecordingReceipt { file:AudioFile }
interface AudioFile { id: string; path: string; size: number; name: string; mimeType: string; duration: number }
export interface AudioNativeEvent extends AudioSnapshot { contextId: string; sequence: number; type: string; errorCode?: string }
class AudioSession {
  id: string; kind: string; state: string = 'idle'; player: media.AVPlayer | undefined = undefined;
  recorder: media.AVRecorder | undefined = undefined; sourceId: string | undefined = undefined;
  source: fileIo.File | undefined = undefined; output: fileIo.File | undefined = undefined;
  outputId: string = ''; path: string = ''; recorded: AudioFile | undefined = undefined;
  recordedPath: string = ''; claimed: boolean = false;
  volume: number = 1; loop: boolean = false; limit: number = 60; sequence: number = 0;
  closing: boolean = false; busy: boolean = false; started: boolean = false;
  timer: number = -1; durationTimer: number = -1; finishing: Promise<void> | undefined = undefined;
  work: Promise<void> = Promise.resolve();
  constructor(id: string, kind: string) { this.id = id; this.kind = kind; }
}
/** AVPlayer/AVRecorder with the existing file registry and explicit microphone authorization. */
export class MizarAudio implements AudioRoutingOwner {
  static operations: string[] = ['createAudioContext', 'audioContextCommand', 'closeAudioContext'].concat(MizarAudioRouting.operations);
  private static microphone: AudioSession | undefined = undefined;
  private static cleanup: Set<MizarAudio> = new Set();
  private sessions: Map<string, AudioSession> = new Map();
  private disposed: boolean = false;
  private routing:MizarAudioRouting;
  private files: MizarAudioFiles; private authorize: () => Promise<boolean>; private foreground: () => boolean; private events: (event: AudioNativeEvent|AudioRoutingNativeEvent) => void;
  constructor(files: MizarAudioFiles, authorize: () => Promise<boolean>, foreground: () => boolean, events: (event: AudioNativeEvent|AudioRoutingNativeEvent) => void) { this.files = files; this.authorize = authorize; this.foreground = foreground; this.events = events;this.routing=new MizarAudioRouting(this,foreground,events); }
  private fail(code: string): never { throw new MizarAudioError(code); }
  private exact(args: Object, keys: string[]): void { if (Object.keys(args).length !== keys.length || Object.keys(args).some((key: string): boolean => !keys.includes(key))) this.fail('INVALID_ARGUMENT'); }
  private bounded(value: number | undefined, min: number, max: number): boolean { return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max; }
  private check(s: AudioSession): void { if (this.disposed || s.closing || this.sessions.get(s.id) !== s) this.fail('CANCELLED'); }
  private snapshot(s: AudioSession): AudioSnapshot { return { state: s.state, currentTime: Math.max(0, (s.player?.currentTime ?? 0) / 1000), duration: Math.max(0, s.recorded?.duration ?? (s.player?.duration ?? 0) / 1000), volume: s.volume, loop: s.loop }; }
  private receipt(s: AudioSession): AudioReceipt { return { snapshot: this.snapshot(s) }; }
  private emit(s: AudioSession, type: string, errorCode?: string): void {
    if (this.disposed || s.closing || this.sessions.get(s.id) !== s) return;
    const state = this.snapshot(s); const event: AudioNativeEvent = { state: state.state, currentTime: state.currentTime, duration: state.duration, volume: state.volume, loop: state.loop, contextId: s.id, sequence: ++s.sequence, type: type, errorCode: errorCode }; this.events(event);
  }
  async invoke(action: string, json: string): Promise<Object|null> {
    if(MizarAudioRouting.handles(action))return await this.routing.invoke(action,json);
    let raw: Object; try { if (json.length > 4096) this.fail('INVALID_ARGUMENT'); raw = JSON.parse(json) as Object; } catch (_) { this.fail('INVALID_ARGUMENT'); }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) this.fail('INVALID_ARGUMENT'); const args = raw as AudioArgs;
    if (typeof args.contextId !== 'string' || !/^mz-audio-[A-Za-z0-9-]{1,100}$/.test(args.contextId)) this.fail('INVALID_ARGUMENT');
    let s = this.sessions.get(args.contextId);
    if (action === 'closeAudioContext') { this.exact(args, ['contextId']); if (s) await this.close(s); const receipt:AudioClosed={closed:true};return receipt; }
    if (this.disposed) this.fail('CANCELLED');
    if (action === 'createAudioContext') {
      this.exact(args, ['contextId', 'kind']); if (s || !['player', 'recorder'].includes(args.kind ?? '')) this.fail('INVALID_ARGUMENT'); if (this.sessions.size >= 4) this.fail('RESOURCE_EXHAUSTED');
      s = new AudioSession(args.contextId, args.kind as string); this.sessions.set(s.id, s); const receipt:AudioCreated={created:true};return receipt;
    }
    if (action !== 'audioContextCommand' || typeof args.action !== 'string') this.fail('UNSUPPORTED');
    if (!s || s.closing) this.fail('CANCELLED'); const session = s as AudioSession;
    if (args.action === 'getState') { this.exact(args, ['contextId', 'action']); return this.receipt(session); }
    if (session.busy || session.finishing) this.fail('RESOURCE_EXHAUSTED'); session.busy = true;
    const task = Promise.resolve().then(async (): Promise<Object> => { this.check(session); return session.kind === 'player' ? await this.player(session, args) : await this.record(session, args); }); session.work = task.then(():void=>{},():void=>{});
    try { return await task; } catch (error) { if (error instanceof MizarAudioError) throw error; this.fail('MEDIA_ERROR'); } finally { session.busy = false; }
  }
  private async releasePlayer(s: AudioSession): Promise<void> {
    if (s.player) { await s.player.release(); s.player = undefined; }
    if (s.source) { fileIo.closeSync(s.source); s.source = undefined; }
    if (s.sourceId) { this.files.releaseTransferFile(s.sourceId); s.sourceId = undefined; }
  }
  private async player(s: AudioSession, args: AudioArgs): Promise<Object> {
    const op = args.action;
    if (op === 'load') {
      const keys = ['contextId', 'action', 'fileId', 'volume', 'loop'];
      if (args.mixWithOthers !== undefined) { if (typeof args.mixWithOthers !== 'boolean') this.fail('INVALID_ARGUMENT'); keys.push('mixWithOthers'); }
      this.exact(args, keys); if (typeof args.fileId !== 'string' || !args.fileId || !this.bounded(args.volume, 0, 1) || typeof args.loop !== 'boolean') this.fail('INVALID_ARGUMENT');
      await this.releasePlayer(s); this.check(s); const path = this.files.acquireTransferFile(args.fileId); if (!path) this.fail('INVALID_ARGUMENT'); s.sourceId = args.fileId;
      try {
        s.source = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW); const stat = fileIo.statSync(s.source.fd); if (!stat.isFile() || stat.size <= 0) this.fail('MEDIA_ERROR');
        s.player = await media.createAVPlayer(); this.check(s); const player = s.player; s.volume = args.volume as number; s.loop = args.loop;
        await new Promise<void>((resolve: () => void, reject: (error: MizarAudioError) => void): void => {
          let settled = false; const finish = (error?: MizarAudioError): void => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(); };
          const timer = setTimeout((): void => finish(new MizarAudioError('TIMEOUT')), 30000);
          player.on('stateChange', (state: string, _reason: media.StateChangeReason): void => { if (state === 'initialized') player.prepare().catch((_error: Error): void => finish(new MizarAudioError('MEDIA_ERROR'))); if (state === 'prepared') finish(); if (state === 'completed') { s.state = 'ended'; this.emit(s, 'ended'); } });
          player.on('error', (_error: BusinessError): void => { finish(new MizarAudioError('MEDIA_ERROR')); s.state = 'error'; this.emit(s, 'error', 'MEDIA_ERROR'); });
          player.on('timeUpdate', (_time: number): void => this.emit(s, 'timeupdate'));
          player.on('audioInterrupt', (event: audio.InterruptEvent): void => { this.routing.interruption(event);if (event.eventType === audio.InterruptType.INTERRUPT_TYPE_BEGIN) void this.pauseOnInterrupt(s);else if(event.eventType===audio.InterruptType.INTERRUPT_TYPE_END&&s.state==='paused'&&player.state==='playing')void player.pause().catch((_error:Error):void=>this.emit(s,'error','MEDIA_ERROR')); });
          player.fdSrc = { fd: (s.source as fileIo.File).fd, offset: 0, length: stat.size };
        }); this.check(s); if (!this.bounded(player.duration, 1, 86400000)) this.fail('MEDIA_ERROR');
        // 同一应用内与直播共享焦点；只配置本次 AVPlayer，不激活或释放全局音频会话。
        if (args.mixWithOthers === true) player.audioInterruptMode = audio.InterruptMode.SHARE_MODE;
        player.loop = s.loop; player.setVolume(s.volume); s.state = 'ready';
      } catch (error) { await this.releasePlayer(s); throw error as Error; }
    } else {
      const player = s.player; if (!player) this.fail('INVALID_ARGUMENT');
      if (op === 'volume') { this.exact(args, ['contextId', 'action', 'volume']); if (!this.bounded(args.volume, 0, 1)) this.fail('INVALID_ARGUMENT'); s.volume = args.volume as number; player.setVolume(s.volume); }
      else if (op === 'seek' || op === 'stop') {
        this.exact(args, op === 'seek' ? ['contextId', 'action', 'seconds'] : ['contextId', 'action']); const seconds = op === 'seek' ? args.seconds : 0; if (!this.bounded(seconds, 0, player.duration / 1000)) this.fail('INVALID_ARGUMENT');
        if (op === 'stop' && player.state === 'playing') await player.pause();
        await new Promise<void>((resolve: () => void, reject: (error: MizarAudioError) => void): void => {
          let settled = false; const done = (error?: MizarAudioError): void => { if (settled) return; settled = true; clearTimeout(timer); player.off('seekDone', onSeek); error ? reject(error) : resolve(); };
          const onSeek = (_time: number): void => done(); const timer = setTimeout((): void => done(new MizarAudioError('TIMEOUT')), 10000); player.on('seekDone', onSeek); try { player.seek(Math.round((seconds as number) * 1000), media.SeekMode.SEEK_CLOSEST); } catch (_) { done(new MizarAudioError('MEDIA_ERROR')); }
        }); this.check(s); if (op === 'stop') s.state = 'stopped';
      }
      else {
        this.exact(args, ['contextId', 'action']);
        if (op === 'play') {
          if (!this.foreground()) this.fail('CANCELLED');
          await player.play();
          // 播放启动是异步的，切后台时可能尚未处于 playing，需在启动后补检。
          if (!this.foreground()) { await this.pauseOnInterrupt(s); this.fail('CANCELLED'); }
          s.state = 'playing';
        } else if (op === 'pause') { if (player.state === 'playing') await player.pause(); s.state = 'paused'; }
        else this.fail('UNSUPPORTED');
      }
    }
    this.check(s); this.emit(s, 'statechange'); return this.receipt(s);
  }
  private async pauseOnInterrupt(s: AudioSession): Promise<void> { try { if (s.player?.state === 'playing') { await s.player.pause(); s.state = 'paused'; this.emit(s, 'interruption'); } } catch (_) { s.state = 'error'; this.emit(s, 'error', 'MEDIA_ERROR'); } }
  private async record(s: AudioSession, args: AudioArgs): Promise<Object> {
    if (args.action === 'recordStart') {
      this.exact(args, ['contextId', 'action', 'maxDuration']); if (!this.bounded(args.maxDuration, 1, 300) || !Number.isInteger(args.maxDuration)) this.fail('INVALID_ARGUMENT');
      if (MizarAudio.microphone || s.recorder || s.output || s.recorded) this.fail('RESOURCE_EXHAUSTED'); if (!this.foreground()) this.fail('CANCELLED');
      MizarAudio.microphone = s; s.limit = args.maxDuration as number;
      try {
        const authorized = await this.authorize(); this.check(s); if (!authorized) this.fail('PERMISSION_DENIED'); if (!this.foreground()) this.fail('CANCELLED');
        s.outputId = util.generateRandomUUID(false); s.path = `${this.files.ownedMediaDirectory()}/mizar-recording-${s.outputId}.m4a`;
        if (!this.files.reserveDownload(s.outputId, 16 * 1024 * 1024)) this.fail('RESOURCE_EXHAUSTED');
        s.output = fileIo.openSync(s.path, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.NOFOLLOW);
        s.recorder = await media.createAVRecorder(); this.check(s);
        const config: media.AVRecorderConfig = { audioSourceType: media.AudioSourceType.AUDIO_SOURCE_TYPE_MIC, profile: { audioBitrate: 64000, audioChannels: 1, audioCodec: media.CodecMimeType.AUDIO_AAC, audioSampleRate: 44100, fileFormat: media.ContainerFormatType.CFT_MPEG_4A }, url: `fd://${s.output.fd}` };
        s.recorder.on('error', (_error: BusinessError): void => { void this.finish(s, false).then((): void => { s.state = 'error'; this.emit(s, 'error', 'MEDIA_ERROR'); }).catch((_failure: Error): void => {}); });
        await s.recorder.prepare(config); this.check(s); if (!this.foreground()) this.fail('CANCELLED'); await s.recorder.start(); s.started = true; this.check(s); s.state = 'recording';
        s.durationTimer = setTimeout((): void => { void this.finish(s, true).then((): void => this.emit(s, 'ended')).catch((_error: Error): void => this.emit(s, 'error', 'MEDIA_ERROR')); }, s.limit * 1000); this.budget(s);
      } catch (error) { await this.finish(s, false); throw error as Error; }
    } else {
      this.exact(args, ['contextId', 'action']);
      if (args.action === 'recordCancel') { await this.finish(s, false); const receipt:AudioCancelled={cancelled:true};return receipt; }
      if (args.action === 'recordStop') { if (!s.recorded) { if (!s.recorder) this.fail('INVALID_ARGUMENT'); await this.finish(s, true); } this.check(s); if (!s.recorded) this.fail('MEDIA_ERROR'); s.claimed = true; const receipt:AudioRecordingReceipt={file:s.recorded};return receipt; }
      if (!s.recorder) this.fail('INVALID_ARGUMENT');
      if (args.action === 'recordPause' && s.state === 'recording') { await s.recorder.pause(); s.state = 'paused'; }
      else if (args.action === 'recordResume' && s.state === 'paused') { if (!this.foreground()) this.fail('CANCELLED'); await s.recorder.resume(); s.state = 'recording'; }
      else this.fail('INVALID_ARGUMENT');
    }
    this.check(s); this.emit(s, 'statechange'); return this.receipt(s);
  }
  private budget(s: AudioSession): void { s.timer = setTimeout((): void => { if (!s.recorder || s.finishing || s.closing) return; try { if (fileIo.statSync(s.path).size > 16 * 1024 * 1024) { void this.finish(s, false).then((): void => this.emit(s, 'error', 'RESOURCE_EXHAUSTED')).catch((_error: Error): void => {}); } else this.budget(s); } catch (_) { void this.finish(s, false).catch((_error: Error): void => {}); } }, 500); }
  private finish(s: AudioSession, keep: boolean): Promise<void> {
    if (s.finishing) return s.finishing; if (s.timer >= 0) clearTimeout(s.timer); if (s.durationTimer >= 0) clearTimeout(s.durationTimer); s.timer = -1; s.durationTimer = -1;
    const task = this.finalize(s, keep); s.finishing = task; task.catch((_error: Error): void => {}); task.then((): void => { s.finishing = undefined; }, (_error: Error): void => { s.finishing = undefined; }); return task;
  }
  private async finalize(s: AudioSession, keep: boolean): Promise<void> {
    let failed = false;
    if (s.recorder && s.started) { try { await s.recorder.stop(); s.started = false; } catch (_) { failed = true; keep = false; } }
    if (s.recorder) { await s.recorder.release(); s.recorder = undefined; }
    await this.routing.restore(s.id);
    if (s.output) { fileIo.closeSync(s.output); s.output = undefined; }
    if (s.path) {
      if (keep && !s.closing && !this.disposed) {
        const stat = fileIo.statSync(s.path); if (!stat.isFile() || stat.size < 1 || stat.size > 16 * 1024 * 1024) this.fail('RESOURCE_EXHAUSTED');
        let extractor: media.AVMetadataExtractor | undefined, file: fileIo.File | undefined;
        try {
          extractor = await media.createAVMetadataExtractor(); file = fileIo.openSync(s.path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW); extractor.fdSrc = { fd: file.fd, offset: 0, length: stat.size }; const metadata = await extractor.fetchMetadata();
          const duration = Number(metadata.duration) / 1000; if (!this.bounded(duration, .001, s.limit + 1) || !['yes', 'true', '1'].includes(metadata.hasAudio ?? '') || ['yes', 'true', '1'].includes(metadata.hasVideo ?? '')) this.fail('MEDIA_ERROR');
          if (!this.files.registerDownload(s.outputId, s.path)) this.fail('RESOURCE_EXHAUSTED');
          s.recorded = { id: s.outputId, path: fileUri.getUriFromPath(s.path), size: stat.size, name: 'recording.m4a', mimeType: 'audio/mp4', duration: duration }; s.recordedPath = s.path; s.path = ''; s.outputId = '';
        } finally { if (extractor) await extractor.release(); if (file) fileIo.closeSync(file); }
      } else { this.files.discardOwnedManagedFile(s.outputId, s.path); s.path = ''; s.outputId = ''; }
    }
    if (MizarAudio.microphone === s) MizarAudio.microphone = undefined; s.state = 'stopped'; if (failed) this.fail('MEDIA_ERROR');
  }
  private async close(s: AudioSession): Promise<void> {
    s.closing = true; await s.work.catch((_error: Error): void => {}); await this.releasePlayer(s); await this.finish(s, false); if (s.recorded && !s.claimed) { this.files.discardOwnedManagedFile(s.recorded.id, s.recordedPath); s.recorded = undefined; s.recordedPath = ''; } this.sessions.delete(s.id); s.state = 'closed'; if (!this.sessions.size) MizarAudio.cleanup.delete(this);
  }
  background(): void { for (const s of this.sessions.values()) { if (s.kind === 'recorder') void this.close(s).catch((_error: Error): void => {}); else void this.pauseOnInterrupt(s); } }
  activeRoutingRecorder(contextId?:string):boolean{for(const s of this.sessions.values())if((!contextId||s.id===contextId)&&s.kind==='recorder'&&!s.closing&&!!s.recorder&&s.state==='recording')return true;return false;}
  dispose(): void { if (this.disposed) return; this.disposed = true; this.routing.dispose();MizarAudio.cleanup.add(this); for (const s of this.sessions.values()) void this.close(s).catch((_error: Error): void => {}); }
}
