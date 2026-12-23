import { execFile, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { privateIPv4 } from './dev-ios-lan.mjs';

const dnsSD = '/usr/bin/dns-sd';
const execute = promisify(execFile);
const lines = text => text.split(/\r?\n/);
const unescapeSpaces = name => name.replace(/\\032|\\ /g, ' ');

async function query(args, signal) {
  const result = await execute(dnsSD, ['-m', '-t', '1', ...args], {
    timeout: 1500, signal, shell: false, maxBuffer: 64 * 1024,
  });
  return result.stdout;
}

// 手机重名时常见 Android.local. / Android-2.local.。只用同一接口解析出来的 SRV 与 IPv4，不读 TXT。
async function resolveInstance({ name, type, index }, signal, lookup) {
  const args = ['-i', index];
  const record = await lookup([...args, '-L', name, type, 'local.'], signal);
  const expected = (name + '.' + type + '.local.').toLowerCase();
  const targets = new Set();
  for (const line of lines(record)) {
    const match = /^\d+:\d+:\d+\.\d+\s+(.+?) can be reached at ([a-z0-9][a-z0-9-]*\.local\.):([1-9]\d{0,4}) \(interface (\d+)\)\s*$/i.exec(line);
    if (match && unescapeSpaces(match[1]).toLowerCase() === expected && match[4] === index && Number(match[3]) <= 65535) {
      targets.add(match[2].toLowerCase() + ':' + match[3]);
    }
  }
  if (targets.size !== 1) return [];
  const [host, port] = targets.values().next().value.split(':');
  const addresses = await lookup([...args, '-G', 'v4', host], signal);
  const result = new Set();
  for (const line of lines(addresses)) {
    const [, action, , iface, hostname, ip] = line.trim().split(/\s+/);
    if (iface !== index || hostname?.toLowerCase() !== host || !privateIPv4(ip) || ip.startsWith('127.')) continue;
    if (action === 'Add') result.add(ip + ':' + port);
    if (action === 'Rmv') result.delete(ip + ':' + port);
  }
  return [...result];
}

function browse(type, onLine) {
  const child = spawn(dnsSD, ['-B', type, 'local.'], { stdio: ['ignore', 'pipe', 'ignore'], shell: false });
  child.on('error', () => {}); // Bonjour 不可用时仍保留 ADB。
  const reader = createInterface({ input: child.stdout });
  reader.on('error', () => reader.close());
  reader.on('line', onLine);
  return () => { reader.close(); child.kill(); };
}

// 每个阶段只开一个监听，不在每轮 ADB 轮询时重启进程。扫码结束/取消时立即关闭。
export function watchAndroidBonjour(type, instance, signal, { listen = browse, lookup = query } = {}) {
  signal.throwIfAborted();
  if (!['_adb-tls-pairing._tcp', '_adb-tls-connect._tcp'].includes(type) ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(instance)) return;
  const matches = new Map();
  const stop = listen(type, line => {
    const row = /^\S+\s+(Add|Rmv)\s+\S+\s+(\d+)\s+local\.\s+(\S+)\s+(.+?)\s*$/i.exec(line);
    if (!row || row[3].toLowerCase() !== type + '.') return;
    const name = unescapeSpaces(row[4]);
    if (name.replace(/ \([1-9]\d*\)$/, '').toLowerCase() !== instance.toLowerCase()) return;
    const index = row[2], key = index + ':' + name.toLowerCase();
    if (row[1].toLowerCase() === 'rmv') matches.delete(key);
    else matches.set(key, { name, type, index });
  });
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', close);
    stop();
    matches.clear();
  }
  signal.addEventListener('abort', close, { once: true });
  return {
    close,
    async endpoints() {
      if (matches.size !== 1) return [];
      const [key, item] = matches.entries().next().value;
      try {
        const endpoints = await resolveInstance(item, signal, lookup);
        return matches.get(key) === item && matches.size === 1 ? endpoints : [];
      } catch {
        signal.throwIfAborted();
        return [];
      }
    },
  };
}
