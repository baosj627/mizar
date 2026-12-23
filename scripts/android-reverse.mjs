import { randomInt } from 'node:crypto';
import { parseReverseMappings } from './android-run-protocol.mjs';

/** Own one concrete listener. ADB 37's ACL uses literal remote keys, so tcp:0
 * would leave a stale authorization and can disrupt other live reverse tunnels.
 * --no-rebind on a concrete free port keeps both the device and host ACL aligned.
 */
export async function createAndroidReverseTunnel({ adbRun, hostPort, choosePort = () => randomInt(16384, 65536) }) {
  if (!Number.isInteger(hostPort) || hostPort < 1 || hostPort > 65535) throw new Error('Invalid Android bundle host port');
  const tried = new Set();
  for (let attempt = 0; attempt < 8; attempt++) {
    const remote = attempt === 0 ? hostPort : choosePort();
    if (!Number.isInteger(remote) || remote < 1 || remote > 65535) throw new Error('Invalid Android bundle device port');
    if (tried.has(remote)) continue;
    tried.add(remote);
    const before = parseReverseMappings((await adbRun(['reverse', '--list'], { phase: '读取现有 Bundle 反向通道' })).stdout);
    if (before.some(item => item.remote === remote)) continue;
    let allocated;
    try {
      allocated = await adbRun(['reverse', '--no-rebind', `tcp:${remote}`, `tcp:${hostPort}`], { phase: '创建 Bundle 反向通道' });
    } catch (error) {
      const original = error.cause || error;
      if (['MIZAR_PROCESS_CANCELLED', 'MIZAR_ADB_CONNECTION_CHANGED', 'MIZAR_PROCESS_TIMEOUT'].includes(error.code)
          || !/address already in use|cannot rebind existing socket/i.test(`${original.stderr || ''}\n${original.stdout || ''}`)) throw error;
      continue; // Nothing was bound; never remove someone else's listener.
    }
    const after = parseReverseMappings((await adbRun(['reverse', '--list'], { phase: '确认新建 Bundle 反向通道' })).stdout);
    const owned = after.filter(item => item.remote === remote && item.local === hostPort);
    const reply = allocated.stdout.trim();
    if (owned.length !== 1 || reply && reply !== String(remote)) throw new Error('ADB 没有确认本次独占 Bundle 隧道；不会覆盖已有端口映射。');
    return owned[0];
  }
  throw new Error('没有找到空闲的 Android 开发端口；未覆盖或删除已有端口映射。');
}
