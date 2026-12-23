import { pasteboard } from '@kit.BasicServicesKit';
import { UIContext, window } from '@kit.ArkUI';

interface PasteboardFailure { code?: number | string }
interface PasteboardDialogActions {
  pending: () => boolean;
  begin: () => boolean;
  read: (work: Promise<pasteboard.PasteData>) => void;
  denied: () => void;
  failed: (error: Object) => void;
  cancel: () => void;
}

export class MizarPasteboardReadError extends Error {
  code: string;
  constructor(code: string) { super('The user-confirmed clipboard read did not complete.'); this.code = code; }
}

class PasteboardReadJob {
  owner: MizarPasteboardRead;
  started: boolean = false;
  taken: boolean = false;
  retired: boolean = false;
  terminal: boolean = false;
  closing: boolean = false;
  closeFailed: boolean = false;
  failure: string | undefined = undefined;
  ui: UIContext | undefined = undefined;
  controller: CustomDialogController | undefined = undefined;
  resolve: (data: pasteboard.PasteData) => void;
  reject: (error: MizarPasteboardReadError) => void;
  constructor(owner: MizarPasteboardRead, resolve: (data: pasteboard.PasteData) => void,
    reject: (error: MizarPasteboardReadError) => void) { this.owner = owner; this.resolve = resolve; this.reject = reject; }
}

/** Ordinary-App paste access uses a real security control, not a restricted
 * permission declaration, synthetic grant, hidden click or clipboard observer.
 * The four bounded shared slots serialize both consent UI and real OS work.
 */
export class MizarPasteboardRead {
  private static waiting: PasteboardReadJob[] = [];
  private static current: PasteboardReadJob | undefined = undefined;
  private static scheduled: boolean = false;
  private jobs: Set<PasteboardReadJob> = new Set<PasteboardReadJob>();
  private foreground: () => boolean;
  private disposed: boolean = false;
  constructor(foreground: () => boolean) { this.foreground = foreground; }

  private visible(): boolean {
    if (this.disposed) return false;
    try { return this.foreground(); } catch (_) { return false; }
  }

  read(): Promise<pasteboard.PasteData> {
    if (!this.visible()) return Promise.reject(new MizarPasteboardReadError('CANCELLED'));
    if (MizarPasteboardRead.waiting.length + (MizarPasteboardRead.current ? 1 : 0) >= 4) {
      return Promise.reject(new MizarPasteboardReadError('RESOURCE_EXHAUSTED'));
    }
    return new Promise<pasteboard.PasteData>((resolve: (data: pasteboard.PasteData) => void,
      reject: (error: MizarPasteboardReadError) => void): void => {
      const job = new PasteboardReadJob(this, resolve, reject);
      this.jobs.add(job); MizarPasteboardRead.waiting.push(job); MizarPasteboardRead.schedule();
    });
  }

  private static schedule(): void {
    if (MizarPasteboardRead.scheduled) return;
    MizarPasteboardRead.scheduled = true;
    Promise.resolve().then((): void => {
      MizarPasteboardRead.scheduled = false;
      if (MizarPasteboardRead.current || !MizarPasteboardRead.waiting.length) return;
      const job = MizarPasteboardRead.waiting.shift();
      if (!job) return;
      MizarPasteboardRead.current = job; job.owner.present(job);
    });
  }

  private pending(job: PasteboardReadJob): boolean {
    return !job.terminal && !job.retired && !job.started && this.visible() && MizarPasteboardRead.current === job;
  }

  private present(job: PasteboardReadJob): void {
    if (!this.pending(job)) { this.cancel(job); return; }
    try {
      const host = AppStorage.get<window.Window>('mizarMainWindow');
      if (!host) { this.finish(job, undefined, 'UNSUPPORTED'); return; }
      const ui = host.getUIContext(); job.ui = ui;
      let entered = false;
      ui.runScopedTask((): void => {
        entered = true;
        if (!this.pending(job)) { this.cancel(job); return; }
        job.controller = new CustomDialogController({
          builder: MizarPasteboardDialog({ actions: {
            pending: (): boolean => {
              const allowed = this.pending(job);
              if (!allowed && !job.started && !job.terminal) this.cancel(job);
              return allowed;
            },
            begin: (): boolean => this.begin(job),
            read: (work: Promise<pasteboard.PasteData>): void => this.take(job, work),
            denied: (): void => this.finish(job, undefined, 'PERMISSION_DENIED'),
            failed: (error: Object): void => this.finish(job, undefined, this.errorCode(error)),
            cancel: (): void => this.cancel(job)
          } }),
          autoCancel: false, customStyle: false, showInSubWindow: false,
          alignment: DialogAlignment.Center,
          cancel: (): void => { if (!job.closing && !job.terminal) this.cancel(job); }
        });
        job.controller.open();
      });
      if (!entered) throw new MizarPasteboardReadError('UNSUPPORTED');
    } catch (_) {
      job.failure = 'SYSTEM_ERROR'; job.retired = true; this.close(job);
      // A synchronous UI callback may already have started real OS work.
      if (!job.started) this.finish(job, undefined, 'SYSTEM_ERROR');
    }
  }

