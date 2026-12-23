import { transformAutoImports } from './transform.mjs';
import { fileURLToPath } from 'node:url';

export default function mizarAutoImportLoader(source, inputMap) {
  this.cacheable(true);
  const callback = this.async();
  try {
    const { root } = this.getOptions();
    this.addDependency(fileURLToPath(new URL('../../packages/ui/src/index.ts', import.meta.url)));
    this.addDependency(fileURLToPath(new URL('./page-resources.mjs', import.meta.url)));
    const result = transformAutoImports(source, { root, filename: this.resourcePath, pageResources: true, development: this.mode === 'development' });
    callback(null, result?.code ?? source, result?.map ?? inputMap);
  } catch (error) { callback(error); }
}
