import { createHash } from 'node:crypto';

const LIMIT = 8 * 1024 * 1024;
const hash = value => createHash('sha256').update(value).digest('hex').slice(0, 16);
const invalid = message => new Error(`Android 帧采样：${message}`);
const pipelines = ['Skia (OpenGL)', 'Skia (Vulkan)'];
function mergePipeline(current, observed) {
  if (current && observed && current !== observed) throw invalid('采样期间主进程 HWUI Pipeline 不一致，无法合并。');
  return observed ?? current;
}

/** 只解析本应用主进程的 HWUI 窗口，不保存原始 dumpsys 或窗口标题。 */
export function parseAndroidFrameStats(text, packageName) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > LIMIT || !/^[A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+$/.test(packageName)) throw invalid('输出或包名无效。');
  const sections = [...text.matchAll(/\*\* Graphics info for pid (\d+) \[([^\]\r\n]+)\] \*\*/g)];
  const matches = sections.filter(match => match[2] === packageName);
  if (matches.length !== 1) throw invalid('没有唯一的本应用主进程数据，请先手动打开应用；此设备也可能未提供 gfxinfo。');
  const owner = matches[0], next = sections.find(match => match.index > owner.index);
  const body = text.slice(owner.index + owner[0].length, next?.index ?? text.length);
  const renderedMatch = body.match(/Total frames rendered:\s*(\d+)/);
  const rendered = renderedMatch ? Number(renderedMatch[1]) : null;
  if (rendered !== null && !Number.isSafeInteger(rendered)) throw invalid('累计帧计数越界。');
  let pipeline = null, window = null, columns = null, inside = false, rows = 0, malformed = 0;
  const frames = [], windows = new Set();
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    // 仅记录主进程已知管线，不保留未知厂商字段，不从模拟器参数推断实际后端。
    if (!inside && trimmed.startsWith('Pipeline')) {
      const observed = trimmed.match(/^Pipeline\s*=\s*(Skia \([A-Za-z]+\))$/)?.[1];
      if (pipelines.includes(observed)) pipeline = mergePipeline(pipeline, observed);
    }
    if (/^Window:/.test(trimmed)) { window = hash(trimmed.slice(7).trim()); windows.add(window); }
    if (trimmed === '---PROFILEDATA---') { inside = !inside; columns = null; continue; }
    if (!inside || !trimmed) continue;
    const values = trimmed.replace(/,+$/, '').split(',').map(value => value.trim());
    if (values.some(value => value.toLowerCase() === 'flags')) {
      const names = values.map(value => value.toLowerCase().replaceAll('_', ''));
      columns = { flags: names.indexOf('flags'), start: names.indexOf('intendedvsync'), end: names.indexOf('framecompleted') };
      if (Object.values(columns).some(index => index < 0) || new Set(names).size !== names.length) columns = null;
      continue;
    }
    if (!columns) { malformed++; continue; }
    if (++rows > 100_000) throw invalid('帧记录超过限定数量。');
    const fields = [values[columns.flags], values[columns.start], values[columns.end]];
    if (!window || fields.some(value => typeof value !== 'string' || !/^\d{1,19}$/.test(value))) { malformed++; continue; }
    const [flags, start, end] = fields.map(value => BigInt(value));
    // 0、INT64_MAX 以及未来尚未完成的帧不转成正常帧。先做整数差，再换算毫秒。
    if (flags > 0xffffffffn || start <= 0n || end < start || end >= 9223372036854775807n || end - start > 300_000_000_000n) { malformed++; continue; }
    frames.push({ window, start: start.toString(), end: end.toString(), flags: Number(flags), latencyMs: Number(end - start) / 1e6 });
  }
  return { pid: owner[1], pipeline, rendered, frames, windows: [...windows], malformed };
}

const percentile = (sorted, percent) => sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * percent) - 1)] : null;
const round = value => value === null ? null : Math.round(value * 1000) / 1000;

export function summarizeFrameLatencies(values, frameBudgetMs) {
  if (!Number.isFinite(frameBudgetMs) || frameBudgetMs < 1 || frameBudgetMs > 100 || !Array.isArray(values) || values.some(value => !Number.isFinite(value) || value < 0 || value > 300_000)) throw invalid('帧时间或帧预算无效。');
  const sorted = [...values].sort((a, b) => a - b);
  return {
    count: sorted.length,
    p50Ms: round(percentile(sorted, 0.5)), p95Ms: round(percentile(sorted, 0.95)), p99Ms: round(percentile(sorted, 0.99)), maxMs: round(sorted.at(-1) ?? null),
    overBudgetCount: sorted.filter(value => value > frameBudgetMs).length,
    atLeast50MsCount: sorted.filter(value => value >= 50).length,
    overBudgetRatio: sorted.length ? sorted.filter(value => value > frameBudgetMs).length / sorted.length : null,
  };
}

