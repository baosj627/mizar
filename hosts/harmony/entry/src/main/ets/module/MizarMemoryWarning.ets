import { common, AbilityConstant } from '@kit.AbilityKit';
export interface MemoryWarningEvent {subscriptionId:string;source:string;level:string|null;rawLevel:number|null;sequence:number;timestamp:number}
interface MemoryCapabilities {subscribe:boolean;source:string|null}
interface MemoryArgs {subscriptionId?:string}
export class MizarMemoryWarningError extends Error {code:string;constructor(code:string){super('Memory observer did not complete.');this.code=code;}}
class MemorySource {owners:Set<MizarMemoryWarning>=new Set();active:boolean=true;sequence:number=0;}
/** Root supplies only actual Ability.onMemoryLevel. Constructor never creates a
 * guessed lifecycle source, and no JS-dispatch operation accepts a memory level. */
export class MizarMemoryWarning {
  static operations:string[]=['getMemoryWarningCapabilities','startMemoryWarningListener','stopMemoryWarningListener'];
  private static sources:Map<common.UIAbilityContext,MemorySource>=new Map();
  private context:common.UIAbilityContext;private source:MemorySource|undefined;private emit:(value:MemoryWarningEvent)=>void;
  private disposed:boolean=false;private subscriptions:Set<string>=new Set();
  constructor(context:common.UIAbilityContext,emit:(value:MemoryWarningEvent)=>void){this.context=context;this.source=MizarMemoryWarning.sources.get(context);this.emit=emit;}
  static created(context:common.UIAbilityContext):void{if(!MizarMemoryWarning.sources.has(context)&&MizarMemoryWarning.sources.size<32)MizarMemoryWarning.sources.set(context,new MemorySource());}
  static memory(context:common.UIAbilityContext,raw:AbilityConstant.MemoryLevel):void{
    const source=MizarMemoryWarning.sources.get(context);if(!source?.active)return;
    if(raw!==AbilityConstant.MemoryLevel.MEMORY_LEVEL_MODERATE&&raw!==AbilityConstant.MemoryLevel.MEMORY_LEVEL_LOW&&raw!==AbilityConstant.MemoryLevel.MEMORY_LEVEL_CRITICAL)return;
    const level=raw===AbilityConstant.MemoryLevel.MEMORY_LEVEL_CRITICAL?'critical':raw===AbilityConstant.MemoryLevel.MEMORY_LEVEL_LOW?'low':'moderate',sequence=++source.sequence,timestamp=Date.now();
    const owners:MizarMemoryWarning[]=[];source.owners.forEach((owner:MizarMemoryWarning):void=>{owners.push(owner);});for(const owner of owners)owner.warning(source,level,raw,sequence,timestamp);
  }
  static retire(context:common.UIAbilityContext):void{const source=MizarMemoryWarning.sources.get(context);if(!source)return;source.active=false;const owners:MizarMemoryWarning[]=[];source.owners.forEach((owner:MizarMemoryWarning):void=>{owners.push(owner);});for(const owner of owners)owner.dispose();MizarMemoryWarning.sources.delete(context);}
  private available():boolean{return !this.disposed&&this.source!==undefined&&this.source.active&&MizarMemoryWarning.sources.get(this.context)===this.source&&typeof this.emit==='function';}
  private warning(source:MemorySource,level:string,raw:number,sequence:number,timestamp:number):void{
    if(!this.available()||source!==this.source)return;const ids:string[]=[];this.subscriptions.forEach((id:string):void=>{ids.push(id);});for(const id of ids){if(!this.available()||!this.subscriptions.has(id))continue;const event:MemoryWarningEvent={subscriptionId:id,source:'harmony-ability',level:level,rawLevel:raw,sequence:sequence,timestamp:timestamp};try{this.emit(event);}catch(_){}}
  }
  invoke(action:string,json:string):Object|null{
    let args:MemoryArgs;try{if(typeof json!=='string'||json.length>512)throw new Error();args=JSON.parse(json) as MemoryArgs;}catch(_){throw new MizarMemoryWarningError('INVALID_ARGUMENT');}
    if(!args||typeof args!=='object'||Array.isArray(args))throw new MizarMemoryWarningError('INVALID_ARGUMENT');const keys=Object.keys(args);
    if(action==='getMemoryWarningCapabilities'){if(keys.length)throw new MizarMemoryWarningError('INVALID_ARGUMENT');const can=this.available(),result:MemoryCapabilities={subscribe:can,source:can?'harmony-ability':null};return result;}
    if(keys.length!==1||keys[0]!=='subscriptionId'||typeof args.subscriptionId!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(args.subscriptionId))throw new MizarMemoryWarningError('INVALID_ARGUMENT');
    if(action==='stopMemoryWarningListener'){this.subscriptions.delete(args.subscriptionId);if(!this.subscriptions.size)this.source?.owners.delete(this);return null;}
    if(action!=='startMemoryWarningListener')throw new MizarMemoryWarningError('INVALID_ARGUMENT');if(!this.available())throw new MizarMemoryWarningError(this.disposed?'CANCELLED':'UNSUPPORTED');
    if(!this.subscriptions.has(args.subscriptionId)&&this.subscriptions.size>=32||this.source!.owners.size>=32&&!this.source!.owners.has(this))throw new MizarMemoryWarningError('RESOURCE_EXHAUSTED');
    this.subscriptions.add(args.subscriptionId);this.source!.owners.add(this);return null;
  }
  dispose():void{this.disposed=true;this.subscriptions.clear();this.source?.owners.delete(this);}
}
