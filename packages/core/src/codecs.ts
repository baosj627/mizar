import { MizarError } from './errors.ts';
import { sandboxEncodeBytes, sandboxDecodeBytes, sandboxUtf8Bytes, sandboxDecodeUtf8 } from './sandbox-files.mjs';
import { createXmlAPI } from './xml.ts';
import type { XmlAPI } from './xml.ts';
export interface CodecAPI extends XmlAPI {
  /** Canonical RFC 4648 padded base64, at most 2 MiB of input bytes. */
  arrayBufferToBase64(buffer: ArrayBuffer): string;
  base64ToArrayBuffer(value: string): ArrayBuffer;
  /** Strict Unicode: rejects unpaired surrogates or malformed UTF-8; preserves BOM. */
  encodeUTF8(value: string): ArrayBuffer;
  decodeUTF8(buffer: ArrayBuffer): string;
}
/** Reuses the migrated VM-portable codec; no atob/btoa/Buffer/TextEncoder dependency. */
export function createCodecAPI(assertActive: () => void): CodecAPI {
  const codec = <T>(operation: string, work: () => T): T => {
    assertActive();
    try { return work(); }
    catch (error) { throw new MizarError((error as { code?: string })?.code === 'RESOURCE_EXHAUSTED' ? 'RESOURCE_EXHAUSTED' : 'INVALID_ARGUMENT', 'Invalid or oversized codec input', { operation }); }
  };
  return {
    ...createXmlAPI(assertActive),
    arrayBufferToBase64: buffer => codec('arrayBufferToBase64', () => sandboxEncodeBytes(buffer)),
    base64ToArrayBuffer: value => codec('base64ToArrayBuffer', () => sandboxDecodeBytes(value)),
    encodeUTF8: value => codec('encodeUTF8', () => sandboxUtf8Bytes(value).buffer as ArrayBuffer),
    decodeUTF8: buffer => codec('decodeUTF8', () => sandboxDecodeUtf8(sandboxEncodeBytes(buffer))),
  };
}
