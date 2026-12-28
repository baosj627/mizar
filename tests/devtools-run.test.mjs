import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDevtoolsArguments as parse, runDevtools } from '../scripts/devtools-run.mjs';

const noop = () => {};
const mocks = {
  log: noop, lock: () => ({ release: noop }),
  list: async () => ({ devices: [
    { platform: 'harmony', id: 'DEV', ready: true, raw: { id: 'DEV', kind: 'device', connection: 'usb' } },
  ] }),
  receipts: () => ({ fingerprint: () => 'native', record: () => ({ matches: async () => false }) }),
  boot: noop, build: assert.fail, install: assert.fail, session: assert.fail,
};

test('鸿蒙运行显示首条 ArkTS 原因、位置与本轮日志，不丢失跨块或超出进程尾部的错误', async () => {
  const path = '.cache/native-logs/harmony/app-debug-a0123456789abcde-1798443692661.log';
  const messages = [];
  await assert.rejects(runDevtools(parse(['--device', 'harmony:DEV']), {
    ...mocks, log: line => messages.push(line),
    async build(platform, profile, device, signal, { quiet, onStdout, onStderr }) {
      assert.equal(quiet, true);
      onStderr('\x1b[31m> hvigor ERROR: Failed :entry:app@CompileArkTS...\x1b[0m\r\n');
      onStdout('> hvigor ERROR: ArkTS Compiler Error\n1 ERROR: 10605093 ArkTS Compiler Error\n');
      const detail = Buffer.from('Error Message: 无法在 stand-alone functions 使用 this At File: /Users/test/private/.generated/mizar-entry/src/main/ets/pages/Main.ets:48:7\n');
      onStdout(detail.subarray(0, 16));
      onStdout(detail.subarray(16));
      onStdout('WARN: noisy output\n'.repeat(16000));
      onStderr('> hvigor ERROR: BUILD FAILED in 10s\nError: Harmony native command failed (1); diagnostics: /Users/test/private/' + path);
      throw Object.assign(new Error('secret'), { exitCode: 1, stdout: 'Error: tail only' });
    },
  }), error => {
    assert.match(error.message, /harmony:native 构建失败，未使用旧包/);
    assert.match(error.message, /CompileArkTS.*10605093.*退出码 1.*无法在 stand-alone functions 使用 this/);
    assert.match(error.message, /Main\.ets:48:7/);
    assert.ok(error.message.includes(path));
    assert.doesNotMatch([error.message, ...messages].join('\n'), /Users|private|secret|noisy|tail only|\x1b|BUILD FAILED/);
    return true;
  });
});

test('运行失败保留锁持有者、跨流错误与退出信号，不回显本机信息，取消时不报构建失败', async () => {
  const options = parse(['--device', 'harmony:DEV']);
  const fail = data => runDevtools(options, { ...mocks, build: async () => { throw data; } });
  await assert.rejects(fail({ exitCode: 9, stderr: 'private diagnostic', stdout: 'business data' }), error => {
    assert.match(error.message, /退出码 9.*未取得.*构建命令/);
    assert.doesNotMatch(error.message, /private|business/);
    return true;
  });
  await assert.rejects(fail({ stderr: 'file:///Users/test/scripts/build-output-lock.mjs:44\nError: 原生共享构建输出已被 PID 123 占用。锁：/Users/test/x' }), error => {
    assert.match(error.message, /已被 PID 123 占用/);
    assert.doesNotMatch(error.message, /位置|Users|\.mjs/);
    return true;
  });
  await assert.rejects(fail({
    stdout: 'Error Message: Cannot find name Widget for DEV at http://example.test/debug 192.0.2.1',
    stderr: 'Error: Harmony native command failed (1); diagnostics: C:\\private\\.cache\\native-logs\\harmony\\app-debug-a0123456789abcde-1798443692661.log',
    exitSignal: 'SIGKILL',
  }), error => {
    assert.match(error.message, /SIGKILL.*Cannot find name Widget/);
    assert.match(error.message, /\.cache\/native-logs\/harmony\//);
    assert.doesNotMatch(error.message, /DEV|private|example|192\.0/);
    return true;
  });
  const controller = new AbortController();
  await assert.rejects(runDevtools(options, { ...mocks, signal: controller.signal,
    build: async () => { controller.abort(); throw new Error('ignored'); },
  }), { name: 'AbortError' });
});
