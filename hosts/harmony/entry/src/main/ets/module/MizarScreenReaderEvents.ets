import { accessibility } from '@kit.AccessibilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
export interface ScreenReaderInvalidation { subscriptionId:string;source:string;sequence:number;timestamp:number }
interface ReaderArgs { subscriptionId:string }
export class MizarScreenReaderEventsError extends Error {code:string;constructor(code:string){super('Original reader observer did not complete.');this.code=code;}}
/** SDK18+ real screenReaderStateChange, plus actual guidance/accessibility
 * callbacks. Their boolean payloads are hints, not returned reader state. */
export class MizarScreenReaderEvents {
  static operations:string[]=['startScreenReaderListener','stopScreenReaderListener'];
  private static physical:Set<MizarScreenReaderEvents>=new Set();
  private subscriptions:Set<string>=new Set();private emit:(value:ScreenReaderInvalidation)=>void;
  private disposed:boolean=false;private unknown:boolean=false;private removalTaken:boolean=false;private sequence:number=0;private generation:number=0;
  private reader:((value:boolean)=>void)|undefined=undefined;private enabled:((value:boolean)=>void)|undefined=undefined;private touch:((value:boolean)=>void)|undefined=undefined;
  private readerTaken:boolean=false;private enabledTaken:boolean=false;private touchTaken:boolean=false;
  constructor(emit:(value:ScreenReaderInvalidation)=>void){this.emit=emit;}
  available():boolean{return !this.disposed&&!this.unknown&&typeof accessibility.on==='function'&&typeof accessibility.off==='function'&&typeof accessibility.isScreenReaderOpenSync==='function'&&typeof this.emit==='function';}
  private changed(generation:number):void{if(this.disposed||this.unknown||this.generation!==generation)return;const sequence=++this.sequence,timestamp=Date.now();for(const id of Array.from(this.subscriptions)){if(this.disposed||this.unknown||!this.subscriptions.has(id))continue;const event:ScreenReaderInvalidation={subscriptionId:id,source:'harmony-accessibility',sequence:sequence,timestamp:timestamp};try{this.emit(event);}catch(_){}}}
  private retire():boolean{
    if(!this.reader&&!this.enabled&&!this.touch)return !this.unknown;if(this.removalTaken)return !this.unknown;this.removalTaken=true;this.generation++;let settled=true;
    if(this.readerTaken)try{accessibility.off('screenReaderStateChange',this.reader!);this.readerTaken=false;this.reader=undefined;}catch(_){settled=false;}else this.reader=undefined;
    if(this.enabledTaken)try{accessibility.off('accessibilityStateChange',this.enabled!);this.enabledTaken=false;this.enabled=undefined;}catch(_){settled=false;}else this.enabled=undefined;
    if(this.touchTaken)try{accessibility.off('touchGuideStateChange',this.touch!);this.touchTaken=false;this.touch=undefined;}catch(_){settled=false;}else this.touch=undefined;
    this.unknown=!settled;if(settled)MizarScreenReaderEvents.physical.delete(this);return settled;
  }
  invoke(action:string,json:string):Object|null{
    let args:ReaderArgs;try{if(typeof json!=='string'||json.length>512)throw new Error();args=JSON.parse(json) as ReaderArgs;}catch(_){throw new MizarScreenReaderEventsError('INVALID_ARGUMENT');}
    if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==1||Object.keys(args)[0]!=='subscriptionId'||typeof args.subscriptionId!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(args.subscriptionId))throw new MizarScreenReaderEventsError('INVALID_ARGUMENT');const id=args.subscriptionId;
    if(action==='stopScreenReaderListener'){this.subscriptions.delete(id);if(!this.subscriptions.size&&!this.retire())throw new MizarScreenReaderEventsError('SYSTEM_ERROR');return null;}
    if(action!=='startScreenReaderListener')throw new MizarScreenReaderEventsError('INVALID_ARGUMENT');if(!this.available())throw new MizarScreenReaderEventsError(this.disposed?'CANCELLED':'UNSUPPORTED');
    if(!this.subscriptions.has(id)&&this.subscriptions.size>=32)throw new MizarScreenReaderEventsError('RESOURCE_EXHAUSTED');
    if(!this.reader&&!this.enabled&&!this.touch){
      if(MizarScreenReaderEvents.physical.size>=32)throw new MizarScreenReaderEventsError('RESOURCE_EXHAUSTED');MizarScreenReaderEvents.physical.add(this);this.subscriptions.add(id);this.removalTaken=false;const generation=++this.generation;
      this.reader=(_value:boolean):void=>this.changed(generation);this.enabled=(_value:boolean):void=>this.changed(generation);this.touch=(_value:boolean):void=>this.changed(generation);
      try{this.readerTaken=true;accessibility.on('screenReaderStateChange',this.reader);this.enabledTaken=true;accessibility.on('accessibilityStateChange',this.enabled);this.touchTaken=true;accessibility.on('touchGuideStateChange',this.touch);}
      catch(error){this.unknown=true;this.subscriptions.delete(id);this.retire();const code=(error as BusinessError).code;throw new MizarScreenReaderEventsError(code===801?'UNSUPPORTED':code===201?'PERMISSION_DENIED':'SYSTEM_ERROR');}
    }else this.subscriptions.add(id);return null;
  }
  dispose():void{this.disposed=true;this.subscriptions.clear();this.retire();}
}
