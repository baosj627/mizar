import { SaxesParser } from 'saxes';
import { NAME_RE } from 'xmlchars/xml/1.0/ed5.js';
import { MizarError } from './errors.ts';
import { sandboxUtf8Size } from './sandbox-files.mjs';

export interface XmlDeclaration { version: '1.0'; encoding: string | null; standalone: boolean | null }
export interface XmlElement { type: 'element'; name: string; attributes: Record<string, string>; children: XmlNode[] }
export interface XmlText { type: 'text'; value: string }
export interface XmlCData { type: 'cdata'; value: string }
export interface XmlComment { type: 'comment'; value: string }
export interface XmlProcessingInstruction { type: 'instruction'; target: string; body: string }
export type XmlNode = XmlElement | XmlText | XmlCData | XmlComment | XmlProcessingInstruction;
export interface XmlDocument { type: 'document'; declaration: XmlDeclaration | null; children: XmlNode[] }
export interface XmlAPI { parseXML(value: string): XmlDocument; serializeXML(value: XmlDocument): string }
const LIMIT_BYTES = 2 * 1024 * 1024, LIMIT_DEPTH = 64, LIMIT_NODES = 20000, LIMIT_ATTRIBUTES = 256;
const failure = (code: 'INVALID_ARGUMENT' | 'RESOURCE_EXHAUSTED' | 'UNSUPPORTED', operation: string) => new MizarError(code, code === 'RESOURCE_EXHAUSTED' ? 'XML exceeds the bounded document limits' : code === 'UNSUPPORTED' ? 'XML DTD and XML 1.1 are not supported' : 'Invalid XML document', { operation });
function boundedText(value: unknown, operation: string): asserts value is string {
  if (typeof value !== 'string') throw failure('INVALID_ARGUMENT', operation);
  if (value.length > LIMIT_BYTES || sandboxUtf8Size(value) > LIMIT_BYTES) throw failure('RESOURCE_EXHAUSTED', operation);
}
function parse(value: string, operation: string): XmlDocument {
  boundedText(value, operation);
  const document: XmlDocument = { type: 'document', declaration: null, children: [] };
  const stack: XmlElement[] = []; let count = 0;
  const append = (node: XmlNode) => {
    if (++count > LIMIT_NODES) throw failure('RESOURCE_EXHAUSTED', operation);
    (stack.length ? stack[stack.length - 1].children : document.children).push(node);
  };
  const parser = new SaxesParser({ xmlns: true, defaultXMLVersion: '1.0', forceXMLVersion: true });
  parser.on('error', () => { throw failure('INVALID_ARGUMENT', operation); });
  parser.on('doctype', () => { throw failure('UNSUPPORTED', operation); });
  parser.on('xmldecl', declaration => {
    if (declaration.version !== '1.0') throw failure('UNSUPPORTED', operation);
    document.declaration = { version: '1.0', encoding: declaration.encoding ?? null, standalone: declaration.standalone === undefined ? null : declaration.standalone === 'yes' };
  });
  parser.on('opentag', tag => {
    if (stack.length >= LIMIT_DEPTH || Object.keys(tag.attributes).length > LIMIT_ATTRIBUTES) throw failure('RESOURCE_EXHAUSTED', operation);
    const attributes: Record<string, string> = Object.create(null);
    for (const [name, attribute] of Object.entries(tag.attributes)) attributes[name] = attribute.value;
    const node: XmlElement = { type: 'element', name: tag.name, attributes, children: [] }; append(node); stack.push(node);
  });
  parser.on('closetag', () => { stack.pop(); });
  parser.on('text', text => { append({ type: 'text', value: text }); });
  parser.on('cdata', text => { append({ type: 'cdata', value: text }); });
  parser.on('comment', text => { append({ type: 'comment', value: text }); });
  parser.on('processinginstruction', data => { append({ type: 'instruction', target: data.target, body: data.body }); });
  try { parser.write(value).close(); }
  catch (error) { if (error instanceof MizarError) throw error; throw failure('INVALID_ARGUMENT', operation); }
  return document;
}
function fields(value: unknown, names: readonly string[], operation: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw failure('INVALID_ARGUMENT', operation);
  const keys = Reflect.ownKeys(value); if (keys.length !== names.length || keys.some(key => typeof key !== 'string' || !names.includes(key))) throw failure('INVALID_ARGUMENT', operation);
  const result: Record<string, unknown> = Object.create(null);
  for (const name of names) { const descriptor = Object.getOwnPropertyDescriptor(value, name); if (!descriptor || !('value' in descriptor)) throw failure('INVALID_ARGUMENT', operation); result[name] = descriptor.value; }
  return result;
}
function array(value: unknown, operation: string): unknown[] {
  if (!Array.isArray(value) || value.length > LIMIT_NODES) throw failure(Array.isArray(value) ? 'RESOURCE_EXHAUSTED' : 'INVALID_ARGUMENT', operation);
  if (Reflect.ownKeys(value).length !== value.length + 1) throw failure('INVALID_ARGUMENT', operation);
  const result: unknown[] = [];
  for (let index = 0; index < value.length; index++) { const field = Object.getOwnPropertyDescriptor(value, String(index)); if (!field || !('value' in field)) throw failure('INVALID_ARGUMENT', operation); result.push(field.value); }
  return result;
}
function serialize(input: XmlDocument): string {
  const operation = 'serializeXML', root = fields(input, ['type', 'declaration', 'children'], operation);
  if (root.type !== 'document') throw failure('INVALID_ARGUMENT', operation);
  const pieces: string[] = []; const path = new Set<object>(); let bytes = 0, nodes = 0;
  const add = (value: string) => { bytes += sandboxUtf8Size(value); if (bytes > LIMIT_BYTES) throw failure('RESOURCE_EXHAUSTED', operation); pieces.push(value); };
  const text = (value: unknown) => { boundedText(value, operation); return value; };
  const escape = (value: string, attribute = false) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(attribute ? /"/g : /$^/g, '&quot;').replace(attribute ? /\t/g : /$^/g, '&#9;').replace(attribute ? /\n/g : /$^/g, '&#10;').replace(/\r/g, '&#13;');
  if (root.declaration !== null) {
    const declaration = fields(root.declaration, ['version', 'encoding', 'standalone'], operation);
    if (declaration.version !== '1.0' || declaration.encoding !== null && (typeof declaration.encoding !== 'string' || !/^[A-Za-z][A-Za-z0-9._-]*$/.test(declaration.encoding)) || ![null, true, false].includes(declaration.standalone as null | boolean)) throw failure('INVALID_ARGUMENT', operation);
    // Input is already a JS Unicode string. Output declares UTF-8 so encoding
    // through mz.encodeUTF8 never contradicts a preserved legacy byte encoding.
    add(`<?xml version="1.0" encoding="UTF-8"${declaration.standalone === null ? '' : ` standalone="${declaration.standalone ? 'yes' : 'no'}"`}?>`);
  }
  const visit = (value: unknown, depth: number) => {
    if (++nodes > LIMIT_NODES || depth > LIMIT_DEPTH) throw failure('RESOURCE_EXHAUSTED', operation);
    if (!value || typeof value !== 'object' || path.has(value)) throw failure('INVALID_ARGUMENT', operation);
    path.add(value);
    try {
      const typeDescriptor = Object.getOwnPropertyDescriptor(value, 'type'); if (!typeDescriptor || !('value' in typeDescriptor)) throw failure('INVALID_ARGUMENT', operation);
      switch (typeDescriptor.value) {
        case 'element': {
          const node = fields(value, ['type', 'name', 'attributes', 'children'], operation), name = text(node.name);
          if (!name || !node.attributes || typeof node.attributes !== 'object' || Array.isArray(node.attributes)) throw failure('INVALID_ARGUMENT', operation);
          const attributeKeys = Reflect.ownKeys(node.attributes); if (attributeKeys.length > LIMIT_ATTRIBUTES) throw failure('RESOURCE_EXHAUSTED', operation);
          // Validate XML names before composing markup. Namespace bindings and
          // duplicate expanded attribute names are checked by the final parser.
          const namePattern = NAME_RE;
          if (!namePattern.test(name)) throw failure('INVALID_ARGUMENT', operation);
          add(`<${name}`);
          for (const key of attributeKeys) { const descriptor = Object.getOwnPropertyDescriptor(node.attributes, key); if (typeof key !== 'string' || !namePattern.test(key) || !descriptor || !('value' in descriptor)) throw failure('INVALID_ARGUMENT', operation); add(` ${key}="${escape(text(descriptor.value), true)}"`); }
          const children = array(node.children, operation); if (!children.length) add('/>'); else { add('>'); for (const child of children) visit(child, depth + 1); add(`</${name}>`); } break;
        }
        case 'text': { const node = fields(value, ['type', 'value'], operation); add(escape(text(node.value))); break; }
        case 'cdata': { const node = fields(value, ['type', 'value'], operation), content = text(node.value); if (content.includes(']]>') || content.includes('\r')) throw failure('INVALID_ARGUMENT', operation); add(`<![CDATA[${content}]]>`); break; }
        case 'comment': { const node = fields(value, ['type', 'value'], operation), content = text(node.value); if (content.includes('--') || content.endsWith('-') || content.includes('\r')) throw failure('INVALID_ARGUMENT', operation); add(`<!--${content}-->`); break; }
        case 'instruction': { const node = fields(value, ['type', 'target', 'body'], operation), target = text(node.target), body = text(node.body); if (!NAME_RE.test(target) || /^xml$/i.test(target) || body.includes('?>') || body.includes('\r')) throw failure('INVALID_ARGUMENT', operation); add(`<?${target}${body ? ' ' + body : ''}?>`); break; }
        default: throw failure('INVALID_ARGUMENT', operation);
      }
    } finally { path.delete(value); }
  };
  for (const node of array(root.children, operation)) visit(node, 1);
  const result = pieces.join(''); parse(result, operation); return result;
}
/** Bounded ordered XML AST; no DOM, network, external entities, XPath or XSD. */
export function createXmlAPI(assertActive: () => void): XmlAPI {
  return { parseXML(value) { assertActive(); return parse(value, 'parseXML'); }, serializeXML(value) { assertActive(); return serialize(value); } };
}
