import {MizarError,normalizeMizarError} from './errors.ts';
import {webViewFields,webViewTarget,snapshotWebViewConfiguration,snapshotWebViewMessage,snapshotWebViewPostWire,snapshotWebViewCreated,snapshotWebViewAck,snapshotWebViewEvent,snapshotWebViewReloadWire,snapshotWebViewReloaded} from './webview-context-validation.mjs';
export type WebViewData=null|boolean|number|string|WebViewData[]|{[key:string]:WebViewData};
export interface WebViewMessage {channel:string;data:WebViewData}
export type WebViewContextSource='android-webview'|'wkwebview'|'arkweb'|'sandbox-iframe';
/** Framework-private compiled package registry, not a public URL/HTTP policy. */
export interface WebViewTargetDefinition {target:string;entry:string;resources:readonly string[]}
export interface WebViewConfiguration {targets:readonly WebViewTargetDefinition[]}
export interface WebViewContextOptions {target:string;timeout?:number;signal?:AbortSignal}
export interface WebViewContextCapabilities {messaging:boolean;source:WebViewContextSource|null;reload?:boolean}
export interface WebViewReloadOptions {timeout?:number;signal?:AbortSignal}
export interface WebViewReloadReceipt {reloaded:true;previousDocumentId:string;documentId:string;source:WebViewContextSource;timestamp:number}
export interface WebViewMessageReceipt extends WebViewMessage {documentId:string;timestamp:number}
/** Means the fixed channel received this message, never business completion. */
export interface WebViewMessageAck {received:true;messageId:string;documentId:string;timestamp:number}
export interface WebViewContext {
  readonly id:string;
  getCapabilities():WebViewContextCapabilities;
  postMessage(input:WebViewMessage):Promise<WebViewMessageAck>;
  onMessage(listener:(message:WebViewMessageReceipt)=>void):()=>void;
  reload(options?:WebViewReloadOptions):Promise<WebViewReloadReceipt>;
  close():Promise<void>;
  dispose():Promise<void>;
}
export interface WebViewWire extends WebViewTargetDefinition {requestId:string;timeout:number}
export interface WebViewPostWire extends WebViewMessage {requestId:string;documentId:string;messageId:string}
export interface WebViewCreated {requestId:string;target:string;documentId:string;messaging:true;source:WebViewContextSource;timestamp:number}
export interface WebViewReloadWire {requestId:string;documentId:string;reloadId:string;timeout:number}
export interface WebViewReloaded extends WebViewCreated {previousDocumentId:string;reloadId:string;reloaded:true}
export interface WebViewAckWire extends WebViewMessageAck {requestId:string}
export interface WebViewEventWire {requestId:string;documentId:string;sequence:number;type:'message'|'closed'|'error';message:WebViewMessage|null;timestamp:number;errorCode:'SYSTEM_ERROR'|'UNSUPPORTED'|null}
export interface WebViewContextPort {
  available():boolean;
  prepare?():Promise<void>;
  create(input:WebViewWire):Promise<WebViewCreated>;
  postMessage(input:WebViewPostWire):Promise<WebViewAckWire>;
  reloadAvailable?(target:string):boolean;
  reload?(input:WebViewReloadWire):Promise<WebViewReloaded>;
  subscribe(listener:(event:WebViewEventWire)=>void):(()=>void)|Promise<()=>void>;
  close(input:{requestId:string;documentId?:string}):Promise<{closed:true}>;
}
export interface WebViewContextOwner {active():boolean;onRetire(listener:()=>void):()=>void}
export interface CapturedWebViewContext {deadline:number;configuration:WebViewConfiguration;owner?:WebViewContextOwner}
export {snapshotWebViewConfiguration};
export function snapshotWebViewContextOptions(input:unknown):WebViewContextOptions&{timeout:number}{
  const value=webViewFields(input,['target','timeout','signal']),target=webViewTarget(value.target),timeout=value.timeout===undefined?60000:value.timeout;
  if(typeof timeout!=='number'||!Number.isSafeInteger(timeout)||timeout<1||timeout>600000)throw new MizarError('INVALID_ARGUMENT','WebView deadline must be 1..600000ms');
  if(value.signal!==undefined&&(!value.signal||typeof value.signal!=='object'||typeof (value.signal as AbortSignal).aborted!=='boolean'||typeof (value.signal as AbortSignal).addEventListener!=='function'||typeof (value.signal as AbortSignal).removeEventListener!=='function'))throw new MizarError('INVALID_ARGUMENT','WebView signal must support explicit cancellation');
  return{target,timeout,signal:value.signal as AbortSignal|undefined};
}
export function snapshotWebViewReloadOptions(input:unknown={}):WebViewReloadOptions&{timeout:number}{
  const value=webViewFields(input,['timeout','signal']),settings=snapshotWebViewContextOptions({target:'reload-options',...value});
  return Object.freeze({timeout:settings.timeout,...(settings.signal===undefined?{}:{signal:settings.signal})});
}
let sequence=0;const generation=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const cancelled=()=>new MizarError('CANCELLED','The exact packaged WebView owner retired');
/** Independent unused leaf until a real compiled registry/backend is wired.
 * Full-screen owned window, not an embedded component or a generic browser. */
