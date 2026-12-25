import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Configuration-only regression checks. These do not execute lifecycle scripts,
// resolve installed packages, or claim that any compiler/native binary works.
const rootPackage = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const workspaceText = await readFile(new URL('../pnpm-workspace.yaml', import.meta.url), 'utf8');
const vuePins = Object.fromEntries([
  'compiler-core', 'compiler-dom', 'compiler-sfc', 'runtime-core',
  'runtime-dom', 'reactivity', 'shared'
].map(name => [`@vue/${name}`, '3.5.48']));
const babelPins = { '@babel/helpers': '7.29.20', '@babel/runtime': '7.29.20', '@babel/runtime-corejs3': '7.29.20' };
const buildPolicy = {
  'appium-ios-tuntap@3.1.3': false,
  '@swc/core@1.3.96 || 1.16.32': true,
  'esbuild@0.21.5 || 0.28.2': true,
  '@parcel/watcher': false,
  '@tarojs/binding': false,
  '@tarojs/cli': false,
  'core-js': false,
  'core-js-pure': false
};

/** Deliberately small, fail-closed parser for this controlled configuration.
 * Supports two-space maps, scalar lists, quoted strings and literal booleans;
 * rejects aliases/tags/merge keys, duplicate keys and implicit YAML coercions.
 * It is a test helper, not a general YAML loader or pnpm's configuration parser.
 */
