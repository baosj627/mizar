import { babelParse } from '@vue/compiler-sfc';

// Build-time projections operate only on the framework's named browser leaves.
// The copied output contains ordinary ESM, with no runtime module flags or TS.
const leaves = new Set(['web-capture.mjs', 'web-image.mjs', 'web-system.mjs', 'image-task.mjs', 'image-codec.mjs']);
const parse = source => {
  try { return babelParse(source, { sourceType: 'module' }); }
  catch (error) { throw new Error(`Mizar Web projected source is invalid: ${error.message}\n${source.split('\n')[Math.max(0, (error.loc?.line ?? 1) - 1)] ?? ''}`, { cause: error }); }
};
function walk(node, visit, parent, key) {
  if (!node || typeof node !== 'object' || !node.type) return;
  if (visit(node, parent, key) === false) return;
  for (const [name, value] of Object.entries(node)) {
    if (['loc', 'comments', 'leadingComments', 'trailingComments', 'innerComments', 'tokens'].includes(name)) continue;
    if (Array.isArray(value)) for (const child of value) walk(child, visit, node, name);
    else if (value?.type) walk(value, visit, node, name);
  }
}
function nodes(source, predicate) {
  const found = []; walk(parse(source), (node, parent, key) => { if (predicate(node, parent, key)) found.push(node); }); return found;
}
function apply(source, edits) {
  const ordered = edits.sort((a, b) => a.start - b.start || b.end - a.end);
  let output = '', offset = 0;
  for (const edit of ordered) {
    if (edit.start < offset) throw new Error('Overlapping Mizar Web module projection');
    output += source.slice(offset, edit.start) + edit.text; offset = edit.end;
  }
  return output + source.slice(offset);
}
function one(source, predicate, message) {
  const matches = nodes(source, predicate);
  if (matches.length !== 1) throw new Error(`Mizar Web module source changed: ${message} (${matches.length})`);
  return matches[0];
}
const name = node => node?.type === 'Identifier' ? node.name : node?.type === 'StringLiteral' ? node.value : undefined;
const key = property => !property.computed ? name(property.key) : undefined;
const cut = (source, node) => source.slice(node.start, node.end);
const replace = (source, node, text) => apply(source, [{ start: node.start, end: node.end, text }]);
function removeVariables(source, names) {
  const edits = [];
  walk(parse(source), node => {
    if (node.type !== 'VariableDeclaration') return;
    const keep = node.declarations.filter(value => !names.includes(name(value.id)));
    if (keep.length === node.declarations.length) return;
    edits.push({ start: node.start, end: node.end, text: keep.length ? `${node.kind} ${keep.map(value => cut(source, value)).join(', ')};` : '' });
    return false;
  });
  return apply(source, edits);
}
function removeFunctions(source, names) {
  const matched = names.map(functionName => one(source, node => node.type === 'FunctionDeclaration' && name(node.id) === functionName, functionName));
  return apply(source, matched.map(node => ({ start: node.start, end: node.end, text: '' })));
}
function removeImports(source, modules) {
  return apply(source, nodes(source, node => node.type === 'ImportDeclaration' && modules.includes(node.source.value)).map(node => ({ start: node.start, end: node.end, text: '' })));
}
function objectWithout(source, object, removed, replacements = {}) {
  const text = object.properties.filter(property => !removed.includes(key(property))).map(property => Object.hasOwn(replacements, key(property)) ? `${JSON.stringify(key(property))}: ${replacements[key(property)]}` : cut(source, property)).join(',\n');
  return replace(source, object, `{${text}}`);
}
function declaredObject(source, identifier) {
  return one(source, node => node.type === 'VariableDeclarator' && name(node.id) === identifier && node.init?.type === 'ObjectExpression', identifier).init;
}
const operationIs = (node, operation) => node?.type === 'BinaryExpression' && node.operator === '===' && name(node.left) === 'operation' && node.right?.type === 'StringLiteral' && node.right.value === operation;
function removeOperationBranches(source, operations) {
  const edits = [];
  walk(parse(source), node => {
    if (node.type === 'IfStatement' && operations.some(operation => operationIs(node.test, operation))) {
      edits.push({ start: node.start, end: node.end, text: node.alternate ? cut(source, node.alternate) : '' }); return false;
    }
    if (node.type === 'ConditionalExpression' && operations.some(operation => operationIs(node.test, operation))) {
      edits.push({ start: node.start, end: node.end, text: cut(source, node.alternate) }); return false;
    }
  });
  return apply(source, edits);
}
function constantReferences(source, constants) {
  const edits = [];
  walk(parse(source), (node, parent, field) => {
    if (['ObjectPattern', 'ArrayPattern'].includes(node.type)) return false;
    if (node.type === 'VariableDeclarator' && Object.hasOwn(constants, name(node.id))) {
      edits.push({ start: node.init.start, end: node.init.end, text: String(constants[name(node.id)]) }); return false;
    }
    if (node.type === 'ObjectProperty' && node.shorthand && Object.hasOwn(constants, name(node.value))) {
      edits.push({ start: node.start, end: node.end, text: `${key(node)}: ${constants[name(node.value)]}` }); return false;
    }
    if (node.type !== 'Identifier' || !Object.hasOwn(constants, node.name)) return;
    if (field === 'id' || field === 'params' || parent?.type === 'ImportSpecifier' || parent?.type === 'ObjectPattern'
      || field === 'key' && !parent?.computed || field === 'property' && !parent?.computed) return;
    edits.push({ start: node.start, end: node.end, text: String(constants[node.name]) });
  });
  return apply(source, edits);
}
function simplify(source) {
  for (let pass = 0; pass < 24; pass++) {
    const edits = [];
    walk(parse(source), node => {
      if (node.type === 'IfStatement' && node.test.type === 'BooleanLiteral') {
        const selected = node.test.value ? node.consequent : node.alternate;
        edits.push({ start: node.start, end: node.end, text: selected ? cut(source, selected) : '' }); return false;
      }
      if (node.type === 'ConditionalExpression' && node.test.type === 'BooleanLiteral') {
        edits.push({ start: node.start, end: node.end, text: cut(source, node.test.value ? node.consequent : node.alternate) }); return false;
      }
      if (node.type === 'UnaryExpression' && node.operator === '!' && node.argument.type === 'BooleanLiteral') {
        edits.push({ start: node.start, end: node.end, text: String(!node.argument.value) }); return false;
      }
      if (node.type === 'LogicalExpression' && node.left.type === 'BooleanLiteral' && ['&&', '||'].includes(node.operator)) {
        const selected = node.operator === '&&' ? node.left.value ? node.right : node.left : node.left.value ? node.left : node.right;
        edits.push({ start: node.start, end: node.end, text: cut(source, selected) }); return false;
      }
    });
    if (!edits.length) return source;
    source = apply(source, edits);
  }
  throw new Error('Mizar Web projection did not converge');
}
function returnedFactoryObject(source, factory) {
  const fn = one(source, node => node.type === 'FunctionDeclaration' && name(node.id) === factory, factory);
  const result = fn.body.body.findLast(node => node.type === 'ReturnStatement' && node.argument?.type === 'ObjectExpression');
  if (!result) throw new Error('Mizar Web factory return changed: ' + factory); return result.argument;
}
const unavailable = `async () => { throw Object.assign(new Error('Capability is not included in this build'), { code: 'UNSUPPORTED' }); }`;
const compositionCaps = `{version:1,rect:false,image:false,path:false,text:false,pathCommands:false,pathFill:false,multipleContours:false,evenOddFill:false,measureText:false,globalAlpha:false,strokeStyle:false,transform:false,registeredFonts:false,coordinateSpace:'image-pixels',maxLayers:64,maxTextLength:1024,maxPathCommands:1024}`;

