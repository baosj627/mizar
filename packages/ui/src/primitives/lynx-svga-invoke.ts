// Lynx can commit the Vue node before the native view exists. Only codes 2
// (node not found) and 6 (no UI for node) prove the renderer never ran.
export async function invokeSvgaAfterMount<T>(
  invoke: () => Promise<T>, current: () => boolean,
  wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
): Promise<T> {
  const delays = [16, 32, 64, 128, 160];
  for (let attempt = 0; ; attempt++) {
    if (!current()) throw Object.assign(new Error('SVGA load was superseded'), { code: 'CANCELLED' });
    try { return await invoke(); }
    catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if ((code !== 2 && code !== 6) || attempt === delays.length) throw error;
      await wait(delays[attempt]!);
    }
  }
}
