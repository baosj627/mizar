import type { RsbuildPlugin } from '@lynx-js/rspeedy';
import { createHash } from 'node:crypto';
import { validateAndroidSnapshotAssets } from '../../scripts/android-bundle-snapshot.mjs';

/** Compiler completion, not a console-text guess or a source-file watch event. */
export function pluginAndroidRunNotify(session?: string, snapshot = false): RsbuildPlugin {
  return {
    name: 'mizar:android-run-notify',
    setup(api) {
      if (!session) return;
      if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(session)) throw new Error('Invalid Android run session');
      let sequence = 0;
      api.onAfterDevCompile(({ stats }) => {
        let ok = !stats.hasErrors();
        let assets: { name: string; bytes: number; sha256: string }[] | undefined;
        if (ok && snapshot) {
          try {
            // Hash exact final compiler sources, never mutable output files.
            const emitted = 'compilation' in stats ? stats.compilation.getAssets()
              : stats.stats.flatMap(child => child.compilation.getAssets());
            assets = emitted.filter(({ name }) => name === 'main.lynx.bundle'
              || /^static\/(?:js|image|font|media)\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.[a-f0-9]{8,64}\.(?:js|png|jpe?g|gif|webp|avif|svg|woff2?|ttf|otf|mp4|mp3)$/.test(name))
              .map(({ name, source }) => {
                const bytes = source.buffer();
                return { name, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
              }).sort((a, b) => a.name.localeCompare(b.name));
            validateAndroidSnapshotAssets(assets);
          } catch { ok = false; assets = undefined; }
        }
        process.stdout.write('\n[mizar:android:compiled] ' + JSON.stringify({
          session, sequence: ++sequence, ok, hash: stats.hash || null,
          ...(assets ? { assets } : {}),
        }) + '\n');
      });
    },
  };
}
