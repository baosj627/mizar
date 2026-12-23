// Adapted from Mizar/common/MizarMmkvRootDirectory.ets.
// Only the app-owned directory resolver is retained; no caller-selected roots.
import { fileIo as fs } from '@kit.CoreFileKit';

export function mizarMmkvRootDirectory(path: string): string {
  if (!path.startsWith('/') || path.indexOf('\0') >= 0) throw new Error('Invalid MMKV directory');
  if (!fs.accessSync(path)) fs.mkdirSync(path, true);
  const directory = fs.openSync(path, fs.OpenMode.READ_ONLY);
  try {
    if (!fs.statSync(directory.fd).isDirectory()) throw new Error('MMKV root is not a directory');
    const resolved = directory.path;
    if (!resolved.startsWith('/')) throw new Error('MMKV root resolution failed');
    return resolved;
  } finally { fs.closeSync(directory); }
}
