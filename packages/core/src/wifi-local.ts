import { MizarError } from './errors.ts';
import { createSocketFactory } from './socket.ts';
import { createCancellationController } from './cancellation.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { snapshotWifiLocalOptions } from './wifi-local-validation.ts';
import type { WifiLocalOptions, NormalizedWifiLocalOptions } from './wifi-local-validation.ts';
export { snapshotWifiLocalOptions } from './wifi-local-validation.ts';
export type { WifiLocalOptions, NormalizedWifiLocalOptions } from './wifi-local-validation.ts';
import type { MizarAdapter, MizarErrorCode } from './types.ts';
import type { ConnectSocketOptions, SocketTask, SocketTransport, SocketEvent, SocketWire } from './socket.ts';

export type WifiLocalStateName = 'available' | 'closing' | 'closed' | 'lost' | 'unknown';
export interface WifiLocalCapabilities { source: 'android-local-wifi'; request: boolean; getState: boolean; close: boolean; socket: boolean; scope: 'app-local'; internet: 'not-verified'; defaultRequestRouting: 'unchanged' }
export interface WifiLocalState { source: 'android-local-wifi'; state: WifiLocalStateName; scope: 'app-local'; internet: 'not-verified'; defaultRequestRouting: 'unchanged' }
export interface WifiLocalCloseReceipt extends WifiLocalState { state: 'closed' | 'lost'; closed: true }
export interface WifiLocalConnection { readonly state: WifiLocalStateName; getState(): Promise<WifiLocalState>; getCapabilities(): WifiLocalCapabilities; connectSocket(options: ConnectSocketOptions): SocketTask; close(): Promise<WifiLocalCloseReceipt> }
export interface WifiLocalPort {
  getWifiLocalCapabilities?(): Promise<unknown>;
  requestWifiLocalConnection?(options: NormalizedWifiLocalOptions): Promise<unknown>;
  getWifiLocalState?(connectionId: string): Promise<unknown>;
  closeWifiLocalConnection?(connectionId: string): Promise<unknown>;
  cancelWifiLocalConnection?(requestId: string): void;
  createWifiLocalSocket?(connectionId: string, wire: SocketWire, publish: (event: SocketEvent) => void): Promise<SocketTransport>;
  disposeWifiLocalSocket?(connectionId: string, socketId: string): void;
}
export interface WifiLocalAPI { getWifiLocalCapabilities(): Promise<WifiLocalCapabilities>; requestWifiLocalConnection(options: WifiLocalOptions): Promise<WifiLocalConnection> }
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
export const wifiLocalOperations = ['getWifiLocalCapabilities', 'requestWifiLocalConnection'];
const fail = (code: MizarErrorCode) => new MizarError(code, 'App-local Wi-Fi operation did not complete');
function fields(value: unknown, allowed: string[], code: MizarErrorCode): Record<string, unknown> { try { return sandboxFields(value, allowed); } catch { throw fail(code); } }
function failure(value: unknown): MizarError { const code = (value as { code?: unknown })?.code; return fail(['INVALID_ARGUMENT','UNSUPPORTED','CANCELLED','TIMEOUT','PERMISSION_DENIED','RESOURCE_EXHAUSTED','NETWORK_ERROR'].includes(String(code)) ? code as MizarErrorCode : 'NETWORK_ERROR'); }
function source(raw: Record<string, unknown>) { if (raw.source !== 'android-local-wifi' || raw.scope !== 'app-local' || raw.internet !== 'not-verified' || raw.defaultRequestRouting !== 'unchanged') throw fail('NETWORK_ERROR'); }
export function validateWifiLocalCapabilities(value: unknown): WifiLocalCapabilities { const raw = fields(value, ['source','request','getState','close','socket','scope','internet','defaultRequestRouting'], 'NETWORK_ERROR'); source(raw); if (Object.keys(raw).length !== 8 || ['request','getState','close','socket'].some(key => typeof raw[key] !== 'boolean')) throw fail('NETWORK_ERROR'); return Object.freeze({...raw}) as unknown as WifiLocalCapabilities; }
export function validateWifiLocalState(value: unknown): WifiLocalState { const raw = fields(value, ['source','state','scope','internet','defaultRequestRouting'], 'NETWORK_ERROR'); source(raw); if (Object.keys(raw).length !== 5 || !['available','closing','closed','lost','unknown'].includes(String(raw.state))) throw fail('NETWORK_ERROR'); return Object.freeze({...raw}) as unknown as WifiLocalState; }
function closedReceipt(value: unknown): WifiLocalCloseReceipt { const raw = fields(value, ['source','state','scope','internet','defaultRequestRouting','closed'], 'NETWORK_ERROR'); if (raw.closed !== true || !['closed','lost'].includes(String(raw.state))) throw fail('NETWORK_ERROR'); const {closed: _closed, ...state} = raw; validateWifiLocalState(state); return Object.freeze({...raw}) as unknown as WifiLocalCloseReceipt; }
let owners = 0;
/** Private factory: network ownership is native, logical cancellation never refunds native work. */
export function createWifiLocalAPI(ports: WifiLocalPort, run: Runner, assertActive: () => void, development = false): WifiLocalAPI & { dispose(): void } {
  const owner = `wifi-local-${Date.now().toString(36)}-${++owners}`, live = new Map<string, {dispose(): void}>(), cancels = new Set<() => void>(); let sequence = 0, disposed = false, pending = false;
  const active = () => { assertActive(); if (disposed) throw fail('CANCELLED'); };
  function bounded<T>(operation: string, timeout: number, signal: AbortSignal | undefined, work: (remaining: number, localSignal: AbortSignal) => Promise<T>): Promise<T> {
    active(); const started = Date.now(), controller = createCancellationController();
    return new Promise((resolve, reject) => { let done = false; const cancel = () => finish(fail('CANCELLED')), timer = setTimeout(() => finish(fail('TIMEOUT')), timeout);
      const clean = () => {clearTimeout(timer); cancels.delete(cancel); try {signal?.removeEventListener('abort',cancel);} catch {}};
      const finish = (error?: MizarError, value?: T) => {if(done)return;done=true;clean();if(error){controller.abort();reject(error);}else resolve(value!);};
      cancels.add(cancel); try {signal?.addEventListener('abort',cancel,{once:true});} catch {finish(fail('INVALID_ARGUMENT'));return;} if(signal?.aborted){cancel();return;}
      void Promise.resolve().then(()=>run(operation, 'NETWORK_ERROR', () => {active();if(done||controller.signal.aborted)throw fail('CANCELLED');const remaining=timeout-(Date.now()-started);if(remaining<=0)throw fail('TIMEOUT');return work(remaining,controller.signal);})).then(value => {if(disposed||signal?.aborted){finish(fail('CANCELLED'));return;}if(Date.now()-started>=timeout){finish(fail('TIMEOUT'));return;}finish(undefined,value);}, error => finish(failure(error)));
    });
  }
  return {
    getWifiLocalCapabilities() {return bounded('getWifiLocalCapabilities',5000,undefined,async()=>{if(!ports.getWifiLocalCapabilities)throw fail('UNSUPPORTED');return validateWifiLocalCapabilities(await ports.getWifiLocalCapabilities());});},
    requestWifiLocalConnection(value) {
      const options=snapshotWifiLocalOptions(value);
      return bounded('requestWifiLocalConnection',options.timeout,options.signal,async(timeout,signal)=>{
        if(!ports.requestWifiLocalConnection||!ports.closeWifiLocalConnection||!ports.getWifiLocalState||!ports.createWifiLocalSocket||!ports.disposeWifiLocalSocket||!ports.cancelWifiLocalConnection)throw fail('UNSUPPORTED');
        if(pending||live.size>=4)throw fail('RESOURCE_EXHAUSTED'); const requestId=`${owner}-${++sequence}`;pending=true;
        const cancel=()=>{try{ports.cancelWifiLocalConnection!(requestId);}catch{/* Original native obligation remains. */}};signal.addEventListener('abort',cancel,{once:true});
        let receipt: unknown;try {receipt=await ports.requestWifiLocalConnection({...options,timeout,requestId,signal});} finally {pending=false;signal.removeEventListener('abort',cancel);}
        let current:WifiLocalState;try{const raw=fields(receipt,['connectionId','source','state','scope','internet','defaultRequestRouting'],'NETWORK_ERROR');if(raw.connectionId!==requestId)throw fail('NETWORK_ERROR');const {connectionId: _id,...data}=raw;current=validateWifiLocalState(data);if(current.state!=='available')throw fail('NETWORK_ERROR');}catch{try{await ports.closeWifiLocalConnection!(requestId);}catch{}throw fail('NETWORK_ERROR');}
        if(disposed||signal.aborted){try{await ports.closeWifiLocalConnection!(requestId);}catch{}throw fail('CANCELLED');}
        let state:WifiLocalStateName='available', closing:Promise<WifiLocalCloseReceipt>|undefined;
        const caps:WifiLocalCapabilities=Object.freeze({source:'android-local-wifi',request:true,getState:true,close:true,socket:true,scope:'app-local',internet:'not-verified',defaultRequestRouting:'unchanged'});
        const adapter={createSocket:(wire:SocketWire,publish:(event:SocketEvent)=>void)=>ports.createWifiLocalSocket!(requestId,wire,publish),disposeSocket:(socketId:string)=>ports.disposeWifiLocalSocket!(requestId,socketId),getCapabilities:()=>({socket:{connect:true,binary:true,headers:true}})} as unknown as MizarAdapter;
        const sockets=createSocketFactory(adapter,false); // Local AP does not weaken TLS, including Debug localhost.
        const retire=()=>{state='closing';sockets.dispose();try{void ports.closeWifiLocalConnection!(requestId).then(value=>{const ack=closedReceipt(value);state=ack.state;live.delete(requestId);},()=>{state='unknown';});}catch{state='unknown';}};
        const context:WifiLocalConnection={
          get state(){return state;},getCapabilities:()=>({...caps}),
          getState(){return bounded('getWifiLocalState',5000,undefined,async()=>{const result=validateWifiLocalState(await ports.getWifiLocalState!(requestId));state=result.state;if(state!=='available')sockets.dispose();return result;});},
          connectSocket(input){active();if(state!=='available')throw fail('CANCELLED');return sockets.connectSocket(input);},
          close(){active();if(closing)return closing;state='closing';sockets.dispose();closing=bounded('closeWifiLocalConnection',10000,undefined,async()=>{const ack=closedReceipt(await ports.closeWifiLocalConnection!(requestId));state=ack.state;live.delete(requestId);return ack;});void closing.catch(()=>{state='unknown';closing=undefined;});return closing;}
        };live.set(requestId,{dispose:retire});return Object.freeze(context);
      });
    },
    dispose(){if(disposed)return;disposed=true;for(const cancel of [...cancels])cancel();for(const connection of live.values())connection.dispose();}
  };
}
