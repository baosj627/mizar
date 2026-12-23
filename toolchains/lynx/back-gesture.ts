import type { RouteBackGestureEvent, ShellNavigation } from '../../packages/ui/src/navigation.ts';

function payload(value: unknown): Record<string, unknown> | null {
  const first = Array.isArray(value) ? value[0] : value;
  return first !== null && typeof first === 'object' ? first as Record<string, unknown> : null;
}

/** Native hosts may deliver a plain object or a one-element event array. */
export function readNativeBackGesture(value: unknown): RouteBackGestureEvent | null {
  const event = payload(value);
  if (!event || !Number.isSafeInteger(event.gestureId) || Number(event.gestureId) < 1
    || typeof event.progress !== 'number' || !Number.isFinite(event.progress)
    || !['start', 'progress', 'cancel', 'commit'].includes(String(event.phase))
    || (event.pageKey !== undefined && (typeof event.pageKey !== 'string' || !event.pageKey.length || event.pageKey.length > 256))
    || (event.edge !== 'left' && event.edge !== 'right')) return null;
  return { gestureId: event.gestureId as number, phase: event.phase as RouteBackGestureEvent['phase'],
    progress: Math.max(0, Math.min(1, event.progress)), edge: event.edge,
    ...(event.pageKey === undefined ? {} : { pageKey: event.pageKey as string }) };
}

export function createNativeBackHandlers(options: {
  navigation: Pick<ShellNavigation, 'handleBackGesture'>;
  direct?: () => boolean;
  requestBack(): void | Promise<void>;
  report(error: unknown): void;
}) {
  const safely = (run: () => void | Promise<void>) => {
    try { Promise.resolve(run()).catch(options.report); } catch (error) { options.report(error); }
  };
  return {
    gesture(value?: unknown) {
      const event = readNativeBackGesture(value);
      if (!event) return;
      // iOS 的进度是 translation/width；Android 为系统预测值。
      safely(() => options.navigation.handleBackGesture(options.direct?.() ? { ...event, direct: true } : event, options.requestBack));
    },
    requested(value?: unknown) {
      // A tagged request is only the compatibility copy for old bundles. New
      // bundles authorize a gesture exclusively through start -> commit, so
      // a delayed copy after cancel (or a lost start) cannot pop a page.
      const event = payload(value);
      if (event && Object.prototype.hasOwnProperty.call(event, 'gestureId')) return;
      safely(options.requestBack);
    },
  };
}
