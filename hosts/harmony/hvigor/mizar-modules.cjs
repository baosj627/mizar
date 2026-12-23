'use strict';
const { resolve } = require('node:path');
const { prepareHarmonyModuleProjection } = require('../../../toolchains/modules/harmony.cjs');
/** Run before appTasks binds the one registered generated entry node. */
function prepareRegisteredHarmonyModule() {
  const root = resolve(__dirname, '../../..');
  return prepareHarmonyModuleProjection(root);
}
module.exports = { prepareRegisteredHarmonyModule };
