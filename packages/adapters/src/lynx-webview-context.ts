import {MizarError,normalizeMizarError} from '../../core/src/errors.ts';
import {sandboxUtf8Size} from '../../core/src/sandbox-files.mjs';
import {snapshotWebViewWire,snapshotWebViewPostWire,snapshotWebViewCloseWire,snapshotWebViewReloadWire,snapshotWebViewEvent,webViewFields} from '../../core/src/webview-context-validation.mjs';
import type {WebViewContextPort,WebViewCreated,WebViewAckWire,WebViewEventWire,WebViewReloaded} from '../../core/src/webview-context.ts';
import type {MizarRuntimeBridge,RuntimeEventEmitter,RuntimeReply} from './shared.ts';
export const webViewContextOperations=['createWebViewContext','webViewContextPostMessage','closeWebViewContext'] as const;
export const webViewReloadOperation='reloadWebViewContext' as const;
/** Unregistered native backends stay unavailable. Original callbacks have no
 * synthetic bridge timeout; core retains physical work until genuine settlement. */
export function createLynxWebViewContext(bridge:MizarRuntimeBridge|null|undefined,ready:Promise<void>,operations:Set<string>,events:RuntimeEventEmitter|null|undefined):WebViewContextPort&{dispose():void}{
  let disposed=false,attached=false;const listeners=new Set<(event:WebViewEventWire)=>void>();
  const available=()=>!disposed&&typeof bridge?.invoke==='function'&&typeof events?.addListener==='function'&&typeof events?.removeListener==='function'&&webViewContextOperations.every(value=>operations.has(value));
  const active=()=>{if(disposed)throw new MizarError('CANCELLED','The original WebView adapter retired');if(!available())throw new MizarError('UNSUPPORTED','Actual registered WebView transport is unavailable');};
  function receive(input:unknown){if(disposed)return;let event:WebViewEventWire;try{event=snapshotWebViewEvent(Array.isArray(input)&&input.length===1?input[0]:input);}catch{return;}for(const listener of [...listeners]){if(disposed)break;try{listener(snapshotWebViewEvent(event));}catch{}}}
  function call<T>(operation:string,input:unknown,closing=false):Promise<T>{return new Promise((resolve,reject)=>{try{if(!closing)active();if(typeof bridge?.invoke!=='function')throw new MizarError('UNSUPPORTED','Captured WebView bridge missing');const payload=JSON.stringify(input);if(sandboxUtf8Size(payload)>65536)throw new MizarError('INVALID_ARGUMENT','WebView packet exceeds UTF8 quota');let settled=false;
      bridge.invoke(operation,payload,(raw:RuntimeReply)=>{if(settled)return;settled=true;try{const reply=webViewFields(raw,['data','error'],true);if(reply.error!==undefined){const error=webViewFields(reply.error,['code','message'],true),codes=['INVALID_ARGUMENT','UNSUPPORTED','CANCELLED','TIMEOUT','SYSTEM_ERROR','RESOURCE_EXHAUSTED'];throw new MizarError(typeof error.code==='string'&&codes.includes(error.code)?error.code as 'SYSTEM_ERROR':'SYSTEM_ERROR','Actual packaged WebView could not complete');}if(!Object.prototype.hasOwnProperty.call(reply,'data'))throw new MizarError('SYSTEM_ERROR','Missing actual WebView receipt');resolve(reply.data as T);}catch(error){reject(normalizeMizarError(error,'SYSTEM_ERROR',operation));}});
    }catch(error){reject(normalizeMizarError(error,'SYSTEM_ERROR',operation));}});}
  function detach(){if(!attached)return;try{events?.removeListener('MizarWebViewContextEvent',receive);attached=false;}catch{/* Disposed/empty owner gates every late callback; never remove another binding. */}}
  const reloadAvailable=(target:string)=>available()&&target!=='mizar-editor'&&/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(target)&&operations.has(webViewReloadOperation);
  return{available,reloadAvailable,async prepare(){await ready;active();},async create(input){const value=snapshotWebViewWire(input);await ready;return call<WebViewCreated>('createWebViewContext',value);},async postMessage(input){const value=snapshotWebViewPostWire(input);await ready;return call<WebViewAckWire>('webViewContextPostMessage',value);},
    async reload(input){const value=snapshotWebViewReloadWire(input);await ready;active();if(!operations.has(webViewReloadOperation))throw new MizarError('UNSUPPORTED','This host does not declare the exact packaged reload operation');return call<WebViewReloaded>(webViewReloadOperation,value);},
    close(input){const value=snapshotWebViewCloseWire(input);return call<{closed:true}>('closeWebViewContext',value,true);},
    async subscribe(listener){await ready;active();if(typeof listener!=='function')throw new MizarError('INVALID_ARGUMENT','WebView listener required');if(listeners.size>=32)throw new MizarError('RESOURCE_EXHAUSTED','WebView source subscriber quota exhausted');if(!attached){try{events!.addListener('MizarWebViewContextEvent',receive);attached=true;}catch(error){try{events!.removeListener('MizarWebViewContextEvent',receive);}catch{}throw normalizeMizarError(error,'SYSTEM_ERROR','WebView source registration');}}const entry=(event:WebViewEventWire)=>listener(event);listeners.add(entry);let live=true;return()=>{if(!live)return;live=false;listeners.delete(entry);if(!listeners.size)detach();};},
    dispose(){if(disposed)return;disposed=true;listeners.clear();detach();},
  };
}
