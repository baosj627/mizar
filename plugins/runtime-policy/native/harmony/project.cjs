'use strict';
const {stage} = require('../../../../hosts/harmony/hvigor/mizar-rust.cjs');
exports.project = (root, writes) => {
  const file = 'src/main/ets/module/MizarPolicy.ets';
  if (!writes.delete(file) || !stage(root, writes, 'runtime-policy', 'policy', 'MizarPolicy.ets')) {
    throw new Error('Missing Harmony runtime policy projection');
  }
};
