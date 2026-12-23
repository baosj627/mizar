import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toolEnvironment } from './tool-paths.mjs';
import { getNativeProduct } from './native-identity.mjs';
import { resolveAdb, discoverAndroidDevices, selectAndroidDevice } from './android-devices.mjs';
import { parseAndroidFrameStats, collectAndroidFrameStats, parsePerformanceArguments, compareAndroidFrameReports } from './android-frame-stats.mjs';

const runFile = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const help = `Android 只读帧采样\n\n  pnpm perf:android --device <ID> --duration 30 --build-mode release --engine v8\n  pnpm perf:android --profile explorer --frame-budget-ms 8.333\n  pnpm perf:android compare before.json after.json\n\n先手动打开应用，提示开始后重复同一段操作。采样 1..60 秒，只读取本应用 gfxinfo，\n不安装、启动、点击、清除数据、重置统计或修改系统设置。报告默认保存到 .cache/performance/android。\n--output <路径> 可指定新报告文件，不覆盖已有文件。默认帧预算 16.667ms，不自动识别刷新率。\n--build-mode 与 --engine 是人工标签，不冒充实际运行时确认。输出为 HWUI 完成耗时，不是屏幕 FPS。\n`;

export async function runAndroidPerformance(options, { projectRoot = root, environment = process.env, input = process.stdin, output = process.stdout, signal, run = runFile } = {}) {
  if (options.help) { output.write(help); return; }
  if (options.compare) {
    const reports = await Promise.all(options.compare.map(async path => {
      const value = await readFile(resolve(projectRoot, path), 'utf8');
      if (Buffer.byteLength(value) > 1024 * 1024) throw new Error('性能报告超过限定大小。');
      return JSON.parse(value);
    }));
    const comparison = compareAndroidFrameReports(...reports);
    output.write(`${JSON.stringify(comparison, null, 2)}\n`); return comparison;
  }
  const env = toolEnvironment(projectRoot, environment);
  const adb = await resolveAdb({ environment: env });
  const inventory = await discoverAndroidDevices(adb, { run });
  const selected = await selectAndroidDevice(inventory, { deviceId: options.deviceId, input, output, signal });
  const workspace = JSON.parse(await readFile(resolve(projectRoot, 'mizar.workspace.json'), 'utf8'));
  const { bundleId: packageName } = getNativeProduct(workspace, 'android', options.profile);
  const target = selected.transport ? ['-t', selected.transport] : ['-s', selected.id];
  const readSnapshot = async () => {
    let result;
    try {
      result = await run(adb, [...target, 'shell', 'dumpsys', 'gfxinfo', packageName, 'framestats'], {
        encoding: 'utf8', timeout: 5000, maxBuffer: 8 * 1024 * 1024, windowsHide: true, shell: false, signal,
      });
    } catch {
      throw new Error(signal?.aborted ? '采样已取消。' : '无法读取所选设备的应用帧数据。请检查连接；不会切换到其他设备或重启 ADB。');
    }
    return parseAndroidFrameStats(typeof result === 'string' ? result : result.stdout, packageName);
  };
  const startedAt = new Date().toISOString();
  const sample = await collectAndroidFrameStats({ readSnapshot, durationSeconds: options.durationSeconds, frameBudgetMs: options.frameBudgetMs, signal,
    onStarted: () => output.write(`[Mizar] 开始 ${options.durationSeconds} 秒只读采样。请在手机重复待比较的操作；Ctrl+C 取消。\n`),
  });
  const report = {
    schema: 1, kind: 'mizar-android-hwui-sample', startedAt, finishedAt: new Date().toISOString(),
    packageName, profile: options.profile,
    device: { key: createHash('sha256').update(selected.id).digest('hex'), model: selected.model, connection: selected.connection },
    labels: { buildMode: options.buildMode, engine: options.engineLabel, source: 'user-supplied-unverified' },
    actualEngine: null, frameBudgetMs: options.frameBudgetMs, sample,
    limitations: ['仅 Android HWUI 窗口帧完成耗时；不是屏幕 FPS、输入响应时间或 JS 耗时。', '轮询读取滚动缓冲区可能漏帧，窗口含弹层；不覆盖所有 SurfaceView/媒体/GPU 渲染。', '帧预算来自命令参数，不代表已测得刷新率；不能仅据阈值计算精确掉帧数。'],
  };
  const directory = resolve(projectRoot, '.cache/performance/android');
  if (!options.output) await mkdir(directory, { recursive: true });
  const destination = options.output ? resolve(projectRoot, options.output) : resolve(directory, `${startedAt.replaceAll(':', '-')}-${randomUUID().slice(0, 8)}.json`);
  await writeFile(destination, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  const values = sample.summary;
  output.write('[Mizar] 主进程 HWUI Pipeline：' + (sample.pipeline ?? '未识别，报告无法核实渲染管线。') + '\n');
  output.write(sample.available
    ? `[Mizar] 有效 HWUI 帧 ${values.count}，p95 ${values.p95Ms} ms，p99 ${values.p99Ms} ms，最长 ${values.maxMs} ms，≥50ms ${values.atLeast50MsCount} 帧。\n`
    : `[Mizar] 无可用测量：${sample.unavailableReason}\n`);
  if (sample.coverage.possibleUnobservedCounterFrames > 0) output.write('[Mizar] 累计渲染计数超过已观测记录，存在缓冲覆盖或不可采样帧；结果不是完整帧统计。\n');
  output.write(`[Mizar] 报告：${destination}\n`);
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  try { await runAndroidPerformance(parsePerformanceArguments(process.argv.slice(2)), { signal: controller.signal }); }
  catch (error) { console.error(`[Mizar] ${String(error?.message || '性能采样失败').replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 500)}`); process.exitCode = controller.signal.aborted ? 130 : 1; }
  finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); }
}
