import {sandboxFields,sandboxFailure} from './sandbox-files.mjs';
import {mapId,mapWire,mapSelection,mapContextWire} from './map-validation.mjs';
import {mapNavigationURL,snapshotMapNavigationWire} from './map-navigation-url.mjs';
const windows=new WeakMap();
/** Package-owned iframe + exact parent source/origin/nonce. No URL/native proxy. */
export function createWebMapRuntime(browser,getLocation,publish) {
  const doc=browser?.document,supported=!!doc&&typeof doc.createElement==='function'&&typeof browser.addEventListener==='function'&&typeof browser.crypto?.getRandomValues==='function'&&typeof browser.AbortController==='function';
  const navigationSupported=!!doc&&typeof browser?.location?.assign==='function';
  let disposed=false,current;const observers=new Set();
  const emit=value=>{for(const listener of [...observers]){try{listener(JSON.parse(JSON.stringify(value)));}catch{}}try{publish?.(JSON.parse(JSON.stringify(value)));}catch{}};
  const active=()=>{if(disposed)throw sandboxFailure('CANCELLED','Map owner disposed');};
  async function navigateToLocation(input){
    active();const {signal,...wire}=snapshotMapNavigationWire(input),url=mapNavigationURL(wire);
    if(!navigationSupported)throw sandboxFailure('UNSUPPORTED','当前浏览器不能打开导航入口');
    if(signal?.aborted||doc.visibilityState==='hidden')throw sandboxFailure('CANCELLED','导航页面已离开前台');
    // 同页 HTTPS 路线跳转不需要弹窗权限；只确认浏览器接管，不伪造客户端或导航启动回执。
    browser.location.assign(url);return {opened:true,provider:'amap',presentation:'browser'};
  }
  function cancelMapNavigation(input){
    const value=sandboxFields(input,['requestId']);
    if(typeof value.requestId!=='string'||!/^[A-Za-z0-9_.:-]{1,160}$/.test(value.requestId))throw sandboxFailure('INVALID_ARGUMENT','导航请求标识无效');
    // location.assign 已交给浏览器后不能撤回；这里没有待决原生选择器，不伪造关闭结果。
    return null;
  }
  const finish=(owner,error,result)=>{if(owner.closed)return;owner.closed=true;clearTimeout(owner.timer);owner.input.signal?.removeEventListener('abort',owner.cancel);browser.removeEventListener('message',owner.receive);browser.removeEventListener('keydown',owner.key);doc.removeEventListener('visibilitychange',owner.hidden);owner.location?.abort();owner.frame.remove();if(owner.frame.isConnected===true)throw sandboxFailure('SYSTEM_ERROR','Actual map frame could not be removed');if(current===owner)current=undefined;if(windows.get(browser)===owner)windows.delete(browser);if(owner.command){owner.command.reject(sandboxFailure('CANCELLED','Actual map document closed'));owner.command=undefined;}if(owner.mode==='context'&&owner.document){emit({requestId:owner.input.requestId,documentId:owner.document,sequence:++owner.eventSequence,type:'closed',view:null,point:null,overlayId:null,revision:owner.revision,timestamp:Date.now(),errorCode:null});}if(!owner.created)error?owner.reject(error):owner.resolve(result);};
  async function open(input,mode){active();if(!supported)throw sandboxFailure('UNSUPPORTED','Sealed browser map requires DOM, safe nonce and packaged resources');const {signal,...raw}=input,value=mode==='context'?mapContextWire(raw):mapWire(raw,mode);if(signal?.aborted)throw sandboxFailure('CANCELLED','Map cancelled');if(windows.has(browser))throw sandboxFailure('RESOURCE_EXHAUSTED','A map window is already active');
    return new Promise((resolve,reject)=>{
      const bytes=browser.crypto.getRandomValues(new Uint8Array(16)),nonce=Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join(''),origin=browser.location.origin;
      const entry=new URL('./plugins/local-map/index.html',doc.baseURI||browser.location.href);
      if(entry.origin!==origin)throw sandboxFailure('INVALID_ARGUMENT','Map assets must use the same origin');
      entry.hash='nonce='+nonce+'&origin='+encodeURIComponent(origin);
      const frame=doc.createElement('iframe');frame.setAttribute('title',mode==='open'?'位置信息':'选择位置');frame.setAttribute('sandbox','allow-scripts');frame.src=entry.href;frame.style.cssText='position:fixed;inset:0;width:100%;height:100%;border:0;background:#fff;z-index:2147483000';
      const owner={frame,input,nonce,document:'',location:undefined,closed:false,resolve,reject,mode,created:false,command:undefined,eventSequence:0,revision:0};current=owner;windows.set(browser,owner);
      // Opaque sandbox recipients require '*'; the exact owned WindowProxy and
      // CSPRNG nonce bind this unicast, while the child verifies our fixed origin.
      const send=message=>{if(!owner.closed)frame.contentWindow?.postMessage({...message,nonce},'*');};
      owner.send=send;
      owner.receive=event=>{if(owner.closed||event.source!==frame.contentWindow||event.origin!=='null'||event.data?.mizarLocalMap!==true||event.data.nonce!==nonce)return;const message=event.data.message;let size;try{size=JSON.stringify(message)?.length;}catch{return;}if(!message||typeof message!=='object'||size===undefined||size>(mode==='context'?65536:16384)||!mapId(message.documentId))return;
        if(message.type==='map-ready'){if(owner.document)return;owner.document=message.documentId;send({type:'init',config:{...value,navigationSupported:false}});return;}
        if(message.documentId!==owner.document||message.requestId!==value.requestId)return;
        if(mode==='context'){
          if(message.type==='map-context-ready'&&!owner.created&&message.payload){owner.created=true;clearTimeout(owner.timer);owner.resolve({requestId:value.requestId,documentId:owner.document,capabilities:message.payload.capabilities,view:message.payload.view});return;}
          if(message.type==='map-context-reply'&&owner.created&&owner.command&&message.commandId===owner.command.commandId&&message.operation===owner.command.operation){const command=owner.command;owner.command=undefined;if(message.ok===true)command.resolve({requestId:value.requestId,documentId:owner.document,commandId:message.commandId,operation:message.operation,result:message.result});else command.reject(sandboxFailure(['INVALID_ARGUMENT','UNSUPPORTED','RESOURCE_EXHAUSTED','TIMEOUT','CANCELLED'].includes(message.errorCode)?message.errorCode:'SYSTEM_ERROR','Actual map command failed'));return;}
          if(message.type==='map-context-event'&&owner.created&&Number.isSafeInteger(message.sequence)&&message.sequence>owner.eventSequence&&message.payload){owner.eventSequence=message.sequence;if(Number.isSafeInteger(message.payload.revision))owner.revision=message.payload.revision;emit({...message.payload,requestId:value.requestId,documentId:owner.document,sequence:message.sequence});return;}
        }
        if(message.type==='cancel'){finish(owner,mode==='open'?undefined:sandboxFailure('CANCELLED','Map selection cancelled'),mode==='open'?{opened:true}:undefined);return;}
        if(message.type==='success'&&mode==='choose'){try{finish(owner,undefined,mapSelection(message.payload));}catch(error){finish(owner,error);}return;}
        if(message.type==='location-cancel'){if(message.queryId===owner.locationQuery){owner.location?.abort();owner.location=undefined;owner.locationQuery='';}return;}
        if(message.type==='locate'&&mapId(message.queryId,80)&&!owner.location){const controller=new browser.AbortController();owner.location=controller;owner.locationQuery=message.queryId;Promise.resolve().then(()=>getLocation({accuracy:'high',timeout:12000,signal:controller.signal})).then(data=>{if(owner.closed||owner.location!==controller)return;owner.location=undefined;owner.locationQuery='';send({type:'location',documentId:owner.document,requestId:value.requestId,queryId:message.queryId,ok:true,data});},()=>{if(owner.closed||owner.location!==controller)return;owner.location=undefined;owner.locationQuery='';send({type:'location',documentId:owner.document,requestId:value.requestId,queryId:message.queryId,ok:false});});}
      };
      owner.cancel=()=>finish(owner,sandboxFailure('CANCELLED','Map operation cancelled'));owner.key=event=>{if(event.key==='Escape')owner.cancel();};owner.hidden=()=>{if(doc.hidden)owner.cancel();};owner.timer=setTimeout(()=>finish(owner,sandboxFailure('TIMEOUT','Map operation timed out')),value.timeout);
      browser.addEventListener('message',owner.receive);browser.addEventListener('keydown',owner.key);doc.addEventListener('visibilitychange',owner.hidden);signal?.addEventListener('abort',owner.cancel,{once:true});doc.body.appendChild(frame);
    });
  }
  return {supported,navigationSupported,subscribe(listener){active();if(!supported)throw sandboxFailure('UNSUPPORTED','Real map frame events are unavailable');if(typeof listener!=='function')throw sandboxFailure('INVALID_ARGUMENT','Map listener required');if(observers.size>=32)throw sandboxFailure('RESOURCE_EXHAUSTED','Map event quota exhausted');const entry=value=>listener(value);observers.add(entry);return()=>observers.delete(entry);},methods:{navigateToLocation,cancelMapNavigation,chooseLocation:input=>open(input,'choose'),openLocation:input=>open(input,'open'),createMapContext:input=>open(input,'context'),mapContextCommand(input){active();const value=sandboxFields(input,['requestId','documentId','commandId','operation','payload']);if(!mapId(value.requestId)||!mapId(value.documentId)||!mapId(value.commandId)||!['getCenter','getRegion','getScale','getView','setView','fitBounds','getOverlays','setMarkers','setPolylines','setPolygons'].includes(value.operation)||JSON.stringify(value).length>65536)throw sandboxFailure('INVALID_ARGUMENT','Invalid map context command');const owner=current;if(!owner||owner.mode!=='context'||owner.closed||!owner.created||owner.input.requestId!==value.requestId||owner.document!==value.documentId)throw sandboxFailure('CANCELLED','Exact map context is unavailable');if(owner.command)throw sandboxFailure('RESOURCE_EXHAUSTED','Actual map command still pending');return new Promise((resolve,reject)=>{owner.command={...value,resolve,reject};owner.send({type:'map-context-command',command:value});});},closeMapContext(input){const value=sandboxFields(input,['requestId','documentId']);if(!mapId(value.requestId)||value.documentId!==undefined&&!mapId(value.documentId))throw sandboxFailure('INVALID_ARGUMENT','Invalid map context owner');const owner=current;if(owner?.input.requestId===value.requestId){if(owner.mode!=='context'||value.documentId!==undefined&&value.documentId!==owner.document)throw sandboxFailure('CANCELLED','Map context document mismatch');finish(owner,sandboxFailure('CANCELLED','Map context closed'));}return {closed:true};},cancelMap(input){const value=sandboxFields(input,['requestId']);if(!mapId(value.requestId))throw sandboxFailure('INVALID_ARGUMENT','Invalid map owner ID');if(current?.input.requestId===value.requestId)finish(current,sandboxFailure('CANCELLED','Map operation cancelled'));return null;}},dispose(){if(disposed)return;disposed=true;if(current)finish(current,sandboxFailure('CANCELLED','Map owner disposed'));observers.clear();}};
}
