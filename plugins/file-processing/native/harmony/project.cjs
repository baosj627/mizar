'use strict';
const { stage, replace, advertise } = require('../../../../hosts/harmony/hvigor/mizar-rust.cjs');

function projectSystem(source) {
  const marker = "    if (action === 'readManagedFile') return this.readManagedFile(json);";
  const block = `    if (action === 'transformManagedFile') {
      try { return await transformManaged(this, this.ownedMediaDirectory(), json, (): boolean => !this.disposed); }
      catch (error) {
        throw new MizarSystemError(error instanceof FileHashError ? error.code : 'MEDIA_ERROR', 'Managed file transform failed.');
      }
    }
    if (action === 'hashManagedFile') {
      try { return await hashManaged(this, json, (): boolean => !this.disposed); }
      catch (error) {
        throw new MizarSystemError(error instanceof FileHashError ? error.code : 'MEDIA_ERROR', 'Managed file digest failed.');
      }
    }`;
  return "import { hashManaged, transformManaged, FileHashError } from './MizarRustFile';\n" + replace(source, marker, block + '\n' + marker);
}

function projectCheckpoint(source) {
  return "import { CheckpointPrefix } from './MizarRustFile';\n" + replace(source,
    "const digest=cryptoFramework.createMd('SHA256');", "const digest=new CheckpointPrefix();");
}

function project(root, writes) {
  if (!stage(root, writes, 'file-processing', 'file', 'MizarRustFile.ets')) return;
  const file = 'src/main/ets/module/MizarSystem.ets';
  writes.set(file, Buffer.from(projectSystem(writes.get(file).toString())));
  const checkpoint = 'src/main/ets/module/MizarDownloadCheckpoints.ets';
  if (writes.has(checkpoint)) writes.set(checkpoint, Buffer.from(projectCheckpoint(writes.get(checkpoint).toString())));
  advertise(writes, 'hashManagedFile');
  advertise(writes, 'transformManagedFile');
}
module.exports = { project, projectSystem, projectCheckpoint };
