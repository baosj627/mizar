import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RsbuildPlugin } from '@lynx-js/rspeedy';

const require = createRequire(import.meta.url);
const loader = fileURLToPath(new URL('./list-compatibility-loader.cjs', import.meta.url));
const target = resolve(dirname(require.resolve('vue-lynx/main-thread')), 'list-apply.js');
const opsTarget = resolve(dirname(target), 'ops-apply.js');
const { validateInstalled } = require(loader) as { validateInstalled(path: string): string };

/** Build-only compatibility: never mutate the installed renderer or native SDK. */
export function pluginVueLynxListCompatibility(platform = process.env.MIZAR_APP_PLATFORM): RsbuildPlugin {
	return {
		name: 'mizar:vue-lynx-list-compatibility',
		setup(api) {
			// Run even with a warm loader cache; no unreviewed version can silently
			// bypass the repair because its module path or implementation changed.
			validateInstalled(target);
			validateInstalled(opsTarget);
			api.modifyRspackConfig((config, { environment }) => {
				const ordered = environment.name === 'lynx';
				config.module ??= {};
				config.module.rules ??= [];
				config.module.rules.unshift({ include: [target], enforce: 'pre', use: [{ loader, options: { ordered } }] });
				// 拆树协议仅由 Android 的 node-ops 发送；其他端沿用原规则及模块 ID。
				if (ordered && platform === 'android') config.module.rules.unshift({ include: [opsTarget], enforce: 'pre', use: [{ loader, options: { android: true } }] });
				else if (ordered) config.module.rules.unshift({ include: [opsTarget], enforce: 'pre', use: [{ loader }] });
				else config.module.rules.unshift({ include: [opsTarget], enforce: 'pre', use: [{ loader, options: { ordered } }] });
				return config;
			});
		}
	};
}
