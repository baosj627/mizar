import { fileURLToPath } from 'node:url';
import config from '../mizar.config.ts';
import { prepareLynx } from './prepare-lynx.mjs';
import { prepareTabBar } from './prepare-tabbar.mjs';
import { prepareWechatRouting } from './prepare-wechat-routing.mjs';

// Both TypeScript targets include toolchains/. A clean install must not need a
// prior WeChat build (or touch account/project configuration) to typecheck.
const root = fileURLToPath(new URL('..', import.meta.url));
await prepareLynx(root);
await prepareTabBar(root, 'taro', config);
await prepareWechatRouting(root, config);
