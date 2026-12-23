// One navigation owner belongs to one configured runtime. Share the successful
// host probe across its retained and newly mounted pages without leaking it to
// another runtime; failures remain retryable when a page is shown again.
const platforms = new WeakMap<object, Promise<string>>();

export function readPageHostPlatform(owner: object, read: () => Promise<{ platform: string }>): Promise<string> {
  const cached = platforms.get(owner);
  if (cached) return cached;
  const pending = Promise.resolve().then(read).then(info => {
    if (!info || typeof info.platform !== 'string' || !info.platform) throw new Error('Host platform metadata is unavailable');
    return info.platform;
  });
  platforms.set(owner, pending);
  void pending.catch(() => { if (platforms.get(owner) === pending) platforms.delete(owner); });
  return pending;
}
