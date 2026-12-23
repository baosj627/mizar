import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import config from '../mizar.config.ts';
import { prepareTabBar } from './prepare-tabbar.mjs';
import { normalizeRouteStackPolicy } from '../packages/core/src/route-stack-policy.ts';

/** Both renderers consume the same route manifest and actual page source. */
export async function prepareLynx(root, application = config) {
  const directory = resolve(root, '.generated/lynx');
  const imports = application.pages.map((page, index) => {
    const source = relative(directory, resolve(root, 'src/pages', page.source)).replaceAll('\\', '/');
    return `import Page${index} from ${JSON.stringify(source)};`;
  });
  const routes = application.pages.map((page, index) => {
    const descriptor = Object.getOwnPropertyDescriptor(page, 'stack');
    if (descriptor && !('value' in descriptor)) throw new Error('Page stack policy must be a data property');
    const policy = descriptor?.value;
    return `  { path: ${JSON.stringify(page.path)}, title: ${JSON.stringify(page.title)}, component: Page${index}${policy === undefined ? '' : `, stack: ${JSON.stringify(normalizeRouteStackPolicy(policy))} as const`} }`;
  });
  // Resolve the complete route declaration before publishing the new menu.
  await prepareTabBar(root, 'lynx', application);
  await mkdir(directory, { recursive: true });
  await writeFile(resolve(directory, 'routes.ts'), `${imports.join('\n')}\nexport const routes = [\n${routes.join(',\n')}\n];\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await prepareLynx(resolve(fileURLToPath(new URL('..', import.meta.url))));
}
