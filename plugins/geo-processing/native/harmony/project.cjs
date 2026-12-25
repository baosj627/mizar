'use strict';
const { stage, replace, advertise } = require('../../../../hosts/harmony/hvigor/mizar-rust.cjs');
exports.project = (root, writes) => {
  if (!stage(root, writes, 'geo-processing', 'geo', 'MizarGeo.ets')) return;
  const file = 'src/main/ets/module/MizarSystem.ets';
  const marker = "    if (action === 'readManagedFile') return this.readManagedFile(json);";
  const code = "    if (action === 'geoBatch') return await geoBatch(json);\n";
  const imports = "import { geoBatch } from './MizarGeo';\n";
  writes.set(file, Buffer.from(imports + replace(writes.get(file).toString(), marker, code + marker)));
  advertise(writes, 'geoBatch');
};
