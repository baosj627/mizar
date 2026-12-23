import { validateAndroidSnapshotAssets } from './android-bundle-snapshot.mjs';

export const compileMessagePrefix = '[mizar:android:compiled] ';
const sessionPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

/** Only a bounded, session-bound compiler hook packet can request a reload. */
export function createCompileMessageParser(session, receive) {
  if (!sessionPattern.test(session) || typeof receive !== 'function') throw new Error('Invalid Android compiler session');
  let buffer = '', sequence = 0;
  return chunk => {
    buffer += chunk.toString();
    if (buffer.length > 65536) buffer = buffer.slice(-65536);
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).replace(/\r$/, ''); buffer = buffer.slice(newline + 1);
      if (!line.startsWith(compileMessagePrefix) || line.length > 65000) continue;
      let packet;
      try { packet = JSON.parse(line.slice(compileMessagePrefix.length)); } catch { continue; }
      if (!packet || typeof packet !== 'object' || Object.keys(packet).some(key => !['session', 'sequence', 'ok', 'hash', 'assets'].includes(key))
          || packet.session !== session || !Number.isSafeInteger(packet.sequence)
          || packet.sequence <= sequence || typeof packet.ok !== 'boolean'
          || !(packet.hash === null || typeof packet.hash === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(packet.hash))) continue;
      if (packet.assets !== undefined) {
        try { if (!packet.ok) continue; validateAndroidSnapshotAssets(packet.assets); } catch { continue; }
      }
      sequence = packet.sequence; receive(packet);
    }
  };
}

/** Reloads never overlap. A save burst retains only its newest successful build. */
export function createReloadQueue({ reload, onError = () => {}, debounceMs = 100 } = {}) {
  if (typeof reload !== 'function') throw new Error('A reload callback is required');
  let pending, running, timer, stopping = false, highest = 0;
  const drain = () => {
    timer = undefined;
    if (stopping || running || !pending) return;
    const packet = pending; pending = undefined;
    running = Promise.resolve().then(() => { if (!stopping) return reload(packet); }).catch(error => {
      if (!stopping) onError(error);
    }).finally(() => {
      running = undefined;
      if (!stopping && pending) timer = setTimeout(drain, debounceMs);
    });
  };
  return {
    request(packet, { retry = false } = {}) {
      if (stopping || !packet?.ok || !Number.isSafeInteger(packet.sequence) || packet.sequence < highest || packet.sequence === highest && !retry) return false;
      highest = packet.sequence; pending = packet;
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(drain, debounceMs); return true;
    },
    invalidate(sequence) {
      if (Number.isSafeInteger(sequence) && sequence > highest) highest = sequence;
      pending = undefined;
      if (timer !== undefined) clearTimeout(timer);
    },
    async stop() {
      stopping = true; pending = undefined;
      if (timer !== undefined) clearTimeout(timer);
      await running;
    },
  };
}

export function parseReverseMappings(text) {
  if (typeof text !== 'string' || text.length > 65536) throw new Error('Invalid ADB reverse inventory');
  const mappings = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const fields = line.trim().split(/\s+/);
    if (fields.length !== 3 || !/^tcp:\d{1,5}$/.test(fields[1]) || !/^tcp:\d{1,5}$/.test(fields[2])) continue;
    const remote = Number(fields[1].slice(4)), local = Number(fields[2].slice(4));
    if (remote >= 1 && remote <= 65535 && local >= 1 && local <= 65535) mappings.push({ remote, local });
  }
  return mappings;
}

export function parseAndroidRunArguments(args) {
  const options = { profile: 'app', watch: true, list: false, help: false, deviceId: undefined };
  const values = [...args];
  for (let index = 0; index < values.length; index++) {
    const flag = values[index];
    if (flag === '--') continue;
    if (flag === '--list') options.list = true;
    else if (flag === '--help' || flag === '-h') options.help = true;
    else if (flag === '--no-watch') options.watch = false;
    else if (flag === '--device' || flag === '--profile') {
      const value = values[++index];
      if (!value || value.startsWith('-')) throw new Error(`${flag} 需要一个值。`);
      if (flag === '--device') options.deviceId = value;
      else if (['app', 'explorer'].includes(value)) options.profile = value;
      else throw new Error('--profile 只能是 app 或 explorer。');
    } else throw new Error(`未知参数：${flag}。运行 pnpm dev:android --help 查看用法。`);
  }
  return options;
}

/** ADB shell ultimately invokes a remote shell: validate every substituted value. */
export function androidLaunchArguments({ bundleId, devicePort, revision = 0, session }) {
  if (!/^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(bundleId)) throw new Error('Invalid Android application identity');
  // Android/OEM waiting-shell replies can terminate without a completion
  // status even after launch. The runner verifies native readiness separately.
  const args = ['shell', 'am', 'start', '-S', '-n', `${bundleId}/org.mizar.playground.MainActivity`];
  if (devicePort !== undefined) {
    if (!Number.isInteger(devicePort) || devicePort < 1 || devicePort > 65535 || !sessionPattern.test(session)
        || !Number.isSafeInteger(revision) || revision < 1) throw new Error('Invalid Android development URL');
    args.push('--es', 'mizar_dev_url', `http://127.0.0.1:${devicePort}/main.lynx.bundle?mizar_reload=${session}-${revision}`);
  }
  return args;
}
