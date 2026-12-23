// Limit concurrent inflates across both Lynx entries. This runs at build time only.
const { pathToFileURL } = require('node:url');
const codec = require.resolve('../assets/lossless-png.mjs');
let pending = Promise.resolve();
module.exports = function inlinePng(bytes) {
  if (bytes.length < 4096 || bytes.length > 2 * 1024 * 1024 ||
      bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 4 * 1024 * 1024) return bytes;
  const done = this.async();
  this.addDependency(codec);
  const result = pending.then(async () => {
    const { recompressPngLosslessly } = await import(pathToFileURL(codec).href);
    return (await recompressPngLosslessly(bytes)).bytes;
  });
  pending = result.then(() => {}, () => {});
  result.then(output => done(null, output), done);
};
module.exports.raw = true;
