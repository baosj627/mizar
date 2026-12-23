import { util } from '@kit.ArkTS';
import { ShaResult, MizarNativeTaskError, validateNativeTask } from './MizarTaskPolicy';
import { MizarWorkerTask, nativeTaskDigest } from './MizarTaskContext';

/** The optional background digest leaf; never imports the database engine. */
export async function executeNativeDigestTask(action: string, json: string, task: MizarWorkerTask): Promise<Object> {
  const args = validateNativeTask(action, json); task.check();
  if (action !== 'runNativeTask') throw new MizarNativeTaskError('UNSUPPORTED');
  const bytes = new util.Base64Helper().decodeSync(args.data!); task.check();
  const hash = nativeTaskDigest(bytes); task.check();
  const result: ShaResult = { type: 'sha256', hash: hash, size: bytes.byteLength, backend: 'harmony-worker' }; return result;
}
