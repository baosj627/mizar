import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const iosDevelopmentMode = platform => platform === 'darwin' ? 'native' : platform === 'win32' ? 'prebuilt' : 'lan';
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const abort = new AbortController(), stop = () => abort.abort(); process.on('SIGINT', stop); process.on('SIGTERM', stop); process.on('SIGHUP', stop);
  try {
    const args = process.argv.slice(2);
    if (iosDevelopmentMode(process.platform) === 'prebuilt') {
      const { parseIOSPrebuiltArguments, runIOSPrebuilt } = await import('./run-ios-prebuilt.mjs');
      await runIOSPrebuilt(parseIOSPrebuiltArguments(args), { signal: abort.signal });
    } else if (iosDevelopmentMode(process.platform) === 'lan') {
      const { parseIOSLANArguments, runIOSLAN } = await import('./dev-ios-lan.mjs');
      await runIOSLAN(parseIOSLANArguments(args), { signal: abort.signal });
    } else {
      const { parseIOSRunArguments } = await import('./run-ios.mjs');
      const { runMacIOS } = await import('./dev-ios-mac.mjs');
      await runMacIOS(parseIOSRunArguments(args), { signal: abort.signal });
    }
    if (abort.signal.aborted) process.exitCode = 130;
  } catch (error) { process.stderr.write(`[Mizar] ${error.message}\n`); process.exitCode = abort.signal.aborted ? 130 : 1; }
  finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); process.removeListener('SIGHUP', stop); }
}
