import { MizarError } from '../../core/src/errors.ts';
import type { NativeRuntimeDiagnosticsPort } from '../../core/src/runtime-diagnostics.ts';
import type { RuntimeEventEmitter } from './shared.ts';
export function createLynxRuntimeDiagnostics(ready: Promise<void>, operations: Set<string>, events?: RuntimeEventEmitter | null): NativeRuntimeDiagnosticsPort & {dispose():void} {
  let prepared=false,disposed=false;const stops=new Set<()=>void>(),retireListeners=new Set<()=>void>();
  const actualEvents=()=>typeof events?.addListener==='function'&&typeof events.removeListener==='function';
  return {
    async prepare(){await ready;if(!disposed)prepared=true;},
    capabilities: () => {const error=!disposed&&prepared&&actualEvents()&&operations.has('nativeRuntimeErrors');return {error,unhandledRejection:error&&operations.has('nativePromiseRejections')};},
    onRetire(listener){if(typeof listener!=='function')throw new MizarError('INVALID_ARGUMENT','A native owner retire callback is required');if(disposed){listener();return()=>{};}if(retireListeners.size>=8)throw new MizarError('RESOURCE_EXHAUSTED','Native owner retire listener limit reached');retireListeners.add(listener);return()=>{retireListeners.delete(listener);};},
    subscribe(listener) {
      if(disposed)throw new MizarError('CANCELLED','Native diagnostic owner retired');
      if (!prepared || !actualEvents() || !operations.has('nativeRuntimeErrors')) throw new MizarError('UNSUPPORTED', 'No ready Lynx SDK error callback');
      if(typeof listener!=='function')throw new MizarError('INVALID_ARGUMENT','A native diagnostic listener is required');
      if(stops.size>=8)throw new MizarError('RESOURCE_EXHAUSTED','Native diagnostic owner limit reached');
      let stopped = false;
      const handler = (value?: unknown) => { if (!stopped&&!disposed) { try { listener(Array.isArray(value) ? Object.getOwnPropertyDescriptor(value,'0')?.value : value); } catch { /* Preserve SDK reporting and isolate consumer errors. */ } } };
      const stop=()=>{if(stopped)return;stopped=true;stops.delete(stop);events!.removeListener('MizarRuntimeDiagnostic',handler);};
      stops.add(stop);try{events!.addListener('MizarRuntimeDiagnostic', handler);}catch(error){stop();throw error;}
      if(disposed)stop();return stop;
    },
    dispose(){if(disposed)return;disposed=true;for(const stop of [...stops])try{stop();}catch{/* Each independent consumer still gets its removal attempt. */}for(const retire of [...retireListeners])try{retire();}catch{}retireListeners.clear();},
  };
}
