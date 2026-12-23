import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { isIOSLANAddress } from './ios-lan-server.mjs';

const ticketTTL = 5 * 60 * 1000;
const stateTTL = 10 * 60 * 1000;
const stateClockSkew = 30_000;
const stateLimit = 4096;
const bundleLimit = 64 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const bundlePattern = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const devicePattern = /^(?:[0-9a-f]{40}|[0-9a-f]{8}-[0-9a-f]{16})$/i;
const phases = new Set(['connecting', 'loading', 'ready', 'disconnected', 'unavailable', 'mismatch', 'load-failed']);
const invalidState = () => Object.assign(new Error('iOS 开发连接回执无效。'), { code: 'MIZAR_IOS_CONNECTION_STATE_INVALID' });
const cancelled = () => Object.assign(new Error('iOS 开发连接已停止。'), { code: 'MIZAR_PROCESS_CANCELLED' });

function usbBundleSource(value) {
  if (value === undefined) return undefined;
  const identity = value?.identity, keys = ['schema', 'platform', 'appId', 'environment', 'moduleFingerprint', 'nativeFingerprint'];
  if (!value || typeof value !== 'object' || typeof value.readBundle !== 'function' || typeof value.latest !== 'function'
      || !['app', 'explorer'].includes(value.profile) || !identity || typeof identity !== 'object' || Array.isArray(identity)
      || Object.keys(identity).length !== keys.length || keys.some(key => !Object.hasOwn(identity, key))
      || identity.schema !== 1 || identity.platform !== 'ios' || typeof identity.appId !== 'string'
      || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(identity.appId)
      || typeof identity.environment !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(identity.environment)
      || !/^[a-f0-9]{64}$/.test(identity.moduleFingerprint || '') || !/^[a-f0-9]{64}$/.test(identity.nativeFingerprint || '')) {
    throw new Error('iOS USB 页面来源或基座身份无效。');
  }
  return Object.freeze({ readBundle: value.readBundle, latest: value.latest, profile: value.profile,
    identity: Object.freeze(Object.fromEntries(keys.map(key => [key, identity[key]]))) });
}

/** The private address is accepted only in its canonical, locally generated form.
 * Neither the address nor the capability token is included in diagnostics. */
export function iosConnectionSession(connectionURL) {
  if (typeof connectionURL !== 'string' || connectionURL.length > 512) throw new Error('iOS 开发连接地址无效。');
  const match = connectionURL.match(/^http:\/\/([^/:]+):([1-9]\d{0,4})\/mizar-dev\/([a-f0-9-]{36})\/([a-f0-9]{64})$/);
  if (!match || !isIOSLANAddress(match[1]) || Number(match[2]) > 65535 || !uuid.test(match[3])) throw new Error('iOS 开发连接地址无效。');
  return match[3];
}

/** Receipts are deliberately secret-free, bounded and exact-shape. An HTTP
 * response or copied ticket is never accepted as a renderer-ready receipt. */
export function parseIOSConnectionState(text, { bundleId, session, now = Date.now() } = {}) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > stateLimit) throw invalidState();
  let value;
  try { value = JSON.parse(text); } catch { throw invalidState(); }
  const keys = ['schema', 'bundleId', 'session', 'phase', 'revision', 'updatedAt', 'expiresAt'];
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))
      || value.schema !== 1 || !bundlePattern.test(value.bundleId || '') || !uuid.test(value.session || '')
      || !phases.has(value.phase) || !Number.isSafeInteger(value.revision) || value.revision < 0
      || !Number.isSafeInteger(now) || now < 0 || !Number.isSafeInteger(value.updatedAt) || value.updatedAt < 0
      || !Number.isSafeInteger(value.expiresAt) || value.updatedAt > now + stateClockSkew
      // This receipt is timestamped by the phone, not this computer. Keep its
      // actual lifetime bounded, while applying the same small clock tolerance
      // to the expiry as to updatedAt (otherwise a phone ahead by 1 ms fails).
      || value.expiresAt > now + stateTTL + stateClockSkew
      || value.expiresAt <= value.updatedAt || value.expiresAt - value.updatedAt > stateTTL) throw invalidState();
  if (value.bundleId !== bundleId || value.session !== session) return undefined;
  // A valid old receipt is normal after the App spends time in the background.
  // It cannot acknowledge readiness, but must not prevent a fresh ticket from
  // reaching the reopened App. Explicit disconnection is the exception: this
  // command still honors its own session's intent if first observed after TTL.
  if (value.expiresAt <= now && value.phase !== 'disconnected') return undefined;
  return Object.freeze(Object.fromEntries(keys.map(key => [key, value[key]])));
}

