interface PreviewHost {
  query(success: (value: unknown) => void, fail: () => void): void;
  invoke(action: string, payload: string, reply: (value: unknown) => void): void;
  active(): boolean;
}

/** 只确认外壳真实几何用于显示；不得代替业务 ready 或 Bundle 成功回执。 */
export function createNativeStartupPreview(host: PreviewHost) {
  let disposed = false, started = false, completed = false, sequence = 0, attempts = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
  function attempt() {
    if (disposed || completed || !host.active() || attempts >= 8) return;
    attempts++;
    const version = ++sequence;
    let settled = false;
    const take = () => {
      if (settled || disposed || completed || version !== sequence || !host.active()) return false;
      settled = true; clear(); return true;
    };
    const fail = () => { if (take() && attempts < 8) timer = setTimeout(attempt, 120); };
    timer = setTimeout(fail, 120);
    try { host.query(value => {
      const rect = value as { width?: number; height?: number; data?: { width?: number; height?: number } } | null;
      const width = rect?.width ?? rect?.data?.width, height = rect?.height ?? rect?.data?.height;
      if (!(typeof width === 'number' && Number.isFinite(width) && width > 0 && typeof height === 'number' && Number.isFinite(height) && height > 0)) { fail(); return; }
      if (!take()) return;
      completed = true;
      // 旧基座不支持时保持原 cover 路径，不伪造 reportStartupReady/reportBundleBooted。
      try { host.invoke('reportStartupPreview', '{}', () => {}); } catch { /* 预览不阻塞业务启动。 */ }
    }, fail); } catch { fail(); }
  }
  return {
    start() { if (!started) { started = true; attempt(); } },
    dispose() { disposed = true; sequence++; clear(); },
  };
}