/** 从采样前的完整快照开始，不向 Android 发送 gfxinfo reset。 */
export function createFrameStatsAccumulator(baseline, frameBudgetMs) {
  let maxBaselineStart = 0n;
  for (const frame of baseline.frames) if (BigInt(frame.start) > maxBaselineStart) maxBaselineStart = BigInt(frame.start);
  const seen = new Set(), latencies = [], windows = new Set();
  let pipeline = baseline.pipeline ?? null;
  let flagged = 0, malformed = 0, snapshots = 0, rendered = baseline.rendered, counterAvailable = rendered !== null;
  return {
    add(snapshot) {
      if (snapshot.pid !== baseline.pid) throw invalid('采样期间应用进程已改变，不能合并两个进程的结果。');
      pipeline = mergePipeline(pipeline, snapshot.pipeline);
      if (rendered !== null && snapshot.rendered !== null && snapshot.rendered < rendered) throw invalid('采样期间统计已重置，不能生成可比较的结果。');
      if (snapshot.rendered === null) counterAvailable = false;
      rendered = snapshot.rendered;
      snapshots++; malformed += snapshot.malformed;
      for (const frame of snapshot.frames) {
        if (BigInt(frame.start) <= maxBaselineStart) continue;
        const key = `${frame.window}:${frame.start}`;
        if (seen.has(key)) continue;
        if (seen.size >= 100_000) throw invalid('采样帧数超过限定数量。');
        seen.add(key); windows.add(frame.window);
        if (frame.flags !== 0) flagged++; else latencies.push(frame.latencyMs);
      }
    },
    finish() {
      const counterDelta = counterAvailable && rendered !== null ? rendered - baseline.rendered : null;
      return {
        available: latencies.length > 0,
        unavailableReason: latencies.length ? null : '采样期间没有新增的有效 HWUI 帧；可能没有交互，或此渲染路径没有公开 framestats。',
        metric: 'hwui-intended-vsync-to-frame-completed', pipeline,
        summary: summarizeFrameLatencies(latencies, frameBudgetMs),
        coverage: {
          kind: 'rolling-buffer-best-effort', snapshots, windows: windows.size, uniqueRows: seen.size,
          excludedFlaggedRows: flagged, malformedRows: malformed,
          renderedCounterDelta: counterDelta,
          possibleUnobservedCounterFrames: counterDelta === null ? null : Math.max(0, counterDelta - seen.size),
          complete: false,
        },
      };
    },
  };
}

export async function collectAndroidFrameStats({ readSnapshot, durationSeconds, frameBudgetMs = 1000 / 60, intervalMs = 1000, signal, onStarted,
  now = () => performance.now(), sleep = (ms, signal) => new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(new Error('采样已取消。')); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
    signal?.addEventListener('abort', abort, { once: true }); if (signal?.aborted) abort();
  }) }) {
  if (!Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > 60 || intervalMs !== 1000) throw invalid('采样时间必须为 1..60 秒；间隔固定为 1 秒。');
  const check = () => { if (signal?.aborted) throw invalid('采样已取消。'); };
  check(); const baseline = await readSnapshot(); check();
  const accumulator = createFrameStatsAccumulator(baseline, frameBudgetMs);
  const started = now(), end = started + durationSeconds * 1000;
  onStarted?.();
  let next = started;
  while (next < end) {
    next = Math.min(end, next + intervalMs);
    await sleep(Math.max(0, next - now()), signal); check();
    accumulator.add(await readSnapshot()); check();
    // 不追赶 ADB 慢响应而密集发起命令。
    next = Math.max(next, now());
  }
  return { ...accumulator.finish(), requestedDurationMs: durationSeconds * 1000, elapsedMs: round(now() - started), pollIntervalMs: intervalMs };
}

