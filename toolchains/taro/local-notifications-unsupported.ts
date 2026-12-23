import { MizarError } from '../../packages/core/src/errors.ts';
import { sandboxFields } from '../../packages/core/src/sandbox-files.mjs';
import type { LocalNotificationOptions, LocalNotificationClick, LocalNotificationPort, LocalNotificationChannelOptions } from '../../packages/core/src/local-notifications.ts';
export type { LocalNotificationOptions, LocalNotificationClick, LocalNotificationPort, LocalNotificationChannelOptions, LocalNotificationAction } from '../../packages/core/src/local-notifications.ts';
const idPattern = /^[A-Za-z0-9_.-]{1,64}$/;
const unsupported = () => new MizarError('UNSUPPORTED', 'This target has no local notification backend');
export function localNotificationOptions(input: LocalNotificationOptions): LocalNotificationOptions & { body: string } {
  let raw: Record<string, unknown>; try { raw = sandboxFields(input, ['id', 'title', 'body', 'channelId', 'actions']); } catch { throw new MizarError('INVALID_ARGUMENT', 'Invalid local notification options'); }
  const text = (value: unknown, maximum: number) => typeof value === 'string' && value.length <= maximum && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
  if (typeof raw.id !== 'string' || !idPattern.test(raw.id) || !text(raw.title, 100) || !(raw.title as string).trim() || raw.body !== undefined && !text(raw.body, 512) || raw.channelId !== undefined && (typeof raw.channelId !== 'string' || !idPattern.test(raw.channelId))) throw new MizarError('INVALID_ARGUMENT', 'Notification id or text is invalid');
  if (raw.actions !== undefined) { if (!Array.isArray(raw.actions) || raw.actions.length > 2) throw new MizarError('INVALID_ARGUMENT', 'Too many notification actions'); const ids = new Set<string>(); for (let index = 0; index < raw.actions.length; index++) { const descriptor = Object.getOwnPropertyDescriptor(raw.actions, String(index)); if (!descriptor || !('value' in descriptor)) throw new MizarError('INVALID_ARGUMENT', 'Invalid notification action'); const entry = sandboxFields(descriptor.value, ['id', 'title']); if (typeof entry.id !== 'string' || !idPattern.test(entry.id) || ids.has(entry.id) || !text(entry.title, 40) || !(entry.title as string).trim()) throw new MizarError('INVALID_ARGUMENT', 'Invalid notification action'); ids.add(entry.id); } }
  return { id: raw.id, title: raw.title as string, body: (raw.body ?? '') as string };
}
/** A WeChat subscription message is not a system local notification. No
 * permission request, OS post/cancel queue or click source exists here. */
export function createLocalNotificationAPI(_port: LocalNotificationPort | undefined, _permission: () => Promise<{ status: string }>, assertActive: () => void) {
  let disposed = false;
  const active = () => { assertActive(); if (disposed) throw new MizarError('CANCELLED', 'Notification runtime retired'); };
  return {
    getLocalNotificationCapabilities() { active(); return { show: false, cancel: false, click: false, channels: false, actions: false }; },
    async createLocalNotificationChannel(input: LocalNotificationChannelOptions): Promise<void> { active(); const raw = sandboxFields(input, ['id', 'name', 'description', 'importance']); if (typeof raw.id !== 'string' || !idPattern.test(raw.id) || typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 100 || raw.description !== undefined && (typeof raw.description !== 'string' || raw.description.length > 512) || raw.importance !== undefined && !['low', 'default', 'high'].includes(raw.importance as string)) throw new MizarError('INVALID_ARGUMENT', 'Invalid notification channel'); throw unsupported(); },
    async showLocalNotification(input: LocalNotificationOptions): Promise<{ id: string; posted: true }> { active(); localNotificationOptions(input); throw unsupported(); },
    async cancelLocalNotification(input: { id: string }): Promise<void> {
      active(); let raw: Record<string, unknown>; try { raw = sandboxFields(input, ['id']); } catch { throw new MizarError('INVALID_ARGUMENT', 'Notification cancellation requires id'); }
      if (typeof raw.id !== 'string' || !idPattern.test(raw.id)) throw new MizarError('INVALID_ARGUMENT', 'Invalid notification id'); throw unsupported();
    },
    onLocalNotificationClick(listener: (event: LocalNotificationClick) => void): () => void { active(); if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Notification listener must be a function'); throw unsupported(); },
    dispose() { disposed = true; },
  };
}
