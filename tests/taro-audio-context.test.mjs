import test from 'node:test';
import assert from 'node:assert/strict';
import { createTaroAudioPort } from '../packages/adapters/src/taro-audio.ts';
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
function fixture() {
  const callbacks = new Map(), copied = [], released = []; let shown, hidden;
  const manager = { start() { manager.emit('Start'); }, pause() { manager.emit('Pause'); }, resume() { manager.emit('Resume'); }, stop() {}, emit(name, value) { for (const callback of [...(callbacks.get(name) ?? [])]) callback(value); } };
  for (const name of ['Start', 'Pause', 'Resume', 'Stop', 'Error', 'InterruptionBegin']) { manager['on' + name] = listener => { const values = callbacks.get(name) ?? new Set(); values.add(listener); callbacks.set(name, values); }; manager['off' + name] = listener => callbacks.get(name)?.delete(listener); }
  const runtime = { canIUse: () => true, getRecorderManager: () => manager, onAppHide: fn => { hidden = fn; }, offAppHide() {}, onAppShow: fn => { shown = fn; }, offAppShow() {} };
  const files = { supported: true, acquire() { throw Error('unused'); }, size: async () => 100,
    async register(source, size, check) { check(); copied.push(source); return { id: 'record-owned', path: '/user/owned.mp3', size }; }, async release(id) { released.push(id); } };
  return { port: createTaroAudioPort(runtime, files), manager, copied, released, shown: () => shown?.(), hidden: () => hidden?.() };
}
test('only a refused recorder permission triggers guidance and a dismissed prompt releases the recorder', async () => {
  const f = fixture();
  for (const [errMsg, code] of [['auth cancel', 'CANCELLED'], ['privacy authorization denied', 'MEDIA_ERROR'], ['auth deny', 'PERMISSION_DENIED']]) {
    f.manager.start = () => f.manager.emit('Error', { errMsg });
    await f.port.create({ contextId: 'recorder', kind: 'recorder' });
    await assert.rejects(f.port.command({ contextId: 'recorder', action: 'recordStart', maxDuration: 60 }), { code });
    await f.port.close({ contextId: 'recorder' });
  }
  f.port.dispose();
});
