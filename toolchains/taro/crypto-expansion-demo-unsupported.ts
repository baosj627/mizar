import { MizarError } from '../../packages/core/src/errors.ts';
import type { Mizar } from '../../packages/core/src/types.ts';
/** Manual demo only. Public mz methods still exist; no WeChat advanced hash
 * provider exists, so never run, print or pretend to verify fixed vectors. */
export async function runCryptoExpansionDemo(_api: Pick<Mizar, 'digest' | 'hmac' | 'encodeUTF8' | 'getCryptoCapabilities'>, assertOwner: () => void = () => {}) {
  assertOwner();
  throw new MizarError('UNSUPPORTED', 'This WeChat target has no advanced cryptographic provider for these vectors');
}
