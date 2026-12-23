import type { WechatAssetPackageOwner } from './asset-packages.mjs';
export class WechatImageNamingPlugin {
  constructor(root: string, plan: readonly WechatAssetPackageOwner[], sourceRoot: string);
  outputForSource(source: string): string;
  filename(value: { filename: string; module?: any }): string;
  apply(compiler: any): void;
}
