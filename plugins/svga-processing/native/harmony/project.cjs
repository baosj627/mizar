'use strict';
const { stage, replace } = require('../../../../hosts/harmony/hvigor/mizar-rust.cjs');

function projectView(source) {
  const next = replace(source, "import { util } from '@kit.ArkTS';", "import { decodeScene } from './MizarRustSvga';");
  return replace(next, 'new util.Base64Helper().decodeSync(args.inflatedBase64 as string)', 'await decodeScene(args.inflatedBase64 as string)');
}

function project(root, writes) {
  if (!stage(root, writes, 'svga-processing', 'svga', 'MizarRustSvga.ets', 'component')) return;
  const file = 'src/main/ets/component/MizarSvgaView.ets';
  writes.set(file, Buffer.from(projectView(writes.get(file).toString())));
}
module.exports = { project, projectView };
