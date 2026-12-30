import {common} from '@kit.AbilityKit';
import {util} from '@kit.ArkTS';
import {webview} from '@kit.ArkWeb';
import {ComponentContent, window} from '@kit.ArkUI';
import {PermissionInfo} from './MizarPermissions';
import {LOCAL_MAP_ENTRY,localMapResource,localMapBrowserResource,localMapCoordinate,LocalMapMessage} from './MizarMapPolicy';
import {MizarMapContextChannel,MizarMapContextChannelError,MapContextNativeCommand,MapContextNativeClose,MapContextNativeEvent} from './MizarMapContextChannel';
export {MapContextNativeEvent};
interface MapInput {requestId:string;mode:string;key:string;provider:string;coordinateSystem:string;inputCoordinateSystem:string;projection:string;version:number;sdkUrl:string;vectorTileUrl:string;labelTileUrl:string;latitude?:number;longitude?:number;zoom?:number;name:string;address:string;title:string;timeout:number;navigationSupported?:boolean;locateOnOpen?:boolean}
interface LocationArguments {requestId:string;accuracy?:string;timeout?:number}
interface LocationPermissionArguments {name:string}
type LocationPort=(action:string,args:LocationArguments|LocationPermissionArguments)=>Promise<Object|null>;
interface MapOpened {opened:boolean}
interface MapContextClosed {closed:boolean}
interface MapSelection {latitude:number;longitude:number;name:string;address:string;coordinateSystem:string;provider:string}
interface LocationReply {documentId:string;requestId:string;queryId:string;ok:boolean;data?:Object}
export class MizarMapError extends Error {code:string;constructor(code:string){super('Sealed map operation could not complete.');this.code=code;}}
// 业务未传名称、地址或标题时，公共地图协议会下发空串。部分鸿蒙运行时
// encodeInto('') 不返回 Uint8Array；入口校验与 Web 回执都不能直接读 byteLength。
function validMapText(value: string, maximum: number): boolean {
  if (typeof value !== 'string') return false;
  if (value.length === 0) return true;
  try {
    const bytes = new util.TextEncoder().encodeInto(value);
    return !!bytes && bytes.byteLength <= maximum;
  } catch (_) { return false; }
}
function valid(args:MapInput,mode:string):boolean{
  const allowed=['requestId','mode','key','provider','coordinateSystem','inputCoordinateSystem','projection','version','sdkUrl','vectorTileUrl','labelTileUrl','latitude','longitude','name','address','title','timeout'];
  if(mode==='context')allowed.push('zoom');
  if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some((key:string):boolean=>!allowed.includes(key))||typeof args.requestId!=='string'||!/^[A-Za-z0-9_.:-]{1,160}$/.test(args.requestId)||args.mode!==mode||args.provider!=='tianditu'||args.coordinateSystem!=='WGS84'||args.inputCoordinateSystem!=='wgs84'||args.projection!=='EPSG:4326'||args.version!==1||typeof args.key!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(args.key)||args.sdkUrl!=='https://api.tianditu.gov.cn/api'||args.vectorTileUrl!=='https://t0.tianditu.gov.cn/vec_c/wmts'||args.labelTileUrl!=='https://t0.tianditu.gov.cn/cva_c/wmts'||!Number.isInteger(args.timeout)||args.timeout<1||args.timeout>600000)return false;
  if((mode!=='choose'||args.latitude!==undefined||args.longitude!==undefined)&&!localMapCoordinate(args.latitude,args.longitude))return false;
  if(mode==='context'&&(typeof args.zoom!=='number'||!Number.isFinite(args.zoom)||args.zoom<0||args.zoom>17))return false;
  return validMapText(args.name, 1000) && validMapText(args.address, 1000) && validMapText(args.title, 80);
}
/** Adapted sealed ArkWeb strategy; native custom dialog keeps shared Lynx/GPS
 * foreground. Original provider.json/Key, arbitrary HTTP proxy and accounts omitted. */
