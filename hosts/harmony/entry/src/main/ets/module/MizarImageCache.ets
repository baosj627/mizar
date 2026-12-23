interface ImageCacheCapabilities { version:number;source:string;scope:string;shared:boolean;memoryInfo:boolean;memoryClear:boolean;diskInfo:boolean;diskClear:boolean;reason:string }
interface ImageCacheArgs { target?:string;acceptSharedEffect?:boolean }
export class MizarImageCacheError extends Error { code:string;constructor(code:string){super('Lynx ImageKnifePro does not expose a public renderer cache port.');this.code=code;} }
/** Lynx image service 4.2 caches in native ImageKnifePro. Its exported ETS/NAPI
 * only initializes that service. ArkUI.Image's unrelated cache is not used.
 * Do not scan cacheDir, clear media recovery, or fabricate byte counts.
 */
export class MizarImageCache {
  static operations:string[]=['getImageCacheCapabilities','getImageCacheInfo','clearImageCache'];
  private disposed:boolean=false;private active:()=>boolean;
  constructor(active:()=>boolean){this.active=active;}
  static handles(action:string):boolean{return MizarImageCache.operations.includes(action);}
  async invoke(action:string,json:string):Promise<Object>{
    if(this.disposed||!this.active())throw new MizarImageCacheError('CANCELLED');
    if(!MizarImageCache.handles(action))throw new MizarImageCacheError('UNSUPPORTED');
    if(typeof json!=='string'||json.length>4096)throw new MizarImageCacheError('INVALID_ARGUMENT');
    let args:ImageCacheArgs;try{args=JSON.parse(json) as ImageCacheArgs;}catch(_){throw new MizarImageCacheError('INVALID_ARGUMENT');}
    const clearing:boolean=action==='clearImageCache',allowed:string[]=clearing?['target','acceptSharedEffect']:[];
    if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==allowed.length||Object.keys(args).some((key:string):boolean=>!allowed.includes(key)))throw new MizarImageCacheError('INVALID_ARGUMENT');
    if(clearing&&(!['memory','disk','all'].includes(args.target as string)||args.acceptSharedEffect!==true))throw new MizarImageCacheError('INVALID_ARGUMENT');
    if(action!=='getImageCacheCapabilities')throw new MizarImageCacheError('UNSUPPORTED');
    const value:ImageCacheCapabilities={version:1,source:'harmony-imageknife',scope:'renderer-process',shared:true,memoryInfo:false,memoryClear:false,diskInfo:false,diskClear:false,reason:'no-public-renderer-cache-port'};return value;
  }
  dispose():void{this.disposed=true;}
}
