import { MizarError } from '../../core/src/errors.ts';
import type { LaunchScreenOptions, LaunchScreenResult, LoadingOptions, ManagedImage, MediaCropPresentationOptions, ModalOptions, ModalResult, OverlayProvider, ToastOptions } from '../../core/src/types.ts';
import { normalizeLaunchScreen, normalizeLaunchScreenUpdate } from '../../core/src/launch-screen.ts';
import { normalizeActionSheet, normalizePrompt } from '../../core/src/interaction.ts';
import type { ActionSheetOptions, ActionSheetResult, PromptOptions, PromptResult } from '../../core/src/interaction.ts';

export interface OverlaySnapshot {
  toast: (ToastOptions & { id: number }) | null;
  loading: (LoadingOptions & { title: string; leaseId: string }) | null;
  modal: (ModalOptions & { id: number }) | null;
  actionSheet: (Required<ActionSheetOptions> & { id: number }) | null;
  prompt: (Required<PromptOptions> & { id: number }) | null;
  mediaCrop: (Omit<MediaCropPresentationOptions, 'signal'> & { id: number }) | null;
  launch: (LaunchScreenOptions & { id: number; remaining: number; skipRemaining: number; renderReady: boolean }) | null;
}
export interface OverlayController {
  provider: OverlayProvider;
  getSnapshot(): OverlaySnapshot;
  subscribe(listener: (snapshot: OverlaySnapshot) => void): () => void;
  confirmModal(id?: number): void;
  cancelModal(id?: number): void;
  selectAction(index: number, id: number): void;
  cancelActionSheet(id: number): void;
  confirmPrompt(value: string, id: number): void;
  cancelPrompt(id: number): void;
  /** A true receipt transfers this image to the pending media API call. */
  confirmMediaCrop(image: ManagedImage, id: number): boolean;
  cancelMediaCrop(id: number): void;
  /** Cancels only the currently visible interaction; false means back was not consumed. */
  cancelTop(): boolean;
  closeLaunch(reason: 'skip' | 'action', id: number): void;
  /** Internal startup handoff; the native receipt starts the presentation clock. */
  releaseLaunchPresentation(): void;
  isLaunchReady(): boolean;
  markLaunchRendered(id: number): void;
  markLaunchRenderPending(id: number): void;
}

