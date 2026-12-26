import { util } from '@kit.ArkTS';
import * as nativeSvga from 'libmizar_svga.so';

export async function prepareScene(encoded: string): Promise<Uint8Array | undefined> {
  try { return await nativeSvga.prepare(encoded); } catch (_) { return undefined; }
}

// Keep unknown wire layouts on the existing decoder. Never retry a player
// load or bypass the scene, texture and frame checks in MizarSvgaView.
export async function decodeScene(encoded: string): Promise<Uint8Array> {
  try {
    const decoded = await nativeSvga.decode(encoded);
    if (decoded && decoded.length > 0) return decoded;
  } catch (_) {}
  return new util.Base64Helper().decode(encoded);
}
