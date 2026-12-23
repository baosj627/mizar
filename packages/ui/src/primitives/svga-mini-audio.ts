import Taro from '@tarojs/taro';
import { MizarError } from '@mizar/core';
import type { SvgaAudioFilePort } from '../../../core/src/svga.ts';
import { createSvgaAudioTimeline } from '../../../adapters/src/svga-audio-timeline.mjs';
import type { SvgaAudioPrepared } from '../../../adapters/src/svga-preflight.mjs';
type Timeline = ReturnType<typeof createSvgaAudioTimeline>;
/** Checked bytes -> current adapter's journalled scratch file -> actual native
 * output. The owner pin is released only after the SDK and file both settle. */
export async function prepareMiniSvgaAudio(
  audio: SvgaAudioPrepared, fps: number, current: () => boolean,
  onError: (error: Error & { code?: string }) => void, hold: (timeline: Timeline) => void,
  files?: SvgaAudioFilePort,
) {
  const tracks: Parameters<typeof createSvgaAudioTimeline>[0] = [];
  const timeline = createSvgaAudioTimeline(tracks, audio.cues, fps, onError); hold(timeline);
  if (!audio.assets.length) return timeline;
  if (!Taro.createInnerAudioContext || !files?.supported) {
    throw new MizarError('UNSUPPORTED', 'Native output audio and scoped durable file ownership are required for embedded SVGA sound');
  }
  for (const asset of audio.assets) {
    if (!current()) throw new MizarError('CANCELLED', 'SVGA sound preparation cancelled');
    const releaseOwner = files.pin();
    let context: ReturnType<typeof Taro.createInnerAudioContext> | undefined;
    let live = false, retired = false, released = false, preparing = true, path: string | undefined;
    let writing: Promise<string> | undefined, cleaning: Promise<void> | undefined;
    const pending = new Set<(error: MizarError) => void>();
    const check = () => { if (retired || !current()) throw new MizarError('CANCELLED', 'SVGA audio output was retired'); };
    // `current` belongs to the load command. Normal later play/seek commands
    // have a new receipt but still use this physically live decoder/session.
    const checkOutput = () => { if (retired || !live) throw new MizarError('CANCELLED', 'SVGA audio output was released'); };
    const canReport = () => !retired && (!preparing || current());
    const failure = (message: string, cause?: unknown) => new MizarError('MEDIA_ERROR', message, { cause });
    const cancelPending = () => {
      for (const cancel of [...pending]) cancel(new MizarError('CANCELLED', 'SVGA audio output was released'));
    };
    async function dispose() {
      retired = true;
      if (cleaning) return cleaning;
      const task = (async () => {
        // Logical cancellation cannot unlink bytes the real writer is still
        // creating. Failed writes are cleaned/retained by ownedFiles itself.
        await writing?.catch(() => {});
        if (live && context) {
          try { context.pause(); } catch { /* Actual destroy below is the release receipt. */ }
          context.destroy(); // Failure retains BOTH source bytes and owner pin.
          live = false;
          cancelPending();
        }
        if (path) { await files!.remove(path); path = undefined; }
        if (!released) { released = true; releaseOwner(); }
      })();
      cleaning = task;
      try { await task; } finally { if (cleaning === task) cleaning = undefined; }
    }
    // Register before the first filesystem/SDK call, including partial write
    // failure and decoder-constructor failure, for the existing retry lease.
    tracks.push({ key: asset.key, output: {
      pause() { if (live) try { context!.pause(); } catch (error) { if (canReport()) onError(failure('SVGA native audio pause failed', error)); } },
      seek(seconds) { if (live && !retired) context!.seek(seconds); },
      volume(value) { if (live && !retired) context!.volume = value; },
      play() {
        try { checkOutput(); } catch (error) { return Promise.reject(error); }
        if (!live || !context) return Promise.reject(new MizarError('CANCELLED', 'SVGA audio output was released'));
        if (context.duration > 120.05) return Promise.reject(new MizarError('RESOURCE_EXHAUSTED', 'Decoded SVGA audio exceeds 120 seconds'));
        const player = context;
        return new Promise<void>((resolve, reject) => {
          let settled = false;
          const done = (error?: unknown) => {
            if (settled) return; settled = true; clearTimeout(timer); pending.delete(cancel);
            player.offPlay(ready); player.offError(bad); error ? reject(error) : resolve();
          };
          const cancel = (error: MizarError) => done(error);
          const ready = () => { try { checkOutput(); done(); } catch (error) { done(error); } };
          const bad = (error: unknown) => done(failure('SVGA native audio play failed', error));
          const timer = setTimeout(() => done(new MizarError('TIMEOUT', 'SVGA audio did not acknowledge playback')), 5000);
          pending.add(cancel); player.onPlay(ready); player.onError(bad);
          try { checkOutput(); player.play(); } catch (error) { done(error); }
        });
      }, dispose,
    } });
    writing = files.temporary(Uint8Array.from(asset.bytes).buffer, asset.mimeType === 'audio/wav' ? 'wav' : 'mp3', () => { check(); return true; });
    try { path = await writing; } finally { writing = undefined; }
    check();
    context = Taro.createInnerAudioContext(); live = true;
    context.autoplay = false; context.obeyMuteSwitch = true;
    const player = context;
    player.onError(error => { if (canReport()) onError(failure('SVGA audio output error', error)); });
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = (error?: unknown) => {
        if (settled) return; settled = true; clearTimeout(timer); pending.delete(cancel);
        player.offCanplay(ready); player.offError(bad); error ? reject(error) : resolve();
      };
      const cancel = (error: MizarError) => done(error);
      const ready = () => {
        try { check(); if (player.duration > 120.05) throw new MizarError('RESOURCE_EXHAUSTED', 'Decoded SVGA audio exceeds 120 seconds'); done(); }
        catch (error) { done(error); }
      };
      const bad = (error: unknown) => done(failure('SVGA embedded audio decode failed', error));
      const timer = setTimeout(() => done(new MizarError('TIMEOUT', 'SVGA audio preparation timed out')), 10000);
      pending.add(cancel); player.onCanplay(ready); player.onError(bad);
      try { check(); player.src = path!; } catch (error) { done(error); }
    });
    preparing = false;
  }
  return timeline;
}
