/* Fixed local rich-text document. Bounded text/PNG delta; no URL loader, evaluator,
 * persistence, hardware bridge, arbitrary HTML insertion or execCommand. */
(function () {
  'use strict';
  var editor = document.getElementById('editor'), toolbar = document.getElementById('toolbar');
  var status = document.getElementById('status'), counter = document.getElementById('counter');
  var finish = document.getElementById('finish'), undoButton = document.getElementById('undo'), redoButton = document.getElementById('redo');
  var linkPanel = document.getElementById('link-panel'), linkURL = document.getElementById('link-url'), linkText = document.getElementById('link-text');
  var linkApply = document.getElementById('link-apply'), linkCancel = document.getElementById('link-cancel');
  if (!editor || !toolbar || !status || !counter || !finish || !undoButton || !redoButton) return;
  var channel = window.MizarWebViewChannel, alive = true, composing = false, finishPending = false;
  var ops = [], revision = 0, selected = {start: 0, end: 0}, pendingMarks = null, pendingBlock = null, undo = [], redo = [], seen = new Set(), subscriptions = [], stopMessage;
  var operations = ['getContents', 'setContents', 'insertText', 'insertLink', 'insertImage', 'format', 'removeFormat', 'getSelection', 'setSelection', 'undo', 'redo'];
  var pendingImage = null;
  var fontFamilies = {'system-sans': 'system-ui,sans-serif', 'system-serif': 'ui-serif,serif', monospace: 'ui-monospace,monospace'};
  var inlineFormats = ['fontSize', 'fontFamily', 'backgroundColor'];
  var blockFormats = ['heading', 'align', 'list', 'indent'];
  function blockValue(key, value) {
    if (key === 'heading' ? !Number.isSafeInteger(value) || value < 1 || value > 3 : key === 'indent' ? !Number.isSafeInteger(value) || value < 1 || value > 4 : key === 'align' ? ['left', 'center', 'right', 'justify'].indexOf(value) < 0 : ['bullet', 'ordered'].indexOf(value) < 0) fail('INVALID_ARGUMENT'); return value;
  }
  function fontSize(value) { if (!Number.isSafeInteger(value) || value < 8 || value > 72) fail('INVALID_ARGUMENT'); return value; }
  function fontFamily(value) { if (typeof value !== 'string' || !Object.prototype.hasOwnProperty.call(fontFamilies, value)) fail('INVALID_ARGUMENT'); return value; }
  function colorValue(value) { if (typeof value !== 'string' || !/^#[a-fA-F0-9]{6}$/.test(value)) fail('INVALID_ARGUMENT'); return value.toLowerCase(); }

  function fail(code) { throw Object.assign(new Error('Local editor operation could not complete'), {code: code}); }
  function utf8(text) {
    if (typeof text !== 'string') fail('INVALID_ARGUMENT');
    var count = 0;
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      if (code < 128) count++; else if (code < 2048) count += 2;
      else if (code >= 55296 && code <= 56319) { var low = text.charCodeAt(++i); if (!(low >= 56320 && low <= 57343)) fail('INVALID_ARGUMENT'); count += 4; }
      else if (code >= 56320 && code <= 57343) fail('INVALID_ARGUMENT'); else count += 3;
    }
    return count;
  }
  function fields(input, keys, required) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('INVALID_ARGUMENT');
    var prototype = Object.getPrototypeOf(input), constructor = prototype && Object.getOwnPropertyDescriptor(prototype, 'constructor');
    var name = constructor && 'value' in constructor && typeof constructor.value === 'function' && Object.getOwnPropertyDescriptor(constructor.value, 'name');
    if (prototype !== null && !(Object.getPrototypeOf(prototype) === null && name && 'value' in name && name.value === 'Object')) fail('INVALID_ARGUMENT');
    var result = Object.create(null);
    Reflect.ownKeys(input).forEach(function (key) {
      var property = Object.getOwnPropertyDescriptor(input, key);
      if (typeof key !== 'string' || keys.indexOf(key) < 0 || !property || !('value' in property) || !property.enumerable) fail('INVALID_ARGUMENT');
      result[key] = property.value;
    });
    (required || []).forEach(function (key) { if (!Object.prototype.hasOwnProperty.call(result, key)) fail('INVALID_ARGUMENT'); });
    return result;
  }
  /* Mirrors packages/core/src/editor-image.ts, with cross-runtime fixtures.
   * Local data: authority is already allowed by the sealed CSP. No new file,
   * origin, browser URL or dynamic resource is granted to this document. */
  function image(input) {
    var descriptors = fields(input, ['base64', 'assetId', 'mimeType', 'size', 'width', 'height', 'alt']);
    if (descriptors.assetId !== undefined) {
      var asset = fields(input, ['assetId', 'mimeType', 'size', 'width', 'height', 'alt'], ['assetId', 'mimeType', 'size', 'width', 'height', 'alt']);
      if (typeof asset.assetId !== 'string' || !/^editor-asset-[a-f0-9]{32}$/.test(asset.assetId) || ['image/png', 'image/jpeg'].indexOf(asset.mimeType) < 0 ||
          !Number.isSafeInteger(asset.size) || asset.size < 1 || asset.size > 8388608 || !Number.isSafeInteger(asset.width) || !Number.isSafeInteger(asset.height) || asset.width < 1 || asset.height < 1 || asset.width > 4096 || asset.height > 4096 || asset.width * asset.height > 16777216 ||
          typeof asset.alt !== 'string' || /[\u0000-\u001f\u007f-\u009f]/.test(asset.alt) || utf8(asset.alt) > 256) fail('INVALID_ARGUMENT');
      return {assetId: asset.assetId, mimeType: asset.mimeType, size: asset.size, width: asset.width, height: asset.height, alt: asset.alt};
    }
    var raw = fields(input, ['base64', 'width', 'height', 'alt'], ['base64', 'width', 'height', 'alt']);
    if (typeof raw.base64 !== 'string' || raw.base64.length > 21848 || raw.base64.length % 4 ||
        typeof raw.alt !== 'string' || /[\u0000-\u001f\u007f-\u009f]/.test(raw.alt) || utf8(raw.alt) > 256 ||
        !Number.isSafeInteger(raw.width) || !Number.isSafeInteger(raw.height) || raw.width < 1 || raw.height < 1 || raw.width > 256 || raw.height > 256) fail('INVALID_ARGUMENT');
    var alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', padding = raw.base64.endsWith('==') ? 2 : raw.base64.endsWith('=') ? 1 : 0;
    for (var n = 0; n < raw.base64.length - padding; n++) if (alphabet.indexOf(raw.base64[n]) < 0) fail('INVALID_ARGUMENT');
    if (padding && (raw.base64.length < 4 || (alphabet.indexOf(raw.base64[raw.base64.length - padding - 1]) & (padding === 2 ? 15 : 3)))) fail('INVALID_ARGUMENT');
    var size = raw.base64.length / 4 * 3 - padding, bytes = new Uint8Array(size), offset = 0;
    if (size < 57 || size > 16384) fail('INVALID_ARGUMENT');
    for (n = 0; n < raw.base64.length; n += 4) {
      var bits = (alphabet.indexOf(raw.base64[n]) << 18) | (alphabet.indexOf(raw.base64[n + 1]) << 12) | (Math.max(0, alphabet.indexOf(raw.base64[n + 2])) << 6) | Math.max(0, alphabet.indexOf(raw.base64[n + 3]));
      for (var part = 0; part < 3; part++) { if (part > 0 && raw.base64[n + part + 1] === '=') break; bytes[offset++] = (bits >>> (16 - part * 8)) & 255; }
    }
    var view = new DataView(bytes.buffer);
    if (view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a) fail('INVALID_ARGUMENT');
    var at = 8, color = -1, palette = 0, header = false, transparency = false, imageData = false, dataEnded = false, compressedBytes = 0, ended = false;
    while (at + 12 <= bytes.length) {
      var length = view.getUint32(at), body = at + 8, end = body + length, crc = 0xffffffff;
      if (length > bytes.length - at - 12) fail('INVALID_ARGUMENT');
      for (n = at + 4; n < end; n++) { crc ^= bytes[n]; for (var bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
      if (((crc ^ 0xffffffff) >>> 0) !== view.getUint32(end)) fail('INVALID_ARGUMENT');
      var name = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
      if (!/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(name) || ['acTL', 'fcTL', 'fdAT'].indexOf(name) >= 0 || (!header && name !== 'IHDR')) fail('INVALID_ARGUMENT');
      if (name === 'IHDR') {
        if (header || at !== 8 || length !== 13 || view.getUint32(body) !== raw.width || view.getUint32(body + 4) !== raw.height || bytes[body + 8] !== 8 ||
            [0, 2, 3, 4, 6].indexOf(bytes[body + 9]) < 0 || bytes[body + 10] !== 0 || bytes[body + 11] !== 0 || [0, 1].indexOf(bytes[body + 12]) < 0) fail('INVALID_ARGUMENT');
        color = bytes[body + 9]; header = true;
      } else if (name === 'PLTE') {
        if (palette || imageData || transparency || [0, 4].indexOf(color) >= 0 || length < 3 || length > 768 || length % 3) fail('INVALID_ARGUMENT'); palette = length / 3;
      } else if (name === 'tRNS') {
        if (transparency || imageData || [4, 6].indexOf(color) >= 0 || (color === 3 ? !palette || length < 1 || length > palette : color === 0 ? length !== 2 || view.getUint16(body) > 255 : color === 2 ? length !== 6 || view.getUint16(body) > 255 || view.getUint16(body + 2) > 255 || view.getUint16(body + 4) > 255 : true)) fail('INVALID_ARGUMENT'); transparency = true;
      } else if (name === 'IDAT') {
        if (dataEnded || (color === 3 && !palette)) fail('INVALID_ARGUMENT'); imageData = true; compressedBytes += length;
      } else if (name === 'IEND') {
        if (length !== 0 || !imageData || compressedBytes === 0 || end + 4 !== bytes.length) fail('INVALID_ARGUMENT'); ended = true; at = end + 4; break;
      } else if (name[0] === name[0].toUpperCase()) fail('INVALID_ARGUMENT');
      if (imageData && name !== 'IDAT') dataEnded = true; at = end + 4;
    }
    if (!ended || at !== bytes.length) fail('INVALID_ARGUMENT');
    return {base64: raw.base64, width: raw.width, height: raw.height, alt: raw.alt};
  }
  function imageSource(picture, exported) { return picture.assetId ? exported ? 'mizar-editor-asset:' + picture.assetId : './_editor-image/' + picture.assetId : 'data:image/png;base64,' + picture.base64; }
  function runText(run) { return typeof run.insert === 'string' ? run.insert : '\ufffc'; }
  function cloneRun(run) { if (typeof run.insert !== 'string') return {insert: {image: Object.assign({}, run.insert.image)}}; var copy = {insert: run.insert}; if (run.attributes) copy.attributes = Object.assign({}, run.attributes); return copy; }
  function appendRun(output, run, attrs) { if (typeof run.insert === 'string') append(output, run.insert, attrs === undefined ? run.attributes : attrs); else output.push(cloneRun(run)); }
  function link(value, canonical) {
    if (typeof value !== 'string' || /[\s\u0000-\u001f\u007f-\u009f\\]/.test(value) || /%(?![0-9a-fA-F]{2})/.test(value) || /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(value)) fail('INVALID_ARGUMENT');
    if (utf8(value) > 2048) fail('INVALID_ARGUMENT');
    var match = /^(https?):\/\/(\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?([/?#].*)?$/i.exec(value);
    if (!match) fail('INVALID_ARGUMENT');
    var protocol = match[1].toLowerCase(), host = match[2].toLowerCase(), port = match[3], suffix = match[4] || '';
    if (host.length > 253 || (port && (Number(port) < 1 || Number(port) > 65535))) fail('INVALID_ARGUMENT');
    if (host[0] === '[') { var address = host.slice(1, -1), groups = address.split(':').filter(Boolean); if (!/^[0-9a-f:]+$/i.test(address) || address.indexOf(':::') >= 0 || address.split('::').length > 2 || groups.some(function (group) { return group.length > 4; }) || (address.indexOf('::') >= 0 ? groups.length >= 8 : groups.length !== 8 || address[0] === ':' || address[address.length - 1] === ':')) fail('INVALID_ARGUMENT'); }
    else if (/^[0-9.]+$/.test(host)) { if (host.split('.').length !== 4 || host.split('.').some(function (part) { return !/^(0|[1-9][0-9]{0,2})$/.test(part) || Number(part) > 255; })) fail('INVALID_ARGUMENT'); }
    else if (host.split('.').some(function (label) { return !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label); })) fail('INVALID_ARGUMENT');
    if (!/^[a-zA-Z0-9\-._~:/?#\[\]@!$&()*+,;=%]*$/.test(suffix) || suffix.split(/[?#]/, 1)[0].split('/').some(function (part) { return /^(?:\.|%2e){1,2}$/i.test(part); })) fail('INVALID_ARGUMENT');
    var tail = (suffix[0] === '/' ? suffix : '/' + suffix).replace(/%[0-9a-f]{2}/gi, function (escape) { return escape.toUpperCase(); });
    var normalizedPort = port && !((protocol === 'https' && Number(port) === 443) || (protocol === 'http' && Number(port) === 80)) ? ':' + Number(port) : '';
    var result = protocol + '://' + host + normalizedPort + tail;
    if (utf8(result) > 2048 || (canonical && value !== result)) fail('INVALID_ARGUMENT'); return result;
  }
  function attributes(input) {
    if (input === undefined) return {};
    var source = fields(input, ['bold', 'italic', 'underline', 'color', 'link'].concat(inlineFormats, blockFormats)), result = {};
    ['bold', 'italic', 'underline'].forEach(function (key) { if (key in source) { if (typeof source[key] !== 'boolean') fail('INVALID_ARGUMENT'); if (source[key]) result[key] = true; } });
    if ('color' in source) result.color = colorValue(source.color);
    if ('fontSize' in source) result.fontSize = fontSize(source.fontSize);
    if ('fontFamily' in source) result.fontFamily = fontFamily(source.fontFamily);
    if ('backgroundColor' in source) result.backgroundColor = colorValue(source.backgroundColor);
    if ('link' in source) result.link = link(source.link);
    blockFormats.forEach(function (key) { if (key in source) result[key] = blockValue(key, source[key]); });
    return result;
  }
  function sameAttributes(a, b) { return JSON.stringify(a || {}) === JSON.stringify(b || {}); }
  function append(output, text, attrs) {
    if (!text) return;
    var previous = output[output.length - 1], normalized = attributes(attrs);
    if (previous && typeof previous.insert === 'string' && sameAttributes(previous.attributes, normalized)) previous.insert += text;
    else { var run = {insert: text}; if (Object.keys(normalized).length) run.attributes = normalized; output.push(run); }
  }
  function hasBlocks(value) { return value.some(function (run) { return blockFormats.some(function (key) { return run.attributes && run.attributes[key] !== undefined; }); }); }
  function withoutBlocks(attrs) { var result = Object.assign({}, attrs); blockFormats.forEach(function (key) { delete result[key]; }); return result; }
  function blockRows(value, merged) {
    var rows = [], at = 0, row = {runs: [], attrs: {}, start: 0, end: 0}, anchored = false;
    function collect(attrs) {
      var marks = {}; blockFormats.forEach(function (key) { if (attrs && attrs[key] !== undefined) marks[key] = attrs[key]; });
      // Native deletion can merge distinct paragraphs. The first remaining text
      // anchor owns the merged paragraph, including an originally plain one.
      if (merged) { if (!anchored) { row.attrs = marks; anchored = true; } return; }
      Object.keys(marks).forEach(function (key) { if (row.attrs[key] !== undefined && row.attrs[key] !== marks[key]) fail('INVALID_ARGUMENT'); row.attrs[key] = marks[key]; });
    }
    value.forEach(function (run) {
      if (typeof run.insert !== 'string') { row.runs.push(cloneRun(run)); at++; return; }
      var pieces = run.insert.split('\n'); pieces.forEach(function (part, index) {
        if (part) { collect(run.attributes); row.runs.push({insert: part, attributes: run.attributes}); at += part.length; }
        if (index < pieces.length - 1) { collect(run.attributes); row.end = at; row.newline = {insert: '\n', attributes: run.attributes}; rows.push(row); at++; row = {runs: [], attrs: {}, start: at, end: at}; anchored = false; }
      });
    }); row.end = at; rows.push(row); return rows;
  }
  function flattenRows(rows) {
    var result = []; rows.forEach(function (row) { row.runs.concat(row.newline ? [row.newline] : []).forEach(function (run) { appendRun(result, run, Object.assign(withoutBlocks(run.attributes), row.attrs)); }); }); return result;
  }
  function normalize(input, merged) {
    if (!Array.isArray(input) || input.length > 512 || Reflect.ownKeys(input).some(function (key) { return key !== 'length' && (typeof key !== 'string' || !/^\d+$/.test(key) || Number(key) >= input.length); })) fail('INVALID_ARGUMENT');
    var output = [], size = 0, count = 0;
    for (var i = 0; i < input.length; i++) {
      var property = Object.getOwnPropertyDescriptor(input, String(i)); if (!property || !('value' in property)) fail('INVALID_ARGUMENT');
      var run = fields(property.value, ['insert', 'attributes'], ['insert']);
      if (typeof run.insert === 'string') { size += utf8(run.insert); append(output, run.insert, attributes(run.attributes)); }
      else { var embed = fields(run.insert, ['image'], ['image']); if (run.attributes !== undefined || ++count > 4) fail(count > 4 ? 'RESOURCE_EXHAUSTED' : 'INVALID_ARGUMENT'); output.push({insert: {image: image(embed.image)}}); size += 3; }
      if (size > 16384) fail('RESOURCE_EXHAUSTED');
    }
    if (hasBlocks(output)) { var rows = blockRows(output, merged); if (rows.length > 128) fail('RESOURCE_EXHAUSTED'); output = flattenRows(rows); if (output.length > 512) fail('RESOURCE_EXHAUSTED'); }
    return output;
  }
  function textOf(value) { return value.map(runText).join(''); }
  function safeBoundary(text, offset) { return Number.isSafeInteger(offset) && offset >= 0 && offset <= text.length && !(offset > 0 && offset < text.length && text.charCodeAt(offset - 1) >= 55296 && text.charCodeAt(offset - 1) <= 56319 && text.charCodeAt(offset) >= 56320 && text.charCodeAt(offset) <= 57343); }
  function range(input, text) { var value = fields(input, ['start', 'end'], ['start', 'end']); if (!safeBoundary(text, value.start) || !safeBoundary(text, value.end) || value.start > value.end) fail('INVALID_ARGUMENT'); return {start: value.start, end: value.end}; }
  function escape(text) { return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/\n/g, '<br>'); }
  function runHTML(run) {
      if (typeof run.insert !== 'string') { var png = run.insert.image; return '<img src="' + imageSource(png, true) + '" width="' + png.width + '" height="' + png.height + '" alt="' + escape(png.alt) + '">'; }
      var content = escape(run.insert), attrs = run.attributes || {};
      if (attrs.bold) content = '<strong>' + content + '</strong>';
      if (attrs.italic) content = '<em>' + content + '</em>';
      if (attrs.underline) content = '<u>' + content + '</u>';
      if (attrs.color) content = '<span style="color:' + attrs.color + '">' + content + '</span>';
      if (attrs.fontSize) content = '<span style="font-size:' + attrs.fontSize + 'px">' + content + '</span>';
      if (attrs.fontFamily) content = '<span style="font-family:' + fontFamilies[attrs.fontFamily] + '">' + content + '</span>';
      if (attrs.backgroundColor) content = '<span style="background-color:' + attrs.backgroundColor + '">' + content + '</span>';
      if (attrs.link) content = '<a href="' + escape(attrs.link) + '" rel="noopener noreferrer">' + content + '</a>';
      return content;
  }
  function htmlOf(value) {
    if (!hasBlocks(value)) return '<p>' + (value.map(runHTML).join('') || '<br>') + '</p>';
    var html = '', list;
    blockRows(value).forEach(function (row) {
      var attrs = row.attrs, kind = attrs.list === 'bullet' ? 'ul' : attrs.list === 'ordered' ? 'ol' : undefined;
      if (kind !== list) { if (list) html += '</' + list + '>'; if (kind) html += '<' + kind + '>'; list = kind; }
      var tag = attrs.heading ? 'h' + attrs.heading : 'p', style = (attrs.align ? 'text-align:' + attrs.align : '') + (attrs.indent ? (attrs.align ? ';' : '') + 'margin-left:' + attrs.indent * 24 + 'px' : '');
      var styleAttribute = style ? ' style="' + style + '"' : '', body = row.runs.map(runHTML).join('') || '<br>';
      html += kind ? '<li' + styleAttribute + '>' + (attrs.heading ? '<' + tag + '>' + body + '</' + tag + '>' : body) + '</li>' : '<' + tag + styleAttribute + '>' + body + '</' + tag + '>';
    }); return html + (list ? '</' + list + '>' : '');
  }
  function contents(value, selection, version) {
    var text = textOf(value), html = htmlOf(value);
    if (utf8(text) > 16384 || value.length > 512 || utf8(html) > 32768) fail('RESOURCE_EXHAUSTED');
    if (!Number.isSafeInteger(version) || version < 0) fail('RESOURCE_EXHAUSTED');
    var result = {text: text, html: html, ops: value.map(cloneRun), revision: version, selection: range(selection, text)};
    if (utf8(JSON.stringify(result)) > 60000) fail('RESOURCE_EXHAUSTED');
    return result;
  }
  function snapshot() { return {ops: ops.map(cloneRun), selection: {start: selected.start, end: selected.end}}; }
  function current() { return contents(ops, selected, revision); }
  function notify(error) { var marks = pendingMarks || pendingBlock, names = marks && Object.keys(marks).map(function (key) { return {bold: '加粗', italic: '斜体', underline: '下划线', color: '文字颜色', link: '安全链接', fontSize: '字号', fontFamily: '系统字体', backgroundColor: '文字高亮', heading: '标题', align: '段落对齐', list: '列表', indent: '段落缩进'}[key]; }); status.textContent = error ? (error === 'RESOURCE_EXHAUSTED' ? '内容或格式超出编辑容量，已保留上次内容。' : error === 'UNSUPPORTED' ? '纯图片段落没有文字锚点，不能设置段落格式。' : '无法执行此操作，原内容已保留。') : names ? (names.length ? '后续输入使用：' + names.join('、') : '后续输入为无格式文字') : '本地编辑中 · 链接不自动打开'; status.dataset.error = error ? 'true' : 'false'; }
  function post(name, data) { if (!alive || !channel) return; try { channel.postMessage({channel: name, data: data}); } catch (_) { status.textContent = '编辑通道不可用，请返回后重新打开。'; status.dataset.error = 'true'; } }
  function change(finished) { post('mizar.editor.change', {version: 1, contents: current(), finished: finished}); }
  function observe(target, name, listener, options) { target.addEventListener(name, listener, options); subscriptions.push(function () { target.removeEventListener(name, listener, options); }); }

  /* The DOM is a rendered projection, never the trusted returned HTML. */
  function project() {
    var fragment = document.createDocumentFragment();
    function renderRun(run, parent) {
      if (typeof run.insert !== 'string') {
        var png = run.insert.image, picture = document.createElement('img'); picture.setAttribute('src', imageSource(png, false));
        picture.setAttribute('width', String(png.width)); picture.setAttribute('height', String(png.height)); picture.setAttribute('alt', png.alt);
        picture.setAttribute('contenteditable', 'false'); picture.setAttribute('draggable', 'false'); parent.appendChild(picture); return;
      }
      var node = document.createTextNode(run.insert), attrs = run.attributes || {};
      ['bold', 'italic', 'underline', 'color'].concat(inlineFormats).forEach(function (key) {
        if (!attrs[key]) return;
        var wrapper = document.createElement(key === 'bold' ? 'strong' : key === 'italic' ? 'em' : key === 'underline' ? 'u' : 'span');
        if (key === 'color') wrapper.style.color = attrs.color;
        if (key === 'fontSize') wrapper.style.fontSize = attrs.fontSize + 'px';
        if (key === 'fontFamily') wrapper.style.fontFamily = fontFamilies[attrs.fontFamily];
        if (key === 'backgroundColor') wrapper.style.backgroundColor = attrs.backgroundColor;
        wrapper.appendChild(node); node = wrapper;
      });
      if (attrs.link) { var anchor = document.createElement('a'); anchor.setAttribute('href', attrs.link); anchor.setAttribute('rel', 'noopener noreferrer'); anchor.setAttribute('tabindex', '-1'); anchor.appendChild(node); node = anchor; }
      parent.appendChild(node);
    }
    if (!hasBlocks(ops)) ops.forEach(function (run) { renderRun(run, fragment); });
    else {
      var list, listKind;
      blockRows(ops).forEach(function (row) {
        var attrs = row.attrs, kind = attrs.list === 'bullet' ? 'ul' : attrs.list === 'ordered' ? 'ol' : null, parent, paragraph;
        if (kind) { if (listKind !== kind) { list = document.createElement(kind); fragment.appendChild(list); } listKind = kind; parent = document.createElement('li'); list.appendChild(parent); paragraph = attrs.heading ? document.createElement('h' + attrs.heading) : parent; if (paragraph !== parent) parent.appendChild(paragraph); }
        else { listKind = null; parent = paragraph = document.createElement(attrs.heading ? 'h' + attrs.heading : 'p'); fragment.appendChild(parent); }
        if (attrs.align) parent.style.textAlign = attrs.align;
        if (attrs.indent) parent.style.marginLeft = attrs.indent * 24 + 'px';
        row.runs.forEach(function (run) { renderRun(run, paragraph); }); if (!row.runs.length) paragraph.appendChild(document.createElement('br'));
      });
    }
    editor.replaceChildren(fragment); putSelection(selected);
    counter.textContent = utf8(textOf(ops)) + ' / 16384 字节'; refreshToolbar();
  }
  function textPoints() {
    return readDOM().points;
  }
  function putSelection(value) {
    var selection = window.getSelection(); if (!selection) return;
    var points = textPoints();
    function point(offset) { for (var i = 0; i < points.length; i++) if (offset >= points[i].start && offset <= points[i].end) return {node: points[i].node, offset: points[i].image ? offset <= points[i].start ? points[i].before : points[i].after : points[i].offset !== undefined ? points[i].offset : offset - points[i].start}; return {node: editor, offset: editor.childNodes.length}; }
    var start = point(value.start), end = point(value.end), domRange = document.createRange();
    domRange.setStart(start.node, start.offset); domRange.setEnd(end.node, end.offset); selection.removeAllRanges(); selection.addRange(domRange);
  }
  // Only the fixed inline styles projected by this document may return from
  // an OS edit. CSS URLs, custom families, shorthands and !important are denied.
  function readInlineStyle(style, attrs) {
    if (typeof style !== 'string') fail('INVALID_ARGUMENT');
    var seenStyles = new Set(), declarations = style.split(';').filter(function (part) { return part.trim(); });
    if (!declarations.length) fail('INVALID_ARGUMENT');
    declarations.forEach(function (part) {
      var match = /^\s*(color|font-size|font-family|background-color)\s*:\s*(.*?)\s*$/.exec(part);
      if (!match || seenStyles.has(match[1])) fail('INVALID_ARGUMENT'); seenStyles.add(match[1]);
      var key = match[1], value = match[2];
      if (key === 'font-size') { if (!/^\d+px$/.test(value)) fail('INVALID_ARGUMENT'); attrs.fontSize = fontSize(Number(value.slice(0, -2))); }
      else if (key === 'font-family') { var compact = value.replace(/\s/g, ''), token = Object.keys(fontFamilies).find(function (name) { return fontFamilies[name] === compact; }); if (!token) fail('INVALID_ARGUMENT'); attrs.fontFamily = token; }
      else {
        if (!/^(#[a-fA-F0-9]{6}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))$/.test(value)) fail('INVALID_ARGUMENT');
        if (value[0] !== '#') { var rgb = value.match(/\d+/g).map(Number); if (rgb.some(function (v) { return v > 255; })) fail('INVALID_ARGUMENT'); value = '#' + rgb.map(function (v) { return v.toString(16).padStart(2, '0'); }).join(''); }
        attrs[key === 'color' ? 'color' : 'backgroundColor'] = value.toLowerCase();
      }
    });
  }
  function readBlockStyle(style, attrs) {
    var seenStyles = new Set(), declarations = style.split(';').filter(function (part) { return part.trim(); }); if (!declarations.length) fail('INVALID_ARGUMENT');
    declarations.forEach(function (part) { var match = /^\s*(text-align|margin-left)\s*:\s*(.*?)\s*$/.exec(part); if (!match || seenStyles.has(match[1])) fail('INVALID_ARGUMENT'); seenStyles.add(match[1]); if (match[1] === 'text-align') attrs.align = blockValue('align', match[2]); else { if (!/^(24|48|72|96)px$/.test(match[2])) fail('INVALID_ARGUMENT'); attrs.indent = blockValue('indent', Number(match[2].slice(0, -2)) / 24); } });
  }
  function readDOM(targetRange) {
    var output = [], offsets = new Map(), textNodes = new Map(), points = [], size = 0, count = 0, paragraphs = 0, lastParagraphAttrs = {};
    function emit(text, attrs) { size += utf8(text); if (size > 16384) fail('RESOURCE_EXHAUSTED'); append(output, text, attrs); if (output.length > 512) fail('RESOURCE_EXHAUSTED'); }
    function walk(node, inherited, paragraph, list) {
      if (++count > 4096) fail('RESOURCE_EXHAUSTED');
      var before = textOf(output).length;
      if (node.nodeType === 3) { textNodes.set(node, before); emit(node.data, inherited); points.push({node: node, start: before, end: before + node.data.length}); return; }
      if (node.nodeType !== 1 || !/^(DIV|P|H1|H2|H3|UL|OL|LI|SPAN|STRONG|B|EM|I|U|BR|A|IMG)$/.test(node.tagName)) fail('INVALID_ARGUMENT');
      var attrs = Object.assign({}, inherited), tag = node.tagName;
      var isList = tag === 'UL' || tag === 'OL', isParagraph = node !== editor && /^(DIV|P|H1|H2|H3|LI)$/.test(tag), insideHeading = paragraph && paragraph.tagName === 'LI' && /^H[1-3]$/.test(tag);
      if (isList) {
        if (paragraph || list || node.attributes.length || !node.childNodes.length || Array.from(node.childNodes).some(function (child) { return child.nodeType !== 1 || child.tagName !== 'LI'; })) fail('INVALID_ARGUMENT');
        var listPositions = [before]; Array.from(node.childNodes).forEach(function (child) { walk(child, {}, null, tag === 'UL' ? 'bullet' : 'ordered'); listPositions.push(textOf(output).length); }); offsets.set(node, listPositions); return;
      }
      if (tag === 'LI' && !list || isParagraph && paragraph && !insideHeading) fail('INVALID_ARGUMENT');
      if (isParagraph && !insideHeading) {
        if (paragraphs++ > 0 || output.length && !textOf(output).endsWith('\n')) emit('\n', lastParagraphAttrs); before = textOf(output).length;
        if (list) attrs.list = list; if (/^H[1-3]$/.test(tag)) attrs.heading = Number(tag.slice(1));
        if (paragraphs > 128 && (hasBlocks(ops) || list || /^H[1-3]$/.test(tag))) fail('RESOURCE_EXHAUSTED'); paragraph = node;
      } else if (insideHeading) { if (node.parentNode.childNodes.length !== 1) fail('INVALID_ARGUMENT'); attrs.heading = Number(tag.slice(1)); }
      if (tag === 'IMG') {
        if (Object.keys(withoutBlocks(inherited)).length || node.childNodes.length || node.attributes.length !== 6 ||
            Array.from(node.attributes).some(function (attribute) { return ['src', 'width', 'height', 'alt', 'contenteditable', 'draggable'].indexOf(attribute.name) < 0; }) ||
            node.getAttribute('contenteditable') !== 'false' || node.getAttribute('draggable') !== 'false') fail('INVALID_ARGUMENT');
        var source = node.getAttribute('src'), known = ops.find(function (run) { return typeof run.insert !== 'string' && imageSource(run.insert.image, false) === source && node.getAttribute('width') === String(run.insert.image.width) && node.getAttribute('height') === String(run.insert.image.height) && node.getAttribute('alt') === run.insert.image.alt; });
        if (!known) fail('INVALID_ARGUMENT'); var png = image(known.insert.image);
        if (node.getAttribute('width') !== String(png.width) || node.getAttribute('height') !== String(png.height) ||
            !ops.some(function (run) { return typeof run.insert !== 'string' && JSON.stringify(run.insert.image) === JSON.stringify(png); })) fail('INVALID_ARGUMENT');
        output.push({insert: {image: png}}); size += 3; if (size > 16384 || output.length > 512 || output.filter(function (run) { return typeof run.insert !== 'string'; }).length > 4) fail('RESOURCE_EXHAUSTED'); offsets.set(node, [before]); var imageIndex = Array.prototype.indexOf.call(node.parentNode.childNodes, node); points.push({node: node.parentNode, start: before, end: before + 1, image: true, before: imageIndex, after: imageIndex + 1}); return;
      }
      if (tag === 'STRONG' || tag === 'B') attrs.bold = true; if (tag === 'EM' || tag === 'I') attrs.italic = true; if (tag === 'U') attrs.underline = true;
      if (node !== editor) {
        Array.from(node.attributes).forEach(function (attribute) { if (tag === 'A' ? ['href', 'rel', 'tabindex'].indexOf(attribute.name) < 0 : attribute.name !== 'style') fail('INVALID_ARGUMENT'); });
        if (tag === 'A') { if (node.getAttribute('rel') !== 'noopener noreferrer' || node.getAttribute('tabindex') !== '-1') fail('INVALID_ARGUMENT'); attrs.link = link(node.getAttribute('href'), true); }
        if (node.hasAttribute('style')) {
          if (isParagraph) readBlockStyle(node.getAttribute('style'), attrs); else readInlineStyle(node.getAttribute('style'), attrs);
        }
      }
      if (tag === 'BR') { var parent = node.parentNode; if (!(parent.childNodes.length === 1 && (parent === editor || /^(DIV|P|H1|H2|H3|LI)$/.test(parent.tagName)))) emit('\n', attrs); offsets.set(node, [before]); points.push({node: parent, start: before, end: textOf(output).length, offset: Array.prototype.indexOf.call(parent.childNodes, node)}); return; }
      var positions = [textOf(output).length];
      Array.from(node.childNodes).forEach(function (child) { walk(child, attrs, paragraph, list); positions.push(textOf(output).length); }); offsets.set(node, positions);
      if (isParagraph && !node.childNodes.length) points.push({node: node, start: positions[0], end: positions[0], offset: 0});
      if (isParagraph && !insideHeading) { lastParagraphAttrs = {}; blockFormats.forEach(function (key) { if (attrs[key] !== undefined) lastParagraphAttrs[key] = attrs[key]; }); if (tag === 'LI' && node.firstElementChild && /^H[1-3]$/.test(node.firstElementChild.tagName)) lastParagraphAttrs.heading = Number(node.firstElementChild.tagName.slice(1)); }
    }
    walk(editor, {});
    var text = textOf(output), selection = window.getSelection(), selectedRange = selected;
    function offset(node, position) { if (textNodes.has(node)) return textNodes.get(node) + position; var positions = offsets.get(node); if (positions && Number.isSafeInteger(position) && position >= 0 && position < positions.length) return positions[position]; fail('INVALID_ARGUMENT'); }
    var r = targetRange || (selection && selection.rangeCount ? selection.getRangeAt(0) : null);
    if (r) { if (editor.contains(r.startContainer) && editor.contains(r.endContainer)) selectedRange = {start: offset(r.startContainer, r.startOffset), end: offset(r.endContainer, r.endOffset)}; else if (targetRange) fail('INVALID_ARGUMENT'); }
    selectedRange = {start: Math.min(selectedRange.start, text.length), end: Math.min(selectedRange.end, text.length)};
    return {ops: output, selection: range(selectedRange, text), points: points};
  }
  function adoptSelection(value) { var moved = value.start !== selected.start || value.end !== selected.end; if (moved) { pendingMarks = null; pendingBlock = null; } selected = value; return moved; }
  function inheritedMarks() { var result = {}, at = 0; ops.some(function (run) { var end = at + runText(run).length; if (selected.start < end || (selected.start === end && selected.start > 0)) { result = run.attributes || {}; return true; } at = end; return false; }); return Object.assign({}, result); }
  function selectedRows(value) { return blockRows(value, true).filter(function (row) { return selected.start === selected.end ? selected.start >= row.start && selected.start <= row.end : selected.start < row.end + (row.newline ? 1 : 0) && selected.end > row.start; }); }
  function typingMarks() { var row = selectedRows(ops)[0], blocks = pendingBlock === null ? row ? row.attrs : {} : pendingBlock; return Object.assign(withoutBlocks(pendingMarks === null ? inheritedMarks() : pendingMarks), blocks); }
  function rememberSelection() { if (!alive || composing) return; try { var dom = readDOM(); if (textOf(dom.ops) === textOf(ops) && adoptSelection(dom.selection)) notify(); refreshToolbar(); } catch (_) { /* A transient OS edit is confirmed by input, not by selectionchange. */ } }
  function refreshToolbar() {
    undoButton.disabled = undo.length === 0; redoButton.disabled = redo.length === 0;
    var active = selected.start === selected.end ? typingMarks() : {}, at = 0, matching = [];
    ops.forEach(function (run) { var end = at + runText(run).length; if (typeof run.insert === 'string' && selected.start !== selected.end && selected.start < end && selected.end > at) matching.push(run.attributes || {}); at = end; });
    if (matching.length) ['bold', 'italic', 'underline', 'color', 'link'].concat(inlineFormats, blockFormats).forEach(function (key) { if (matching.every(function (attrs) { return attrs[key] && attrs[key] === matching[0][key]; })) active[key] = matching[0][key]; });
    Array.from(toolbar.querySelectorAll('[data-format], [data-color], [data-background-color]')).forEach(function (button) { button.setAttribute('aria-pressed', String(button.dataset.format ? active[button.dataset.format] === true : button.dataset.backgroundColor ? active.backgroundColor === button.dataset.backgroundColor : active.color === button.dataset.color)); });
    var fontSizeControl = document.getElementById('font-size'), fontFamilyControl = document.getElementById('font-family');
    if (fontSizeControl) fontSizeControl.value = active.fontSize ? String(active.fontSize) : '';
    if (fontFamilyControl) fontFamilyControl.value = active.fontFamily || '';
    var headingControl = document.getElementById('block-heading'), alignControl = document.getElementById('block-align'), listControl = document.getElementById('block-list');
    if (headingControl) headingControl.value = active.heading ? String(active.heading) : '';
    if (alignControl) alignControl.value = active.align || '';
    if (listControl) listControl.value = active.list || '';
    Array.from(toolbar.querySelectorAll('[data-indent-step]')).forEach(function (button) { button.disabled = pendingImage !== null || (Number(button.dataset.indentStep) > 0 ? (active.indent || 0) >= 4 : !(active.indent || 0)); });
    var linkButton = toolbar.querySelector('[data-action=openLink]'); if (linkButton) linkButton.setAttribute('aria-pressed', String(!!active.link));
  }
  function commit(candidate, nextSelection, user, fromHistory, keepTyping) {
    candidate = normalize(candidate, true); var changed = JSON.stringify(candidate) !== JSON.stringify(ops);
    var result = contents(candidate, nextSelection, revision + (changed ? 1 : 0));
    if (changed && !fromHistory) { undo.push(snapshot()); if (undo.length > 32) undo.shift(); redo = []; }
    ops = candidate; selected = result.selection; revision = result.revision; if (!keepTyping) { pendingMarks = null; pendingBlock = null; } project(); notify(); if (user && changed) change(false); return current();
  }
  function sliced(value, start, end) { var output = [], at = 0; value.forEach(function (run) { var next = at + runText(run).length, from = Math.max(start, at), to = Math.min(end, next); if (from < to) { if (typeof run.insert === 'string') append(output, run.insert.slice(from - at, to - at), run.attributes); else output.push(cloneRun(run)); } at = next; }); return output; }
  function insert(text, user, url) {
    utf8(text); var before = sliced(ops, 0, selected.start), after = sliced(ops, selected.end, textOf(ops).length), attrs = typingMarks();
    if (url !== undefined) attrs.link = url;
    append(before, text, attrs); after.forEach(function (run) { appendRun(before, run); });
    var result = commit(before, {start: selected.start + text.length, end: selected.start + text.length}, user, false, true), row = selectedRows(ops)[0];
    if (row && !row.runs.length && !row.newline) { pendingBlock = {}; blockFormats.forEach(function (key) { if (attrs[key] !== undefined) pendingBlock[key] = attrs[key]; }); refreshToolbar(); notify(); }
    return result;
  }
  function format(name, value, user, clear) {
    if (blockFormats.indexOf(name) >= 0) return formatBlock(name, value, user, false);
    if (clear) {
      var rows = selectedRows(ops);
      if (rows.some(function (row) { return row.runs.length && !row.newline && !row.runs.some(function (run) { return typeof run.insert === 'string'; }); })) fail('UNSUPPORTED');
    }
    if (selected.start === selected.end) {
      var marks = clear ? {} : typingMarks(); if (!clear) { if (value === false) delete marks[name]; else marks[name] = value; }
      pendingMarks = attributes(marks); if (clear) { pendingBlock = {}; return formatBlock('', false, user, true, true); } refreshToolbar(); notify(); return current();
    }
    var output = sliced(ops, 0, selected.start), middle = sliced(ops, selected.start, selected.end), after = sliced(ops, selected.end, textOf(ops).length);
    middle.forEach(function (run) { var attrs = clear ? {} : Object.assign({}, run.attributes); if (!clear) { if (value === false) delete attrs[name]; else attrs[name] = value; } appendRun(output, run, attrs); });
    after.forEach(function (run) { appendRun(output, run); }); if (clear) output = changedBlockRows(output, '', false, true); return commit(output, selected, user);
  }
  function changedBlockRows(value, name, setting, clear) {
    var rows = blockRows(value, true), targets = selectedRows(value); if (rows.length > 128) fail('RESOURCE_EXHAUSTED');
    targets.forEach(function (row) { if (row.runs.length && !row.newline && !row.runs.some(function (run) { return typeof run.insert === 'string'; })) fail('UNSUPPORTED'); });
    rows.forEach(function (row) { if (!targets.some(function (target) { return target.start === row.start; })) return; if (clear) row.attrs = {}; else if (setting === false) delete row.attrs[name]; else row.attrs[name] = setting; }); return flattenRows(rows);
  }
  function formatBlock(name, value, user, clear, keepTyping) {
    var rows = selectedRows(ops); if (rows.length === 1 && !rows[0].runs.length && !rows[0].newline) {
      var marks = clear ? {} : Object.assign({}, pendingBlock === null ? rows[0].attrs : pendingBlock); if (!clear) { if (value === false) delete marks[name]; else marks[name] = value; }
      pendingBlock = marks; refreshToolbar(); notify(); return current();
    }
    var output = changedBlockRows(ops, name, value, clear); return commit(output, selected, user, false, keepTyping);
  }
  function history(isRedo, user) {
    var source = isRedo ? redo : undo, destination = isRedo ? undo : redo;
    if (!source.length) { pendingMarks = null; pendingBlock = null; refreshToolbar(); notify(); return current(); } var previous = source[source.length - 1];
    contents(previous.ops, previous.selection, revision + 1); destination.push(snapshot()); if (destination.length > 32) destination.shift(); source.pop(); return commit(previous.ops, previous.selection, user, true);
  }
  function imageBusy(value) {
    if (!alive) return; editor.contentEditable = value ? 'false' : 'true'; finish.disabled = value;
    Array.from(toolbar.querySelectorAll('button,select')).forEach(function (control) { control.disabled = value; });
    if (linkApply) linkApply.disabled = value;
    if (!value) refreshToolbar();
  }
  /** Immutable candidate is budget-checked before any decoder. The exact
   * actual PNG load is required; an early channel ACK cannot commit it. */
  function loadedCommit(value, selection, user) {
    value = normalize(value); contents(value, selection, revision + 1);
    var pictures = value.filter(function (run) { return typeof run.insert !== 'string'; });
    if (!pictures.length) return commit(value, selection, user);
    if (pendingImage) fail('RESOURCE_EXHAUSTED');
    var job = {nodes: [], reject: null, cancelled: false}, oldRevision = revision, timer;
    pendingImage = job; imageBusy(true);
    function cleanup() { clearTimeout(timer); job.nodes.forEach(function (node) { node.onload = null; node.onerror = null; node.removeAttribute('src'); }); job.nodes = []; if (pendingImage === job) { pendingImage = null; imageBusy(false); } }
    return new Promise(function (resolve, reject) {
      job.reject = function (code) { if (job.cancelled) return; job.cancelled = true; cleanup(); reject(Object.assign(new Error('Exact local image did not complete'), {code: code})); };
      timer = setTimeout(function () { job.reject('TIMEOUT'); }, 6000);
      var index = 0;
      function next() {
        if (job.cancelled) return;
        if (!alive || pendingImage !== job || revision !== oldRevision) { job.reject('CANCELLED'); return; }
        if (index === pictures.length) {
          try { var result = commit(value, selection, user); cleanup(); resolve(result); } catch (error) { cleanup(); reject(error); } return;
        }
        var png = pictures[index++].insert.image, node = document.createElement('img'); job.nodes.push(node);
        node.onload = function () { if (job.cancelled || !alive || pendingImage !== job) return; if (node.naturalWidth !== png.width || node.naturalHeight !== png.height) { job.reject('MEDIA_ERROR'); return; } node.onload = null; node.onerror = null; next(); };
        node.onerror = function () { job.reject('MEDIA_ERROR'); };
        node.setAttribute('src', imageSource(png, false));
      }
      next();
    });
  }
  function perform(operation, raw, user) {
    var payload;
    if (pendingImage) fail('RESOURCE_EXHAUSTED');
    if (composing && operation !== 'getContents' && operation !== 'getSelection') fail('RESOURCE_EXHAUSTED');
    if (!composing) rememberSelection();
    if (operation === 'setContents') {
      payload = fields(raw, ['text', 'ops']); if (Object.keys(payload).length !== 1) fail('INVALID_ARGUMENT');
      var value = 'text' in payload ? normalize([{insert: payload.text}]) : normalize(payload.ops);
      return loadedCommit(value, {start: 0, end: 0}, user);
    }
    if (operation === 'insertText') { payload = fields(raw, ['text'], ['text']); return insert(payload.text, user); }
    if (operation === 'insertLink') { payload = fields(raw, ['text', 'url'], ['text', 'url']); if (!payload.text || typeof payload.text !== 'string') fail('INVALID_ARGUMENT'); return insert(payload.text, user, link(payload.url)); }
    if (operation === 'insertImage') {
      payload = fields(raw, ['image'], ['image']); var png = image(payload.image), before = sliced(ops, 0, selected.start), after = sliced(ops, selected.end, textOf(ops).length);
      before.push({insert: {image: png}}); after.forEach(function (run) { appendRun(before, run); });
      return loadedCommit(before, {start: selected.start + 1, end: selected.start + 1}, user);
    }
    if (operation === 'format') {
      payload = fields(raw, ['name', 'value'], ['name', 'value']);
      if (['bold', 'italic', 'underline', 'color', 'link'].concat(inlineFormats, blockFormats).indexOf(payload.name) < 0) fail('INVALID_ARGUMENT');
      if (payload.name === 'link') { if (payload.value !== false) payload.value = link(payload.value); }
      else if (payload.name === 'color') { if (typeof payload.value !== 'string' || !/^#[a-fA-F0-9]{6}$/.test(payload.value)) fail('INVALID_ARGUMENT'); payload.value = payload.value.toLowerCase(); }
      else if (payload.name === 'backgroundColor') { if (payload.value !== false) payload.value = colorValue(payload.value); }
      else if (payload.name === 'fontSize') { if (payload.value !== false) payload.value = fontSize(payload.value); }
      else if (payload.name === 'fontFamily') { if (payload.value !== false) payload.value = fontFamily(payload.value); }
      else if (blockFormats.indexOf(payload.name) >= 0) { if (payload.name === 'indent' && payload.value === 0) payload.value = false; if (payload.value !== false) payload.value = blockValue(payload.name, payload.value); }
      else if (typeof payload.value !== 'boolean') fail('INVALID_ARGUMENT'); return format(payload.name, payload.value, user, false);
    }
    if (operation === 'setSelection') { payload = range(raw, textOf(ops)); adoptSelection(payload); putSelection(selected); refreshToolbar(); notify(); return {start: selected.start, end: selected.end}; }
    fields(raw, []);
    if (operation === 'getContents') return current();
    if (operation === 'getSelection') return {start: selected.start, end: selected.end};
    if (operation === 'removeFormat') return format('', false, user, true);
    if (operation === 'undo' || operation === 'redo') return history(operation === 'redo', user);
    fail('INVALID_ARGUMENT');
  }
  function receive(message) {
    if (!alive) return; var envelope, request, identity;
    try {
      envelope = fields(message, ['channel', 'data'], ['channel', 'data']); if (envelope.channel !== 'mizar.editor.command') return;
      var idProperty = Object.getOwnPropertyDescriptor(envelope.data || {}, 'commandId'), opProperty = Object.getOwnPropertyDescriptor(envelope.data || {}, 'operation');
      if (!idProperty || !('value' in idProperty) || typeof idProperty.value !== 'string' || !/^editor-[1-9]\d{0,14}$/.test(idProperty.value) || !opProperty || !('value' in opProperty) || typeof opProperty.value !== 'string' || operations.indexOf(opProperty.value) < 0) return;
      identity = {version: 1, commandId: idProperty.value, operation: opProperty.value};
      request = fields(envelope.data, ['version', 'commandId', 'operation', 'payload'], ['version', 'commandId', 'operation', 'payload']);
      if (request.version !== 1 || seen.has(request.commandId)) fail('INVALID_ARGUMENT'); if (seen.size >= 4096) fail('RESOURCE_EXHAUSTED'); seen.add(request.commandId);
      var result = perform(request.operation, request.payload, false);
      // Optional exact-command feature announcement. The original contents
      // result remains unchanged and old clients ignore this separate channel.
      // No new command is sent to older sealed documents just to probe links.
      function success(value) { if (!alive) return; if (request.operation === 'setContents') post('mizar.editor.capabilities', {version: 1, commandId: request.commandId, operation: request.operation, features: {links: true, images: true, assets: true, fontSize: true, fontFamily: true, backgroundColor: true, heading: true, align: true, list: true, indent: true}}); post('mizar.editor.result', Object.assign(identity, {ok: true, result: value})); }
      function failure(error) { if (alive && identity) post('mizar.editor.result', Object.assign(identity, {ok: false, errorCode: ['UNSUPPORTED', 'RESOURCE_EXHAUSTED', 'CANCELLED', 'TIMEOUT', 'MEDIA_ERROR'].indexOf(error.code) >= 0 ? error.code : 'INVALID_ARGUMENT'})); }
      if (result && typeof result.then === 'function') result.then(success, failure); else success(result);
    } catch (error) { if (identity) post('mizar.editor.result', Object.assign(identity, {ok: false, errorCode: ['UNSUPPORTED', 'RESOURCE_EXHAUSTED', 'CANCELLED', 'TIMEOUT', 'MEDIA_ERROR'].indexOf(error.code) >= 0 ? error.code : 'INVALID_ARGUMENT'})); }
  }
  function userAction(action) { if (!alive || pendingImage) return; try { action(); } catch (error) { if (!composing) project(); notify(error.code); } }
  function confirmInput() {
    if (!alive || composing) return;
    userAction(function () {
      var dom = readDOM(), candidate = dom.ops;
      if (pendingMarks !== null || pendingBlock !== null) {
        // The OS is free to manage its IME DOM. Only after input/confirmation,
        // find the actual inserted/replaced text and apply pending marks there;
        // unchanged surrounding text and its existing attributes stay intact.
        var before = textOf(ops), after = textOf(candidate), start = 0, oldEnd = before.length, newEnd = after.length, prefix = before.slice(0, selected.start), suffix = before.slice(selected.end);
        // The confirmed input range disambiguates repeated characters: an IME
        // inserting "中" before existing "中" must not reformat the old one.
        if (after.length >= prefix.length + suffix.length && after.startsWith(prefix) && after.endsWith(suffix)) { start = selected.start; newEnd = after.length - suffix.length; }
        else {
          while (start < oldEnd && start < newEnd && before[start] === after[start]) start++;
          if (!safeBoundary(before, start) || !safeBoundary(after, start)) start--;
          while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) { oldEnd--; newEnd--; }
          if (!safeBoundary(before, oldEnd) || !safeBoundary(after, newEnd)) { oldEnd++; newEnd++; }
        }
        if (newEnd > start) {
          var output = sliced(candidate, 0, start), middle = sliced(candidate, start, newEnd), rest = sliced(candidate, newEnd, after.length);
          var inputMarks = typingMarks(); middle.forEach(function (run) { appendRun(output, run, inputMarks); }); rest.forEach(function (run) { appendRun(output, run); }); candidate = output;
        }
      }
      commit(candidate, dom.selection, true, false, true);
    });
  }
  observe(document, 'selectionchange', rememberSelection);
  observe(editor, 'input', confirmInput);
  observe(editor, 'compositionstart', function () { if (alive) { rememberSelection(); composing = true; } });
  observe(editor, 'compositionend', function () { composing = false; confirmInput(); if (finishPending) { finishPending = false; change(true); } });
  function replacementText(event) {
    var transfer = event.dataTransfer;
    if (transfer && transfer.files && transfer.files.length) fail('INVALID_ARGUMENT');
    if (typeof event.data === 'string') return event.data;
    // Contenteditable replacement/autocorrection may expose data:null with
    // text in the trusted InputEvent transfer, not as InputEvent.data text.
    if (event.isTrusted !== true || !transfer || typeof transfer.getData !== 'function' || Array.from(transfer.types || []).indexOf('text/plain') < 0) fail('INVALID_ARGUMENT');
    return transfer.getData('text/plain');
  }
  observe(editor, 'beforeinput', function (event) {
    if (!alive || pendingImage) { event.preventDefault(); return; } if (composing || event.isComposing) return;
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') { event.preventDefault(); userAction(function () { perform(event.inputType === 'historyUndo' ? 'undo' : 'redo', {}, true); }); }
    else if (event.inputType === 'insertParagraph' || event.inputType === 'insertLineBreak' || event.inputType === 'insertText' || event.inputType === 'insertReplacementText') {
      event.preventDefault(); userAction(function () {
        var text = event.inputType === 'insertReplacementText' ? replacementText(event) : event.inputType === 'insertText' ? event.data : '\n';
        var targets = typeof event.getTargetRanges === 'function' ? event.getTargetRanges() : [];
        if (targets.length > 1) fail('INVALID_ARGUMENT');
        if (targets.length) { var target = readDOM(targets[0]); if (textOf(target.ops) !== textOf(ops)) fail('INVALID_ARGUMENT'); rememberSelection(); selected = target.selection; putSelection(selected); }
        perform('insertText', {text: text}, true);
      });
    } else if (/^delete/.test(event.inputType || '') && hasBlocks(ops)) {
      // Chrome's default cross-block deletion copies style attributes, which
      // correctly conflicts with the sealed style CSP. Keep the exact real
      // deletion range but splice the bounded delta rather than copy DOM CSS.
      // Ordinary within-paragraph deletion and active IME remain OS-owned.
      userAction(function () {
        var targets = typeof event.getTargetRanges === 'function' ? event.getTargetRanges() : [], deleting = selected, text = textOf(ops);
        if (targets.length > 1) { event.preventDefault(); fail('INVALID_ARGUMENT'); }
        if (targets.length) { var target = readDOM(targets[0]); if (textOf(target.ops) !== text) { event.preventDefault(); fail('INVALID_ARGUMENT'); } deleting = target.selection; }
        else {
          rememberSelection(); deleting = {start: selected.start, end: selected.end};
          if (deleting.start === deleting.end && event.inputType === 'deleteContentBackward' && text[deleting.start - 1] === '\n') deleting.start--;
          if (deleting.start === deleting.end && event.inputType === 'deleteContentForward' && text[deleting.end] === '\n') deleting.end++;
        }
        if (text.slice(deleting.start, deleting.end).indexOf('\n') >= 0) { event.preventDefault(); selected = deleting; insert('', true); }
      });
    } else if (!/^delete/.test(event.inputType || '')) { event.preventDefault(); notify('INVALID_ARGUMENT'); }
  });
  function inertLink(event) { var target = event.target && event.target.nodeType === 3 ? event.target.parentElement : event.target; if (target && target.closest && target.closest('a')) event.preventDefault(); }
  observe(editor, 'click', inertLink); observe(editor, 'auxclick', inertLink); observe(editor, 'contextmenu', inertLink);
  observe(editor, 'keydown', function (event) { if (event.key === 'Enter') inertLink(event); if (!alive || composing || !(event.ctrlKey || event.metaKey) || event.altKey) return; var key = event.key.toLowerCase(); if (key === 'z' || key === 'y') { event.preventDefault(); userAction(function () { perform(key === 'y' || event.shiftKey ? 'redo' : 'undo', {}, true); }); } });
  function pasteOrDrop(event) {
    event.preventDefault(); if (!alive || composing || event.isTrusted !== true) return;
    userAction(function () {
      var transfer = event.clipboardData || event.dataTransfer;
      if (!transfer || (transfer.files && transfer.files.length)) fail('INVALID_ARGUMENT');
      var types = Array.from(transfer.types || []); if (types.indexOf('text/plain') < 0) fail('INVALID_ARGUMENT');
      var text = transfer.getData('text/plain'); utf8(text);
      perform('insertText', {text: text}, true);
    });
  }
  observe(editor, 'paste', pasteOrDrop); observe(editor, 'drop', pasteOrDrop);
  function toolbarPointer(event) { rememberSelection(); var target = event.target && event.target.nodeType === 3 ? event.target.parentElement : event.target; if (!target || !target.closest || !target.closest('select')) event.preventDefault(); }
  observe(toolbar, 'pointerdown', toolbarPointer);
  observe(toolbar, 'mousedown', toolbarPointer);
  observe(toolbar, 'change', function (event) { var control = event.target; if (!alive || !control || !toolbar.contains(control)) return; var names = {'font-size': 'fontSize', 'font-family': 'fontFamily', 'block-heading': 'heading', 'block-align': 'align', 'block-list': 'list'}, name = names[control.id]; if (name) userAction(function () { perform('format', {name: name, value: control.value ? name === 'fontSize' || name === 'heading' ? Number(control.value) : control.value : false}, true); }); });
  observe(toolbar, 'click', function (event) {
    if (!alive) return; var button = event.target.closest('button'); if (!button || !toolbar.contains(button) || button.disabled) return;
    userAction(function () {
      if (button.dataset.action === 'openLink') { if (composing || !linkPanel) fail('RESOURCE_EXHAUSTED'); rememberSelection(); linkPanel.hidden = false; linkURL.value = typingMarks().link || ''; linkText.value = ''; linkText.disabled = selected.start !== selected.end; linkURL.focus(); }
      else if (button.dataset.action === 'removeLink') perform('format', {name: 'link', value: false}, true);
      else if (button.dataset.indentStep) perform('format', {name: 'indent', value: Math.max(0, Math.min(4, (typingMarks().indent || 0) + Number(button.dataset.indentStep)))}, true);
      else if (button.dataset.format) perform('format', {name: button.dataset.format, value: button.getAttribute('aria-pressed') !== 'true'}, true); else if (button.dataset.color) perform('format', {name: 'color', value: button.dataset.color}, true); else if (button.dataset.backgroundColor) perform('format', {name: 'backgroundColor', value: button.getAttribute('aria-pressed') === 'true' ? false : button.dataset.backgroundColor}, true); else perform(button.dataset.action, {}, true);
    });
  });
  function closeLinkPanel() { if (!linkPanel) return; linkPanel.hidden = true; linkURL.value = ''; linkText.value = ''; editor.focus(); putSelection(selected); }
  if (linkApply && linkCancel) {
    observe(linkApply, 'click', function () { userAction(function () { if (!alive || composing) fail('RESOURCE_EXHAUSTED'); if (selected.start === selected.end) perform('insertLink', {text: linkText.value, url: linkURL.value}, true); else perform('format', {name: 'link', value: linkURL.value}, true); closeLinkPanel(); }); });
    observe(linkCancel, 'click', function () { if (alive) closeLinkPanel(); });
    observe(linkPanel, 'keydown', function (event) { if (event.key === 'Escape') { event.preventDefault(); closeLinkPanel(); } });
  }
  observe(finish, 'click', function () { if (!alive || pendingImage) return; if (composing) { finishPending = true; return; } confirmInput(); change(true); });
  function retire() { if (!alive) return; alive = false; if (pendingImage) pendingImage.reject('CANCELLED'); composing = false; finishPending = false; pendingMarks = null; pendingBlock = null; if (stopMessage) stopMessage(); subscriptions.splice(0).forEach(function (off) { off(); }); seen.clear(); ops = []; undo = []; redo = []; selected = {start: 0, end: 0}; editor.contentEditable = 'false'; Array.from(editor.querySelectorAll('a')).forEach(function (anchor) { anchor.removeAttribute('href'); }); Array.from(editor.querySelectorAll('img')).forEach(function (picture) { picture.removeAttribute('src'); picture.removeAttribute('alt'); }); editor.replaceChildren(); Array.from(toolbar.querySelectorAll('button,select')).forEach(function (control) { control.disabled = true; }); if (linkPanel) { linkPanel.hidden = true; linkURL.value = ''; linkText.value = ''; linkURL.disabled = true; linkText.disabled = true; linkApply.disabled = true; linkCancel.disabled = true; } finish.disabled = true; }
  observe(window, 'pagehide', retire, {once: true}); observe(window, 'hashchange', retire, {once: true});
  if (channel) { try { stopMessage = channel.onMessage(receive); } catch (_) { status.textContent = '编辑通道不可用，请返回后重新打开。'; } }
  project();
})();