class MizarMapSession {
  input:MapInput;context:common.UIAbilityContext;controller:webview.WebviewController|undefined=undefined;
  document:string='';started:boolean=false;closing:boolean=false;retired:boolean=false;locationID:string='';locationQuery:string='';
  ownedContext:MizarMapContextChannel|undefined=undefined;
  private location:LocationPort;private resolve:(result:Object|null)=>void;private reject:(error:Error)=>void;private closeDialog:(() => void) | undefined = undefined;private dismissing:boolean=false;private result:Object|null|undefined=undefined;private error:Error|undefined=undefined;private timer:number;
  constructor(context:common.UIAbilityContext,input:MapInput,location:LocationPort,resolve:(result:Object|null)=>void,reject:(error:Error)=>void,emit?:((value:MapContextNativeEvent)=>void)){this.context=context;this.input=input;this.location=location;this.resolve=resolve;this.reject=reject;this.timer=setTimeout(()=>this.finish(undefined,new MizarMapError('TIMEOUT') as Error),input.timeout);if(input.mode==='context'&&emit)this.ownedContext=new MizarMapContextChannel(input.requestId,emit,(value:MapContextNativeCommand):void=>this.send('__mizarMapContextCommand',value),(code:string):void=>this.finish(undefined,new MizarMapError(code) as Error),(value:Object|null):void=>{if(!this.trusted())return;clearTimeout(this.timer);this.resolve(value);});}
  trusted():boolean{if(this.closing||this.retired||MizarMapOwner.physical!==this)return false;try{return this.controller?.getUrl()===LOCAL_MAP_ENTRY;}catch(_){return false;}}
  opened(close: () => void): void {
    if (this.retired || this.dismissing) return;
    this.closeDialog = close;
    if (this.closing) close();
    else this.ownedContext?.opened();
  }
  willDismiss(action: DismissDialogAction): void {
    // 系统返回已进入关闭流程，不能再同时调用 closeCustomDialog。
    this.dismissing = true;
    this.closeDialog = undefined;
    this.closeNormally();
    action.dismiss();
  }
  closeNormally():void{if(this.input.mode==='open'){const result:MapOpened={opened:true};this.finish(result);}else this.finish(undefined,new MizarMapError('CANCELLED') as Error);}
  bind(controller:webview.WebviewController):void{this.controller=controller;const permission='{"javascriptProxyPermission":{"urlPermissionList":[{"scheme":"https","host":"mizar-local.invalid","path":"/local-map/index.html"}],"methodList":[{"methodName":"postMessage","urlPermissionList":[{"scheme":"https","host":"mizar-local.invalid","path":"/local-map/index.html"}]}]}}';controller.registerJavaScriptProxy(this,'MizarLocationPicker',['postMessage'],[],permission);controller.loadUrl(LOCAL_MAP_ENTRY);}
  postMessage(raw:string):void{if(typeof raw!=='string'||raw.length>(this.ownedContext?65536:16384)||!this.trusted())return;setTimeout(()=>{if(this.trusted())this.receive(raw);},0);}
  private send(name:string,value:Object):void{if(this.trusted())this.controller?.runJavaScript('window.'+name+'&&window.'+name+'('+JSON.stringify(value)+')').catch(()=>{});}
  private async initialize(doc: string): Promise<void> {
    this.input.navigationSupported = false;
    if (this.input.mode === 'choose') {
      // 只从系统当前授权状态派生，不能让外部参数要求打开地图时申请定位。
      let allowed = false;
      try {
        const args: LocationPermissionArguments = { name: 'location' };
        const info = await this.location('checkPermission', args) as PermissionInfo | null;
        allowed = info?.name === 'location' && (info.status === 'granted' || info.status === 'limited');
      } catch (_) { /* 授权状态不可读时仍允许手动选点。 */ }
      if (!this.trusted() || this.document !== doc) return;
      this.input.locateOnOpen = allowed;
    }
    this.send('__mizarLocalMapInit', this.input);
  }
  private receive(raw:string):void{let message:LocalMapMessage;try{message=JSON.parse(raw) as LocalMapMessage;}catch(_){return;}if(!message||typeof message!=='object'||typeof message.documentId!=='string'||!/^[A-Za-z0-9_.:-]{1,160}$/.test(message.documentId))return;
    const doc = message.documentId;
    if (message.type === 'map-ready') {
      if (this.document.length) return;
      this.document = doc;
      this.initialize(doc).catch((): void => this.finish(undefined, new MizarMapError('SYSTEM_ERROR') as Error));
      return;
    }
    if(doc!==this.document||message.requestId!==this.input.requestId)return;
    if(this.ownedContext?.receive(raw,doc))return;
    if(message.type==='cancel'){this.closeNormally();return;}
    if(message.type==='location-cancel'){if(message.queryId===this.locationQuery)this.cancelLocation();return;}
    if(message.type==='locate'&&typeof message.queryId==='string'&&/^[A-Za-z0-9_.:-]{1,80}$/.test(message.queryId)&&!this.locationID){const query=message.queryId,id='map-gps-'+util.generateRandomUUID(false);this.locationID=id;this.locationQuery=query;this.location('getLocation',{requestId:id,accuracy:'high',timeout:12000}).then((data:Object|null):void=>{if(!this.trusted()||this.locationID!==id||this.document!==doc)return;this.locationID='';this.locationQuery='';const reply:LocationReply={documentId:doc,requestId:this.input.requestId,queryId:query,ok:true,data:data??undefined};this.send('__mizarMapLocationReply',reply);},():void=>{if(!this.trusted()||this.locationID!==id)return;this.locationID='';this.locationQuery='';const reply:LocationReply={documentId:doc,requestId:this.input.requestId,queryId:query,ok:false};this.send('__mizarMapLocationReply',reply);});return;}
    const payload=message.payload;if(message.type==='success'&&this.input.mode==='choose'&&payload&&localMapCoordinate(payload.latitude,payload.longitude)&&payload.coordinateSystem==='WGS84'&&payload.projection==='EPSG:4326'&&payload.provider==='tianditu'&&typeof payload.name==='string'&&typeof payload.address==='string'){if(!validMapText(payload.name as string,1000)||!validMapText(payload.address as string,1000))return;const result:MapSelection={latitude:payload.latitude as number,longitude:payload.longitude as number,name:payload.name as string,address:payload.address as string,coordinateSystem:'wgs84',provider:'tianditu'};this.finish(result);}
  }
  resource(target:string,mainFrame:boolean):WebResourceResponse|null{const relative=localMapResource(target);if(relative!==undefined&&(!mainFrame||target===LOCAL_MAP_ENTRY)){try{const bytes=this.context.resourceManager.getRawFileContentSync('local-map/'+relative);if(bytes.byteLength>2097152)throw new Error('Bounded asset required');const response=new WebResourceResponse();response.setResponseData(bytes.buffer as ArrayBuffer);response.setResponseEncoding('utf-8');response.setResponseMimeType(relative.endsWith('.js')?'application/javascript':relative.endsWith('.css')?'text/css':relative.endsWith('.html')?'text/html':'text/plain');response.setResponseCode(200);response.setReasonMessage('OK');response.setResponseHeader([{headerKey:'Cache-Control',headerValue:'no-store'},{headerKey:'X-Content-Type-Options',headerValue:'nosniff'}]);return response;}catch(_){return this.denied();}}if(!mainFrame&&localMapBrowserResource(target,this.input.sdkUrl))return null;return this.denied();}
  private denied():WebResourceResponse{const response=new WebResourceResponse();response.setResponseData('Blocked');response.setResponseEncoding('utf-8');response.setResponseMimeType('text/plain');response.setResponseCode(403);response.setReasonMessage('Forbidden');return response;}
  private cancelLocation():void{const id=this.locationID;this.locationID='';this.locationQuery='';if(id)this.location('cancelLocationRequest',{requestId:id}).catch(()=>{});}
  finish(result?:Object,error?:Error):void{if(this.closing||this.retired)return;this.closing=true;this.result=result;this.error=error;clearTimeout(this.timer);this.cancelLocation();this.closeDialog?.();}
  retire(error?:Error):void{if(this.retired)return;if(!this.closing){this.closing=true;this.error=error??new MizarMapError('CANCELLED');}this.retired=true;this.closeDialog=undefined;clearTimeout(this.timer);this.cancelLocation();try{this.controller?.deleteJavaScriptRegister('MizarLocationPicker');this.controller?.stop();}catch(_){}this.controller=undefined;if(MizarMapOwner.physical===this)MizarMapOwner.physical=undefined;this.ownedContext?.retire(this.error instanceof MizarMapError?this.error.code:'CANCELLED');this.input.key='';this.error?this.reject(this.error):this.resolve(this.result??null);}
}
export class MizarMapOwner {
  static operations:string[]=['chooseLocation','openLocation','cancelMap','createMapContext','mapContextCommand','closeMapContext'];static physical:MizarMapSession|undefined=undefined;
  private context:common.UIAbilityContext;private location:LocationPort;private current:MizarMapSession|undefined=undefined;private disposed:boolean=false;
  private mapEmit:((value:MapContextNativeEvent)=>void)|undefined=undefined;
  constructor(context:common.UIAbilityContext,location:LocationPort,emit?:((value:MapContextNativeEvent)=>void)){this.context=context;this.location=location;this.mapEmit=emit;}
  async invoke(action:string,json:string):Promise<Object|null>{if(this.disposed&&action!=='closeMapContext')return Promise.reject(new MizarMapError('CANCELLED') as Error);if(action==='mapContextCommand'){let command:MapContextNativeCommand;try{if(json.length>65536)throw new Error('Bounded command required');command=JSON.parse(json) as MapContextNativeCommand;}catch(_){return Promise.reject(new MizarMapError('INVALID_ARGUMENT'));}if(!this.current?.trusted()||!this.current.ownedContext)return Promise.reject(new MizarMapError('CANCELLED'));return this.current.ownedContext.command(command).catch((error:Error):Object|null=>{throw new MizarMapError(error instanceof MizarMapContextChannelError?error.code:'SYSTEM_ERROR');});}
    if(action==='closeMapContext'){let closing:MapContextNativeClose;try{if(json.length>512)throw new Error('Bounded owner required');closing=JSON.parse(json) as MapContextNativeClose;}catch(_){return Promise.reject(new MizarMapError('INVALID_ARGUMENT'));}if(!MizarMapContextChannel.validClose(closing))return Promise.reject(new MizarMapError('INVALID_ARGUMENT'));if(this.current?.input.requestId===closing.requestId){if(!this.current.ownedContext||!this.current.ownedContext.matches(closing))return Promise.reject(new MizarMapError('CANCELLED'));return this.current.ownedContext.close().catch((error:Error):Object|null=>{throw new MizarMapError(error instanceof MizarMapContextChannelError?error.code:'SYSTEM_ERROR');});}const closed:MapContextClosed={closed:true};return Promise.resolve(closed);}
    let input:MapInput;try{if(json.length>8192)throw Error('Bounded payload required');input=JSON.parse(json) as MapInput;}catch(_){return Promise.reject(new MizarMapError('INVALID_ARGUMENT'));}
    if(action==='cancelMap'){if(!input||Object.keys(input).length!==1||typeof input.requestId!=='string'||!/^[A-Za-z0-9_.:-]{1,160}$/.test(input.requestId))return Promise.reject(new MizarMapError('INVALID_ARGUMENT'));if(this.current?.input.requestId===input.requestId)this.current.finish(undefined,new MizarMapError('CANCELLED') as Error);return Promise.resolve(null);}
    const mode=action==='chooseLocation'?'choose':action==='openLocation'?'open':action==='createMapContext'?'context':'';if(!mode||!valid(input,mode))return Promise.reject(new MizarMapError('INVALID_ARGUMENT'));if(mode==='context'&&!this.mapEmit)return Promise.reject(new MizarMapError('UNSUPPORTED'));if(MizarMapOwner.physical)return Promise.reject(new MizarMapError('RESOURCE_EXHAUSTED'));const host=AppStorage.get<window.Window>('mizarMainWindow');if(!host)return Promise.reject(new MizarMapError('UNSUPPORTED'));
    return new Promise<Object|null>((resolve:(result:Object|null)=>void,reject:(error:Error)=>void):void=>{
      const session = new MizarMapSession(this.context, input, this.location, resolve, reject, this.mapEmit);
      this.current = session;
      MizarMapOwner.physical = session;
      this.present(host, session);
    });
  }
  private present(host: window.Window, session: MizarMapSession): void {
    let disposeContent: () => void = (): void => {};
    const retire = (error?: Error): void => {
      if (session.retired) return;
      session.retire(error);
      if (this.current === session) this.current = undefined;
      disposeContent();
    };
    try {
      // 原生服务没有 ArkUI 组件宿主，不能在 dialog.builder 里直接调用全局 @Builder。
      const uiContext = host.getUIContext();
      const prompt = uiContext.getPromptAction();
      const content = new ComponentContent(uiContext, wrapBuilder(MizarMapBuilder), session);
      disposeContent = (): void => {
        try { content.dispose(); } catch (_) { /* 已关闭或创建失败。 */ }
      };
      prompt.openCustomDialog(content, {
        autoCancel: false, alignment: DialogAlignment.Center,
        onWillDismiss: (action: DismissDialogAction): void => session.willDismiss(action),
        onDidDisappear: (): void => retire()
      }).then((): void => {
        session.opened((): void => {
          // 真实窗口消失前不能释放地图占用，即使关闭请求被拒绝。
          try { prompt.closeCustomDialog(content).catch((): void => {}); } catch (_) {}
        });
      }, (): void => retire(new MizarMapError('SYSTEM_ERROR') as Error));
    } catch (_) { retire(new MizarMapError('SYSTEM_ERROR') as Error); }
  }
  background():void{this.current?.finish(undefined,new MizarMapError('CANCELLED') as Error);}
  dispose():void{if(this.disposed)return;this.disposed=true;this.background();}
}
@Component
struct MizarMapView {
  session:MizarMapSession|undefined=undefined;private controller:webview.WebviewController=new webview.WebviewController();
  aboutToDisappear():void{try{this.controller.deleteJavaScriptRegister('MizarLocationPicker');this.controller.stop();}catch(_){}}
  build(){Column(){Web({src:'',controller:this.controller}).width('100%').height('100%').javaScriptAccess(true).domStorageAccess(true).fileAccess(false).mixedMode(MixedMode.None).geolocationAccess(false).zoomAccess(false)
    .onControllerAttached(()=>{try{this.session?.bind(this.controller);}catch(_){this.session?.finish(undefined,new MizarMapError('SYSTEM_ERROR') as Error);}})
    .onInterceptRequest((event)=>this.session?.resource(event.request.getRequestUrl(),event.request.isMainFrame())!)
    .onOverrideUrlLoading((request)=>!request.isMainFrame()||request.getRequestUrl()!==LOCAL_MAP_ENTRY)
    .onPageBegin((event)=>{if(!this.session)return;if(event.url!==LOCAL_MAP_ENTRY||this.session.started){this.session.finish(undefined,new MizarMapError('CANCELLED') as Error);return;}this.session.started=true;})
  }.width('100%').height('100%').backgroundColor('#FFFFFF');}
}
@Builder
function MizarMapBuilder(session:MizarMapSession){MizarMapView({session:session});}