  private begin(job: PasteboardReadJob): boolean {
    if (!this.pending(job)) { this.cancel(job); return false; }
    job.started = true; return true;
  }

  private take(job: PasteboardReadJob, work: Promise<pasteboard.PasteData>): void {
    if (job.taken || job.terminal) return;
    job.taken = true;
    work.then((data: pasteboard.PasteData): void => this.finish(job, data),
      (error: Object): void => this.finish(job, undefined, this.errorCode(error)));
    this.close(job); // The actual getData call already ran in the authorized click handler.
  }

  private errorCode(error: Object): string {
    return (error as PasteboardFailure)?.code === 201 ? 'PERMISSION_DENIED' : 'SYSTEM_ERROR';
  }

  private close(job: PasteboardReadJob): void {
    const controller = job.controller, ui = job.ui;
    if (!controller || !ui || job.closing) return;
    job.closing = true;
    try {
      let entered = false;
      ui.runScopedTask((): void => { entered = true; controller.close(); });
      if (!entered) throw new MizarPasteboardReadError('SYSTEM_ERROR');
      job.controller = undefined; job.closeFailed = false;
    } catch (_) { job.closeFailed = true; }
    finally { job.closing = false; }
  }

  private cancel(job: PasteboardReadJob): void {
    if (job.terminal) return;
    job.retired = true; this.close(job);
    if (!job.started) this.finish(job, undefined, 'CANCELLED');
    // Once getData is in flight, no early callback or shared-slot release.
  }

  private finish(job: PasteboardReadJob, data?: pasteboard.PasteData, error?: string): void {
    if (job.terminal) return;
    job.terminal = true; this.close(job);
    const cancelled = !this.visible() || job.retired && !job.failure;
    const code = cancelled ? 'CANCELLED' : job.failure || error || (job.closeFailed ? 'SYSTEM_ERROR' : undefined);
    this.jobs.delete(job);
    const index = MizarPasteboardRead.waiting.indexOf(job);
    if (index >= 0) MizarPasteboardRead.waiting.splice(index, 1);
    if (MizarPasteboardRead.current === job) MizarPasteboardRead.current = undefined;
    if (code) job.reject(new MizarPasteboardReadError(code));
    else if (data) job.resolve(data);
    else job.reject(new MizarPasteboardReadError('SYSTEM_ERROR'));
    MizarPasteboardRead.schedule();
  }

  background(): void { for (const job of Array.from(this.jobs)) this.cancel(job); }
  dispose(): void { if (this.disposed) return; this.disposed = true; this.background(); }
}

// Native ArkUI dialog. Keep the real PasteButton's default system composition
// and perform getData synchronously in its SUCCESS callback, before dismissing.
@CustomDialog
struct MizarPasteboardDialog {
  controller?: CustomDialogController;
  actions: PasteboardDialogActions = {
    pending: (): boolean => false,
    begin: (): boolean => false,
    read: (_work: Promise<pasteboard.PasteData>): void => {},
    denied: (): void => {},
    failed: (_error: Object): void => {},
    cancel: (): void => {}
  };
  build() {
    Column({ space: 16 }) {
      Text('粘贴内容').fontSize(18)
      Text('点击系统粘贴按钮，读取本次剪贴板内容。').fontSize(14)
      PasteButton().onClick((_event: ClickEvent, result: PasteButtonOnClickResult): void => {
        if (!this.actions.pending()) return;
        if (result !== PasteButtonOnClickResult.SUCCESS) { this.actions.denied(); return; }
        if (!this.actions.begin()) return;
        try { this.actions.read(pasteboard.getSystemPasteboard().getData()); }
        catch (error) { this.actions.failed(error as Object); }
      })
      Button('取消').onClick((): void => this.actions.cancel())
    }.padding(24).width('100%')
  }
}
