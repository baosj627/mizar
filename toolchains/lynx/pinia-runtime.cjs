// 只调整官方 Pinia 的 Vue 入口；不替换 Vue-Lynx 渲染器，也不复制 Pinia 实现。
module.exports = function piniaRuntimeLoader(source) {
  this.cacheable?.();
  const imports = source.match(/from ['"]vue['"]/g) || [];
  if (imports.length !== 1) {
    throw new Error('MIZAR_PINIA_RUNTIME_SOURCE_MISMATCH：请先核对官方 Pinia 的 Vue 依赖入口');
  }
  return source.replace(/from ['"]vue['"]/, "from '@mizar/vue'");
};
