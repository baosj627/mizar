import test from 'node:test';
import assert from 'node:assert/strict';
import { createTaroLocation } from '../packages/adapters/src/taro-location.ts';

const foreground = () => ({ onAppShow() {}, offAppShow() {}, onAppHide() {}, offAppHide() {} });

test('WeChat location failure preserves original API message and receipt for diagnosis', async () => {
  for (const [message, code] of [
    ['getLocation:fail auth deny', 'PERMISSION_DENIED'],
    ['getLocation:fail auth cancel', 'CANCELLED'],
    ['getLocation:fail privacy authorization denied', 'SYSTEM_ERROR'],
    ['getLocation:fail timeout', 'TIMEOUT'],
    ['getLocation:fail cancel', 'CANCELLED'],
    ['getLocation:fail the api need to be declared in requiredPrivateInfos', 'SYSTEM_ERROR'],
  ]) {
    const receipt = { errMsg: message, errCode: 1000 };
    const owner = createTaroLocation({ ...foreground(), getLocation: async () => { throw receipt; } });
    try { await assert.rejects(owner.getLocation(), error => error.code === code && error.message === message && error.cause === receipt); }
    finally { owner.dispose(); }
  }
});

test('WeChat simulation does not become a real WGS84 fix and gives actionable device-preview guidance', async () => {
  let samples = 0;
  const owner = createTaroLocation({ ...foreground(), getDeviceInfo: () => ({ platform: 'devtools' }), getLocation: async () => { samples++; } });
  try {
    assert.equal(owner.capabilities.getLocation, false);
    await assert.rejects(owner.getLocation(), error => error.code === 'UNSUPPORTED' && /GCJ-02/.test(error.message) && /真机预览/.test(error.message));
    assert.equal(samples, 0);
  } finally { owner.dispose(); }
});