export function parsePerformanceArguments(args) {
  const options = { profile: 'app', durationSeconds: 30, frameBudgetMs: 1000 / 60, buildMode: 'unknown', engineLabel: 'unknown' };
  const seen = new Set();
  if (args[0] === 'compare') {
    if (args.length !== 3 || args.slice(1).some(value => !value || value.startsWith('-'))) throw invalid('用法：perf:android compare before.json after.json');
    return { compare: args.slice(1) };
  }
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (key === '--help' || key === '-h') return { help: true };
    if (seen.has(key)) throw invalid('不能重复传入参数。');
    seen.add(key);
    const value = args[++i];
    if (!value || value.startsWith('--')) throw invalid('参数缺少值。');
    if (key === '--device') options.deviceId = value;
    else if (key === '--profile' && ['app', 'explorer'].includes(value)) options.profile = value;
    else if (key === '--duration' && /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 60) options.durationSeconds = Number(value);
    else if (key === '--frame-budget-ms' && /^\d+(?:\.\d+)?$/.test(value) && Number(value) >= 1 && Number(value) <= 100) options.frameBudgetMs = Number(value);
    else if (key === '--build-mode' && ['debug', 'release', 'unknown'].includes(value)) options.buildMode = value;
    else if (key === '--engine' && ['primjs', 'v8', 'unknown'].includes(value)) options.engineLabel = value;
    else if (key === '--output' && !/[\x00-\x1f]/.test(value)) options.output = value;
    else throw invalid('未知参数或参数值无效。');
  }
  return options;
}

/** 对比只生成描述性差值，不将用户标签当作引擎或构建模式证据。 */
export function compareAndroidFrameReports(before, after) {
  for (const report of [before, after]) {
    if (report?.schema !== 1 || report.kind !== 'mizar-android-hwui-sample' || report.sample?.metric !== 'hwui-intended-vsync-to-frame-completed' || report.sample?.available !== true || !report.device?.key || !report.packageName || !report.sample.summary || !['debug', 'release', 'unknown'].includes(report.labels?.buildMode)) throw invalid('报告格式无效，或没有有效帧数据。');
    const summary = report.sample.summary;
    if (report.sample.pipeline != null && !pipelines.includes(report.sample.pipeline)) throw invalid('报告的 HWUI Pipeline 无效。');
    for (const field of ['count', 'p50Ms', 'p95Ms', 'p99Ms', 'maxMs', 'overBudgetCount', 'atLeast50MsCount', 'overBudgetRatio']) if (!Number.isFinite(summary[field]) || summary[field] < 0) throw invalid('报告指标无效。');
    if (!summary.count || !Number.isSafeInteger(summary.count) || !Number.isSafeInteger(summary.overBudgetCount) || !Number.isSafeInteger(summary.atLeast50MsCount) || summary.overBudgetCount > summary.count || summary.atLeast50MsCount > summary.count || summary.overBudgetRatio > 1 || !Number.isFinite(report.frameBudgetMs) || report.frameBudgetMs < 1 || report.frameBudgetMs > 100) throw invalid('报告预算或样本数无效。');
  }
  if (before.device.key !== after.device.key || before.packageName !== after.packageName || before.profile !== after.profile || before.labels.buildMode !== after.labels.buildMode || before.frameBudgetMs !== after.frameBudgetMs || before.sample.requestedDurationMs !== after.sample.requestedDurationMs) throw invalid('对比需要相同设备连接、应用、产品、构建模式标签、采样时长和帧预算。');
  const pipeline = { before: before.sample.pipeline ?? null, after: after.sample.pipeline ?? null };
  if (pipeline.before && pipeline.after && pipeline.before !== pipeline.after) {
    throw invalid('主进程 HWUI Pipeline 不同（' + pipeline.before + ' → ' + pipeline.after + '），请按相同管线重测。');
  }
  const differences = {};
  for (const field of ['p50Ms', 'p95Ms', 'p99Ms', 'maxMs', 'overBudgetRatio']) differences[field] = round(after.sample.summary[field] - before.sample.summary[field]);
  return {
    kind: 'descriptive-comparison', beforeFrames: before.sample.summary.count, afterFrames: after.sample.summary.count,
    pipeline, differenceAfterMinusBefore: differences,
    limitations: [
      ...(!pipeline.before || !pipeline.after ? ['至少一份报告缺少主进程 HWUI Pipeline，未核实两次渲染管线是否一致，请重测后再判断优化效果。'] : []),
      '负值仅表示本次观测值降低，不是因果或显著性结论。', '构建模式和引擎是用户标签，实际引擎需另用 mz.getRuntimeInfo() 确认。', '必须人工保持同一操作、屏幕刷新设置、温度与资源加载条件；滚动缓冲区可能漏采。',
    ],
  };
}
