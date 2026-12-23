import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createOwnedProcessScope } from './android-run-process.mjs';
import { startNativeDevSession } from './native-dev-session.mjs';
import { startIOSLANServer } from './ios-lan-server.mjs';
import { reclaimNativeDevelopment } from './native-dev-recovery.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const help = `Mizar iOS 局域网页面服务（Windows / macOS）\n\n  npm run dev:ios:lan                    只编译页面，不打包、不安装\n  npm run dev:ios:lan -- --host IP        指定电脑的私网 IPv4\n  npm run dev:ios:lan -- --port 4313      指定开发连接端口\n  npm run dev:ios:lan -- --profile explorer\n\n此高级入口仅启动服务，不为手机自动传入连接票据。\niOS 基座不提供手动换址入口；日常开发请运行 npm run dev:ios，选择手机后自动连接。\n保存后整页刷新；原生模块、权限或依赖变更仍需在 Mac 重打基座。\n只在可信私网使用，不配置公网转发；Ctrl+C 仅停止自己的编译与服务。\n`;

export function privateIPv4(host) {
  if (typeof host !== 'string' || !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return false;
  const parts = host.split('.').map(Number);
  if (parts.some((value, index) => value > 255 || String(value) !== host.split('.')[index])) return false;
  return parts[0] === 10 || parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31 || parts[0] === 192 && parts[1] === 168 || host === '127.0.0.1';
}
export function chooseIOSLANHost(interfaces = networkInterfaces()) {
  const addresses = [...new Set(Object.values(interfaces).flat().filter(item => item && !item.internal
    && (item.family === 'IPv4' || item.family === 4) && privateIPv4(item.address)).map(item => item.address))];
  if (!addresses.length) throw new Error('未找到电脑的私网 IPv4。请连接与 iPhone 相同的局域网，或用 --host 指定私网地址。');
  return addresses[0];
}
export function parseIOSLANArguments(args) {
  const options = { profile: 'app', host: undefined, port: 4313, help: false };
  for (let index = 0; index < args.length; index++) {
    const flag = args[index]; if (flag === '--') continue;
    if (flag === '--help' || flag === '-h') options.help = true;
    else if (['--host', '--port', '--profile'].includes(flag)) {
      const value = args[++index];
      if (!value || value.startsWith('-')) throw new Error(`${flag} 需要一个值。`);
      if (flag === '--host') { if (!privateIPv4(value)) throw new Error('--host 必须是电脑的私网 IPv4，不支持公网或域名。'); options.host = value; }
      else if (flag === '--port') {
        if (!/^[1-9]\d{0,4}$/.test(value) || Number(value) < 1024 || Number(value) > 65535) throw new Error('--port 必须在 1024–65535 之间。');
        options.port = Number(value);
      } else { if (!['app', 'explorer'].includes(value)) throw new Error('--profile 只能是 app 或 explorer。'); options.profile = value; }
    } else throw new Error(`未知参数 ${flag}；Windows 页面开发不选择 USB 设备。运行 --help 查看用法。`);
  }
  return options;
}

export async function runIOSLAN(options, { projectRoot = root, environment = process.env, output = process.stdout,
  errorOutput = process.stderr, signal, spawnChild, startSession = startNativeDevSession,
  startServer = startIOSLANServer, interfaces = networkInterfaces(), readIdentity, onReady, managedConnection = false,
  reclaimSession = reclaimNativeDevelopment, pause = delay } = {}) {
  if (options.help) { output.write(help); return; }
  // Managed USB delivery does not need a LAN address or a public listener.
  const host = options.host || (managedConnection ? '127.0.0.1' : chooseIOSLANHost(interfaces));
  const scope = createOwnedProcessScope({ spawnChild, stdout: output, stderr: errorOutput }), abort = new AbortController();
  let session, server, stopping = false, stopPromise, failure, ready = false, publication = Promise.resolve();
  let publishedRevision = 0, resolveFirstPublication;
  const clientState = { connected: false, manifestRevision: 0, bundleRevision: 0 };
  let finish; const stopped = new Promise(done => { finish = done; });
  const log = message => output.write(`[Mizar] ${message}\n`);
  const getClientState = () => Object.freeze({ ...clientState });
  const onClientResponse = receipt => {
    if (stopping || !receipt || !['manifest', 'bundle'].includes(receipt.kind)
        || !Number.isSafeInteger(receipt.revision) || receipt.revision < 1 || receipt.revision !== publishedRevision) return;
    if (!clientState.connected) {
      clientState.connected = true;
      log('手机已连接开发服务（已收到通过校验的页面请求）。');
    }
    if (receipt.kind === 'manifest') clientState.manifestRevision = Math.max(clientState.manifestRevision, receipt.revision);
    else if (receipt.revision > clientState.bundleRevision) {
      clientState.bundleRevision = receipt.revision;
      log(`页面 #${receipt.revision} 已发送到手机，下载响应已完成；是否显示成功仍以手机为准。`);
    }
  };
  const identityFor = readIdentity || (async () => JSON.parse((await scope.run(process.execPath,
    [resolve(projectRoot, 'scripts/ios-dev-base-identity.mjs')], { cwd: projectRoot, env: environment, stream: false, timeoutMs: 15000 })).stdout));
  const active = () => { if (failure) throw failure; if (stopping || abort.signal.aborted) throw Object.assign(new Error('iOS 页面开发已停止。'), { code: 'MIZAR_PROCESS_CANCELLED' }); };
  const fail = error => { if (!stopping) { failure = error; abort.abort(error); } };
  const stop = () => {
    if (stopPromise) return stopPromise;
    stopping = true;
    stopPromise = Promise.resolve().then(async () => {
      await server?.stop(); await scope.stop(); await session?.stop(); await publication.catch(() => {}); finish();
    });
    return stopPromise;
  };
  const onAbort = () => { void stop().catch(error => { failure ??= error; finish(); }); };
  const forwardAbort = () => abort.abort(signal?.reason);
  abort.signal.addEventListener('abort', onAbort, { once: true }); signal?.addEventListener('abort', forwardAbort, { once: true });
  if (signal?.aborted) forwardAbort();
  try {
    active(); await reclaimSession(projectRoot, 'ios-run', { signal: abort.signal, log }); active();
    const base = await identityFor(); active();
    const identity = { ...base, profile: options.profile }; delete identity.schema; delete identity.platform;
    const publish = packet => {
      publication = publication.then(async () => {
        for (let attempt = 0; attempt < 3; attempt++) {
          active();
          if (!session.latest?.ok || session.latest.sequence !== packet.sequence) return;
          // Identity/configuration failures remain fatal, including during a retry.
          const current = await identityFor(); active();
          if (JSON.stringify(current) !== JSON.stringify(base)) throw new Error('原生基座配置已变化：请在 Mac 重打基座，再重新启动页面开发服务。');
          try {
            if (await server.publish(packet, { retry: attempt > 0 })) {
              publishedRevision = packet.sequence;
              resolveFirstPublication?.();
              log(`页面编译 #${packet.sequence} 已就绪，等待连接的 iPhone 获取。`);
            }
            return;
          } catch (error) {
            active();
            if (!['MIZAR_IOS_LAN_BUNDLE_UNAVAILABLE', 'MIZAR_IOS_LAN_BUNDLE_INVALID'].includes(error.code)) throw error;
            if (error.code === 'MIZAR_IOS_LAN_BUNDLE_UNAVAILABLE' && attempt < 2) {
              await pause(250 * (attempt + 1), undefined, { signal: abort.signal });
              continue;
            }
            log(error.code === 'MIZAR_IOS_LAN_BUNDLE_INVALID'
              ? '页面包为空或超过 64 MiB，保留手机当前页面；继续监听，修正后保存重试。'
              : '页面包暂未读取成功，保留手机当前页面；继续监听，保存代码后重试。');
            return;
          }
        }
      }).catch(fail);
      return publication;
    };
    log('只编译 iOS 页面；不调用 Xcode、不读取签名、不构建或安装基座。');
    session = await startSession({ projectRoot, environment: { ...environment, MIZAR_APP_PLATFORM: 'ios' }, scope, signal: abort.signal,
      onCompiled: packet => {
        if (!packet.ok) log('页面编译失败，保留手机上的上一版页面；修正后继续。');
        else if (ready) void publish(packet);
      }, onError: fail }); active();
    server = await startServer({ host, port: managedConnection ? 0 : options.port, allowPortFallback: true, identity, session: session.session,
      readBundle: session.readBundle, latest: () => session.latest, onClientResponse }); active();
    if (!managedConnection && server.port && server.port !== options.port) log('原端口由其他服务占用，已自动选择空闲端口；未结束其他项目。');
    ready = true; await publish(session.latest); active();
    if (!publishedRevision) {
      // Do not start USB handoff with revision 0 after a transient initial read.
      // Keep compiling; the next successful save completes the same invocation.
      await new Promise((resolveReady, rejectReady) => {
        const cancelled = () => {
          resolveFirstPublication = undefined;
          rejectReady(failure || Object.assign(new Error('iOS 页面开发已停止。'), { code: 'MIZAR_PROCESS_CANCELLED' }));
        };
        resolveFirstPublication = () => {
          abort.signal.removeEventListener('abort', cancelled);
          resolveFirstPublication = undefined; resolveReady();
        };
        abort.signal.addEventListener('abort', cancelled, { once: true });
        if (abort.signal.aborted) cancelled();
      });
      active();
    }
    if (onReady) { await onReady({ connectionURL: server.connectionURL(host), identity, signal: abort.signal, getClientState,
      session: session.session, getPublishedRevision: () => publishedRevision,
      readPublishedBundle: async () => {
        active();
        const snapshot = server.readSnapshot?.();
        if (!snapshot || snapshot.revision !== publishedRevision) throw new Error('已发布页面包暂不可用。');
        return snapshot.bytes;
      } }); active(); }
    else log('局域网页面服务已启动，但未向手机传入连接票据；日常开发请停止此命令，改用 npm run dev:ios 自动连接。');
    log(managedConnection ? '页面通过所选手机的 USB 通道传输；不依赖同一 Wi-Fi 或手工填写开发地址。'
      : '电脑和 iPhone 需在同一可信局域网；Windows 防火墙仅放行此端口的专用网络。不要把地址分享给不信任的人。');
    if (!clientState.connected) {
      log(managedConnection ? '正在自动等待手机确认页面；请保持 USB 连接和手机解锁，无需复制开发地址。'
        : '正在等待自动连接回执；日常开发请使用 npm run dev:ios，无需在手机填写地址。');
    }
    if (onReady && !managedConnection) log('手机重开 App 后若连接未恢复，请重新运行 npm run dev:ios；手机端不提供手动换址入口。');
    log(managedConnection ? '保存页面后自动整页刷新；终端会确认手机实际加载就绪。Ctrl+C 停止本次服务。'
      : onReady ? '连接后保存页面会整页刷新；终端会单独确认连接和页面下载。Ctrl+C 停止本次服务。' : '这是整页刷新，不保留页面临时状态。Ctrl+C 停止；手机连接由 dev:ios 管理。');
    await stopped; if (failure) throw failure;
  } finally {
    await stop(); signal?.removeEventListener('abort', forwardAbort); abort.signal.removeEventListener('abort', onAbort);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const abort = new AbortController(), stop = () => abort.abort(); process.on('SIGINT', stop); process.on('SIGTERM', stop); process.on('SIGHUP', stop);
  try { await runIOSLAN(parseIOSLANArguments(process.argv.slice(2)), { signal: abort.signal }); if (abort.signal.aborted) process.exitCode = 130; }
  catch (error) { process.stderr.write(`[Mizar] ${error.message}\n`); process.exitCode = abort.signal.aborted ? 130 : 1; }
  finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); process.removeListener('SIGHUP', stop); }
}
