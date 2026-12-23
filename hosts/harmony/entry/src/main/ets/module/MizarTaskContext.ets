import { systemDateTime } from '@kit.BasicServicesKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { NativeTaskArgs, MizarNativeTaskError } from './MizarTaskPolicy';

/** Shared deadlines and safe database naming, independent of execution leaves. */
export class MizarWorkerTask {
  args: NativeTaskArgs; deadline: number; cancelled: string = '';
  constructor(args: NativeTaskArgs, deadline: number) { this.args = args; this.deadline = deadline; }
  check(): void {
    if (this.cancelled) throw new MizarNativeTaskError(this.cancelled);
    if (this.deadline > 0 && systemDateTime.getUptime(systemDateTime.TimeType.STARTUP, false) >= this.deadline) throw new MizarNativeTaskError('TIMEOUT');
  }
}
export function nativeTaskDigest(bytes: Uint8Array): string {
  const digest = cryptoFramework.createMd('SHA256'); digest.updateSync({ data: bytes });
  let result = ''; for (const value of digest.digestSync().data) result += value.toString(16).padStart(2, '0'); return result;
}
