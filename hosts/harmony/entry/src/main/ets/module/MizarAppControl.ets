import { common } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
export class MizarAppControlError extends Error {code:string;constructor(code:string){super('Owned application lifecycle request did not complete.');this.code=code;}}
interface AppControlReceipt {requested:boolean;operation:string;source:string}
class LifecycleSource {
  foreground:boolean=false;retired:boolean=false;busy:boolean=false;
  owners:Set<MizarAppControl>=new Set();
}
/** Source state belongs to an actual Ability, not global page/AppStorage state. */
export class MizarAppControl {
  static operations:string[]=['exitApp','minimizeApp'];
  private static sources:Map<common.UIAbilityContext,LifecycleSource>=new Map();
  private context:common.UIAbilityContext;private disposed:boolean=false;private generation:number=0;private bound:LifecycleSource|undefined=undefined;
  constructor(context:common.UIAbilityContext){this.context=context;}
  static created(context:common.UIAbilityContext):void{if(context&&!MizarAppControl.sources.has(context))MizarAppControl.sources.set(context,new LifecycleSource());}
  static foreground(context:common.UIAbilityContext):void{const source=MizarAppControl.sources.get(context);if(source&&!source.retired)source.foreground=true;}
  static background(context:common.UIAbilityContext):void{const source=MizarAppControl.sources.get(context);if(source)source.foreground=false;}
  static retire(context:common.UIAbilityContext):void{const source=MizarAppControl.sources.get(context);if(source){source.retired=true;source.foreground=false;for(const owner of source.owners)owner.dispose();source.owners.clear();}MizarAppControl.sources.delete(context);}
  availableOperations():string[]{const source=MizarAppControl.sources.get(this.context);if(this.disposed||!source||source.retired||typeof this.context?.isTerminating!=='function')return [];const operations:string[]=[];if(typeof this.context.terminateSelf==='function')operations.push('exitApp');if(typeof this.context.moveAbilityToBackground==='function')operations.push('minimizeApp');return operations;}
  dispose():void{if(this.disposed)return;this.disposed=true;this.generation++;this.bound?.owners.delete(this);this.bound=undefined;}
  async invoke(action:string,json:string):Promise<Object>{
    let args:Object;try{if(!MizarAppControl.operations.includes(action)||typeof json!=='string'||json.length>256)throw new Error();args=JSON.parse(json) as Object;if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length)throw new Error();}catch(_){throw new MizarAppControlError('INVALID_ARGUMENT');}
    if(this.disposed)throw new MizarAppControlError('CANCELLED');const source=MizarAppControl.sources.get(this.context);
    if(!source||source.retired||!this.availableOperations().includes(action))throw new MizarAppControlError('UNSUPPORTED');
    if(!source.foreground)throw new MizarAppControlError('CANCELLED');try{const terminating=this.context.isTerminating();if(typeof terminating!=='boolean')throw new MizarAppControlError('UNSUPPORTED');if(terminating)throw new MizarAppControlError('CANCELLED');}catch(error){if(error instanceof MizarAppControlError)throw error;throw new MizarAppControlError(error&&(error as BusinessError).code===16000011?'CANCELLED':'SYSTEM_ERROR');}if(source.busy)throw new MizarAppControlError('RESOURCE_EXHAUSTED');
    this.bound=source;source.owners.add(this);source.busy=true;const generation=this.generation;
    try{
      if(action==='exitApp')await this.context.terminateSelf();else await this.context.moveAbilityToBackground();
      if(this.disposed||source.retired||generation!==this.generation)throw new MizarAppControlError('CANCELLED');
      const receipt:AppControlReceipt={requested:true,operation:action==='exitApp'?'exit':'minimize',source:'harmony-ability'};return receipt;
    }catch(error){
      if(this.disposed||source.retired||generation!==this.generation)throw new MizarAppControlError('CANCELLED');
      if(error instanceof MizarAppControlError)throw error;const code=error?(error as BusinessError).code:undefined;
      throw new MizarAppControlError(code===801||code===16000061?'UNSUPPORTED':code===201||code===16000005?'PERMISSION_DENIED':code===16000011||code===16000065?'CANCELLED':'SYSTEM_ERROR');
    }finally{source.busy=false;}
  }
}
