import { MizarError } from '../../packages/core/src/errors.ts';
import { RESUMABLE_UPLOAD_PROTOCOL, MAX_MEMORY_RESUMABLE_UPLOAD_BYTES, snapshotResumableUploadOptions } from '../../packages/core/src/resumable-upload-options.ts';
import type { ResumableUploadAPI, ResumableUploadPort } from '../../packages/core/src/resumable-upload.ts';
export { snapshotResumableUploadOptions } from '../../packages/core/src/resumable-upload-options.ts';
/** Optional App/H5 leaf. This WeChat provider does not declare original SHA256
 * source verification. Keep public API/options and ordinary uploadFile intact. */
export function createResumableUploadAPI(port: ResumableUploadPort): ResumableUploadAPI & { dispose(): void } {
  let disposed=false;const active=()=>{port.assertActive();if(disposed)throw new MizarError('CANCELLED','Upload owner was retired');};
  return {
    getResumableUploadCapabilities(){active();return {create:false,protocol:RESUMABLE_UPLOAD_PROTOCOL,maxBytes:MAX_MEMORY_RESUMABLE_UPLOAD_BYTES,maxChunkBytes:65536,maxContexts:4,background:false,requiresApplicationServer:true,source:'bounded-memory',nativeStreamingHash:false};},
    async createResumableUpload(input){active();snapshotResumableUploadOptions(input,port.development);throw new MizarError('UNSUPPORTED','This WeChat provider has no original SHA256 verified upload source');},
    dispose(){disposed=true;},
  };
}