async function boundedStateFile(path) {
  let before;
  try { before = await lstat(path); } catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1 || before.size > stateLimit) throw invalidState();
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== before.dev || opened.ino !== before.ino
        || opened.size !== before.size || opened.size > stateLimit) throw invalidState();
    // One bounded read, not readFile(): an untrusted writer cannot grow a small
    // receipt into an unbounded allocation while it is being inspected.
    const bytes = Buffer.alloc(stateLimit + 1);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    const after = await handle.stat();
    if (bytesRead !== opened.size || bytesRead > stateLimit || after.size !== opened.size
        || after.nlink !== 1 || after.dev !== opened.dev || after.ino !== opened.ino
        || after.mtimeMs !== opened.mtimeMs || after.ctimeMs !== opened.ctimeMs) throw invalidState();
    return bytes.subarray(0, bytesRead).toString('utf8');
  } finally { await handle.close(); }
}

function isMissingState(cause) {
  return cause?.code === 'ENOENT' || /no such file|does not exist|object not found|AFC_E_OBJECT_NOT_FOUND|AFC (?:error(?: code)?):?\s*8\b/i
    .test(`${cause?.message || ''}\n${cause?.stdout || ''}\n${cause?.stderr || ''}`);
}

/** Renew the short-lived USB handoff while the one dev command owns the
 * selected device. stopScheduling() is synchronous: call it before stopping
 * the process scope, then drain() afterwards so a pending child cannot deadlock
 * shutdown. No installation, launch, device discovery or alternate device lives
 * here. transfer/readState are optional test seams and receive owned paths. */
