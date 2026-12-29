import type { Mizar, PermissionResult } from './types.ts';

type GuidePort = Pick<Mizar, 'canIUse' | 'showModal' | 'openAppSettings' | 'openMiniProgramSettings'>;
export interface GuideOptions {
  scope: PermissionResult['scope'];
  /** User-facing reason for the permission, never a raw host error. */
  purpose: string;
  active?: () => boolean;
  signal?: AbortSignal;
}

const pending = new WeakSet<GuidePort>();
const instructions = {
  system: '请在手机设置中找到当前应用，开启相应权限后再试。',
  'mini-program': '请从小程序右上角菜单进入设置，开启相应权限后再试。',
  browser: '请在浏览器的网站设置中允许相应权限后再试。',
};

/** Call only for an explicit denial of a user action. Never requests or retries the action. */
export async function guidePermissionDenied(api: GuidePort, { scope, purpose, active, signal }: GuideOptions): Promise<void> {
  const current = () => !signal?.aborted && (!active || active());
  if (!current() || pending.has(api)) return;
  pending.add(api);
  const release = () => pending.delete(api);
  signal?.addEventListener('abort', release, { once: true });
  try {
    const open = scope === 'mini-program' ? 'openMiniProgramSettings' : scope === 'system' ? 'openAppSettings' : undefined;
    const canOpen = open && api.canIUse(open);
    const content = purpose + (canOpen ? '是否前往设置开启？' : instructions[scope]);
    const result = await api.showModal({
      title: '需要授权', content, showCancel: !!canOpen, cancelText: '取消',
      confirmText: canOpen ? '去设置' : '我知道了', signal,
    });
    if (!open || !canOpen || !current() || result.confirm !== true || result.cancel) return;
    try {
      await api[open]();
    } catch (error) {
      if (!current() || (error as { code?: string })?.code === 'CANCELLED') return;
      await api.showModal({ title: '请手动开启权限', content: instructions[scope], showCancel: false, confirmText: '我知道了', signal });
    }
  } catch {
    // A dismissed/disposed overlay is never consent to open settings.
  } finally {
    signal?.removeEventListener('abort', release);
    if (!signal?.aborted) release();
  }
}
