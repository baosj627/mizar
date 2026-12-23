import {MizarError} from '../../core/src/errors.ts';
import type {MapWire,MapNavigationWire,MapNavigationResult} from '../../core/src/map.ts';
import {snapshotMapNavigationWire} from './map-navigation-url.mjs';
export function createLynxMap(call:(action:string,input:unknown,timeout:number,onTimeout?:()=>void)=>Promise<unknown>,ready:Promise<void>,operations:Set<string>,cancelHost?:(requestId:string)=>void) {
  let disposed=false,navigating=false;const pending=new Set<()=>void>();const active=()=>{if(disposed)throw new MizarError('CANCELLED','Map adapter disposed');};
  const available=()=>['chooseLocation','openLocation','cancelMap'].every(operation=>operations.has(operation));
  const navigationAvailable=()=>['navigateToLocation','cancelMapNavigation'].every(operation=>operations.has(operation));
  async function open(action:'chooseLocation'|'openLocation',input:MapWire){active();await ready;active();if(!available())throw new MizarError('UNSUPPORTED','Host has not declared sealed local maps');const {signal,...wire}=input;let cancelled=false;const cancel=()=>{if(cancelled)return;cancelled=true;if(cancelHost)cancelHost(input.requestId);else void call('cancelMap',{requestId:input.requestId},5000).catch(()=>{});};pending.add(cancel);signal?.addEventListener('abort',cancel,{once:true});try{if(signal?.aborted)throw new MizarError('CANCELLED','Map cancelled');return await call(action,wire,input.timeout,cancel);}catch(error){cancel();throw error;}finally{pending.delete(cancel);signal?.removeEventListener('abort',cancel);}}
  async function navigateToLocation(input:MapNavigationWire):Promise<MapNavigationResult> {
    active();
    const {signal,...wire}=snapshotMapNavigationWire(input), began=Date.now();
    if(signal?.aborted)throw new MizarError('CANCELLED','导航操作已取消');
    if(navigating)throw new MizarError('RESOURCE_EXHAUSTED','正在打开导航，请勿重复点击');
    navigating=true;let cancelled=false,dispatched=false,cancelSent=false;
    const cancel=()=>{
      cancelled=true;
      if(dispatched&&!cancelSent&&operations.has('cancelMapNavigation')){
        cancelSent=true;
        void call('cancelMapNavigation',{requestId:wire.requestId},5000).catch(()=>{});
      }
    };
    pending.add(cancel);signal?.addEventListener('abort',cancel,{once:true});
    try {
      await ready;active();
      if(cancelled||signal?.aborted)throw new MizarError('CANCELLED','导航操作已取消');
      if(!navigationAvailable())throw new MizarError('UNSUPPORTED','当前基座未提供地图安装检测及选择能力，请重新制作基座');
      const timeout=wire.timeout-(Date.now()-began);
      if(timeout<1)throw new MizarError('TIMEOUT','导航入口等待超时');
      // App 由宿主检查真实安装状态、选择地图并规划路线，不能跳过检测直接退回 H5。
      // H5 主线程也明确声明同一操作，但仍只负责固定路线网页交接。
      dispatched=true;
      const result=await call('navigateToLocation',{...wire,timeout},timeout,cancel) as Partial<MapNavigationResult>;
      active();
      if(cancelled||signal?.aborted)throw new MizarError('CANCELLED','导航交接已取消，系统可能已经打开路线');
      if(result?.opened!==true||!['amap','baidu','apple','harmony','system'].includes(result.provider as string)||!['browser','external'].includes(result.presentation as string))throw new MizarError('SYSTEM_ERROR','未收到导航入口交接回执');
      return {opened:true,provider:result.provider!,presentation:result.presentation!};
    } catch(error) {
      // 超时、派发错误或回执非法时，只取消本 request 的原生选择器。
      cancel();throw error;
    } finally {navigating=false;pending.delete(cancel);signal?.removeEventListener('abort',cancel);}
  }
  return {chooseLocation:(input:MapWire)=>open('chooseLocation',input),openLocation:(input:MapWire)=>open('openLocation',input),navigateToLocation,getMapCapabilities:()=>({choose:available(),open:available(),navigate:navigationAvailable(),backend:available()?'local-map' as const:'unavailable' as const}),dispose(){if(disposed)return;disposed=true;for(const cancel of pending)cancel();pending.clear();}};
}
