'use strict';
const { stage, replace, advertise } = require('../../../../hosts/harmony/hvigor/mizar-rust.cjs');

function projectView(source) {
  const withRust = replace(source, "import { util } from '@kit.ArkTS';", "import { util } from '@kit.ArkTS';\nimport { decodeScene, prepareScene } from './MizarRustSvga';");
  const next = replace(withRust, 'return undefined; // SVGA preparation hook', 'return await prepareScene(encoded);');
  return replace(next, 'new util.Base64Helper().decodeSync(args.inflatedBase64 as string)', 'await decodeScene(args.inflatedBase64 as string)');
}

function project(root, writes) {
  if (!stage(root, writes, 'svga-processing', 'svga', 'MizarRustSvga.ets', 'component')) return;
  advertise(writes, 'svgaPrepareV1');
  const file = 'src/main/ets/component/MizarSvgaView.ets';
  writes.set(file, Buffer.from(projectView(writes.get(file).toString())));
}
module.exports = { project, projectView };
