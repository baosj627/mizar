import { createHash } from 'node:crypto';
import { chmod, lstat, mkdir } from 'node:fs/promises';
import { createServer, isIP } from 'node:net';
import { isAbsolute, resolve } from 'node:path';

const cancelled = () => Object.assign(new Error('iPhone 开发连接已取消。'), { code: 'MIZAR_PROCESS_CANCELLED' });
const noTunnel = () => ({ args: [], stop: async () => {} });
const failure = message => new Error(`[Mizar] ${message}`);
const delay = milliseconds => new Promise(resolveDelay => setTimeout(resolveDelay, milliseconds));

/** go-ios 1.3.2 supports userspace lockdown tunnels only above 17.4.0. */
export function supportsIOSUserspaceTunnel(version) {
  if (typeof version !== 'string' || !/^\d+(?:\.\d+){0,2}$/.test(version)) return false;
  const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
  return major > 17 || major === 17 && (minor > 4 || minor === 4 && patch > 0);
}

function listen(port) {
  return new Promise((accept, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen({ host: '127.0.0.1', port, exclusive: true }, () => {
      server.removeListener('error', reject);
      accept(server);
    });
  });
}
const close = server => new Promise((accept, reject) => server.close(error => error ? reject(error) : accept()));

export async function findIOSDeviceTunnelPort() {
  // The upstream userspace listener uses the tunnel-info port plus one.
  for (let attempt = 0; attempt < 16; attempt++) {
    const first = await listen(0), port = first.address().port;
    let second;
    try {
      if (port >= 65535) continue;
      second = await listen(port + 1);
      return port;
    } catch (error) { if (error.code !== 'EADDRINUSE') throw error; }
    finally { await Promise.all([close(first), second ? close(second) : undefined]); }
  }
  throw failure('无法为所选 iPhone 分配本机开发连接端口。');
}

async function pairDirectory(root, id) {
  const identity = createHash('sha256').update(id.toLowerCase()).digest('hex').slice(0, 32);
  const parents = ['.cache', '.cache/ios-device-tools', '.cache/ios-device-tools/pair-records', `.cache/ios-device-tools/pair-records/${identity}`];
  for (const part of parents) {
    const path = resolve(root, part);
    await mkdir(path, { recursive: true, mode: 0o700 });
    const info = await lstat(path);
    if (!info.isDirectory() || info.isSymbolicLink()) throw failure('iPhone 配对缓存必须位于本项目普通目录中。');
  }
  const path = resolve(root, parents.at(-1));
  await chmod(path, 0o700);
  return path;
}

function tunnelReady(value, id, port) {
  return value && value.udid?.toLowerCase() === id.toLowerCase() && value.userspaceTun === true
    && isIP(value.address) === 6 && Number.isInteger(value.rsdPort) && value.rsdPort > 0 && value.rsdPort <= 65535
    && value.userspaceTunPort === port + 1;
}

/** Own one optional userspace tunnel for one already-selected USB device.
 * A failed optional launch tunnel is cleaned up before the caller falls back.
 * No developer disk image download, global agent, or system network adapter. */
export async function startIOSDeviceTunnel({ binary, device, root, scope, env = process.env, signal, output = process.stdout,
  findPort = findIOSDeviceTunnelPort, fetch: fetcher = globalThis.fetch, wait = delay,
  now = Date.now, timeoutMs = 20_000 } = {}) {
  if (!supportsIOSUserspaceTunnel(device?.version)) return noTunnel();
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{8}-[0-9a-f]{16})$/i.test(device?.id || '')) throw failure('iPhone 开发连接缺少完整设备标识。');
  if (typeof binary !== 'string' || !isAbsolute(binary) || typeof root !== 'string' || !root || typeof scope?.spawn !== 'function') throw failure('iPhone 开发连接缺少项目工具或进程管理器。');
  if (!(timeoutMs > 0 && timeoutMs <= 20_000)) throw failure('iPhone 开发连接等待时间必须在 20 秒内。');
  const active = () => { if (signal?.aborted) throw cancelled(); };
  active();
  const deadline = now() + timeoutMs;
  const records = await pairDirectory(root, device.id), port = await findPort();
  if (!Number.isInteger(port) || port < 1024 || port > 65534) throw failure('iPhone 开发连接端口无效。');
  active();
  if (now() >= deadline) throw failure('iPhone 开发连接准备超时。');
  const environment = { ...env };
  for (const key of Object.keys(environment)) if (/^(?:ENABLE_GO_IOS_AGENT|GO_IOS_PPROF|GO_IOS_UDID|GO_IOS_AGENT_HOST|USBMUXD_SOCKET_ADDRESS)$/i.test(key)) delete environment[key];
  const args = [`--tunnel-info-port=${port}`, '--tunnel-info-host=127.0.0.1'];
  const record = scope.spawn(binary, ['tunnel', 'start', '--userspace', `--udid=${device.id}`, ...args, `--pair-record-path=${records}`], {
    cwd: root, env: environment, signal, stream: false,
  });
  let completion, stopped;
  record.completion.then(result => { completion = result; });
  const stop = () => {
    if (!stopped) {
      stopped = Promise.resolve().then(async () => {
        record.kill('SIGTERM');
        await record.completion;
      });
    }
    return stopped;
  };
  const log = message => typeof output === 'function' ? output(message) : output?.write?.(`${message}\n`);
  try {
    log('[Mizar] 正在准备所选 iPhone 的自动打开连接…');
    while (now() < deadline) {
      active();
      if (completion) throw failure('iPhone 自动打开连接已退出。');
      try {
        const timeout = AbortSignal.timeout(Math.max(1, Math.min(1000, deadline - now())));
        const response = await fetcher(`http://127.0.0.1:${port}/tunnel/${encodeURIComponent(device.id)}`, {
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout, redirect: 'error',
        });
        if (response.ok) {
          const body = await response.text();
          if (body.length <= 4096 && tunnelReady(JSON.parse(body), device.id, port)) {
            active();
            if (completion) throw failure('iPhone 自动打开连接已退出。');
            return { args, stop };
          }
        } else await response.body?.cancel();
      } catch { active(); }
      if (completion) throw failure('iPhone 自动打开连接已退出。');
      await wait(Math.min(200, Math.max(0, deadline - now())));
    }
    throw failure('iPhone 自动打开连接暂不可用。');
  } catch (error) {
    await stop();
    throw error;
  }
}