/** A renderer-independent overlay provider. Modal and loading never use DOM dialogs. */
export function createOverlayController(options: { launchPresentationReady?: boolean } = {}): OverlayController {
  const listeners = new Set<(snapshot: OverlaySnapshot) => void>();
  const loading = new Map<string, LoadingOptions>();
  type QueueEntry = { kind: 'modal'; options: ModalOptions; resolve: (result: ModalResult) => void; id: number; reject: (error: Error) => void; detach(): void }
    | { kind: 'sheet'; options: Required<ActionSheetOptions>; resolve: (result: ActionSheetResult) => void; id: number; reject: (error: Error) => void; detach(): void }
    | { kind: 'prompt'; options: Required<PromptOptions>; resolve: (result: PromptResult) => void; id: number; reject: (error: Error) => void };
  const queue: QueueEntry[] = [];
  let toast: OverlaySnapshot['toast'] = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sequence = 0;
  let disposed = false;
  let mediaCrop: { options: Omit<MediaCropPresentationOptions, 'signal'>; id: number; resolve: (image: ManagedImage) => void; reject: (error: Error) => void; detach(): void } | undefined;
  let launchPresentationReady = options.launchPresentationReady !== false;
  let launch: { options: ReturnType<typeof normalizeLaunchScreen>; leaseId: string; id: number; started?: number; renderReady: boolean; resolve: (value: LaunchScreenResult) => void; reject: (error: Error) => void } | undefined;
  let launchTimer: ReturnType<typeof setTimeout> | undefined;
  function active() { if (disposed) throw new MizarError('CANCELLED', 'The overlay host has been disposed'); }
  function snapshot(): OverlaySnapshot {
    const loadingEntries = [...loading];
    const last = loadingEntries[loadingEntries.length - 1];
    return {
      toast: toast ? { ...toast } : null,
      loading: last ? { ...last[1], leaseId: last[0], title: last[1].title ?? '加载中' } : null,
      modal: queue[0]?.kind === 'modal' ? { ...queue[0].options, id: queue[0].id } : null,
      actionSheet: queue[0]?.kind === 'sheet' ? { ...queue[0].options, itemList: [...queue[0].options.itemList], id: queue[0].id } : null,
      prompt: queue[0]?.kind === 'prompt' ? { ...queue[0].options, id: queue[0].id } : null,
      mediaCrop: mediaCrop ? { ...mediaCrop.options, source: { ...mediaCrop.options.source }, id: mediaCrop.id } : null,
      launch: launch ? { ...launch.options, id: launch.id, renderReady: launch.renderReady, remaining: Math.max(0, launch.options.duration - elapsedLaunch()), skipRemaining: Math.max(0, launch.options.skipAfter - elapsedLaunch()) } : null,
    };
  }
  function elapsedLaunch() { return launch?.started === undefined ? 0 : Date.now() - launch.started; }
  function notify() {
    for (const listener of [...listeners]) {
      // Observers cannot corrupt another subscriber's snapshot or own dialog
      // settlement/cleanup. Do not implicitly log potentially private errors.
      try { listener(snapshot()); } catch { /* Isolate renderer/observer failure. */ }
    }
  }
  function settle(confirm: boolean, id?: number) {
    active();
    if (id !== undefined && queue[0]?.id !== id) return;
    const modal = queue[0];
    if (modal?.kind !== 'modal') return;
    queue.shift();
    modal.detach(); modal.resolve({ confirm, cancel: !confirm }); notify();
  }
  function reserve() { active(); if (mediaCrop) throw new MizarError('RESOURCE_EXHAUSTED', 'A media crop screen is already visible'); if (queue.length >= 16) throw new MizarError('RESOURCE_EXHAUSTED', 'At most 16 interactions may be pending'); }
  function cancelMediaCrop(id: number) {
    if (!mediaCrop || mediaCrop.id !== id) return;
    const current = mediaCrop; mediaCrop = undefined; current.detach();
    current.reject(new MizarError('CANCELLED', 'Media cropping was cancelled')); notify();
  }
  function confirmMediaCrop(image: ManagedImage, id: number) {
    if (disposed || !mediaCrop || mediaCrop.id !== id) return false;
    if (!image || image.id === mediaCrop.options.source.id || typeof image.id !== 'string' || !image.id || typeof image.path !== 'string' || !image.path || image.type !== 'image' || !Number.isInteger(image.width) || image.width < 1 || !Number.isInteger(image.height) || image.height < 1) { cancelMediaCrop(id); return false; }
    const current = mediaCrop; mediaCrop = undefined; current.detach(); current.resolve({ ...image }); notify(); return true;
  }
  function selectAction(index: number, id: number) {
    active(); const current = queue[0];
    if (current?.kind !== 'sheet' || current.id !== id || !Number.isInteger(index) || index < 0 || index >= current.options.itemList.length) return;
    queue.shift(); current.detach(); current.resolve({ tapIndex: index, cancel: false }); notify();
  }
  function cancelActionSheet(id: number) {
    active(); const current = queue[0]; if (current?.kind !== 'sheet' || current.id !== id) return;
    queue.shift(); current.detach(); current.resolve({ tapIndex: null, cancel: true }); notify();
  }
  function confirmPrompt(value: string, id: number) {
    active(); const current = queue[0];
    if (current?.kind !== 'prompt' || current.id !== id || typeof value !== 'string' || value.length > current.options.maxlength) return;
    queue.shift(); current.resolve({ confirm: true, cancel: false, value }); notify();
  }
  function cancelPrompt(id: number) {
    active(); const current = queue[0]; if (current?.kind !== 'prompt' || current.id !== id) return;
    queue.shift(); current.resolve({ confirm: false, cancel: true, value: null }); notify();
  }
  function cancelTop() {
    active();
    if (toast) { provider.hideToast!(); return true; }
    if (mediaCrop) { cancelMediaCrop(mediaCrop.id); return true; }
    const current = queue[0];
    if (!current) {
      // Loading is dismissed through bindOverlayControllerBack's public lease owner.
      if (loading.size) return true;
      if (launch) { closeLaunch('back', launch.id); return true; }
      return false;
    }
    // A physical dismissal is not the labelled cancel action: applications may
    // use that action for a destructive alternative such as "仍要退出".
    if (current.kind === 'modal') { queue.shift(); current.detach(); current.reject(new MizarError('CANCELLED', 'Modal was dismissed by back')); notify(); }
    else if (current.kind === 'sheet') cancelActionSheet(current.id);
    else cancelPrompt(current.id);
    return true;
  }
  function closeLaunch(reason: LaunchScreenResult['reason'], id?: number) {
    if (!launch || id !== undefined && launch.id !== id) return;
    if (reason === 'skip' && elapsedLaunch() < launch.options.skipAfter) return;
    if (reason === 'action' && !launch.options.actionText) return;
    const current = launch; launch = undefined;
    if (launchTimer !== undefined) clearTimeout(launchTimer); launchTimer = undefined;
    current.resolve({ reason }); notify();
  }
  function launchTick(id: number) {
    if (!launch || disposed || launch.id !== id || launch.started === undefined) return;
    launchTimer = undefined;
    const current = launch;
    const remaining = launch.options.duration - elapsedLaunch();
    if (remaining <= 0) { closeLaunch('timeout', id); return; }
    notify(); if (launch === current && !disposed) launchTimer = setTimeout(() => launchTick(id), Math.min(250, remaining));
  }
  function releaseLaunchPresentation() {
    if (disposed || launchPresentationReady) return;
    launchPresentationReady = true;
    if (launch) { launch.started = Date.now(); launchTick(launch.id); }
  }
  function markLaunchRendered(id: number) {
    if (disposed || !launch || launch.id !== id || launch.renderReady) return;
    launch.renderReady = true; notify();
  }
  function markLaunchRenderPending(id: number) {
    if (disposed || !launch || launch.id !== id || !launch.renderReady) return;
    launch.renderReady = false; notify();
  }
  const provider: OverlayProvider = {
    showToast(options) {
      active(); if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      const id = ++sequence;
      toast = { ...options, id }; notify();
      // A stale callback already queued before replacement cannot hide a new toast.
      if (options.duration !== 0) timer = setTimeout(() => {
        if (toast?.id !== id) return;
        toast = null; timer = undefined; notify();
      }, options.duration ?? 2000);
    },
    hideToast() { active(); if (timer !== undefined) clearTimeout(timer); timer = undefined; if (toast) { toast = null; notify(); } },
    showLoading(options) { active(); const { leaseId, ...value } = options; loading.set(leaseId, value); notify(); },
    hideLoading(options) { active(); loading.delete(options.leaseId); notify(); },
    hideModal() { settle(false); },
    showModal(options) {
      reserve();
      const { signal, ...presentation } = options;
      if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw new MizarError('INVALID_ARGUMENT', 'Invalid modal cancellation signal');
      if (signal?.aborted) return Promise.reject(new MizarError('CANCELLED', 'Modal was cancelled'));
      return new Promise((resolve, reject) => {
        const id = ++sequence;
        let listening = false;
        const cancel = () => {
          const index = queue.findIndex(entry => entry.kind === 'modal' && entry.id === id);
          if (index < 0) return;
          const current = queue.splice(index, 1)[0];
          if (current.kind !== 'modal') return;
          current.detach(); current.reject(new MizarError('CANCELLED', 'Modal was cancelled')); notify();
        };
        const entry: Extract<QueueEntry, { kind: 'modal' }> = { kind: 'modal', options: presentation, id, resolve, reject, detach() {
          if (!listening) return; listening = false;
          try { signal?.removeEventListener('abort', cancel); } catch { /* Foreign listeners do not own cleanup. */ }
        } };
        queue.push(entry);
        try {
          if (signal) { listening = true; signal.addEventListener('abort', cancel, { once: true }); if (signal.aborted) cancel(); }
          notify();
        } catch (error) {
          const index = queue.indexOf(entry); if (index >= 0) queue.splice(index, 1);
          entry.detach(); reject(error); notify();
        }
      });
    },
    showActionSheet(options, signal) {
      reserve(); const value = normalizeActionSheet(options);
      if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw new MizarError('INVALID_ARGUMENT', 'Invalid action sheet cancellation signal');
      if (signal?.aborted) return Promise.reject(new MizarError('CANCELLED', 'Action sheet was cancelled'));
      return new Promise((resolve, reject) => {
        const id = ++sequence;
        let listening = false;
        const cancel = () => {
          const index = queue.findIndex(entry => entry.kind === 'sheet' && entry.id === id);
          if (index < 0) return;
          const current = queue.splice(index, 1)[0];
          if (current.kind !== 'sheet') return;
          current.detach(); current.reject(new MizarError('CANCELLED', 'Action sheet was cancelled')); notify();
        };
        const entry: Extract<QueueEntry, { kind: 'sheet' }> = { kind: 'sheet', options: value, id, resolve, reject, detach() {
          if (!listening) return;
          listening = false;
          try { signal?.removeEventListener('abort', cancel); } catch { /* A foreign signal cannot prevent owned interaction cleanup. */ }
        } };
        queue.push(entry);
        if (signal) {
          listening = true;
          try { signal.addEventListener('abort', cancel, { once: true }); }
          catch {
            const index = queue.indexOf(entry); if (index >= 0) queue.splice(index, 1);
            entry.detach(); reject(new MizarError('INVALID_ARGUMENT', 'Invalid action sheet cancellation signal')); return;
          }
        }
        if (signal?.aborted) { cancel(); return; }
        notify();
      });
    },
    showPrompt(options) {
      reserve(); const value = normalizePrompt(options);
      return new Promise((resolve, reject) => { queue.push({ kind: 'prompt', options: value, id: ++sequence, resolve, reject }); notify(); });
    },
    showMediaCrop(options) {
      active();
      if (mediaCrop || queue.length || launch) throw new MizarError('RESOURCE_EXHAUSTED', 'Another interaction is already visible');
      const source = options?.source, signal = options?.signal;
      if (!source || source.type !== 'image' || typeof source.id !== 'string' || !source.id || typeof source.path !== 'string' || !source.path || !Number.isFinite(options.aspectRatio) || options.aspectRatio <= 0 || !Number.isInteger(options.outputWidth) || options.outputWidth < 1 || options.outputWidth > 8192 || !Number.isInteger(options.quality) || options.quality < 1 || options.quality > 100 || !['jpeg', 'png'].includes(options.format) || signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw new MizarError('INVALID_ARGUMENT', 'Invalid media crop presentation');
      if (signal?.aborted) return Promise.reject(new MizarError('CANCELLED', 'Media cropping was cancelled'));
      return new Promise((resolve, reject) => {
        const id = ++sequence, cancel = () => cancelMediaCrop(id);
        const { signal: _signal, ...value } = options;
        mediaCrop = { options: { ...value, source: { ...source } }, id, resolve, reject, detach() { signal?.removeEventListener('abort', cancel); } };
        signal?.addEventListener('abort', cancel, { once: true });
        if (signal?.aborted) { cancel(); return; }
        notify();
      });
    },
    showLaunchScreen(options) {
      active();
      if (launch || mediaCrop) throw new MizarError('RESOURCE_EXHAUSTED', 'Another full-screen interaction is already visible');
      const { leaseId: _lease, ...input } = options;
      const normalized = normalizeLaunchScreen(input);
      return new Promise((resolve, reject) => {
        launch = { options: normalized, leaseId: options.leaseId, id: ++sequence, started: launchPresentationReady ? Date.now() : undefined, renderReady: false, resolve, reject };
        if (launchPresentationReady) launchTick(launch.id); else notify();
      });
    },
    updateLaunchScreen(options) {
      active();
      const { leaseId, ...input } = options;
      const patch = normalizeLaunchScreenUpdate(input);
      if (!launch || launch.leaseId !== leaseId) return false;
      // Keep the same owner, click generation and deadline while changing art.
      const previous = launch.options;
      launch.options = normalizeLaunchScreen({ ...previous, ...patch });
      if (previous.image !== launch.options.image || previous.logo !== launch.options.logo || previous.brandFallback !== launch.options.brandFallback) launch.renderReady = false;
      notify(); return true;
    },
    hideLaunchScreen(options) { active(); if (launch?.leaseId === options.leaseId) closeLaunch(options.reason ?? 'dismiss', launch.id); },
    dispose() {
      if (disposed) return; disposed = true;
      if (timer !== undefined) clearTimeout(timer);
      const error = new MizarError('CANCELLED', 'The overlay host has been disposed');
      const crop = mediaCrop; mediaCrop = undefined; crop?.detach(); crop?.reject(error);
      if (launchTimer !== undefined) clearTimeout(launchTimer); launchTimer = undefined;
      launch?.reject(error); launch = undefined;
      for (const entry of queue.splice(0)) { if (entry.kind === 'sheet' || entry.kind === 'modal') entry.detach(); entry.reject(error); }
      toast = null; loading.clear(); notify(); listeners.clear();
    },
  };
  return { provider, getSnapshot: snapshot, subscribe(listener) { active(); listeners.add(listener); try { listener(snapshot()); } catch (error) { listeners.delete(listener); throw error; } return () => listeners.delete(listener); }, confirmModal: id => settle(true, id), cancelModal: id => settle(false, id), closeLaunch,
    selectAction, cancelActionSheet, confirmPrompt, cancelPrompt, confirmMediaCrop, cancelMediaCrop, cancelTop, releaseLaunchPresentation, isLaunchReady: () => !launch || launch.renderReady, markLaunchRendered, markLaunchRenderPending };
}