function projectCapture(source, flags) {
  if (!flags.camera && !flags.scan) return `// Generated shared picker ownership; capture leaves are excluded.\nexport const webCaptureSessions = new WeakMap();\nconst reject = ${unavailable};\nexport function createWebCaptureRuntime(){return {cameraSupported:false,videoSupported:false,scanSupported:false,chooseMedia:reject,scanCode:reject,cancel(){},dispose(){}};}\n`;
  if (!flags.scan) {
    source = constantReferences(source, { scan: false, scanSupported: false });
    source = simplify(source);
    source = removeVariables(source, ['barcodes', 'scanType', 'detect', 'schedule', 'setTorch']);
    source = objectWithout(source, returnedFactoryObject(source, 'createWebCaptureRuntime'), [], { scanSupported: 'false', scanCode: unavailable });
  }
  if (!flags.camera) {
    source = constantReferences(source, { scan: true, recordingVideo: false, videoSupported: false });
    source = simplify(source);
    // Only camera UI handlers encode/store media. The scanner uses the same
    // live video surface and exact cleanup owner, without photo/record leaves.
    source = removeImports(source, ['./web-video.mjs']);
    source = removeVariables(source, ['capture', 'stopRecording']);
    const edits = [];
    walk(parse(source), node => {
      if (['ObjectPattern', 'ArrayPattern'].includes(node.type)) return false;
      if (node.type === 'ExpressionStatement' && /^capture\.disabled\s*=|^stopRecording\./.test(cut(source, node))) { edits.push({ start: node.start, end: node.end, text: '' }); return false; }
      if (node.type === 'ObjectProperty' && node.shorthand && ['capture', 'stopRecording'].includes(key(node))) { edits.push({ start: node.start, end: node.end, text: `${key(node)}: undefined` }); return false; }
      if (node.type === 'VariableDeclarator' && name(node.id) === 'reservation') { edits.push({ start: node.init.start, end: node.init.end, text: 'undefined' }); return false; }
    });
    source = apply(source, edits);
    source = objectWithout(source, returnedFactoryObject(source, 'createWebCaptureRuntime'), [], { cameraSupported: 'false', videoSupported: 'false', chooseMedia: unavailable });
    const chrome = one(source, node => node.type === 'FunctionDeclaration' && name(node.id) === 'captureChrome', 'captureChrome');
    const object = chrome.body.body.findLast(node => node.type === 'ReturnStatement').argument;
    source = objectWithout(source, object, ['recording']);
  }
  return source.replace('// Decoding uses actual browser BarcodeDetector results, never a QR action router.', '// Source-projected browser capture owner.');
}
function projectImage(source, flags) {
  const disabled = [];
  if (!flags.scan) {
    disabled.push('scanImage');
    source = removeImports(source, ['./image-scan.mjs']);
    source = removeVariables(source, ['nativeScanner']);
    source = removeOperationBranches(source, ['scanImage']);
    source = removeFunctions(source, ['scanImageForCapture']);
  }
  if (!flags.imageProcessing) {
    disabled.push('compressImage', 'cropImage', 'composeImage');
    source = removeImports(source, ['./image-composition.mjs', './image-composition-canvas.mjs']);
    source = removeFunctions(source, ['compose']);
    source = removeOperationBranches(source, ['composeImage']);
    const metadata = one(source, node => node.type === 'FunctionDeclaration' && name(node.id) === 'getImageCompositionCapabilities', 'composition metadata');
    source = replace(source, metadata.body, `{if(disposed)return Promise.reject(imageFailure('CANCELLED','The exact Web image owner retired'));return Promise.resolve(${compositionCaps});}`);
    source = removeVariables(source, ['metadataActive', 'metadataCanvases', ...(!flags.scan ? ['canDecode'] : [])]);
    const task = one(source, node => node.type === 'CallExpression' && name(node.callee) === 'createImageTaskRuntime', 'image worker');
    const block = task.arguments[1].body.body.find(node => node.type === 'TryStatement').block;
    const end = flags.scan
      ? block.body.findIndex(node => node.type === 'IfStatement' && cut(source, node.test).includes("typeof canvas.toBlob"))
      : block.body.findIndex(node => node.type === 'IfStatement' && operationIs(node.test, 'getImageInfo')) + 1;
    if (end < 1) throw new Error('Mizar Web image worker boundary changed');
    const keep = block.body.slice(0, end).filter(node => !(node.type === 'IfStatement' && cut(source, node.test).includes("'compressImage'")));
    source = replace(source, block, `{${keep.map(node => cut(source, node)).join('\n')}throw imageFailure('UNSUPPORTED','Image rendering is not included in this build');}`);
  }
  if (disabled.length) source = objectWithout(source, declaredObject(source, 'supported'), [], Object.fromEntries(disabled.map(name => [name, 'false'])));
  if (!flags.imageProcessing) {
    const caps = one(source, node => node.type === 'AssignmentExpression' && cut(source, node.left) === 'supported.getImageCompositionCapabilities', 'image metadata availability');
    source = replace(source, caps.right, 'true');
  }
  const replacement = Object.fromEntries(disabled.map(name => [name, unavailable]));
  if (!flags.scan) replacement.scanImageForCapture = unavailable;
  source = objectWithout(source, returnedFactoryObject(source, 'createWebImageRuntime'), [], replacement);
  if (!flags.scan && !flags.imageProcessing) {
    const importCodec = one(source, node => node.type === 'ImportDeclaration' && node.source.value === './image-codec.mjs', 'metadata codec import');
    const specifiers = importCodec.specifiers.filter(specifier => !['imageLayout', 'paintImage'].includes(name(specifier.imported)));
    source = replace(source, importCodec, `import {${specifiers.map(specifier => cut(source, specifier)).join(',')}} from './image-codec.mjs';`);
  }
  return source;
}
function projectImageTask(source) {
  source = removeImports(source, ['./image-composition.mjs']);
  source = removeOperationBranches(source, ['composeImage', 'cropImage']);
  source = constantReferences(source, { producesFile: false });
  source = simplify(source);
  const owned = one(source, node => node.type === 'FunctionDeclaration' && name(node.id) === 'runOwned', 'shared image owner');
  return apply(source, [{ start: owned.body.start + 1, end: owned.body.start + 1, text: `\nif(['composeImage','compressImage','cropImage'].includes(operation))return Promise.reject(imageFailure('UNSUPPORTED','Image rendering is not included in this build'));\n` }]);
}
function projectSystem(source, flags) {
  if (!flags.svga) {
    source = objectWithout(source, declaredObject(source, 'supported'), [], { svgaCommand: 'false', svgaPlayback: 'false' });
    source = objectWithout(source, declaredObject(source, 'methods'), ['svgaCommand']);
  }
  if (!flags.scan) {
    source = objectWithout(source, declaredObject(source, 'supported'), [], { scanCode: 'false' });
    const capture = one(source, node => node.type === 'CallExpression' && name(node.callee) === 'createWebCaptureRuntime', 'system capture hooks');
    source = objectWithout(source, capture.arguments[1], ['scanAlbum']);
  }
  const removed = [...(!flags.camera ? ['capturePhoto', 'captureVideo'] : []), ...(!flags.scan ? ['scanCode', 'scanImage'] : []), ...(!flags.imageProcessing ? ['composeImage', 'compressImage', 'cropImage'] : [])];
  if (removed.length) source = objectWithout(source, declaredObject(source, 'methods'), removed);
  if (!flags.camera) {
    const route = one(source, node => node.type === 'IfStatement' && cut(source, node.test) === "sourceType.includes('camera')", 'media source routing');
    source = replace(source, route.consequent, `{fail('UNSUPPORTED','Camera capture is not included in this build');}`);
  }
  return source;
}
// 地图展示和外部导航不是同一项能力。复用原导航的校验、取消和前台限制。
function navigationOnly(source) {
  const operation = id => cut(source, one(source, node =>
    node.type === 'FunctionDeclaration' && name(node.id) === id, id));
  const supported = one(source, node => node.type === 'VariableDeclarator'
    && name(node.id) === 'navigationSupported', 'navigationSupported');
  return `import { sandboxFields, sandboxFailure } from './sandbox-files.mjs';
import { mapNavigationURL, snapshotMapNavigationWire } from './map-navigation-url.mjs';
export function createWebMapRuntime(browser) {
  const doc = browser?.document, ${cut(source, supported)};
  let disposed = false;
  const active = () => { if (disposed) throw sandboxFailure('CANCELLED', 'Map owner disposed'); };
  ${operation('navigateToLocation')}
  ${operation('cancelMapNavigation')}
  const reject = ${unavailable};
  return { supported: false, navigationSupported,
    subscribe() { active(); throw sandboxFailure('UNSUPPORTED', 'Map is disabled'); },
    methods: { navigateToLocation, cancelMapNavigation, cancelMap: reject, closeMapContext: reject },
    dispose() { disposed = true; }
  };
}`;
}

