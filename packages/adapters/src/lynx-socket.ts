import { MizarError } from '../../core/src/errors.ts';
import type { SocketEvent, SocketTransport, SocketWire } from '../../core/src/socket.ts';
import { socketEvent } from '../../core/src/socket-validation.mjs';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';
const actions=['socketConnect','socketSend','socketClose','socketDispose'];
export function createLynxSockets(bridge:MizarRuntimeBridge|null|undefined,events:RuntimeEventEmitter|null|undefined,ready:Promise<unknown>,operations:Set<string>,headers:()=>boolean) {
  const owned=new Map<string,()=>void>();let disposed=false;
  const available=()=>!disposed&&typeof bridge?.invoke==='function'&&typeof events?.addListener==='function'&&typeof events.removeListener==='function'&&actions.every(action=>operations.has(action));
  const active=()=>{if(disposed)throw new MizarError('CANCELLED','WebSocket adapter was disposed');};
  async function createSocket(wire:SocketWire,publish:(event:SocketEvent)=>void):Promise<SocketTransport> {
    active();
    if(owned.size>=4)throw new MizarError('RESOURCE_EXHAUSTED','WebSocket adapter limit');
    // Each socket owns its callback timers: abandoning one creation must not
    // retain an unbounded batch of old calls or dispose other live sockets.
    const caller=bridge?createBridgeCaller(bridge,wire.timeout):undefined;
    let stopped=false,registered=false,rejectCreation:((error:MizarError)=>void)|undefined;
    const abandoned=new Promise<never>((_,reject)=>{rejectCreation=reject;});void abandoned.catch(()=>{});
    const detachHost=()=>{try{bridge?.invoke?.('socketDispose',JSON.stringify({socketId:wire.socketId}),()=>undefined);}catch{/* Host teardown also owns sockets. */}};
    const receive=(input?:unknown)=>{
      if(stopped||disposed)return;const packet=Array.isArray(input)?input[0]:input;
      try{const event=socketEvent(packet,wire.socketId);if(event)publish(event);}
      catch{publish({socketId:wire.socketId,type:'error',errorCode:'NETWORK_ERROR'});stop();}
    };
    const stop=()=>{if(stopped)return;stopped=true;owned.delete(wire.socketId);rejectCreation?.(new MizarError('CANCELLED','WebSocket was disposed'));caller?.dispose();try{if(registered)events!.removeListener('MizarSocketEvent',receive);}finally{detachHost();}};
    owned.set(wire.socketId,stop);
    const invoke=async(action:string,input:Record<string,unknown>)=>{
      active();if(stopped)throw new MizarError('CANCELLED','WebSocket was disposed');
      const result=await caller!.call('invoke',[action,JSON.stringify({socketId:wire.socketId,...input})],wire.timeout,action==='socketConnect'?detachHost:undefined);
      if(action==='socketConnect'&&(stopped||disposed))detachHost();
      if(result!==null)throw new MizarError('NETWORK_ERROR','Invalid WebSocket acknowledgement');active();if(stopped)throw new MizarError('CANCELLED','WebSocket was disposed');
    };
    try{
      await Promise.race([ready,abandoned]);active();if(stopped)throw new MizarError('CANCELLED','WebSocket was disposed');
      if(!available())throw new MizarError('UNSUPPORTED','WebSocket is not declared by this host');
      if(Object.keys(wire.headers).length&&!headers())throw new MizarError('UNSUPPORTED','WebSocket headers are unsupported');
      events!.addListener('MizarSocketEvent',receive);registered=true;
      await Promise.race([invoke('socketConnect',{...wire}),abandoned]);rejectCreation=undefined;
      return{send:input=>invoke('socketSend',{...input}),close:input=>invoke('socketClose',{...input}),dispose:stop};
    }
    catch(error){stop();throw new MizarError((error as MizarError)?.code??'NETWORK_ERROR','WebSocket operation failed');}
  }
  return{createSocket,disposeSocket:(id:string)=>owned.get(id)?.(),available,dispose(){if(disposed)return;disposed=true;for(const stop of [...owned.values()])stop();}};
}
