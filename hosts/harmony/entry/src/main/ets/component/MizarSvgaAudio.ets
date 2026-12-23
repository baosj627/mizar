import { media } from '@kit.MediaKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';

export interface SvgaAudioAsset { key: string; mimeType: string; base64: string }
export interface SvgaAudioCue { key: string; startFrame: number; endFrame: number; startTimeMs: number }
export interface SvgaAudioPacket { assets: SvgaAudioAsset[]; cues: SvgaAudioCue[] }
class AudioTrack {
  key: string = ''; bytes: Uint8Array | undefined = undefined; player: media.AVPlayer | undefined = undefined;
  cue: SvgaAudioCue | undefined = undefined; job: Promise<void> = Promise.resolve();
}
/** Actual owned AVPlayer/dataSrc. No audio-file path/fd/network or global session policy. */
export class MizarSvgaAudio {
  private tracks: AudioTrack[] = []; private cues: SvgaAudioCue[] = [];
  private fps: number = 30; private playing: boolean = false; private muted: boolean = false; private volume: number = 1;
  private previous: number = -1; private epoch: number = 0;
  private errorSink: (error: Error) => void;
  constructor(errorSink: (error: Error) => void) { this.errorSink = errorSink; }
  isEmpty(): boolean { return this.tracks.length === 0; }
  async prepare(packet: SvgaAudioPacket, fps: number, frames: number, muted: boolean, volume: number, current: () => boolean): Promise<void> {
    if (!Array.isArray(packet.assets) || !Array.isArray(packet.cues) || packet.assets.length > 4 || packet.cues.length > 64 || fps < 1 || !Number.isFinite(volume) || volume < 0 || volume > 1) throw new Error('Invalid bounded SVGA sound packet');
    this.fps = fps; this.muted = muted; this.volume = volume; const keys: Set<string> = new Set(); let total: number = 0;
    for (const asset of packet.assets) {
      if (!current() || !/^[A-Za-z0-9_.-]{1,128}$/.test(asset.key) || keys.has(asset.key) || !['audio/wav','audio/mpeg'].includes(asset.mimeType) || asset.base64.length > 1398104) throw new Error('Invalid or late embedded sound asset');
      keys.add(asset.key); const track: AudioTrack = new AudioTrack(); track.key = asset.key; track.bytes = new util.Base64Helper().decodeSync(asset.base64); total += track.bytes.length;
      if (track.bytes.length === 0 || total > 1024 * 1024) throw new Error('SVGA audio bytes exceed 1 MiB'); this.tracks.push(track);
      track.player = await media.createAVPlayer(); const player: media.AVPlayer = track.player;
      await new Promise<void>((resolve: () => void, reject: (error: Error) => void): void => {
        let settled: boolean = false; const timer: number = setTimeout((): void => { done(new Error('SVGA audio prepare timeout')); }, 10000);
        const done = (error?: Error): void => { if (settled) return; settled = true; clearTimeout(timer); if (error) reject(error); else resolve(); };
        player.on('error', (error: BusinessError): void => { done(new Error(error.message)); this.errorSink(new Error('SVGA audio output failed: ' + error.message)); });
        player.on('stateChange', (state: string, _reason: media.StateChangeReason): void => {
          if (state === 'initialized') player.prepare().catch((error: Error): void => { done(error); });
          if (state === 'prepared') { if (!current()) done(new Error('Late SVGA audio decoder retired')); else if (player.duration <= 0 || player.duration > 120050) done(new Error('SVGA decoded sound exceeds 120 seconds')); else done(); }
        });
        player.dataSrc = { fileSize: track.bytes?.length ?? 0, callback: (buffer: ArrayBuffer, length: number, position?: number): number => { const bytes: Uint8Array | undefined = track.bytes,start:number=position??0; if (!bytes || start < 0 || start > bytes.length) return -1; const count: number = Math.min(length, bytes.length - start, buffer.byteLength); new Uint8Array(buffer).set(bytes.subarray(start, start + count)); return count; } };
      });
      player.setVolume(muted ? 0 : volume);
    }
    for (const cue of packet.cues) {
      const track: AudioTrack | undefined = this.tracks.find((value: AudioTrack): boolean => value.key === cue.key);
      if (!track?.player || !Number.isInteger(cue.startFrame) || !Number.isInteger(cue.endFrame) || !Number.isInteger(cue.startTimeMs) || cue.startFrame < 0 || cue.endFrame <= cue.startFrame || cue.endFrame > frames || cue.startTimeMs < 0 || cue.startTimeMs >= track.player.duration) throw new Error('Invalid SVGA sound cue');
    }
    for (let i: number = 0; i < packet.cues.length; i++) for (let j: number = 0; j < i; j++) if (packet.cues[i].key === packet.cues[j].key && packet.cues[i].startFrame < packet.cues[j].endFrame && packet.cues[j].startFrame < packet.cues[i].endFrame) throw new Error('Overlapping SVGA sound cues'); this.cues = packet.cues;
  }
  private queue(track: AudioTrack, operation: () => Promise<void>): Promise<void> {
    // A prior reported output error must not block an explicit stop/release.
    track.job = track.job.catch((_error: Error): void => {}).then(operation); return track.job;
  }
  async pause(): Promise<void> { this.playing = false; this.previous = -1; this.epoch++; const tasks: Promise<void>[] = []; for (const track of this.tracks) { track.cue = undefined; tasks.push(this.queue(track, async (): Promise<void> => { if (track.player?.state === 'playing') await track.player.pause(); })); } await Promise.all(tasks); }
  async start(frame: number, reverse: boolean = false): Promise<void> { await this.pause(); this.playing = !reverse; await this.frame(frame); }
  async configure(muted: boolean | undefined, volume: number | undefined): Promise<void> { if (volume !== undefined && (!Number.isFinite(volume) || volume < 0 || volume > 1)) throw new Error('Invalid SVGA volume'); const playing: boolean = this.playing, frame: number = Math.max(0,this.previous); await this.pause(); if (muted !== undefined) this.muted = muted; if (volume !== undefined) this.volume = volume; for (const track of this.tracks) track.player?.setVolume(this.muted ? 0 : this.volume); this.playing = playing; await this.frame(frame); }
  async frame(frame: number): Promise<void> {
    if (frame < this.previous) { const playing: boolean = this.playing; await this.pause(); this.playing = playing; } this.previous = frame; const epoch: number = this.epoch, tasks: Promise<void>[] = [];
    for (const track of this.tracks) {
      const cue: SvgaAudioCue | undefined = this.cues.find((value: SvgaAudioCue): boolean => value.key === track.key && frame >= value.startFrame && frame < value.endFrame);
      if (!this.playing || this.muted || !cue) { if (track.cue) { track.cue = undefined; tasks.push(this.queue(track, async (): Promise<void> => { if (track.player?.state === 'playing') await track.player.pause(); })); } continue; }
      if (track.cue === cue) continue; track.cue = cue; const offset: number = cue.startTimeMs + Math.floor((frame - cue.startFrame) / this.fps * 1000);
      tasks.push(this.queue(track, async (): Promise<void> => {
        const player: media.AVPlayer | undefined = track.player; if (!player || epoch !== this.epoch || !this.playing || track.cue !== cue) return;
        if (player.state === 'playing') await player.pause();
        await new Promise<void>((resolve: () => void, reject: (error: Error) => void): void => {
          let settled: boolean = false; const finish = (error?: Error): void => { if (settled) return; settled = true; clearTimeout(timer); player.off('seekDone', ready); error ? reject(error) : resolve(); };
          const ready = (_position: number): void => { finish(); }; const timer: number = setTimeout((): void => { finish(new Error('SVGA audio seek timeout')); },5000); player.on('seekDone',ready); try { player.seek(offset,media.SeekMode.SEEK_CLOSEST); } catch(error) { finish(error as Error); }
        });
        if (epoch !== this.epoch || !this.playing || this.muted || track.cue !== cue) return; player.setVolume(this.volume); await player.play();
      }));
    }
    try { await Promise.all(tasks); } catch(error) { await this.pause(); throw error as Error; }
  }
  async release(): Promise<void> { this.playing = false; this.epoch++; let failure: Error | undefined = undefined;
    for (const track of this.tracks.slice()) { try { await track.job.catch((_error: Error): void => {}); if (track.player) { await track.player.release(); track.player = undefined; } track.bytes = undefined; this.tracks.splice(this.tracks.indexOf(track),1); } catch(error) { failure = error as Error; } }
    if (failure) throw failure;
  }
}
