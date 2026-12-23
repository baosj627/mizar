import { MizarError } from '../../core/src/errors.ts';
import type { SvgaAudioFilePort } from '../../core/src/svga.ts';
import type { createTaroOwnedFiles } from './taro-owned-files.ts';

/** Renderer-private port into the current adapter's existing media owner. It
 * never allocates a second file manager, quota, directory or recovery journal.
 * A pin protects a physically live audio decoder after runtime disposal. */
export function createTaroSvgaAudioFiles(
  files: ReturnType<typeof createTaroOwnedFiles>,
  active: () => void,
  hold: () => () => void,
): SvgaAudioFilePort {
  const supported = files.supported && files.recoverySupported;
  const ready = () => {
    active();
    if (!supported) throw new MizarError('UNSUPPORTED', 'Embedded SVGA sound requires durable owned mini-program files');
  };
  return {
    supported,
    pin() { ready(); return hold(); },
    async temporary(data, extension, guard) {
      ready();
      if (!(data instanceof ArrayBuffer) || data.byteLength < 1 || data.byteLength > 1024 * 1024
          || extension !== 'wav' && extension !== 'mp3' || typeof guard !== 'function') {
        throw new MizarError('INVALID_ARGUMENT', 'Invalid bounded SVGA audio scratch file');
      }
      const check = () => { if (!guard()) throw new MizarError('CANCELLED', 'SVGA audio scratch preparation was cancelled'); };
      check();
      return files.temporary(data, extension, check);
    },
    // Retired adapters must still finish their actual decoder/file cleanup.
    remove(path) { return files.remove(path); },
  };
}
