import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

// 使用自动化工具解析到的 Jimp，以及 UI 包自带的独立二维码编码器。
const require = createRequire(import.meta.url);
const { decodeQrCode } = require('miniprogram-automator/out/util');
const { Jimp } = createRequire(require.resolve('miniprogram-automator'))('jimp');
const qrcode = createRequire(new URL('../packages/ui/package.json', import.meta.url))('qrcode-generator');

test('微信远程调试能解码 GIF、PNG、JPEG 的 Base64 二维码', async () => {
  const expected = 'https://example.test/remote?id=1';
  const qr = qrcode(0, 'M');
  qr.addData(expected);
  qr.make();
  const gif = qr.createDataURL(6).split(',')[1];
  assert.equal(await decodeQrCode(gif), expected, 'GIF');

  const image = await Jimp.fromBuffer(Buffer.from(gif, 'base64'));
  for (const mime of ['image/png', 'image/jpeg']) {
    const bytes = await image.getBuffer(mime);
    assert.equal(await decodeQrCode(bytes.toString('base64')), expected, mime);
  }
});

test('微信远程调试收到损坏的图片时拒绝解码请求', async () => {
  await assert.rejects(decodeQrCode(Buffer.from('not an image').toString('base64')));
});
