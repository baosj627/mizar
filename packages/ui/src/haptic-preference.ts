import { mz } from '@mizar/core';
import { onMounted, onScopeDispose, ref } from '@mizar/vue';

/** 设置页按需探测硬件。存储由项目提供，偏好提交成功后才切换运行时，避免保存失败时误振。 */
export function useHapticPreference(storage: { read(): boolean; write(enabled: boolean): Promise<void> }) {
  const enabled = ref(storage.read()), available = ref(mz.canIUse('uiHaptic')), saving = ref(false);
  let disposed = false;
  onScopeDispose(() => { disposed = true; });
  onMounted(async () => {
    if (available.value || !mz.canIUse('getHapticCapabilities')) return;
    try {
      await mz.getHapticCapabilities();
      if (!disposed) available.value = mz.canIUse('uiHaptic');
    } catch { /* 未集成触觉能力时，不展示无效开关。 */ }
  });
  async function setEnabled(next: boolean) {
    if (disposed || saving.value || !available.value || enabled.value === next) return;
    saving.value = true;
    try {
      await storage.write(next);
      mz.setUiHapticsEnabled(next);
      if (!disposed) {
        enabled.value = next;
        if (next) mz.uiHaptic('selection');
      }
    } finally { saving.value = false; }
  }
  return { enabled, available, saving, setEnabled, toggle: () => setEnabled(!enabled.value) };
}
