import { computed, inject, onUnmounted, provide, shallowRef, watch } from '@mizar/vue';
import { useWindowInfo } from '../use-window-info.ts';

type Attributes = Record<string, any>;
type RefreshEvent = 'startrefresh' | 'refreshstatechange' | 'headeroffset';
interface Candidate { token: object; vertical(): boolean }
interface RefreshOptions {
  enabled(): boolean;
  threshold(): number;
  background(): string;
  emit(name: RefreshEvent, detail: Record<string, number>): void;
}
const ownerKey = Symbol('mizar-compat-wechat-refresh');

/** One existing vertical scroll-view owns the native WeChat refresher. */
export function createTaroRefreshOwner(options: RefreshOptions) {
  const candidates = shallowRef<Candidate[]>([]), triggered = shallowRef(false);
  const primary = computed(() => candidates.value.find(item => item.vertical())?.token);
  let disposed = false, state = 0, ending = false, suppressNativeStart = false;
  let finishTimer: ReturnType<typeof setTimeout> | undefined;
  const enabled = () => !disposed && options.enabled();
  const selected = (token: object) => enabled() && primary.value === token;
  const threshold = () => Math.max(1, options.threshold());
  const emit = (name: RefreshEvent, detail: Record<string, number>) => { if (!disposed) options.emit(name, detail); };
  function change(next: number) { if (state !== next) { state = next; emit('refreshstatechange', { state: next }); } }
  function clearTimer() { if (finishTimer !== undefined) clearTimeout(finishTimer); finishTimer = undefined; }
  function restore() {
    clearTimer(); ending = false; triggered.value = false;
    emit('headeroffset', { offsetPercent: 0 }); change(0);
  }
  function begin() {
    if (!enabled() || !primary.value || ending || state === 2) return false;
    triggered.value = true; change(2);
    emit('headeroffset', { offsetPercent: 1 }); emit('startrefresh', {});
    return true;
  }
  function start() {
    if (!enabled() || !primary.value || ending) return false;
    suppressNativeStart = true;
    return state === 2 || begin();
  }
  function finish() {
    if (disposed) return false;
    if (state === 0 && !triggered.value) return true;
    triggered.value = false; ending = true; clearTimer();
    // Native restore normally acknowledges false. A very fast imperative
    // request can finish before WeChat receives true, so it has no restore to
    // send. Bound that wait and ignore its late refresh event until a new pull.
    finishTimer = setTimeout(() => { if (ending && !disposed) restore(); }, 350);
    return true;
  }
  function pulling(token: object, event: unknown) {
    if (!selected(token) || ending || state === 2) return;
    suppressNativeStart = false;
    const raw = (event as { detail?: { dy?: unknown } } | null)?.detail?.dy;
    const distance = typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, raw) : 0;
    if (distance > 0) change(1);
    emit('headeroffset', { offsetPercent: Math.min(2, distance / threshold()) });
  }
  function refresh(token: object) {
    if (!selected(token) || ending || state === 2 || suppressNativeStart) return;
    begin();
  }
  function reset(token: object) {
    if (!selected(token)) return;
    // A stale restore from the previous cycle cannot end a new in-flight
    // business refresh. Its explicit finish owns the matching transition.
    if (state !== 2 || ending) restore();
  }
  function attach(vertical: () => boolean) {
    const token = {}; let active = true;
    candidates.value = [...candidates.value, { token, vertical }];
    return {
      attrs() {
        const current = active && selected(token);
        return {
          'refresher-enabled': current,
          'refresher-triggered': current && triggered.value,
          'refresher-threshold': threshold(),
          'refresher-background': options.background(),
          'refresher-default-style': 'black',
          onRefresherpulling: (event: unknown) => { if (active) pulling(token, event); },
          onRefresherrefresh: () => { if (active) refresh(token); },
          onRefresherrestore: () => { if (active) reset(token); },
          onRefresherabort: () => { if (active) reset(token); },
        };
      },
      dispose() {
        if (!active) return;
        const owned = primary.value === token; active = false;
        if (owned && !disposed) restore();
        candidates.value = candidates.value.filter(item => item.token !== token);
      },
    };
  }
  function syncEnabled() { if (!enabled() && (state !== 0 || triggered.value || ending)) restore(); }
  function dispose() { if (disposed) return; clearTimer(); disposed = true; triggered.value = false; candidates.value = []; }
  return { attach, start, finish, syncEnabled, dispose };
}

function eventListener(attrs: Attributes, name: string) {
  return attrs['on' + name[0].toUpperCase() + name.slice(1)];
}
function callListener(listener: unknown, event: unknown) {
  if (Array.isArray(listener)) for (const item of listener) callListener(item, event);
  else if (typeof listener === 'function') listener(event);
}
function background(style: unknown): string {
  if (Array.isArray(style)) return style.reduce((value, item) => background(item) || value, '');
  if (style && typeof style === 'object') return String((style as Attributes).backgroundColor || (style as Attributes)['background-color'] || '');
  if (typeof style === 'string') return /(?:^|;)\s*background-color\s*:\s*([^;]+)/i.exec(style)?.[1]?.trim() || '';
  return '';
}
export function provideTaroCompatRefresh(read: () => Attributes) {
  const viewport = useWindowInfo();
  const owner = createTaroRefreshOwner({
    enabled: () => ![false, 'false', 0].includes(read()['enable-refresh']),
    threshold: () => (viewport.value?.windowWidth || 375) * 112 / 750,
    background: () => background(read().style) || 'transparent',
    emit: (name, detail) => callListener(eventListener(read(), name), { detail }),
  });
  provide(ownerKey, owner);
  const stop = watch(() => read()['enable-refresh'], () => owner.syncEnabled());
  onUnmounted(() => { stop(); owner.dispose(); });
  return owner;
}
export function useTaroCompatRefresher(read: () => Attributes): () => Attributes {
  const owner = inject<ReturnType<typeof createTaroRefreshOwner> | null>(ownerKey, null);
  if (!owner) return () => read();
  const lease = owner.attach(() => {
    const attrs = read();
    return attrs['scroll-orientation'] !== 'horizontal' && attrs['scroll-x'] !== true && attrs['scroll-y'] !== false;
  });
  onUnmounted(lease.dispose);
  return () => {
    const attrs = read(), refresh = lease.attrs();
    for (const name of ['refresherpulling','refresherrefresh','refresherrestore','refresherabort']) {
      const key = 'on' + name[0].toUpperCase() + name.slice(1), own = attrs[key], handler = refresh[key as keyof typeof refresh];
      if (own) (refresh as Attributes)[key] = (event: unknown) => { (handler as (event: unknown) => void)(event); callListener(own, event); };
    }
    return { ...attrs, ...refresh };
  };
}
