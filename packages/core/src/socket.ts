import { MizarError } from './errors.ts';
import type { MizarAdapter, MizarErrorCode } from './types.ts';
import { socketFields, socketURL, socketProtocols, socketHeaders, socketCloseOptions, socketData, socketDecodeBytes, socketEvent, SOCKET_PENDING_BYTES, SOCKET_PENDING_COUNT } from './socket-validation.mjs';

export interface ConnectSocketOptions { url: string; protocols?: string[]; headers?: Record<string, string>; timeout?: number; signal?: AbortSignal }
export interface SocketOpenInfo { protocol: string }
export interface SocketCloseInfo { code: number; reason: string; wasClean: boolean }
export interface SocketMessage { data: string | ArrayBuffer }
export interface SocketTask {
  readonly state: 'connecting' | 'open' | 'closing' | 'closed';
  readonly opened: Promise<SocketOpenInfo>;
  readonly closed: Promise<SocketCloseInfo>;
  onOpen(listener: (info: SocketOpenInfo) => void): () => void;
  onMessage(listener: (message: SocketMessage) => void): () => void;
  onError(listener: (error: MizarError) => void): () => void;
  onClose(listener: (info: SocketCloseInfo) => void): () => void;
  /** Enqueue acknowledgement only, not server delivery or processing. */
  send(options: { data: string | ArrayBuffer }): Promise<void>;
  /** Command acknowledgement only. Await closed for the terminal event. */
  close(options?: { code?: number; reason?: string }): Promise<void>;
  dispose(): void;
}
export interface SocketCapabilities { connect: boolean; binary: boolean; headers: boolean }
export interface SocketWire { socketId: string; url: string; protocols: string[]; headers: Record<string, string>; timeout: number }
export interface SocketTransport { send(options: {dataType:'text'|'base64';data:string}): Promise<void>; close(options:{code:number;reason:string}):Promise<void>; dispose():void }
export interface SocketEvent { socketId:string; type:'open'|'message'|'error'|'close'; protocol?:string; dataType?:'text'|'base64'; data?:string; code?:number; reason?:string; wasClean?:boolean; errorCode?:MizarErrorCode }
export interface SocketPort {
  createSocket?(wire:SocketWire,publish:(event:SocketEvent)=>void):Promise<SocketTransport>;
  /** Cancels this owner's pending creation before its transport is available. */
  disposeSocket?(socketId:string):void;
}
const knownCodes = new Set(['INVALID_ARGUMENT','NETWORK_ERROR','TIMEOUT','CANCELLED','UNSUPPORTED','RESOURCE_EXHAUSTED','PERMISSION_DENIED']);
function errorOf(error: unknown, fallback: MizarErrorCode = 'NETWORK_ERROR') {
  const code = (error as { code?: unknown })?.code;
  return new MizarError(knownCodes.has(String(code)) ? code as MizarErrorCode : fallback, 'WebSocket operation failed', { operation: 'connectSocket' });
}
function snapshot(input: ConnectSocketOptions, development: boolean) {
  try {
    const value = socketFields(input, ['url','protocols','headers','timeout','signal']);
    const timeout = value.timeout === undefined ? 15000 : value.timeout;
    if (!Number.isInteger(timeout) || (timeout as number) < 1 || (timeout as number) > 120000) throw new MizarError('INVALID_ARGUMENT','Invalid socket timeout');
    const signal = value.signal as AbortSignal | undefined;
    if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean' || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw new MizarError('INVALID_ARGUMENT','Invalid socket signal');
    return { url:socketURL(value.url,development), protocols:socketProtocols(value.protocols), headers:socketHeaders(value.headers), timeout:timeout as number, signal };
  } catch (error) { throw errorOf(error,'INVALID_ARGUMENT'); }
}
let ownerSequence = 0;
/** Private runtime-owned factory. No globals, replay, HTTP fallback or reconnect. */
export function createSocketFactory(adapter: MizarAdapter | undefined, development: boolean) {
  const owned = new Set<SocketTask>(), owner = `socket-${Date.now().toString(36)}-${++ownerSequence}`; let sequence = 0, disposed = false;
  function connectSocket(input: ConnectSocketOptions): SocketTask {
    if (disposed) throw new MizarError('CANCELLED','Socket runtime was disposed');
    const options = snapshot(input,development);
    if (owned.size >= 4) throw new MizarError('RESOURCE_EXHAUSTED','A runtime can own at most four sockets');
    const wire:SocketWire = { socketId:`${owner}-${++sequence}`,url:options.url,protocols:options.protocols,headers:options.headers,timeout:options.timeout };
    let state:SocketTask['state'] = 'connecting', transport:SocketTransport|undefined, ready = false, terminal = false, openedDone = false;
    let openResolve!:(info:SocketOpenInfo)=>void, openReject!:(error:MizarError)=>void, closeResolve!:(info:SocketCloseInfo)=>void;
    const opened = new Promise<SocketOpenInfo>((resolve,reject)=>{openResolve=resolve;openReject=reject;}); void opened.catch(()=>{});
    const closed = new Promise<SocketCloseInfo>(resolve=>{closeResolve=resolve;});
    const listeners = { open:new Set<(v:SocketOpenInfo)=>void>(),message:new Set<(v:SocketMessage)=>void>(),error:new Set<(v:MizarError)=>void>(),close:new Set<(v:SocketCloseInfo)=>void>() };
    const pending = new Set<(error:MizarError)=>void>(); let pendingBytes=0;
    const early:SocketEvent[]=[]; let earlyBytes=0;
    let closeCommand:{code:number;reason:string}|undefined, closeWait:Promise<void>|undefined, closeAckResolve:(()=>void)|undefined, closeAckReject:((error:MizarError)=>void)|undefined;
    let timer:ReturnType<typeof setTimeout>|undefined;
    const arm = () => { if(timer!==undefined)clearTimeout(timer); timer=setTimeout(()=>fail(new MizarError('TIMEOUT','WebSocket operation timed out',{operation:'connectSocket'})),options.timeout); };
    const emit = <T>(set:Set<(value:T)=>void>,value:T,clone:(value:T)=>T=(v=>v)) => { for(const listener of [...set]) { if(!set.has(listener))continue; try { const result = listener(clone(value)) as unknown; if(result && typeof (result as PromiseLike<unknown>).then==='function') void Promise.resolve(result).catch(()=>{}); } catch { /* Isolate consumers without leaking private messages. */ } } };
    const finish = (info:SocketCloseInfo,error?:MizarError) => {
      if(terminal)return;terminal=true;state='closed';if(timer!==undefined)clearTimeout(timer);options.signal?.removeEventListener('abort',abort);
      const failure=error??new MizarError('CANCELLED','WebSocket is closed',{operation:'connectSocket'});
      if(!openedDone){openedDone=true;openReject(failure);} for(const reject of [...pending])reject(failure);pending.clear();pendingBytes=0;early.length=0;
      if(error)closeAckReject?.(failure);else closeAckResolve?.();closeAckResolve=undefined;closeAckReject=undefined;
      owned.delete(task);if(error)emit(listeners.error,error);closeResolve({...info});emit(listeners.close,info,v=>({...v}));
      for(const set of Object.values(listeners))set.clear();try{if(transport)transport.dispose();else adapter?.disposeSocket?.(wire.socketId);}catch{/* Native owner cleanup is also lifecycle-bound. */}
    };
    const fail = (error:MizarError)=>finish({code:1006,reason:'',wasClean:false},error);
    const abort = ()=>fail(new MizarError('CANCELLED','WebSocket was cancelled',{operation:'connectSocket'}));
    const process = (event:SocketEvent)=>{
      if(terminal)return;
      if(event.type==='open') {
        if(event.protocol && !wire.protocols.includes(event.protocol))return fail(new MizarError('NETWORK_ERROR','Unexpected WebSocket protocol'));
        if(state==='closing')return;
        if(state!=='connecting')return fail(new MizarError('NETWORK_ERROR','Duplicate WebSocket open event'));
        state='open';if(timer!==undefined)clearTimeout(timer);openedDone=true;const info={protocol:event.protocol!};openResolve(info);emit(listeners.open,info,v=>({...v}));
      }else if(event.type==='message') {
        if(state==='closing')return;
        if(state!=='open')return fail(new MizarError('NETWORK_ERROR','Unexpected WebSocket message'));
        const value:SocketMessage={data:event.dataType==='text'?event.data!:socketDecodeBytes(event.data)};
        emit(listeners.message,value,v=>({data:typeof v.data==='string'?v.data:v.data.slice(0)}));
      }else if(event.type==='error') fail(new MizarError(event.errorCode??'NETWORK_ERROR','WebSocket transport failed',{operation:'connectSocket'}));
      else finish({code:event.code!,reason:event.reason!,wasClean:event.wasClean!});
    };
    const publish = (input:SocketEvent)=>{
      if(terminal)return;
      try {const event=socketEvent(input,wire.socketId);if(!event)return;
        if(!ready){const bytes=event.type==='message'?event.dataType==='base64'?socketDecodeBytes(event.data).byteLength:socketData({data:event.data}).bytes:0;
          if(early.length>=SOCKET_PENDING_COUNT+2 || earlyBytes+bytes>SOCKET_PENDING_BYTES)throw new MizarError('RESOURCE_EXHAUSTED','WebSocket early event limit');early.push(event);earlyBytes+=bytes;
        }else process(event);
      }catch(error){fail(errorOf(error));}
    };
    const subscribe=<T>(set:Set<(value:T)=>void>,listener:(value:T)=>void)=>{
      if(typeof listener!=='function')throw new MizarError('INVALID_ARGUMENT','Socket listener must be a function');
      if(terminal)return()=>{};if(Object.values(listeners).reduce((n,set)=>n+set.size,0)>=128)throw new MizarError('RESOURCE_EXHAUSTED','Socket listener limit');
      set.add(listener);let active=true;return()=>{if(!active)return;active=false;set.delete(listener);};
    };
    const sendClose = async()=>{
      if(!transport||!closeCommand||terminal)return;
      try {await transport.close({...closeCommand});if(!terminal){closeAckResolve?.();closeAckResolve=undefined;closeAckReject=undefined;}}
      catch(error){fail(errorOf(error));}
    };
    const task:SocketTask={
      get state(){return state;},opened,closed,
      onOpen:listener=>subscribe(listeners.open,listener),onMessage:listener=>subscribe(listeners.message,listener),onError:listener=>subscribe(listeners.error,listener),onClose:listener=>subscribe(listeners.close,listener),
      send(input){
        let data:ReturnType<typeof socketData>;try{data=socketData(input);}catch(error){return Promise.reject(errorOf(error,'INVALID_ARGUMENT'));}
        if(state!=='open'||!transport)return Promise.reject(new MizarError('NETWORK_ERROR','WebSocket is not open'));
        if(data.dataType==='base64' && adapter?.getCapabilities?.().socket?.binary!==true)return Promise.reject(new MizarError('UNSUPPORTED','Binary WebSocket messages are unsupported'));
        if(pending.size>=SOCKET_PENDING_COUNT||pendingBytes+data.bytes>SOCKET_PENDING_BYTES)return Promise.reject(new MizarError('RESOURCE_EXHAUSTED','WebSocket send queue is full'));
        return new Promise<void>((resolve,reject)=>{
          let settled=false;const commandTimer=setTimeout(()=>settle(new MizarError('TIMEOUT','WebSocket send acknowledgement timed out')),options.timeout);
          const settle=(error?:MizarError)=>{if(settled)return;settled=true;clearTimeout(commandTimer);pending.delete(cancel);pendingBytes-=data.bytes;if(error)reject(error);else resolve();};
          const cancel=(error:MizarError)=>settle(error);pending.add(cancel);pendingBytes+=data.bytes;
          Promise.resolve().then(()=>{if(terminal)throw new MizarError('CANCELLED','WebSocket is closed');return transport!.send({dataType:data.dataType,data:data.data});}).then(()=>settle(),error=>settle(errorOf(error)));
        });
      },
      close(input={}){
        let command:{code:number;reason:string};try{command=socketCloseOptions(input);}catch(error){return Promise.reject(errorOf(error,'INVALID_ARGUMENT'));}
        if(terminal)return Promise.resolve();if(closeWait)return closeWait;
        state='closing';closeCommand=command;if(!openedDone){openedDone=true;openReject(new MizarError('CANCELLED','WebSocket closed before opening'));}
        closeWait=new Promise<void>((resolve,reject)=>{closeAckResolve=resolve;closeAckReject=reject;});void closeWait.catch(()=>{});arm();void Promise.resolve().then(sendClose);return closeWait;
      },
      dispose(){if(!terminal)abort();},
    };
    owned.add(task);arm();options.signal?.addEventListener('abort',abort,{once:true});
    Promise.resolve().then(async()=>{
      if(options.signal?.aborted){abort();return;}if(terminal)return;
      if(!adapter?.createSocket)throw new MizarError('UNSUPPORTED','WebSocket is unavailable');
      const port=await adapter.createSocket(wire,publish);
      if(!port||typeof port.send!=='function'||typeof port.close!=='function'||typeof port.dispose!=='function'){try{port?.dispose?.();}catch{/* Reject the malformed private transport. */}throw new MizarError('UNSUPPORTED','Invalid WebSocket transport');}
      if(terminal){port.dispose();return;}transport=port;
      if(adapter.getCapabilities?.().socket?.connect!==true)throw new MizarError('UNSUPPORTED','WebSocket capability is not declared');
      ready=true;
      for(const event of early.splice(0)){process(event);if(terminal)break;}earlyBytes=0;
      if(closeCommand&&!terminal)void sendClose();
    }).catch(error=>{if(!terminal)fail(errorOf(error));});
    return task;
  }
  return {connectSocket,dispose(){if(disposed)return;disposed=true;for(const socket of [...owned])socket.dispose();}};
}
