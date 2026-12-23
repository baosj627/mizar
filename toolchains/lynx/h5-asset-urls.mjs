// Lynx 的模板编码器使用 output.publicPath 生成绝对调试 URL，不能把它设为 './'。
// 仅改变图片等独立文件的 URL 生成规则，模板及内嵌 data: 资源保持原样。
export function setH5AssetURLs(module) {
  module.generator ??= {};
  for (const type of ['asset', 'asset/resource']) {
    module.generator[type] = { ...module.generator[type], publicPath: './' };
  }
}