export async function startIOSConnectionKeeper({ connectionURL, usbSession, bundleId, deviceId, projectRoot, invoke, signal,
  log = () => {}, onState = () => {}, expectedRevision = () => undefined, intervalMs = 5000,
  now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, transfer, readState, bundleSource } = {}) {
  const usb = usbBundleSource(bundleSource);
  // 多机编译器只经 USB 交接已验证的快照，无需开启 LAN 服务或构造连接地址。
  const session = usb && connectionURL === undefined && typeof usbSession === 'string' && uuid.test(usbSession)
    ? usbSession : iosConnectionSession(connectionURL);
  if (!bundlePattern.test(bundleId || '') || !devicePattern.test(deviceId || '') || typeof projectRoot !== 'string'
      || typeof invoke !== 'function' || typeof log !== 'function' || typeof onState !== 'function'
      || typeof expectedRevision !== 'function' || typeof now !== 'function' || typeof setTimer !== 'function'
      || typeof clearTimer !== 'function' || !Number.isSafeInteger(intervalMs) || intervalMs < 1
      || transfer !== undefined && typeof transfer !== 'function' || readState !== undefined && typeof readState !== 'function') {
    throw new Error('iOS 开发连接维护参数无效。');
  }
  if (signal?.aborted) throw cancelled();
  const cache = resolve(projectRoot, '.cache');
  await mkdir(cache, { recursive: true });
  const cacheInfo = await lstat(cache);
  if (!cacheInfo.isDirectory() || cacheInfo.isSymbolicLink()) throw new Error('iOS 开发连接缓存目录无效。');
  const temporary = await mkdtemp(join(cache, 'ios-connection-'));
  const remote = 'Documents/.mizar-development';
  const fsync = ['fsync', `--app=${bundleId}`, `--udid=${deviceId}`];
  let stopped = false, disconnected = false, timer, pending, cleanup, sequence = 0;
  let lastUpdated = -1, lastNotification, failureShown = false;
  let bundleSnapshot, bundleDelivered = false;
  const active = () => { if (stopped || signal?.aborted) throw cancelled(); };
  const safeLog = message => { try { log(message); } catch { /* Diagnostics cannot change the handoff. */ } };
  const reportFailure = () => {
    if (failureShown || stopped || signal?.aborted) return;
    failureShown = true;
    safeLog('手机开发连接暂未完成，正在自动重试；请保持手机解锁并连接电脑。');
  };
  const recovered = () => {
    if (!failureShown) return;
    failureShown = false;
    safeLog('手机开发连接通道已恢复，正在等待页面加载回执。');
  };
  const stopScheduling = () => {
    if (stopped) return;
    stopped = true;
    if (timer !== undefined) { clearTimer(timer); timer = undefined; }
    signal?.removeEventListener('abort', stopScheduling);
  };
  signal?.addEventListener('abort', stopScheduling, { once: true });
  const readReceipt = async () => {
    const directory = join(temporary, `state-${++sequence}`);
    const remotePath = `${remote}-state.json`, path = join(directory, basename(remotePath));
    try {
      active();
      await mkdir(directory, { mode: 0o700 }); active();
      if (readState) await readState({ path, remotePath, invoke });
      // go-ios fsync pull treats dstPath as a directory and appends the remote
      // basename. It may return success without a file when the source is
      // absent; inspect only this round's actual expected file, never the dir.
      else await invoke([...fsync, 'pull', `--srcPath=${remotePath}`, `--dstPath=${directory}`]);
      active();
      const text = await boundedStateFile(path); active();
      return text === undefined ? undefined : parseIOSConnectionState(text, { bundleId, session, now: now() });
    } finally { await rm(directory, { recursive: true, force: true }); }
  };
  const observe = receipt => {
    if (!receipt || receipt.updatedAt < lastUpdated || disconnected && receipt.phase !== 'disconnected') return;
    // Reopening the same App starts connecting/0 before fetching the latest
    // manifest. Time is monotonic; the revision gate applies only to readiness.
    // In particular, a fresh manual disconnect must never be discarded merely
    // because this process had previously observed a higher rendered revision.
    lastUpdated = receipt.updatedAt;
    if (receipt.phase === 'disconnected') disconnected = true;
    const wanted = expectedRevision();
    if (receipt.phase === 'ready' && (!Number.isSafeInteger(wanted) || wanted < 1 || receipt.revision !== wanted)) return;
    const key = `${receipt.phase}:${receipt.revision}`;
    if (key === lastNotification) return;
    lastNotification = key;
    try { onState(receipt); } catch { /* Optional progress does not own the connection. */ }
  };
  const latestBundle = () => {
    const packet = usb.latest();
    if (!packet || packet.session !== session || packet.ok !== true || !Number.isSafeInteger(packet.sequence) || packet.sequence < 1) {
      throw new Error('iOS USB 页面尚未编译成功。');
    }
    return Object.freeze({ session, sequence: packet.sequence });
  };
  const sameBundle = packet => {
    const latest = latestBundle();
    if (latest.sequence !== packet.sequence) throw new Error('iOS USB 页面已更新，等待下一次交接。');
  };
  const prepareBundle = async () => {
    active();
    const packet = latestBundle();
    if (bundleSnapshot?.revision === packet.sequence) return bundleSnapshot;
    const received = await usb.readBundle(); active(); sameBundle(packet);
    if (!Buffer.isBuffer(received) || received.length < 1 || received.length > bundleLimit) throw new Error('iOS USB 页面大小无效。');
    const bytes = Buffer.from(received), path = join(temporary, 'current.bundle');
    const snapshot = Object.freeze({ revision: packet.sequence, size: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'), path });
    await writeFile(path, bytes, { mode: 0o600 }); active(); sameBundle(packet);
    bundleSnapshot = snapshot; bundleDelivered = false;
    return snapshot;
  };
  const handoff = async () => {
    active();
    const snapshot = usb ? await prepareBundle() : undefined; active();
    const timestamp = now();
    if (!Number.isSafeInteger(timestamp) || timestamp < 0) throw new Error('iOS 开发连接时钟无效。');
    const ticket = snapshot ? { schema: 2, bundleId, session, profile: usb.profile, identity: usb.identity,
      revision: snapshot.revision, sha256: snapshot.sha256, size: snapshot.size, expiresAt: timestamp + ticketTTL }
      : { schema: 1, bundleId, url: connectionURL, expiresAt: timestamp + ticketTTL };
    const payload = Buffer.from(JSON.stringify(ticket));
    const ticketPath = join(temporary, 'connection.json'), markerPath = join(temporary, 'connection.ready');
    await writeFile(ticketPath, payload, { mode: 0o600 }); active();
    await writeFile(markerPath, createHash('sha256').update(payload).digest('hex'), { mode: 0o600 }); active();
    try {
      if (transfer) {
        await transfer({ ticketPath, markerPath, remoteBase: remote, invoke,
          ...(snapshot ? { bundlePath: snapshot.path, transferBundle: !bundleDelivered, revision: snapshot.revision } : {}) });
        active(); if (snapshot) { sameBundle({ sequence: snapshot.revision }); bundleDelivered = true; } return;
      }
      // Remove the old publication gate before touching the shared large file.
      // A partial bundle/JSON copy must never be combined with an old marker.
      try { await invoke([...fsync, 'rm', `--path=${remote}.ready`]); } catch { active(); }
      active();
      if (snapshot && !bundleDelivered) {
        await invoke([...fsync, 'push', `--srcPath=${snapshot.path}`, `--dstPath=${remote}.bundle`], 120000);
        active(); sameBundle({ sequence: snapshot.revision });
      }
      await invoke([...fsync, 'push', `--srcPath=${ticketPath}`, `--dstPath=${remote}.json`]);
      active(); if (snapshot) sameBundle({ sequence: snapshot.revision });
      await invoke([...fsync, 'push', `--srcPath=${markerPath}`, `--dstPath=${remote}.ready`]);
      active(); if (snapshot) { sameBundle({ sequence: snapshot.revision }); bundleDelivered = true; }
    } catch (cause) {
      // Even a metadata/marker failure invalidates the remote-file assumption.
      // The next successful cycle retransmits the bounded bundle in full.
      if (snapshot) bundleDelivered = false;
      throw cause;
    }
  };
  const cycle = async first => {
    active();
    let readFailed = false;
    // Initial handoff must not depend on a receipt that this fresh session has
    // not produced yet. Subsequent polls observe explicit manual disconnection.
    if (!first) {
      try { observe(await readReceipt()); }
      catch (cause) { active(); if (!isMissingState(cause)) { readFailed = true; reportFailure(); } }
    }
    active();
    // A malformed or unreadable receipt may be the user's disconnect
    // tombstone. Never overwrite its session with another automatic ticket
    // until it can be read safely; only a genuinely absent receipt permits
    // the normal first-connection renewal path.
    if (readFailed) return;
    if (!disconnected) await handoff();
    recovered();
  };
  const schedule = () => {
    if (stopped || signal?.aborted || timer !== undefined) return;
    timer = setTimer(() => { timer = undefined; void pollNow(); }, intervalMs);
    timer?.unref?.();
  };
  const pollNow = (first = false) => {
    if (stopped || signal?.aborted) return Promise.resolve();
    if (pending) return pending;
    if (timer !== undefined) { clearTimer(timer); timer = undefined; }
    // Every caller shares the *handled* work promise, not the raw device
    // promise: concurrent pollNow() must not leak an unsanitized tool error.
    const work = (async () => {
      try { await cycle(first); }
      catch (cause) {
        if (first) throw Object.assign(new Error(signal?.aborted || stopped ? 'iOS 开发连接已停止。' : '开发地址未能自动传入所选手机，请保持 USB 连接并重试。'),
          { code: signal?.aborted || stopped ? 'MIZAR_PROCESS_CANCELLED' : 'MIZAR_IOS_CONNECTION_HANDOFF_FAILED' });
        if (!stopped && !signal?.aborted) reportFailure();
      } finally { if (pending === work) pending = undefined; schedule(); }
    })();
    pending = work;
    return work;
  };
  const drain = async () => {
    // Deliberately do not stop child processes here: the owner stops its scope
    // after stopScheduling(), then awaits this method to remove our temp only.
    stopScheduling();
    if (!cleanup) cleanup = (async () => { await pending?.catch(() => {}); await rm(temporary, { recursive: true, force: true }); })();
    return cleanup;
  };
  const stop = async () => { stopScheduling(); await drain(); };
  try { await pollNow(true); active(); }
  catch (cause) { stopScheduling(); await drain(); throw cause; }
  return Object.freeze({ session, stopScheduling, drain, stop, pollNow, get disconnected() { return disconnected; } });
}
