const stages = {
  preflight: '无法读取所选 iPhone 的应用列表，尚未开始安装基座',
  install: 'iPhone 基座安装失败',
  verify: 'iPhone 未确认基座安装成功',
  handoff: '开发地址未成功传入所选 iPhone',
  launch: 'iPhone 未能自动打开基座',
};
const diagnosticKeys = ['error', 'err', 'Error', 'ErrorDescription', 'errorDescription', 'LocalizedDescription', 'message', 'msg', 'code', 'Code'];
const errorWords = /error|fail(?:ed|ure)?|denied|invalid|unsupported|not supported|not found|unavailable|timed?\s*out|timeout|locked|passwordprotected|pairing|verification|出错|失败|拒绝|未找到|不可用/i;

// Diagnostics are useful, but command arguments, personal paths, device IDs and
// the one-time LAN URL must never be echoed into a copied terminal error report.
export function sanitizeIOSDeviceDiagnostic(value) {
  return String(value ?? '').slice(-65536)
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\bhttps?:\/\/[^\s<>"']+/gi, '[连接地址]')
    .replace(/\bBearer\s+[^\s,;"']+/gi, 'Bearer [已隐藏]')
    .replace(/((?:["']?)(?:access[_-]?token|refresh[_-]?token|token|password|passwd|secret|authorization|session(?:[_-]?id)?|udid)(?:["']?)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi, '$1[已隐藏]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{16}\b/gi, '[设备 ID]')
    .replace(/\b[0-9a-f]{32,}\b/gi, '[已隐藏]')
    .replace(/(["'])(?:[A-Za-z]:[\\/]|\/|\\\\)[^"']*\1/g, '[文件路径]')
    .replace(/(?:[A-Za-z]:[\\/]|\\\\)[^\r\n"'<>:;,]*?(?=\s--|["'<>:;,]|$)/g, '[文件路径]')
    .replace(/(^|[\s=(])\/(?!\/)[^"'<>:;,]*?(?=\s--|["'<>:;,]|$)/g, '$1[文件路径]')
    .replace(/\s+/g, ' ').trim();
}

function scalarDiagnostics(value, depth = 0) {
  if (depth > 2 || value == null) return [];
  if (typeof value === 'string' || typeof value === 'number') return [String(value)];
  if (typeof value !== 'object' || Array.isArray(value)) return [];
  // Never serialize the whole result: go-ios apps/profile output may contain
  // other applications, certificate details or a complete device inventory.
  return diagnosticKeys.flatMap(key => scalarDiagnostics(value[key], depth + 1));
}

function outputDiagnostics(value, plainText) {
  if (typeof value !== 'string') return [];
  const messages = [];
  for (const line of value.slice(-65536).split(/\r?\n/).slice(-128)) {
    const text = line.trim();
    if (!text) continue;
    try {
      const json = JSON.parse(text);
      if (json && !Array.isArray(json) && typeof json === 'object'
          && (/^(error|fatal|panic)$/i.test(json.level || '') || json.error || json.err || json.Error || json.ErrorDescription || json.errorDescription)) {
        messages.push(...scalarDiagnostics(json));
      }
    } catch {
      // stdout can be an installed-app list, so only accept unmistakable error
      // lines there. stderr is also filtered to omit noisy progress/stack frames.
      if (errorWords.test(text) && (plainText || /^(?:error|fatal|panic|failed|\[error\])/i.test(text))) messages.push(text);
    }
  }
  return messages;
}

function guidance(diagnostic) {
  if (/IXErrorDomain\s+Code\s*=\s*46\b/i.test(diagnostic) && /coordinated (?:app )?install|IXCoordinatorScope/i.test(diagnostic)) {
    return /creator App Store/i.test(diagnostic)
      ? '系统报告同包名应用已有 App Store 安装协调任务，与本次基座安装冲突；这不一定表示正在下载。请检查 App Store 待处理的安装或更新，待其完成后重试。脚本不会删除应用或取消系统任务。'
      : '系统报告同包名应用已有安装协调任务，与本次基座安装冲突；请检查待处理的安装或更新，待其完成后重试。脚本不会删除应用或取消系统任务。';
  }
  if (/0xe8008015|A valid provisioning profile for this executable was not found/i.test(diagnostic)) {
    return '设备报告没有有效签名描述文件；请确认签名覆盖所选手机，并重新生成基座。';
  }
  if (/ApplicationVerificationFailed|0xe8008018|0xe8008016|0xe8008029/i.test(diagnostic)) {
    return '设备拒绝校验应用签名，请检查证书、描述文件及应用权限是否匹配。';
  }
  if (/DeviceLocked|PasswordProtected|device is locked/i.test(diagnostic)) return '请解锁所选 iPhone 后重试。';
  if (/InvalidHostID|InvalidPairRecord|PairingDialogResponsePending|UserDeniedPairing|PairingProhibited/i.test(diagnostic)) {
    return '请解锁所选 iPhone，并确认这台电脑的信任配对。';
  }
  if (/DeveloperModeDisabled|developer mode (?:is |was )?(?:disabled|not enabled)/i.test(diagnostic)) {
    return '请在所选 iPhone 的系统设置中开启开发者模式。';
  }
  if (/zipconduit/i.test(diagnostic) && /unsupported|not supported|InvalidService|could not start|not found/i.test(diagnostic)) {
    return '当前安装通道不可用，需要使用兼容该系统的安装通道。';
  }
  if (/MIZAR_PROCESS_TIMEOUT|timed?\s*out|timeout/i.test(diagnostic)) return '设备操作超时，请检查所选手机是否保持连接并已解锁。';
  return '';
}

/** Format an owned-process failure or injected command result without losing
 * the actual Apple/go-ios error. This does not infer successful installation. */
export function formatIOSDeviceError(cause, { stage = 'install' } = {}) {
  const raw = [
    ...outputDiagnostics(cause?.stderr, true),
    ...outputDiagnostics(cause?.stdout, false),
    ...scalarDiagnostics(cause?.error),
  ];
  if (!raw.length && typeof cause?.message === 'string') raw.push(cause.message);
  const code = cause?.code ?? cause?.exitCode;
  if (typeof code === 'number' && code !== 0) raw.push(`exit ${code}`);
  else if (typeof code === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(code)) raw.push(code);
  const messages = [...new Set(raw.map(sanitizeIOSDeviceDiagnostic).filter(Boolean))];
  const hint = guidance(messages.join(' '));
  const detail = messages.slice(0, 4).map(text => text.length > 260 ? `${text.slice(0, 259)}…` : text).join('；').slice(0, 700);
  return `${stages[stage] || stages.install}。${detail ? `\n设备返回：${detail}` : '\n设备工具未返回可识别的错误详情。'}${hint ? `\n${hint}` : ''}`;
}