export function createOwnedWebViewContextFactory(port:WebViewContextPort|undefined,configuration:()=>WebViewConfiguration,ownerSource?:()=>WebViewContextOwner|undefined){
  let disposed=false,lease:{close():Promise<void>}|undefined;
  return{
    available:()=>!disposed&&port?.available()===true,
    reloadAvailable:()=>{try{return!disposed&&port?.available()===true&&typeof port.reload==='function'&&snapshotWebViewConfiguration(configuration()).targets.some(target=>target.target!=='mizar-editor'&&port.reloadAvailable?.(target.target)===true);}catch{return false;}},
    async createWebViewContext(input:WebViewContextOptions,captured?:CapturedWebViewContext):Promise<WebViewContext>{
      if(disposed)throw cancelled();const options=snapshotWebViewContextOptions(input),config=snapshotWebViewConfiguration(captured?.configuration??configuration()),owner=captured?captured.owner:ownerSource?.(),deadline=captured?.deadline??Date.now()+options.timeout;
      if(!Number.isSafeInteger(deadline)||Date.now()>=deadline)throw new MizarError('TIMEOUT','Packaged WebView deadline expired before preparation');
      if(options.signal?.aborted||owner&&!owner.active())throw cancelled();if(!port)throw new MizarError('UNSUPPORTED','Actual packaged WebView backend is unavailable');if(lease)throw new MizarError('RESOURCE_EXHAUSTED','A physical WebView or its cleanup is still pending');
      const target=config.targets.find(value=>value.target===options.target);if(!target)throw new MizarError('NOT_INITIALIZED','Declare this packaged target in the application registry');
      const requestId='mz-webview-'+generation+'-'+ ++sequence,listeners=new Set<(value:WebViewMessageReceipt)=>void>(),waiters=new Set<()=>void>();
      let dead=false,dispatched=false,documentId='',source:WebViewContextSource|null=null,eventSequence=0,messageSequence=0,documentGeneration=0,reloadSequence=0;
      const documents=new Set<string>();
      let preparation:Promise<void>|undefined,subscription:Promise<void>|undefined,created:Promise<WebViewCreated>|undefined,posting:Promise<WebViewAckWire>|undefined,reloading:Promise<void>|undefined,closing:Promise<void>|undefined,offSource:(()=>void)|undefined,offOwner:(()=>void)|undefined,cancelPostWaiting:(()=>void)|undefined;
      const active=()=>{if(dead||disposed||owner&&!owner.active())throw cancelled();};
      function stop(){const source=offSource,page=offOwner;offSource=undefined;offOwner=undefined;try{source?.();}catch{}try{page?.();}catch{}try{options.signal?.removeEventListener('abort',cancel);}catch{}listeners.clear();}
      function close():Promise<void>{
        if(closing)return closing;dead=true;for(const reject of [...waiters]){try{reject();}catch{}}waiters.clear();stop();
        const physical=Promise.resolve().then(async()=>{if(dispatched){const value=webViewFields(await port!.close({requestId,...(!reloading&&documentId?{documentId}:{})}),['closed'],true);if(Object.keys(value).length!==1||value.closed!==true)throw new MizarError('SYSTEM_ERROR','The exact WebView did not confirm actual close');}
          await Promise.all([preparation,subscription,created,posting,reloading].filter((value):value is Promise<void>|Promise<WebViewCreated>|Promise<WebViewAckWire>=>value!==undefined).map(value=>value.catch(()=>{})));if(lease===own)lease=undefined;}).catch(error=>{throw normalizeMizarError(error,'SYSTEM_ERROR','webViewContext.close');});
        closing=physical;void physical.catch(()=>{if(closing===physical)closing=undefined;});return physical;
      }
      const cancel=()=>{void close().catch(()=>{});},own={close};lease=own;
      function bounded<T>(actual:Promise<T>,timeout:number,post=false):Promise<T>{return new Promise((resolve,reject)=>{let done=false;const finish=(error?:unknown,value?:T)=>{if(done)return;done=true;clearTimeout(timer);waiters.delete(retire);if(cancelPostWaiting===retire)cancelPostWaiting=undefined;error?reject(normalizeMizarError(error,'SYSTEM_ERROR','webViewContext')):resolve(value!);},retire=()=>finish(cancelled()),timer=setTimeout(()=>{finish(new MizarError('TIMEOUT','Actual WebView channel acknowledgement exceeded its deadline'));cancel();},Math.max(1,timeout));waiters.add(retire);if(post)cancelPostWaiting=retire;actual.then(value=>finish(undefined,value),error=>finish(error));});}
      try{
        offOwner=owner?.onRetire(cancel);if(dead)offOwner?.();options.signal?.addEventListener('abort',cancel,{once:true});active();
        preparation=Promise.resolve().then(()=>{active();return port.prepare?.();});await bounded(preparation,deadline-Date.now());active();if(!port.available())throw new MizarError('UNSUPPORTED','Real WebView source is unregistered');
        subscription=Promise.resolve().then(()=>{active();return port.subscribe(raw=>{if(dead||disposed||owner&&!owner.active()||reloading||!documentId)return;let value:WebViewEventWire;try{value=snapshotWebViewEvent(raw);}catch{return;}if(value.requestId!==requestId||value.documentId!==documentId||value.sequence<=eventSequence)return;eventSequence=value.sequence;
          if(value.type!=='message'){cancel();return;}const message=value.message!;for(const listener of [...listeners]){if(dead)break;try{listener({...snapshotWebViewMessage(message,true),documentId,timestamp:value.timestamp});}catch{}}
        });}).then(off=>{if(typeof off!=='function')throw new MizarError('SYSTEM_ERROR','Actual WebView event source did not register');if(dead){try{off();}catch{}}else offSource=off;});
        await bounded(subscription,Math.min(5000,deadline-Date.now()));active();if(Date.now()>=deadline)throw new MizarError('TIMEOUT','WebView deadline expired before physical dispatch');
        created=Promise.resolve().then(()=>{active();dispatched=true;return port.create({requestId,target:target.target,entry:target.entry,resources:[...target.resources],timeout:Math.max(1,deadline-Date.now())});});
        const result=snapshotWebViewCreated(await bounded(created,deadline-Date.now()));active();if(result.requestId!==requestId||result.target!==options.target)throw new MizarError('SYSTEM_ERROR','WebView creation owner mismatch');documentId=result.documentId;documents.add(documentId);source=result.source;
        const reloadSupported=()=>target.target!=='mizar-editor'&&typeof port.reload==='function'&&port.reloadAvailable?.(target.target)===true;
        return{id:requestId,getCapabilities:()=>!dead&&!disposed&&(!owner||owner.active())?{messaging:!reloading,source,...(reloadSupported()?{reload:!reloading}:{})}:{messaging:false,source:null},
          postMessage(input){let message:WebViewMessage;try{active();message=snapshotWebViewMessage(input);if(posting||reloading)throw new MizarError('RESOURCE_EXHAUSTED','An actual WebView message or reload is still pending');}catch(error){return Promise.reject(normalizeMizarError(error,'SYSTEM_ERROR','webViewContext.postMessage'));}
            const messageId='webview-message-'+ ++messageSequence;let wire:WebViewPostWire;try{wire=snapshotWebViewPostWire({requestId,documentId,messageId,...message});}catch(error){return Promise.reject(normalizeMizarError(error,'SYSTEM_ERROR','webViewContext.postMessage'));}const actual=Promise.resolve().then(()=>{active();return port.postMessage(wire);});posting=actual;void actual.finally(()=>{if(posting===actual)posting=undefined;}).catch(()=>{});
            const capturedGeneration=documentGeneration;
            return bounded(actual,8000,true).then(raw=>{active();if(capturedGeneration!==documentGeneration)throw cancelled();const value=snapshotWebViewAck(raw);if(value.requestId!==requestId||value.documentId!==documentId||value.messageId!==messageId)throw new MizarError('SYSTEM_ERROR','Actual WebView message ACK owner mismatch');return{received:true as const,messageId,documentId,timestamp:value.timestamp};}).catch(error=>{const failure=normalizeMizarError(error,'SYSTEM_ERROR','webViewContext.postMessage');if(failure.code==='SYSTEM_ERROR'||failure.code==='TIMEOUT')cancel();throw failure;});
          },
          reload(raw:WebViewReloadOptions={}){
            let settings:WebViewReloadOptions&{timeout:number};try{active();settings=snapshotWebViewReloadOptions(raw);if(!reloadSupported())throw new MizarError('UNSUPPORTED','This original packaged target has no declared reload operation');if(reloading||reloadSequence>=32)throw new MizarError('RESOURCE_EXHAUSTED','The original document reload or its bounded history remains owned');if(settings.signal?.aborted)throw cancelled();}catch(error){return Promise.reject(normalizeMizarError(error,'SYSTEM_ERROR','webViewContext.reload'));}
            const until=Date.now()+settings.timeout,previousDocumentId=documentId,reloadId='webview-reload-'+ ++reloadSequence;
            let release!:()=>void,queued=false,remove:AbortSignal['removeEventListener']|undefined,attached=false;
            const reservation=new Promise<void>(yes=>{release=yes;});reloading=reservation;
            void reservation.then(()=>{if(reloading===reservation)reloading=undefined;});
            return new Promise<WebViewReloadReceipt>((resolve,reject)=>{
              let done=false,timer:ReturnType<typeof setTimeout>|undefined;
              const guard=()=>{active();if(settings.signal){const value=settings.signal.aborted;if(typeof value!=='boolean')throw new MizarError('INVALID_ARGUMENT','Reload cancellation state became invalid');if(value)throw cancelled();}if(Date.now()>=until)throw new MizarError('TIMEOUT','The original reload deadline ended');};
              const finish=(error?:unknown,value?:WebViewReloadReceipt)=>{if(done)return;done=true;if(timer!==undefined)clearTimeout(timer);waiters.delete(retire);if(attached){attached=false;try{remove!.call(settings.signal,'abort',abort);}catch{}}if(!queued)release();error?reject(normalizeMizarError(error,'SYSTEM_ERROR','webViewContext.reload')):resolve(value!);};
              const retire=()=>finish(cancelled()),abort=()=>{finish(cancelled());if(queued)cancel();};waiters.add(retire);
              try{if(settings.signal){const add=settings.signal.addEventListener;remove=settings.signal.removeEventListener;if(typeof add!=='function'||typeof remove!=='function')throw new MizarError('INVALID_ARGUMENT','Reload cancellation boundary is unavailable');attached=true;add.call(settings.signal,'abort',abort,{once:true});}if(done)return;guard();}
              catch(error){finish(error);return;}
              timer=setTimeout(()=>{finish(new MizarError('TIMEOUT','New packaged document handshake did not finish'));if(queued)cancel();},Math.max(1,until-Date.now()));queued=true;
              const actual=Promise.resolve().then(async()=>{if(done)throw cancelled();guard();documentGeneration++;cancelPostWaiting?.();const wire=snapshotWebViewReloadWire({requestId,documentId:previousDocumentId,reloadId,timeout:Math.max(1,until-Date.now())});
                const result=snapshotWebViewReloaded(await port.reload!(wire));guard();if(result.requestId!==requestId||result.target!==target.target||result.previousDocumentId!==previousDocumentId||result.reloadId!==reloadId||result.source!==source||documents.has(result.documentId))throw new MizarError('SYSTEM_ERROR','New document handshake does not belong to the original packaged window');documentId=result.documentId;documents.add(documentId);eventSequence=0;
                return Object.freeze({reloaded:true as const,previousDocumentId,documentId,source:result.source,timestamp:result.timestamp});});
              void actual.finally(release).catch(()=>{});actual.then(value=>{try{guard();finish(undefined,value);}catch(error){finish(error);cancel();}},error=>{finish(error);cancel();});
            });
          },
          onMessage(listener){active();if(typeof listener!=='function')throw new MizarError('INVALID_ARGUMENT','WebView listener required');if(listeners.size>=32)throw new MizarError('RESOURCE_EXHAUSTED','WebView subscriber quota exhausted');const entry=(value:WebViewMessageReceipt)=>listener(value);listeners.add(entry);let live=true;return()=>{if(!live)return;live=false;listeners.delete(entry);};},close,dispose:close};
      }catch(error){cancel();throw normalizeMizarError(error,'SYSTEM_ERROR','createWebViewContext');}
    },
    async dispose(){disposed=true;await lease?.close();},
  };
}
