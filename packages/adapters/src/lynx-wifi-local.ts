import { MizarError } from '../../core/src/errors.ts';
import type { WifiLocalPort, NormalizedWifiLocalOptions } from '../../core/src/wifi-local.ts';
import type { SocketEvent, SocketTransport, SocketWire } from '../../core/src/socket.ts';
import type { MizarRuntimeBridge, RuntimeEventEmitter } from './shared.ts';
import { createLynxSockets } from './lynx-socket.ts';

const socketActions = ['wifiLocalSocketConnect','wifiLocalSocketSend','wifiLocalSocketClose','wifiLocalSocketDispose'];
const operationsRequired = ['requestWifiLocalConnection','getWifiLocalState','closeWifiLocalConnection','cancelWifiLocalConnection',...socketActions];
const error = (code: unknown = 'NETWORK_ERROR') => new MizarError(['INVALID_ARGUMENT','UNSUPPORTED','CANCELLED','TIMEOUT','PERMISSION_DENIED','RESOURCE_EXHAUSTED','NETWORK_ERROR'].includes(String(code)) ? code as MizarError['code'] : 'NETWORK_ERROR', 'App-local Wi-Fi operation did not complete');
/** Reuses the original WebSocket bridge/event adapter. No global routing or timer-as-native-ACK. */
export function createLynxWifiLocal(bridge: MizarRuntimeBridge | null | undefined, events: RuntimeEventEmitter | null | undefined, ready: Promise<unknown>, operations: Set<string>): WifiLocalPort & {available(): boolean; dispose(): void} {
  let disposed=false; const physical=new Map<string,()=>void>(), connections=new Map<string,ReturnType<typeof createLynxSockets>>();
  const available=()=>!disposed&&typeof bridge?.invoke==='function'&&typeof events?.addListener==='function'&&typeof events.removeListener==='function'&&operationsRequired.every(action=>operations.has(action));
  const cancelWifiLocalConnection=(requestId:string)=>{if(!physical.has(requestId))return;try{bridge?.invoke?.('cancelWifiLocalConnection',JSON.stringify({requestId}),()=>undefined);}catch{/* Actual callback/host owns retirement. */}};
  async function waitReady(input?:NormalizedWifiLocalOptions){
    if(!input?.signal){await ready;return;}const signal=input.signal;
    await new Promise<void>((resolve,reject)=>{let done=false;const abort=()=>finish(error('CANCELLED'));const finish=(failure?:MizarError)=>{if(done)return;done=true;try{signal.removeEventListener('abort',abort);}catch{}if(failure)reject(failure);else resolve();};try{signal.addEventListener('abort',abort,{once:true});}catch{finish(error('INVALID_ARGUMENT'));return;}if(signal.aborted){abort();return;}void ready.then(()=>finish(),()=>finish(error()));});
  }
  async function invoke(action:string,payload:Record<string,unknown>,input?:NormalizedWifiLocalOptions):Promise<unknown>{
    const entered=Date.now(); await waitReady(input);
    if(disposed||input?.signal?.aborted)throw error('CANCELLED');
    if(!bridge?.invoke||!operations.has(action)||input&&!available())throw error('UNSUPPORTED');
    const timeout=input?input.timeout-(Date.now()-entered):10000;if(timeout<=0)throw error('TIMEOUT');
    if(input&&physical.size>=1)throw error('RESOURCE_EXHAUSTED');
    return new Promise((resolve,reject)=>{
      const id=input?.requestId;let done=false;let timer:ReturnType<typeof setTimeout>|undefined;
      const finish=(value?:unknown,failure?:MizarError)=>{if(done)return;done=true;if(timer!==undefined)clearTimeout(timer);if(id)physical.delete(id);try{input?.signal?.removeEventListener('abort',cancel);}catch{}if(failure)reject(failure);else resolve(value);};
      const cancel=()=>{if(id)cancelWifiLocalConnection(id);};
      if(id){physical.set(id,cancel);try{input!.signal?.addEventListener('abort',cancel,{once:true});}catch{finish(undefined,error('INVALID_ARGUMENT'));return;}}
      // A metadata timeout is known; a network request keeps its original callback until native retirement.
      if(!id)timer=setTimeout(()=>finish(undefined,error('TIMEOUT')),timeout);
      if(disposed||input?.signal?.aborted){finish(undefined,error('CANCELLED'));return;}
      try {bridge!.invoke!(action,JSON.stringify({...payload,...input?{timeout}:{}}),reply=>{
        const descriptor=reply&&typeof reply==='object'?Object.getOwnPropertyDescriptor(reply,'error'):undefined;
        if(descriptor&&'value'in descriptor&&descriptor.value){const code=typeof descriptor.value==='object'?Object.getOwnPropertyDescriptor(descriptor.value,'code'):undefined;finish(undefined,error(code&&'value'in code?code.value:undefined));return;}
        const data=reply&&typeof reply==='object'?Object.getOwnPropertyDescriptor(reply,'data'):undefined;if(!data||!('value'in data)){finish(undefined,error());return;}
        if(id&&(disposed||input?.signal?.aborted)){try{bridge?.invoke?.('closeWifiLocalConnection',JSON.stringify({connectionId:id}),()=>undefined);}catch{}finish(undefined,error('CANCELLED'));return;}finish(data.value);
      });}catch{if(id){cancel();/* Possible physical dispatch: retain this original operation. */}else finish(undefined,error());}
    });
  }
  function socketOwner(connectionId:string){
    let owner=connections.get(connectionId);if(owner)return owner;if(connections.size>=4)throw error('RESOURCE_EXHAUSTED');
    if(!available())throw error('UNSUPPORTED');
    const proxy:MizarRuntimeBridge={invoke(action,payload,callback){if(!['socketConnect','socketSend','socketClose','socketDispose'].includes(action))throw error('INVALID_ARGUMENT');const translated=`wifiLocalSocket${action.slice('socket'.length)}`;bridge!.invoke!(translated,JSON.stringify({connectionId,...JSON.parse(payload)}),callback);}};
    owner=createLynxSockets(proxy,events,ready,new Set(['socketConnect','socketSend','socketClose','socketDispose']),()=>true);connections.set(connectionId,owner);return owner;
  }
  return {
    available,
    getWifiLocalCapabilities:()=>invoke('getWifiLocalCapabilities',{}),
    requestWifiLocalConnection:input=>invoke('requestWifiLocalConnection',{requestId:input.requestId,ssid:input.ssid,security:input.security,...input.passphrase===undefined?{}:{passphrase:input.passphrase},timeout:input.timeout},input),
    getWifiLocalState:connectionId=>invoke('getWifiLocalState',{connectionId}),
    async closeWifiLocalConnection(connectionId){connections.get(connectionId)?.dispose();const value=await invoke('closeWifiLocalConnection',{connectionId});connections.delete(connectionId);return value;},
    cancelWifiLocalConnection,
    async createWifiLocalSocket(connectionId:string,wire:SocketWire,publish:(event:SocketEvent)=>void):Promise<SocketTransport>{await ready;if(disposed)throw error('CANCELLED');return socketOwner(connectionId).createSocket(wire,publish);},
    disposeWifiLocalSocket:(connectionId,socketId)=>connections.get(connectionId)?.disposeSocket(socketId),
    dispose(){if(disposed)return;disposed=true;for(const cancel of physical.values())cancel();for(const[id,owner]of connections){owner.dispose();try{bridge?.invoke?.('closeWifiLocalConnection',JSON.stringify({connectionId:id}),()=>undefined);}catch{}}connections.clear();}
  };
}
