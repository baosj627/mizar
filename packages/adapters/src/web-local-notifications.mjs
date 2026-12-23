const failure = code => Object.assign(new Error('Web local notification did not complete'), { code });
/** Ordinary live-page Web Notification, not push or service-worker scheduling. */
export function createWebLocalNotifications(browser) {
  const records = new Map(), listeners = new Set(); let disposed = false;
  const available = typeof browser?.Notification === 'function' && browser.isSecureContext === true;
  return {
    capabilities: () => ({ show: available && !disposed, cancel: available && !disposed, click: available && !disposed, channels: false, actions: false }),
    ...(available ? { async showLocalNotification(input) { if (disposed) throw failure('CANCELLED'); if (browser.Notification.permission !== 'granted') throw failure('PERMISSION_DENIED'); if (!records.has(input.id) && records.size >= 32) throw failure('RESOURCE_EXHAUSTED'); records.get(input.id)?.close(); const notification = new browser.Notification(input.title, { body: input.body, tag: input.id }); records.set(input.id, notification); notification.onclick = () => { if (disposed || records.get(input.id) !== notification) return; browser.focus?.(); for (const listener of [...listeners]) listener({ id: input.id }); notification.close(); }; notification.onclose = () => { if (records.get(input.id) === notification) records.delete(input.id); }; return { id: input.id, posted: true }; }, async cancelLocalNotification(input) { records.get(input.id)?.close(); records.delete(input.id); return null; }, subscribeLocalNotificationClick(listener) { listeners.add(listener); return () => listeners.delete(listener); } } : {}),
    async requestPermission() { if (!available) throw failure('UNSUPPORTED'); let status = browser.Notification.permission; if (status === 'default') status = await browser.Notification.requestPermission(); return { status: status === 'granted' ? 'granted' : 'denied' }; },
    dispose() { disposed = true; listeners.clear(); for (const notification of records.values()) notification.close(); records.clear(); },
  };
}
