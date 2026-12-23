import {MizarError,normalizeMizarError} from './errors.ts';
import {sandboxFields,sandboxUtf8Size} from './sandbox-files.mjs';
import {createCancellationController} from './cancellation.ts';
export type MapCoordinateSystem='wgs84'|'gcj02';
export interface MapProviderOptions {provider:'tianditu';sdkKey:string}
export interface MapLocationOptions {latitude?:number;longitude?:number;coordinateSystem?:MapCoordinateSystem;name?:string;address?:string;title?:string;timeout?:number;signal?:AbortSignal}
export interface MapNavigationOptions extends MapLocationOptions { latitude: number; longitude: number }
export interface MapNavigationWire { requestId: string; latitude: number; longitude: number; coordinateSystem: MapCoordinateSystem; name: string; address: string; title: string; timeout: number; signal?: AbortSignal }
/** 只确认向导航后端交接，不代表用户已经选择路线或开始导航。 */
export interface MapNavigationResult { opened: true; provider: 'amap' | 'baidu' | 'apple' | 'harmony' | 'system'; presentation: 'external' | 'browser' }
export interface MapSelection {latitude:number;longitude:number;name:string;address:string;coordinateSystem:MapCoordinateSystem;provider:'tianditu'|'wechat'|'alipay'}
export interface MapCapabilities {choose:boolean;open:boolean;navigate?:boolean;configured:boolean;backend:'local-map'|'wechat'|'alipay'|'unavailable';coordinateSystems:MapCoordinateSystem[]}
export interface MapWire {requestId:string;mode:'choose'|'open';key:string;provider:'tianditu';coordinateSystem:'WGS84';inputCoordinateSystem:MapCoordinateSystem;projection:'EPSG:4326';version:1;sdkUrl:string;vectorTileUrl:string;labelTileUrl:string;latitude?:number;longitude?:number;name:string;address:string;title:string;timeout:number;signal?:AbortSignal}
type Port={chooseLocation?:(input:MapWire)=>Promise<unknown>;openLocation?:(input:MapWire)=>Promise<unknown>;navigateToLocation?:(input:MapNavigationWire)=>Promise<unknown>;getMapCapabilities?:()=>Omit<MapCapabilities,'configured'|'coordinateSystems'>};
const point=(latitude:unknown,longitude:unknown)=>typeof latitude==='number'&&typeof longitude==='number'&&Number.isFinite(latitude)&&Number.isFinite(longitude)&&Math.abs(latitude)<=90&&Math.abs(longitude)<=180;
function text(value:unknown,maximum:number){if(value===undefined)return '';if(typeof value!=='string'||sandboxUtf8Size(value)>maximum||/[\u0000-\u001f\u007f-\u009f]/.test(value))throw new MizarError('INVALID_ARGUMENT','Invalid map text');return value;}
export function mapOptions(input:MapLocationOptions={},mode:'choose'|'open'='choose') {
  const options=sandboxFields(input,['latitude','longitude','coordinateSystem','name','address','title','timeout','signal']);
  if((options.latitude!==undefined||options.longitude!==undefined||mode==='open')&&!point(options.latitude,options.longitude))throw new MizarError('INVALID_ARGUMENT','Map coordinates require a finite latitude/longitude pair');
  const coordinateSystem=options.coordinateSystem??'wgs84';if(coordinateSystem!=='wgs84'&&coordinateSystem!=='gcj02')throw new MizarError('INVALID_ARGUMENT','Map coordinates require an explicit supported coordinate system');
  const timeout=options.timeout??180000;if(!Number.isInteger(timeout)||timeout<1||timeout>600000)throw new MizarError('INVALID_ARGUMENT','Map timeout must be 1..600000ms');
  if(options.signal!==undefined&&(typeof options.signal?.addEventListener!=='function'||typeof options.signal?.removeEventListener!=='function'))throw new MizarError('INVALID_ARGUMENT','Map signal must be an AbortSignal');
  return {latitude:options.latitude as number|undefined,longitude:options.longitude as number|undefined,coordinateSystem:coordinateSystem as MapCoordinateSystem,name:text(options.name,1000),address:text(options.address,1000),title:text(options.title,80),timeout,signal:options.signal as AbortSignal|undefined};
}
export function validateMapSelection(input:unknown):MapSelection {
  const value=input as MapSelection;
  if(!value||!point(value.latitude,value.longitude)||!['wgs84','gcj02'].includes(value.coordinateSystem)||!['tianditu','wechat','alipay'].includes(value.provider)||typeof value.name!=='string'||typeof value.address!=='string'||sandboxUtf8Size(value.name)>1000||sandboxUtf8Size(value.address)>1000)throw new MizarError('SYSTEM_ERROR','Map returned an invalid selection');
  return {latitude:value.latitude,longitude:value.longitude,name:value.name,address:value.address,coordinateSystem:value.coordinateSystem,provider:value.provider};
}
let sequence=0;const mapGeneration=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2); // Non-security owner identity; document authority is separately scoped by each host.
export function createMapAPI(adapter:Port|undefined) {
  let config:MapProviderOptions={provider:'tianditu',sdkKey:''},disposed=false;const pending=new Set<()=>void>();
  const active=()=>{if(disposed)throw new MizarError('CANCELLED','Map owner disposed');};
  const capabilities=():MapCapabilities=>{active();const actual=adapter?.getMapCapabilities?.()??{choose:false,open:false,backend:'unavailable' as const};return {...actual,navigate:actual.navigate===true&&typeof adapter?.navigateToLocation==='function',configured:(actual.backend==='wechat'||actual.backend==='alipay')||actual.backend==='local-map'&&!!config.sdkKey,coordinateSystems:(actual.backend==='wechat'||actual.backend==='alipay')?['gcj02']:actual.backend==='local-map'?['wgs84']:[]};};
  async function navigate(input:MapNavigationOptions):Promise<MapNavigationResult> {
    active();const options=mapOptions(input,'open');
    if(options.signal?.aborted)throw new MizarError('CANCELLED','导航请求已取消');
    if(!capabilities().navigate)throw new MizarError('UNSUPPORTED','当前环境未提供直接导航能力');
    const requestId='navigation-'+mapGeneration+'-'+(++sequence),controller=createCancellationController(),deadline=Date.now()+options.timeout;
    return new Promise<MapNavigationResult>((resolve,reject)=>{
      let settled=false;
      const cleanup=()=>{clearTimeout(timer);pending.delete(cancel);try{options.signal?.removeEventListener('abort',cancel);}catch{}};
      const fail=(error:unknown)=>{if(settled)return;settled=true;cleanup();controller.abort();reject(normalizeMizarError(error,'SYSTEM_ERROR','navigateToLocation'));};
      const cancel=()=>fail(new MizarError('CANCELLED','导航请求已取消'));
      const timer=setTimeout(()=>fail(new MizarError('TIMEOUT','导航请求超时')),options.timeout);
      pending.add(cancel);options.signal?.addEventListener('abort',cancel,{once:true});
      if(options.signal?.aborted){cancel();return;}
      Promise.resolve().then(()=>{
        if(settled)return;
        const remaining=deadline-Date.now();if(remaining<=0)throw new MizarError('TIMEOUT','导航请求超时');
        return adapter!.navigateToLocation!({requestId,latitude:options.latitude!,longitude:options.longitude!,coordinateSystem:options.coordinateSystem,name:options.name,address:options.address,title:options.title,timeout:remaining,signal:controller.signal});
      }).then(value=>{
        if(settled)return;
        try {
          if(Date.now()>=deadline){fail(new MizarError('TIMEOUT','导航请求超时'));return;}
          const result=value as MapNavigationResult;
          const opened=result?.opened,provider=result?.provider,presentation=result?.presentation;
          if(opened!==true||!['amap','baidu','apple','harmony','system'].includes(provider)||!['external','browser'].includes(presentation)){fail(new MizarError('SYSTEM_ERROR','导航后端未返回有效交接回执'));return;}
          const receipt:MapNavigationResult={opened:true,provider,presentation};
          settled=true;cleanup();resolve(receipt);
        } catch(error) { fail(error); }
      },fail);
    });
  }
  async function open(mode:'choose'|'open',input:MapLocationOptions={}) {
    active();const options=mapOptions(input,mode),method=mode==='choose'?'chooseLocation':'openLocation';
    if(typeof adapter?.[method]!=='function')throw new MizarError('UNSUPPORTED','Local map is not available');
    const backend=adapter.getMapCapabilities?.().backend;
    if(backend!=='wechat'&&backend!=='alipay'&&!config.sdkKey)throw new MizarError('NOT_INITIALIZED','Map provider is not configured; supply your own browser SDK key');
    // Native/H5 WGS84 contract is not silently fed GCJ02 initial points. Taro
    // owns the explicit WGS84 -> GCJ02 conversion of its official API input.
    if(backend!=='wechat'&&backend!=='alipay'&&options.coordinateSystem!=='wgs84')throw new MizarError('UNSUPPORTED','Local TianDiTu map accepts WGS84 input only');
    const requestId='map-'+mapGeneration+'-'+(++sequence),controller=createCancellationController();
    return new Promise<unknown>((resolve,reject)=>{
      let settled=false;const cleanup=()=>{clearTimeout(timer);pending.delete(cancel);options.signal?.removeEventListener('abort',cancel);};
      const fail=(error:unknown)=>{if(settled)return;settled=true;cleanup();controller.abort();reject(normalizeMizarError(error,'SYSTEM_ERROR',method));};
      const cancel=()=>fail(new MizarError('CANCELLED','Map operation cancelled'));
      const timer=setTimeout(()=>fail(new MizarError('TIMEOUT','Map operation timed out')),options.timeout);pending.add(cancel);options.signal?.addEventListener('abort',cancel,{once:true});if(options.signal?.aborted){cancel();return;}
      const payload:MapWire={requestId,mode,key:config.sdkKey,provider:'tianditu',coordinateSystem:'WGS84',inputCoordinateSystem:options.coordinateSystem,projection:'EPSG:4326',version:1,sdkUrl:'https://api.tianditu.gov.cn/api',vectorTileUrl:'https://t0.tianditu.gov.cn/vec_c/wmts',labelTileUrl:'https://t0.tianditu.gov.cn/cva_c/wmts',latitude:options.latitude,longitude:options.longitude,name:options.name,address:options.address,title:options.title,timeout:options.timeout,signal:controller.signal};
      Promise.resolve().then(()=>{if(!settled)return adapter[method]!(payload);}).then(value=>{if(settled)return;try{const result=mode==='choose'?validateMapSelection(value):value;if(mode==='open'&&(!(result as {opened?:boolean})||(result as {opened?:boolean}).opened!==true))throw new MizarError('SYSTEM_ERROR','Map view did not return a real opened receipt');settled=true;cleanup();resolve(result);}catch(error){fail(error);}},fail);
    });
  }
  return {
    configureMap(input:MapProviderOptions){active();const value=sandboxFields(input,['provider','sdkKey']);if(value.provider!=='tianditu'||typeof value.sdkKey!=='string'||value.sdkKey!==''&&!/^[A-Za-z0-9_-]{1,256}$/.test(value.sdkKey))throw new MizarError('INVALID_ARGUMENT','Provide your own TianDiTu browser SDK key');config={provider:'tianditu',sdkKey:value.sdkKey};},
    getMapCapabilities:capabilities,
    getConfigurationSnapshot(){active();return {...config};},
    chooseLocation:(input?:MapLocationOptions)=>open('choose',input) as Promise<MapSelection>,
    openLocation:(input:MapLocationOptions)=>open('open',input) as Promise<{opened:true}>,
    navigateToLocation:navigate,
    dispose(){if(disposed)return;disposed=true;for(const cancel of [...pending])cancel();pending.clear();config={provider:'tianditu',sdkKey:''};},
  };
}
