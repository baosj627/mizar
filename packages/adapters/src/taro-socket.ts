import { MizarError } from '../../core/src/errors.ts';
import type { SocketEvent,SocketTransport,SocketWire } from '../../core/src/socket.ts';
import { socketData,socketDecodeBytes } from '../../core/src/socket-validation.mjs';
import type { TaroRuntime } from './taro.ts';
type Task = {
  onOpen:(callback:(packet:{header?:Record<string,unknown>})=>void)=>void;
  onMessage:(callback:(packet:{data:unknown})=>void)=>void;
  onError:(callback:(packet:unknown)=>void)=>void;
  onClose:(callback:(packet:{code:number;reason:string;wasClean?:boolean})=>void)=>void;
  send:(options:{data:string|ArrayBuffer;success:(packet:unknown)=>void;fail:(packet:unknown)=>void})=>unknown;
  close:(options:{code:number;reason:string;success?:(packet:unknown)=>void;fail?:(packet:unknown)=>void})=>unknown;
};
const failure=(code:'NETWORK_ERROR'|'UNSUPPORTED'|'CANCELLED'|'TIMEOUT'|'RESOURCE_EXHAUSTED')=>new MizarError(code,'WebSocket operation failed');
export function createTaroSockets(taro:TaroRuntime) {
  const owned=new Map<string,()=>void>();let disposed=false;
  const available=()=>!disposed&&typeof taro.connectSocket==='function'&&taro.canIUse?.('connectSocket')===true;
  async function createSocket(wire:SocketWire,publish:(event:SocketEvent)=>void):Promise<SocketTransport> {
    if(disposed)throw failure('CANCELLED');if(!available())throw failure('UNSUPPORTED');if(owned.size>=4)throw failure('RESOURCE_EXHAUSTED');
    let stopped=false,task:Task|undefined;
    const pending=new Set<(error:MizarError)=>void>();
    const closeDetached=(value:Task)=>{try{const result=value.close({code:1000,reason:'',success:()=>{},fail:()=>{}});if(result&&typeof(result as PromiseLike<unknown>).then==='function')void Promise.resolve(result).catch(()=>{});}catch{/* Only own task is closed; no global Taro.closeSocket. */}};
    const stop=()=>{if(stopped)return;stopped=true;owned.delete(wire.socketId);for(const cancel of [...pending])cancel(failure('CANCELLED'));pending.clear();if(task)closeDetached(task);};
    owned.set(wire.socketId,stop);
    const emit=(value:Omit<SocketEvent,'socketId'>)=>{if(!stopped&&!disposed)publish({socketId:wire.socketId,...value});};
    const wait=<T>(work:(resolve:(value:T)=>void,reject:(error:MizarError)=>void)=>void)=>new Promise<T>((resolve,reject)=>{
      let settled=false;const timer=setTimeout(()=>finish(undefined,failure('TIMEOUT')),wire.timeout);
      const finish=(value:T|undefined,error?:MizarError)=>{if(settled)return;settled=true;clearTimeout(timer);pending.delete(cancel);if(error)reject(error);else resolve(value as T);};
      const cancel=(error:MizarError)=>finish(undefined,error);pending.add(cancel);
      try{work(value=>finish(value),error=>finish(undefined,error));}catch{finish(undefined,failure('NETWORK_ERROR'));}
    });
    try{
      const received=await wait<Task>((resolve,reject)=>{
        let returned:unknown;
        try{returned=taro.connectSocket!({url:wire.url,protocols:[...wire.protocols],header:{...wire.headers},fail:()=>reject(failure('NETWORK_ERROR'))});}
        catch{reject(failure('NETWORK_ERROR'));return;}
        Promise.resolve(returned).then(value=>{
          const actual=value as unknown as Task;
          if(!actual||!['onOpen','onMessage','onError','onClose','send','close'].every(name=>typeof(actual as unknown as Record<string,unknown>)[name]==='function')){reject(failure('UNSUPPORTED'));return;}
          if(stopped||disposed){closeDetached(actual);reject(failure('CANCELLED'));return;}
          resolve(actual);
        },()=>reject(failure('NETWORK_ERROR')));
      });
      if(stopped||disposed){closeDetached(received);throw failure('CANCELLED');}task=received;
      task.onOpen(packet=>{
        const header=packet?.header;
        if(!header||typeof header!=='object'||Array.isArray(header)){emit({type:'error',errorCode:'UNSUPPORTED'});return;}
        const key=Object.keys(header).find(key=>key.toLowerCase()==='sec-websocket-protocol');
        const protocol=key===undefined?'':header[key];
        if(typeof protocol!=='string'){emit({type:'error',errorCode:'NETWORK_ERROR'});return;}
        emit({type:'open',protocol});
      });
      task.onMessage(packet=>{try{const data=socketData({data:packet?.data});emit({type:'message',dataType:data.dataType,data:data.data});}catch(error){emit({type:'error',errorCode:(error as MizarError)?.code==='RESOURCE_EXHAUSTED'?'RESOURCE_EXHAUSTED':'NETWORK_ERROR'});}});
      task.onError(()=>emit({type:'error',errorCode:'NETWORK_ERROR'}));
      task.onClose(packet=>emit({type:'close',code:packet?.code,reason:packet?.reason,wasClean:packet?.wasClean===true}));
      const command=(operation:'send'|'close',input:Record<string,unknown>)=>{
        if(stopped||disposed)return Promise.reject(failure('CANCELLED'));
        return wait<void>((resolve,reject)=>{
          const success=(packet:unknown)=>{const ack=(packet as {errMsg?:unknown})?.errMsg;if(typeof ack!=='string'||!(operation==='send'?/^(sendSocketMessage|SocketTask\.send|send):ok$/:/^(closeSocket|SocketTask\.close|close):ok$/).test(ack))return reject(failure('NETWORK_ERROR'));resolve();};
          const result=(task![operation] as (input:unknown)=>unknown)({...input,success,fail:()=>reject(failure('NETWORK_ERROR'))});
          if(result&&typeof(result as PromiseLike<unknown>).then==='function')void Promise.resolve(result).then(success,()=>reject(failure('NETWORK_ERROR')));
        });
      };
      return{send:input=>command('send',{data:input.dataType==='text'?input.data:socketDecodeBytes(input.data)}),close:input=>command('close',{...input}),dispose:stop};
    }catch(error){stop();throw error;}
  }
  return{createSocket,disposeSocket:(id:string)=>owned.get(id)?.(),capabilities:()=>({connect:available(),binary:available(),headers:available()}),dispose(){if(disposed)return;disposed=true;for(const stop of [...owned.values()])stop();}};
}