function flagsFor(enabled) {
  const flags = {};
  for (const name of ['camera', 'scan', 'imageProcessing', 'faceDetection', 'svga', 'map']) {
    if (enabled?.[name] !== undefined && typeof enabled[name] !== 'boolean') throw new Error('Mizar Web projection requires resolved boolean flags');
    flags[name] = enabled?.[name] !== false;
  }
  return flags;
}
export function shouldCopyWebMediaSource(destination, enabled) {
  const flags = flagsFor(enabled);
  return !(!flags.camera && destination === 'web-video.mjs'
    || !flags.scan && destination === 'image-scan.mjs'
    || !flags.map && destination === 'map-validation.mjs'
    || !flags.svga && ['svga-render-limits.mjs', 'svga-matte.mjs', 'svga-audio-timeline.mjs'].includes(destination)
    || !flags.imageProcessing && ['image-composition-canvas.mjs', 'image-composition.mjs', 'composition-stroke-style.mjs'].includes(destination));
}
export function projectWebMediaSource(destination, content, enabled) {
  const flags = flagsFor(enabled);
  // web-system 的静态导入必须仍可解析，但未开启的能力不注册元素、不引入实现。
  let stub;
  if (!flags.faceDetection && destination === 'web-face.mjs') stub = `
    const reject = ${unavailable};
    export function createWebFaceRuntime() {
      return { supported: { detectFaces: false, cancelFaceDetection: false },
        methods: { detectFaces: reject, cancelFaceDetection: reject }, dispose() {} };
    }`;
  if (!flags.svga && destination === 'web-svga.mjs') stub = 'export function installWebSvgaElement() {}';
  if (!flags.map && destination === 'web-map.mjs') stub = navigationOnly(content.toString());
  if (stub) {
    parse(stub);
    return Buffer.isBuffer(content) ? Buffer.from(stub) : stub;
  }
  if (!leaves.has(destination) || flags.camera && flags.scan && flags.imageProcessing && flags.svga) return content;
  const bytes = Buffer.isBuffer(content); let source = bytes ? content.toString('utf8') : String(content);
  if (destination === 'web-capture.mjs') source = projectCapture(source, flags);
  else if (destination === 'web-image.mjs') source = projectImage(source, flags);
  else if (destination === 'web-system.mjs') source = projectSystem(source, flags);
  else if (destination === 'image-task.mjs' && !flags.imageProcessing) source = projectImageTask(source);
  else if (destination === 'image-codec.mjs' && !flags.imageProcessing && !flags.scan) {
    const functions = ['imageLayout', 'paintImage'];
    source = apply(source, nodes(source, node => node.type === 'ExportNamedDeclaration' && functions.includes(name(node.declaration?.id))).map(node => ({ start: node.start, end: node.end, text: '' })));
  }
  parse(source); // A stale production boundary fails the build before copying.
  return bytes ? Buffer.from(source) : source;
}
