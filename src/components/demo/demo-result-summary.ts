/** Presentation only: never turn an acknowledgement into proof of a hardware effect. */
export interface DemoResultDescription { kind: 'info' | 'error' | 'unavailable'; message: string; rows: { label: string; value: string }[] }
function read(input: unknown, key: string): unknown {
  if (!input || typeof input !== 'object') return undefined;
  try { const descriptor = Object.getOwnPropertyDescriptor(input, key); return descriptor && 'value' in descriptor ? descriptor.value : undefined; } catch { return undefined; }
}
const errorMessages: Record<string, string> = {
  UNSUPPORTED: '当前平台或设备暂不支持这项功能。可以换到支持的 App 或设备体验。',
  PERMISSION_DENIED: '没有获得所需权限。请先确认用途，再按页面提示授权。',
  CANCELLED: '已停止等待。已开始的操作可能仍会完成，请按页面说明确认结果。',
  TIMEOUT: '等待超时，尚未确认最终结果。已开始的操作可能仍会完成，请先确认再决定是否重试。',
  NOT_INITIALIZED: '这项体验还需要配置，请展开开发详情查看原因。',
  RESOURCE_EXHAUSTED: '上一次操作还在处理，请稍等再试。',
  INVALID_ARGUMENT: '输入内容不符合要求，请检查后重试。',
  NETWORK_ERROR: '这次连接没有完成，请检查网络或服务地址。',
  MEDIA_ERROR: '图片或文件处理没有完成，请稍后再试。',
  STORAGE_ERROR: '本地数据操作没有完成，请查看开发详情。',
  SYSTEM_ERROR: '系统没有完成这次操作，请稍后再试。',
};
export function describeDemoResult(input: unknown, summary?: string): DemoResultDescription {
  const candidates = [input, read(input, 'error'), read(input, 'result'), read(read(input, 'result'), 'error')];
  for (const candidate of candidates) {
    const code = read(candidate, 'code');
    if (typeof code === 'string' && Object.prototype.hasOwnProperty.call(errorMessages, code)) return { kind: code === 'UNSUPPORTED' ? 'unavailable' : 'error', message: errorMessages[code], rows: [] };
    const error = read(candidate, 'error');
    if (typeof error === 'string' && error) return { kind: 'error', message: '这次操作没有完成。具体原因保留在开发详情中。', rows: [] };
  }
  const value = read(input, 'result') ?? input, rows: DemoResultDescription['rows'] = [];
  if (read(input, 'cleanupUnknown') === true || read(value, 'cleanupUnknown') === true || read(value, 'sourceRetained') === true) return { kind: 'info', message: '操作已返回，但资源清理或原文件状态还没有确认。请查看下面的说明，不要重复操作。', rows: [] };
  if (read(value, 'completed') === false) return { kind: 'info', message: '这次操作尚未确认完成，请按页面说明查看当前状态。', rows: [] };
  const add = (key: string, label: string, unit = '', precision = 2) => {
    const direct = read(value, key);
    const raw = direct === undefined ? read(read(value, 'image'), key) : direct;
    if (typeof raw === 'number' && Number.isFinite(raw)) rows.push({ label, value: `${precision === 6 ? raw.toFixed(6) : Math.round(raw * 100) / 100}${unit}` });
    else if (typeof raw === 'string' && raw.length <= 120) rows.push({ label, value: raw });
    else if (raw === null) rows.push({ label, value: '系统未提供' });
  };
  add('width', '宽度', ' 像素'); add('height', '高度', ' 像素'); add('fontSize', '字号', ' 像素');
  const ratio = read(value, 'cpuUsageRatio');
  if (typeof ratio === 'number' && Number.isFinite(ratio)) rows.push({ label: '进程 CPU 用量（单核）', value: `${Math.round(ratio * 10000) / 100}%` });
  add('elapsedMs', '采样时长', ' 毫秒'); add('brand', '品牌'); add('model', '设备'); add('system', '系统');
  add('statusCode', '响应状态'); add('count', '数量'); add('size', '文件大小', ' 字节');
  add('latitude', '纬度', '', 6); add('longitude', '经度', '', 6); add('accuracy', '定位误差', ' 米');
  if (read(value, 'coordinateSystem') === 'wgs84') {
    rows.push({ label: '坐标系', value: 'WGS84' });
    const timestamp = read(value, 'timestamp');
    const time = typeof timestamp === 'number' && Number.isFinite(timestamp) ? new Date(timestamp) : null;
    const pad = (part: number) => String(part).padStart(2, '0');
    rows.push({ label: '定位时间（本地）', value: time && Number.isFinite(time.getTime())
      ? `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())} ${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}` : '系统未提供' });
  }
  const connected = read(value, 'connected');
  if (typeof connected === 'boolean') rows.push({ label: '网络连接', value: connected ? '已连接' : '未连接' });
  const residentBytes = read(value, 'residentBytes');
  if (typeof residentBytes === 'number' && Number.isFinite(residentBytes)) rows.push({ label: '驻留内存', value: `${Math.round(residentBytes / 1048576 * 100) / 100} MB` });
  add('callbackRate', '系统回调频率', ' 次/秒');
  const status = read(value, 'status');
  const statuses: Record<string, string> = { connected: '已连接', disconnected: '未连接', unavailable: '不可用', unknown: '系统未提供', running: '运行中', stopped: '已停止', completed: '已完成' };
  if (typeof status === 'string' && statuses[status]) rows.push({ label: '当前状态', value: statuses[status] });
  const types = read(value, 'securityTypes');
  if (Array.isArray(types) && types.every(item => typeof item === 'string')) rows.push({ label: '网络安全类型', value: types.join('、') || '系统未提供' });
  if (typeof value === 'string') rows.push({ label: '内容', value: value.length > 120 ? value.slice(0, 120) + '…' : value });
  if (typeof value === 'number' || typeof value === 'boolean') rows.push({ label: '返回值', value: typeof value === 'boolean' ? value ? '是' : '否' : String(value) });
  const acknowledgement = read(value, 'accepted') === true || read(value, 'received') === true;
  return { kind: 'info', message: acknowledgement ? '请求已被接收；是否实际完成仍以页面效果或系统返回为准。' : summary || (input === undefined ? '操作已返回，这项功能没有附带数据。' : '已收到结果。下面是便于阅读的信息，完整数据在开发详情里。'), rows: rows.slice(0, 8) };
}
