/** Own one real audio output per asset. No network, global cache, or implicit silent playback. */
export function createSvgaAudioTimeline(tracks, cues, fps, onError) {
  let playing = false, muted = false, volume = 1, previous = -1, revision = 0;
  const reset = () => { revision++; for (const track of tracks) { track.output.pause(); track.cue = undefined; track.pending = undefined; } previous = -1; };
  async function frame(index, strict = false) {
    if (index < previous) reset(); previous = index; const ticket = revision, operations = [];
    for (const track of tracks) { const cue = cues.find(cue => cue.key === track.key && index >= cue.startFrame && index < cue.endFrame);
      if (!playing || muted || !cue) { if (track.cue || track.pending) { track.output.pause(); track.cue = undefined; track.pending = undefined; } continue; }
      if (track.cue === cue) continue;
      track.output.pause(); track.output.seek((cue.startTimeMs + (index - cue.startFrame) / fps * 1000) / 1000); track.output.volume(volume); track.cue = cue;
      const operation = Promise.resolve().then(() => track.output.play()).then(() => { if (ticket !== revision || !playing || muted || track.cue !== cue) track.output.pause(); }, error => { if (ticket === revision && playing && track.cue === cue) { track.cue = undefined; playing = false; reset(); throw error; } });
      track.pending = operation; operations.push(operation); void operation.then(() => { if (track.pending === operation) track.pending = undefined; }, () => { if (track.pending === operation) track.pending = undefined; });
    }
    if (strict) await Promise.all(operations); else for (const operation of operations) void operation.catch(onError);
  }
  return {
    async start(index, reverse = false) { reset(); playing = !reverse; await frame(index,true); },
    frame(index) { void frame(index); },
    pause() { playing = false; reset(); },
    async configure(options,index) { if (options.muted !== undefined) muted = options.muted; if (options.volume !== undefined) volume = options.volume; for (const track of tracks) track.output.volume(volume); const resume = playing; reset(); playing = resume; await frame(index,true); },
    async dispose() { playing = false; reset(); const errors = []; for (const track of [...tracks]) { try { await track.output.dispose(); tracks.splice(tracks.indexOf(track),1); } catch (error) { errors.push(error); } } if (errors.length) throw Object.assign(new Error('SVGA audio release failed; owned tracks retained for retry: ' + errors.map(error => error.message).join('; ')),{code:'MEDIA_ERROR'}); },
  };
}
