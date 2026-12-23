import { LynxContext, LynxViewClient, LynxError, LynxPipelineInfo } from '@lynx/lynx';
import { MizarRuntime } from '../module/MizarRuntime';
import { mizarLynxDiagnosticPacket } from './MizarLynxDiagnostics';

// Native runtime/load callbacks replay host state only, never synthetic ready.
export class MizarHostClient extends LynxViewClient {
  private readonly replay: () => void;
  private runtimeContext: LynxContext | undefined = undefined;
  private loaded: boolean = false;
  private readonly firstScreen: (() => void) | undefined;
  private readonly fatal: (() => void) | undefined;
  private readonly destroyed: ((context: LynxContext | undefined) => void) | undefined;
  constructor(replay: () => void, firstScreen?: () => void, fatal?: () => void, destroyed?: (context: LynxContext | undefined) => void) {
    super();
    this.replay = replay;
    this.firstScreen = firstScreen; this.fatal = fatal; this.destroyed = destroyed;
  }
  override onRuntimeReady(): void { this.replay(); }
  override onPageStarted(_context: LynxContext, _pipeline: LynxPipelineInfo): void { this.loaded = false; }
  override onLoadSuccess(_url: string): void { this.loaded = true; this.replay(); }
  override onFirstScreen(): void { this.firstScreen?.(); }
  override onReceivedError(error: LynxError): void {
    try { this.runtimeContext?.sendGlobalEvent('MizarRuntimeDiagnostic', [mizarLynxDiagnosticPacket(error.getSummaryMessage())]); } catch (_) { /* Never suppress the SDK's original report. */ }
    if (error.isFatal()) { this.loaded = false; this.fatal?.(); }
  }
  canHandleBack(): boolean { return this.loaded; }
  bindRuntimeContext(context: LynxContext): void { this.loaded = false; this.runtimeContext = context; }
  // Called by LynxTemplateRenderer after nativeDetach, not when a route is hidden.
  override onDestroy(): void {
    this.loaded = false;
    const context = this.runtimeContext;
    if (context) MizarRuntime.destroyContext(context);
    this.runtimeContext = undefined;
    this.destroyed?.(context);
  }
}
