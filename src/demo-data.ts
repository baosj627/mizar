import { mz } from '@mizar/core';
import type { Mizar } from '@mizar/core';
import { capabilities } from './capability-catalog.ts';

export const recentStorageKey = 'demo.recent';
const recentWrites = new WeakMap<object, Promise<void>>();
export function normalizeDemoIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && capabilities.some(item => item.id === id)))].slice(0, 6);
}
export async function readDemoCollection(key: string, api: Pick<Mizar, 'getStorage'> = mz) {
  if (key === recentStorageKey) await recentWrites.get(api);
  return normalizeDemoIds(await api.getStorage(key));
}
export function recordRecent(id: string, api: Pick<Mizar, 'getStorage' | 'setStorage'> = mz): Promise<void> {
  if (!capabilities.some(item => item.id === id)) return Promise.resolve();
  // Visits can finish while another page is already opening. Serialize each
  // storage owner's read-modify-write so a slower visit cannot erase a later one.
  const write = (recentWrites.get(api) ?? Promise.resolve()).then(async () => {
    const previous = normalizeDemoIds(await api.getStorage(recentStorageKey));
    await api.setStorage(recentStorageKey, [id, ...previous.filter(value => value !== id)].slice(0, 6));
  });
  const settled = write.then(() => {}, () => {});
  recentWrites.set(api, settled);
  void settled.then(() => { if (recentWrites.get(api) === settled) recentWrites.delete(api); });
  return write;
}