function parseWorkspace(text) {
  function withoutComment(line) {
    let quote = '';
    for (let index = 0; index < line.length; index += 1) {
      const char = line[index];
      if (quote === '"' && char === '\\') { index += 1; continue; }
      if (quote === "'" && char === "'" && line[index + 1] === "'") { index += 1; continue; }
      if (quote) { if (char === quote) quote = ''; }
      else if (char === "'" || char === '"') quote = char;
      else if (char === '#' && (index === 0 || /\s/.test(line[index - 1]))) return line.slice(0, index).trimEnd();
    }
    assert.equal(quote, '', 'unterminated YAML string');
    return line.trimEnd();
  }
  function scalar(value) {
    if (value === 'true') return true;
    if (value === 'false') return false;
    if (/^'(?:[^']|'')*'$/.test(value)) return value.slice(1, -1).replaceAll("''", "'");
    if (/^"(?:[^"\\]|\\.)*"$/.test(value)) return JSON.parse(value);
    assert.ok(!/^[*&!]/.test(value), 'YAML aliases, anchors and tags are not allowed');
    assert.match(value, /^[A-Za-z0-9@_./*<>=|+-]+(?: +[A-Za-z0-9@_./*<>=|+-]+)*$/, 'unsupported YAML scalar');
    assert.ok(!/^(?:null|yes|no|on|off)$/i.test(value), 'implicit YAML coercion is not allowed');
    return value;
  }
  function separator(value) {
    let quote = '';
    for (let index = 0; index < value.length; index += 1) {
      const char = value[index];
      if (quote === '"' && char === '\\') { index += 1; continue; }
      if (quote === "'" && char === "'" && value[index + 1] === "'") { index += 1; continue; }
      if (quote) { if (char === quote) quote = ''; }
      else if (char === "'" || char === '"') quote = char;
      else if (char === ':' && (index + 1 === value.length || value[index + 1] === ' ')) return index;
    }
    return -1;
  }
  const lines = text.split(/\r?\n/).map((raw, index) => {
    assert.ok(!raw.includes('\t'), `YAML tabs at line ${index + 1}`);
    const value = withoutComment(raw);
    return { indent: value.length - value.trimStart().length, value: value.trimStart(), line: index + 1 };
  }).filter(line => line.value);
  let cursor = 0;
  function block(indent) {
    assert.equal(lines[cursor]?.indent, indent, 'unexpected YAML indentation');
    const list = lines[cursor].value.startsWith('- ');
    const result = list ? [] : {};
    while (cursor < lines.length && lines[cursor].indent === indent) {
      const item = lines[cursor++];
      assert.equal(item.value.startsWith('- '), list, 'mixed YAML map/list');
      if (list) result.push(scalar(item.value.slice(2).trim()));
      else {
        const colon = separator(item.value);
        assert.ok(colon > 0, `invalid YAML mapping at line ${item.line}`);
        const key = scalar(item.value.slice(0, colon));
        assert.equal(typeof key, 'string');
        assert.ok(!['__proto__', 'constructor', 'prototype'].includes(key), 'unsafe YAML mapping key');
        assert.ok(!Object.hasOwn(result, key), `duplicate YAML mapping key ${key}`);
        const value = item.value.slice(colon + 1).trim();
        result[key] = value ? scalar(value) : block(indent + 2);
      }
      assert.ok(cursor === lines.length || lines[cursor].indent <= indent, 'unexpected YAML child');
    }
    return result;
  }
  const result = block(0);
  assert.equal(cursor, lines.length, 'unconsumed YAML content');
  return result;
}

function assertPolicy(config, manifest = rootPackage) {
  assert.deepEqual(Object.keys(config).sort(), [
    'packages', 'linkWorkspacePackages', 'hoistWorkspacePackages', 'publicHoistPattern',
    'overrides', 'packageExtensions', 'patchedDependencies', 'strictDepBuilds', 'strictPeerDependencies', 'allowBuilds'
  ].sort(), 'no unreviewed script, peer, or hoisting escape hatches');
  assert.deepEqual(config.packages, ['packages/*', 'plugins/*']);
  assert.deepEqual(manifest.workspaces, config.packages);
  assert.equal(config.linkWorkspacePackages, true);
  assert.equal(config.hoistWorkspacePackages, true);
  assert.deepEqual(config.publicHoistPattern, ['@mizar/*']);
  assert.deepEqual(config.packageExtensions, {
    '@tarojs/plugin-doctor@0.0.13': { dependencies: { '@eslint/eslintrc': '3.3.7', '@eslint/js': '10.0.1', '@eslint/compat': '2.1.1' } },
    '@tarojs/helper@4.3.3': { dependencies: { pirates: '4.0.7', 'source-map-support': '0.5.21' } }
  });
  assert.deepEqual(config.patchedDependencies, {
    '@rsbuild/core@1.7.5': 'patches/@rsbuild__core-CVE-2026-10144.patch',
    '@rsbuild/core@1.7.6': 'patches/@rsbuild__core-CVE-2026-10144.patch',
    '@tarojs/plugin-doctor@0.0.13': 'patches/@tarojs__plugin-doctor@0.0.13.patch',
    'scss-bundle@3.1.2': 'patches/scss-bundle@3.1.2.patch',
    'less@3.13.1': 'patches/less@3.13.1.patch',
    'miniprogram-compiler@0.2.3': 'patches/miniprogram-compiler@0.2.3.patch',
    '@tarojs/helper@4.3.3': 'patches/@tarojs__helper@4.3.3.patch',
    '@best-shot/webpack-chain@8.1.15': 'patches/@best-shot__webpack-chain@8.1.15.patch',
    'download@7.1.0': 'patches/download@7.1.0.patch',
    'download-git-repo@3.0.2': 'patches/download-git-repo@3.0.2.patch',
    'latest-version@5.1.0': 'patches/latest-version@5.1.0.patch',
    'miniprogram-automator@0.13.0': 'patches/miniprogram-automator@0.13.0.patch',
    '@tarojs/webpack5-runner@4.3.3': 'patches/@tarojs__webpack5-runner@4.3.3.patch'
  });
  assert.equal(config.strictDepBuilds, true);
  assert.equal(config.strictPeerDependencies, true);
  assert.deepEqual(config.allowBuilds, buildPolicy, 'only audited exact native versions may run scripts');
  assert.deepEqual(manifest.overrides, { ...vuePins, ...babelPins });
  assert.deepEqual(config.overrides, {
    ...vuePins,
    ...babelPins,
    'css-minimizer-webpack-plugin@7.0.2>postcss': '8.5.28',
    '@lynx-js/rspeedy>@rsdoctor/rspack-plugin': '1.6.5',
    '@lynx-js/web-elements>dompurify': '3.5.1',
    '@tarojs/components>swiper': '12.1.2',
    'cross-spawn@7': '7.1.1',
    'websocket-driver@0.7': '0.8.3',
    'download@7.1.0>decompress': 'npm:@xhmikosr/decompress@11.1.4',

    'shell-quote@1.10.0': '1.12.0',
    'ws@6': '6.2.7',
    'ws@8': '8.23.4',
    'node-forge@1': '1.4.4',
    'qs@6': '6.16.1',
    'body-parser@1': '1.20.9',
    'http-proxy-middleware@2': '2.0.12',
    'lodash@4': '4.18.1',
    'follow-redirects@1': '1.16.2',
    'joi@17': '17.13.9',
    'engine.io@6': '6.6.13',
    'markdown-it@14': '14.3.3',
    '@tarojs/cli>adm-zip': '0.6.1',
    'axios@1': '1.23.0',
    'sockjs>uuid': '11.1.1',
    'serialize-javascript@6': '7.1.6',
    'fast-uri@3': '3.1.9',
    'probe-image-size@7': '7.5.0',
    'semver@5': '5.7.3',
    'semver@6': '6.3.2',
    'semver@7': '7.8.6',
    'postcss-selector-parser@6': '6.1.6',
    'postcss-selector-parser@7': '7.2.1',
    'miniprogram-simulate>postcss': '8.5.35',
    '@tarojs/plugin-doctor@0.0.13>eslint': '10.17.0',
    '@tarojs/webpack5-runner@4.3.3>jsdom': '29.1.1',
    'scss-bundle@3.1.2>@types/glob': '-',
    'scss-bundle@3.1.2>@types/sass': '-',
    'scss-bundle@3.1.2>globs': 'npm:glob@14.0.6',
    'miniprogram-compiler@0.2.3>glob': '14.0.6',
    'less@3.13.1>image-size': '2.4.0',
    '@tarojs/webpack5-runner@4.3.3>webpack-chain': 'npm:@best-shot/webpack-chain@8.1.15',
    '@tarojs/taro@4.3.3>webpack-chain': '8.1.15',
    '@tarojs/helper@4.3.3>@swc/register': '-',
    '@tarojs/helper>esbuild': '0.28.2',
    '@tarojs/webpack5-runner>esbuild': '0.28.2',
    '@tarojs/webpack5-runner@4.3.3>webpack': '5.114.3',
    '@tarojs/taro-loader@4.3.3>webpack': '5.114.3',
    '@tarojs/webpack5-prebundle@4.3.3>webpack': '5.114.3',
    '@tarojs/taro@4.3.3>webpack-dev-server': '5.2.7',
    '@tarojs/webpack5-runner@4.3.3>webpack-dev-server': '5.2.7',
    '@tarojs/webpack5-runner@4.3.3>html-minifier': '5.6.1',
    'miniprogram-automator@0.13.0>jimp': '2.3.1',
    'download-git-repo@3.0.2>git-clone': '-',
    'download-git-repo@3.0.2>rimraf': '-',
    'download@7.1.0>got': '11.8.6',
    'latest-version@5.1.0>package-json': '10.0.1',
    '@tarojs/webpack5-runner@4.3.3>webpackbar': '7.0.0',
    'miniprogram-automator@0.13.0>debug': '4.4.3',
    'glob@10': '14.0.6',
    'glob@13': '14.0.6',
    'minimatch@10': '11.0.22',
    'renderkid>css-select': '7.0.0',
    'svgo>css-select': '7.0.0',
    'renderkid>htmlparser2': '12.0.0',
    '@rsbuild/plugin-check-syntax>htmlparser2': '12.0.0',
    'svgo>css-what': '8.1.0',
    'vue-lynx@0.5.1>@lynx-js/css-extract-webpack-plugin': '0.7.0'
  }, 'only the reviewed parent-specific peer providers may change');
  assert.ok(!Object.hasOwn(config.overrides, 'postcss'), 'do not globally replace the application PostCSS');
  assert.ok(!Object.hasOwn(config.overrides, '@lynx-js/template-webpack-plugin'), 'do not replace vue-lynx private template');
  assert.equal(manifest.devDependencies.postcss, '8.5.35');
}

const config = parseWorkspace(workspaceText);

test('pnpm configuration is version-pinned and enforces the supported Node releases', () => {
  assert.equal(rootPackage.packageManager, 'pnpm@11.21.0');
  assert.equal(rootPackage.engines.pnpm, '>=11.21 <12');
  assert.equal(rootPackage.engines.node, '^22.22.3 || ^24.15.0');
  assert.equal(rootPackage.private, true);
});

test('workspace, Vue pins, targeted peer providers, and lifecycle allowlist are explicit configuration', () => {
  assertPolicy(config);
});

test('original renderer and compiler pins cannot silently drift during package-manager migration', () => {
  const dependencies = {
    '@lynx-js/web-core': '0.31.0', '@tarojs/components': '4.3.3', '@tarojs/runtime': '4.3.3',
    '@tarojs/shared': '4.3.3', '@tarojs/taro': '4.3.3', 'lunar-javascript': '1.7.9',
    vue: '3.5.48', 'vue-lynx': '0.5.1'
  };
  const development = {
    '@babel/core': '7.29.21', '@lynx-js/rspeedy': '0.14.5', '@rsbuild/core': '1.7.6',
    '@rsbuild/plugin-sass': '1.5.3', '@rsbuild/plugin-vue': '1.2.9', '@rspack/core': '1.7.12',
    '@swc/core': '1.16.32', '@tarojs/cli': '4.3.3', '@tarojs/plugin-framework-vue3': '4.3.3', '@tarojs/plugin-platform-weapp': '4.3.3',
    '@tarojs/webpack5-runner': '4.3.3', '@types/node': '22.20.8', '@vue/babel-plugin-jsx': '1.5.0',
    '@vue/compiler-dom': '3.5.48', '@vue/compiler-sfc': '3.5.48', 'babel-preset-taro': '4.3.3',
    json5: '2.2.3', 'magic-string': '1.5.3', 'miniprogram-automator': '0.13.0',
    postcss: '8.5.35', sass: '1.109.0', typescript: '5.9.3', 'vue-tsc': '3.4.4', webpack: '5.114.3'
  };
  for (const [name, version] of Object.entries(dependencies)) assert.equal(rootPackage.dependencies[name], version, name);
  for (const [name, version] of Object.entries(development)) assert.equal(rootPackage.devDependencies[name], version, name);
});

test('the eight base private manifests have exact in-repository dependency identities, not registry aliases', async () => {
  const sources = {
    '@mizar/core': 'packages/core', '@mizar/adapters': 'packages/adapters', '@mizar/vue': 'packages/vue',
    '@mizar/ui': 'packages/ui', '@mizar/plugin-sdk': 'packages/plugin-sdk',
    '@mizar/plugin-app-info': 'plugins/app-info', '@mizar/plugin-request': 'plugins/request', '@mizar/plugin-tasks': 'plugins/tasks'
  };
  const edges = [];
  for (const [name, source] of Object.entries(sources)) {
    const manifest = JSON.parse(await readFile(new URL(`../${source}/package.json`, import.meta.url), 'utf8'));
    assert.equal(manifest.name, name);
    assert.equal(manifest.private, true);
    assert.equal(manifest.version, '0.1.0');
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
      for (const [dependency, version] of Object.entries(manifest[field] || {})) {
        if (!dependency.startsWith('@mizar/')) continue;
        assert.ok(Object.hasOwn(sources, dependency), `unknown local package ${dependency}`);
        assert.ok(version === '0.1.0' || version === 'workspace:*', `${name} must resolve ${dependency} locally at 0.1.0`);
        edges.push(`${name}>${dependency}`);
      }
    }
  }
  assert.deepEqual(edges.sort(), [
    '@mizar/adapters>@mizar/core', '@mizar/plugin-sdk>@mizar/core',
    '@mizar/ui>@mizar/core', '@mizar/ui>@mizar/vue',
    '@mizar/plugin-app-info>@mizar/core', '@mizar/plugin-app-info>@mizar/plugin-sdk',
    '@mizar/plugin-request>@mizar/core', '@mizar/plugin-request>@mizar/plugin-sdk'
  ].sort());
});

test('the real root type-only template import has a direct pinned provider rather than stale npm hoisting', async () => {
  const source = await readFile(new URL('../toolchains/lynx/native-touch-config.ts', import.meta.url), 'utf8');
  assert.match(source, /import type \{ TemplateHooks \} from '@lynx-js\/template-webpack-plugin';/);
  assert.equal(rootPackage.devDependencies['@lynx-js/template-webpack-plugin'], '0.17.0');
  assert.match(source, /api\.useExposed<ExposedTemplatePlugin>/);
  assert.doesNotMatch(source, /import (?!type\b)[^\n]*from ['"]@lynx-js\/template-webpack-plugin/);
});

test('root tooling and copied SDK assets have explicit pins matching the actual adapter owner', async () => {
  const directTools = {
    '@lynx-js/template-webpack-plugin': '0.17.0', '@lynx-js/tasm': '0.0.58',
    esbuild: '0.28.2', cssnano: '10.2.0', 'vue-loader': '17.4.2', terser: '5.51.4',
    '@vue/runtime-core': '3.5.48', acorn: '8.19.2', pngjs: '7.0.0',
    '@lynx-js/web-elements': '0.12.22', '@tarojs/helper': '4.3.3',
    saxes: '6.0.0', xmlchars: '2.2.0', ws: '8.23.4'
  };
  for (const [name, version] of Object.entries(directTools)) assert.equal(rootPackage.devDependencies[name], version, name);
  const adapter = JSON.parse(await readFile(new URL('../packages/adapters/package.json', import.meta.url), 'utf8'));
  const bundler = await readFile(new URL('../lynx.config.ts', import.meta.url), 'utf8');
  const copied = {
    '@mediapipe/tasks-vision': '0.10.35', '@noble/ciphers': '2.5.0', jsqr: '1.4.0',
    leaflet: '1.9.4', pako: '3.0.3', svga: '2.1.1'
  };
  for (const [name, version] of Object.entries(copied)) {
    assert.equal(adapter.dependencies[name], version, `adapter-owned ${name}`);
    assert.equal(rootPackage.devDependencies[name], version, `root copy provider ${name}`);
    assert.ok(bundler.includes(`./node_modules/${name}/`), `${name} really has a root copy consumer`);
  }
});

test('typecheck source preparation declares both renderer outputs without requiring a WeChat build', async () => {
  assert.equal(rootPackage.scripts.typecheck, 'node scripts/typecheck.mjs');
  assert.doesNotMatch(rootPackage.scripts.typecheck, /build:mp-weixin|prepare-taro\.mjs/);
  const dispatcher = await readFile(new URL('../scripts/typecheck.mjs', import.meta.url), 'utf8');
  assert.match(dispatcher, /await run\(process\.execPath, \['scripts\/prepare-typecheck\.mjs'\]\)/);
  const source = await readFile(new URL('../scripts/prepare-typecheck.mjs', import.meta.url), 'utf8');
  const lynx = await readFile(new URL('../scripts/prepare-lynx.mjs', import.meta.url), 'utf8');
  assert.match(source, /await prepareLynx\(root\);/);
  assert.match(source, /await prepareTabBar\(root, 'taro', config\);/);
  assert.match(lynx, /await prepareTabBar\(root, 'lynx', application\);/);
  assert.match(lynx, /\.generated\/lynx/);
  assert.doesNotMatch(source, /prepareTaro|project\.config|openWechat|stageHosts|spawn\(|exec\(|fetch\(/);
});

test('configuration guard rejects broad approval, workspace registry drift and global peer/hoist workarounds', () => {
  const mutations = [
    candidate => { candidate.allowBuilds['@swc/core'] = true; },
    candidate => { delete candidate.allowBuilds['@swc/core@1.3.96 || 1.16.32']; candidate.allowBuilds['@swc/core@^1.3.96'] = true; },
    candidate => { candidate.allowBuilds['esbuild@0.21.5 || 0.28.2'] = 'true'; },
    candidate => { candidate.allowBuilds['@tarojs/cli'] = true; },
    candidate => { candidate.strictDepBuilds = false; },
    candidate => { candidate.strictPeerDependencies = false; },
    candidate => { candidate.dangerouslyAllowAllBuilds = true; },
    candidate => { candidate.ignoreScripts = true; },
    candidate => { candidate.peerDependencyRules = { ignoreMissing: ['*'] }; },
    candidate => { candidate.publicHoistPattern = ['*']; },
    candidate => { candidate.linkWorkspacePackages = false; },
    candidate => { candidate.packages = ['packages/*']; },
    candidate => { candidate.overrides['@vue/runtime-core'] = '3.5.43'; },
    candidate => { candidate.overrides.postcss = '8.5.28'; },
    candidate => { candidate.overrides['@lynx-js/template-webpack-plugin'] = '0.11.2'; },
    candidate => { candidate.overrides['vue-lynx@0.5.1>@lynx-js/css-extract-webpack-plugin'] = '0.7.1'; },
    candidate => { candidate.packageExtensions = { '@lynx-js/css-extract-webpack-plugin@0.7.1': { dependencies: { '@lynx-js/template-webpack-plugin': '0.11.2' } } }; }
  ];
  for (const mutate of mutations) {
    const candidate = structuredClone(config);
    mutate(candidate);
    assert.throws(() => assertPolicy(candidate));
  }
});

test('controlled YAML parser rejects duplicate keys, anchors, tags, merges and implicit booleans', () => {
  for (const value of [
    `${workspaceText}\nallowBuilds:\n  esbuild: true\n`,
    'packages: &all\n  - packages/*\n',
    'packages: *all\n',
    'allowBuilds:\n  <<: *all\n',
    'strictDepBuilds: !!bool true\n',
    'strictDepBuilds: yes\n',
    'packages:\n\t- packages/*\n'
  ]) assert.throws(() => parseWorkspace(value));
  assert.deepEqual(parseWorkspace("allowBuilds:\n  'esbuild@0.21.5 || 0.28.2': true # reviewed\n"), {
    allowBuilds: { 'esbuild@0.21.5 || 0.28.2': true }
  });
});
