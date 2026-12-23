import { MizarError } from '../../packages/core/src/errors.ts';
import type { WifiLocalAPI } from '../../packages/core/src/wifi-local.ts';
import type { MizarErrorCode } from '../../packages/core/src/types.ts';
import { snapshotWifiLocalOptions } from '../../packages/core/src/wifi-local-validation.ts';
export const wifiLocalOperations=['getWifiLocalCapabilities','requestWifiLocalConnection'];
/** Exact optional native leaf only. Ordinary Wi-Fi queries/join, sockets and request are untouched. */
export function createWifiLocalAPI(_ports: unknown, run: <T>(operation:string,code:MizarErrorCode,work:()=>T|Promise<T>)=>Promise<T>, assertActive:()=>void, _development=false): WifiLocalAPI & {dispose():void} {
  let disposed=false;const waiting=new Set<()=>void>(),fail=(code:MizarErrorCode)=>new MizarError(code,'App-local Wi-Fi is unavailable on this platform');
  function unsupported(operation:string,timeout=5000,signal?:AbortSignal):Promise<never>{
    assertActive();if(disposed)return Promise.reject(fail('CANCELLED'));const entered=Date.now();
    return new Promise((_,reject)=>{let done=false;const finish=(code:MizarErrorCode)=>{if(done)return;done=true;clearTimeout(timer);waiting.delete(cancel);try{signal?.removeEventListener('abort',cancel);}catch{}reject(fail(code));},cancel=()=>finish('CANCELLED'),timer=setTimeout(()=>finish('TIMEOUT'),timeout);waiting.add(cancel);
      try{signal?.addEventListener('abort',cancel,{once:true});}catch{finish('INVALID_ARGUMENT');return;}if(signal?.aborted){cancel();return;}
      void Promise.resolve().then(()=>run(operation,'NETWORK_ERROR',()=>{assertActive();if(done||disposed||signal?.aborted)throw fail('CANCELLED');if(Date.now()-entered>=timeout)throw fail('TIMEOUT');throw fail('UNSUPPORTED');})).catch(error=>finish(['CANCELLED','TIMEOUT','UNSUPPORTED','INVALID_ARGUMENT'].includes(error?.code)?error.code:'NETWORK_ERROR'));
    });
  }
  return {getWifiLocalCapabilities:()=>unsupported('getWifiLocalCapabilities'),requestWifiLocalConnection:input=>{const {timeout,signal}=snapshotWifiLocalOptions(input);return unsupported('requestWifiLocalConnection',timeout,signal);},dispose(){disposed=true;for(const cancel of waiting)cancel();}};
}
