import type { LocalNotificationPort } from '../../core/src/local-notifications.ts';
export function createWebLocalNotifications(browser: any): LocalNotificationPort & { requestPermission(): Promise<{ status: string }>; dispose(): void };
