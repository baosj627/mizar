import { resolve } from 'node:path';
import { transformSfcRpx } from './sfc-rpx-transform.mjs';
export default function mizarRpxSfcLoader(source, inputMap) {
  this.cacheable(true);
  const callback = this.async();
  try {
    const { root, includeWidth } = this.getOptions();
    this.addDependency(resolve(root, 'packages/ui/src/render-style.ts'));
    this.addDependency(resolve(root, 'packages/ui/src/rpx-value.mjs'));
    this.addDependency(resolve(root, 'packages/ui/src/use-rpx-renderer.ts'));
    const result = transformSfcRpx(source, { root, filename: this.resourcePath, includeWidth });
    callback(null, result?.code ?? source, result?.map ?? inputMap);
  } catch (error) { callback(error); }
}
