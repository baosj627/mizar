import { hidebug } from '@kit.PerformanceAnalysisKit';
import { displaySync } from '@kit.ArkGraphics2D';
import { window } from '@kit.ArkUI';
import { UIContext } from '@kit.ArkUI';
import { systemDateTime } from '@kit.BasicServicesKit';
interface PerformanceArgs {subscriptionId?:string;intervalMs?:number}
interface PerformanceMemory {residentBytes:number|null;pssBytes:number|null;nativeHeapBytes:number|null}
interface PerformanceSnapshot {source:string;timestamp:number;monotonicMs:number;cpuTimeMs:number|null;cpuUsageRatio:number|null;memory:PerformanceMemory}
interface PerformanceCapabilities {version:number;snapshot:boolean;frames:boolean;snapshotSource:string|null;frameSource:string|null;maxFrameSessions:number;minIntervalMs:number;maxIntervalMs:number}
export interface PerformanceFrameEvent {subscriptionId:string;source:string;sequence:number;timestamp:number;windowStartMs:number;windowEndMs:number;intervals:number;callbackRate:number;lastIntervalMs:number}
export class MizarPerformanceError extends Error {code:string;constructor(code:string){super('Self-performance work or retirement did not complete.');this.code=code;}}
class PerformanceFrame {
  owner:MizarPerformance;id:string;interval:number;ui:UIContext;source:displaySync.DisplaySync|undefined;callback:(value:displaySync.IntervalInfo)=>void;
  wanted:boolean=true;stopTaken:boolean=false;stopAck:boolean=false;offTaken:boolean=false;unknown:boolean=false;start:number=0;last:number=0;intervals:number=0;sequence:number=0;
  constructor(owner:MizarPerformance,id:string,interval:number,ui:UIContext){this.owner=owner;this.id=id;this.interval=interval;this.ui=ui;this.callback=(value:displaySync.IntervalInfo):void=>{owner.tick(this,value);};}
  reset():void{this.start=0;this.last=0;this.intervals=0;}
}
/** API20 ordinary self-only asynchronous memory query. getCpuUsage is not run
 * on UI: absent a real worker CPU source both CPU fields stay null. DisplaySync
 * counts its own callbacks, not Lynx-presented frames or GPU render completion. */
export class MizarPerformance {
  static operations:string[]=['getPerformanceCapabilities','getPerformanceSnapshot','startPerformanceFrames','stopPerformanceFrames'];
  private static physical:Set<PerformanceFrame>=new Set();private static snapshots:Set<MizarPerformance>=new Set();
  private alive:()=>boolean;private foreground:()=>boolean;private ownedWindow:()=>window.Window|undefined;private emit:((value:PerformanceFrameEvent)=>void)|undefined;
  private disposed:boolean=false;private sessions:Map<string,PerformanceFrame>=new Map();
  constructor(ownedWindow:()=>window.Window|undefined,alive:()=>boolean,foreground:()=>boolean,emit?:((value:PerformanceFrameEvent)=>void)){this.ownedWindow=ownedWindow;this.alive=alive;this.foreground=foreground;this.emit=emit;}
  static handles(action:string):boolean{return MizarPerformance.operations.includes(action);}
  private active():boolean{try{return !this.disposed&&this.alive();}catch(_){return false;}}
  private visible():boolean{try{return this.active()&&this.foreground();}catch(_){return false;}}
  private safe(value:bigint,multiplier:number):number|null{const n:number=Number(value);return Number.isSafeInteger(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER/multiplier?n*multiplier:null;}
  private fields(args:PerformanceArgs,keys:string[]):void{if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==keys.length||Object.keys(args).some((key:string):boolean=>!keys.includes(key)))throw new MizarPerformanceError('INVALID_ARGUMENT');}
  tick(frame:PerformanceFrame,value:displaySync.IntervalInfo):void {
    if(!frame.wanted||this.disposed||this.sessions.get(frame.id)!==frame)return;
    if(!this.visible()||!this.emit){frame.reset();return;}const now:number=value.timestamp/1000000;
    if(!Number.isFinite(now)||now<=0){frame.reset();return;}if(frame.last===0||now<=frame.last){frame.reset();frame.start=now;frame.last=now;return;}
    const gap:number=now-frame.last,span:number=now-frame.start;frame.last=now;frame.intervals++;
    if(gap>60000||span>60000||frame.intervals>100000){frame.reset();frame.start=now;frame.last=now;return;}
    if(span>=frame.interval&&frame.intervals>0){const event:PerformanceFrameEvent={subscriptionId:frame.id,source:'harmony-display-sync',sequence:++frame.sequence,timestamp:Date.now(),windowStartMs:frame.start,windowEndMs:now,intervals:frame.intervals,callbackRate:frame.intervals*1000/span,lastIntervalMs:gap};frame.start=now;frame.intervals=0;try{this.emit(event);}catch(_){}}
  }
  private close(frame:PerformanceFrame):boolean {
    frame.wanted=false;frame.reset();if(frame.unknown&&frame.stopTaken)return false;
    if(!frame.source){frame.unknown=true;return false;}
    let entered:boolean=false;
    try{frame.ui.runScopedTask(():void=>{entered=true;if(!frame.stopTaken){frame.stopTaken=true;frame.source!.stop();frame.stopAck=true;}if(!frame.stopAck)throw new MizarPerformanceError('SYSTEM_ERROR');if(!frame.offTaken){frame.offTaken=true;frame.source!.off('frame',frame.callback);}});if(!entered)throw new MizarPerformanceError('SYSTEM_ERROR');}
    catch(_){frame.unknown=true;return false;}
    frame.unknown=false;this.sessions.delete(frame.id);MizarPerformance.physical.delete(frame);return true;
  }
  async invoke(action:string,raw:string):Promise<Object|null>{
    if(typeof raw!=='string'||raw.length>512)throw new MizarPerformanceError('INVALID_ARGUMENT');let args:PerformanceArgs;try{args=JSON.parse(raw) as PerformanceArgs;}catch(_){throw new MizarPerformanceError('INVALID_ARGUMENT');}
    if(action==='getPerformanceCapabilities'){this.fields(args,[]);const available:boolean=this.active(),memory:boolean=available&&canIUse('SystemCapability.HiviewDFX.HiProfiler.HiDebug'),frames:boolean=available&&typeof this.emit==='function'&&canIUse('SystemCapability.ArkUI.ArkUI.Full');const caps:PerformanceCapabilities={version:1,snapshot:memory,frames:frames,snapshotSource:memory?'harmony-hidebug':null,frameSource:frames?'harmony-display-sync':null,maxFrameSessions:8,minIntervalMs:500,maxIntervalMs:10000};return caps;}
    if(action==='getPerformanceSnapshot'){
      this.fields(args,[]);if(!this.visible())throw new MizarPerformanceError('CANCELLED');if(!canIUse('SystemCapability.HiviewDFX.HiProfiler.HiDebug'))throw new MizarPerformanceError('UNSUPPORTED');
      if(MizarPerformance.snapshots.has(this)||MizarPerformance.snapshots.size>=8)throw new MizarPerformanceError('RESOURCE_EXHAUSTED');MizarPerformance.snapshots.add(this);
      try{let resident:number|null=null,pss:number|null=null,heap:number|null=null;try{const memory:hidebug.NativeMemInfo=await hidebug.getAppNativeMemInfoAsync();resident=this.safe(memory.rss,1024);pss=this.safe(memory.pss,1024);}catch(_){/* Individual unsupported native fields are null, not guessed numbers. */}try{heap=this.safe(hidebug.getNativeHeapAllocatedSize(),1);}catch(_){}if(!this.active())throw new MizarPerformanceError('CANCELLED');const sample:PerformanceSnapshot={source:'harmony-hidebug',timestamp:Date.now(),monotonicMs:systemDateTime.getUptime(systemDateTime.TimeType.STARTUP,false),cpuTimeMs:null,cpuUsageRatio:null,memory:{residentBytes:resident,pssBytes:pss,nativeHeapBytes:heap}};return sample;}
      finally{MizarPerformance.snapshots.delete(this);}
    }
    const stop:boolean=action==='stopPerformanceFrames';if(!stop&&action!=='startPerformanceFrames')throw new MizarPerformanceError('UNSUPPORTED');this.fields(args,stop?['subscriptionId']:['subscriptionId','intervalMs']);
    if(typeof args.subscriptionId!=='string'||!/^[A-Za-z0-9_.:-]{1,128}$/.test(args.subscriptionId))throw new MizarPerformanceError('INVALID_ARGUMENT');const id:string=args.subscriptionId,existing:PerformanceFrame|undefined=this.sessions.get(id);
    if(stop){if(existing&&!this.close(existing))throw new MizarPerformanceError('SYSTEM_ERROR');return null;}
    if(typeof args.intervalMs!=='number'||!Number.isInteger(args.intervalMs)||args.intervalMs<500||args.intervalMs>10000)throw new MizarPerformanceError('INVALID_ARGUMENT');
    if(!this.visible())throw new MizarPerformanceError('CANCELLED');if(typeof this.emit!=='function'||!canIUse('SystemCapability.ArkUI.ArkUI.Full'))throw new MizarPerformanceError('UNSUPPORTED');if(existing){if(existing.unknown)throw new MizarPerformanceError('RESOURCE_EXHAUSTED');if(existing.interval!==args.intervalMs)throw new MizarPerformanceError('INVALID_ARGUMENT');return null;}
    const host:window.Window|undefined=this.ownedWindow();if(!host)throw new MizarPerformanceError('UNSUPPORTED');const ui:UIContext=host.getUIContext();
    if(MizarPerformance.physical.size>=8)throw new MizarPerformanceError('RESOURCE_EXHAUSTED');const frame:PerformanceFrame=new PerformanceFrame(this,id,args.intervalMs,ui);MizarPerformance.physical.add(frame);this.sessions.set(id,frame);let entered:boolean=false;
    try{ui.runScopedTask(():void=>{entered=true;if(!frame.wanted||!this.visible())throw new MizarPerformanceError('CANCELLED');frame.source=displaySync.create();frame.source.on('frame',frame.callback);frame.source.start();});if(!entered)throw new MizarPerformanceError('SYSTEM_ERROR');return null;}
    catch(_){frame.unknown=true;frame.wanted=false;throw new MizarPerformanceError('SYSTEM_ERROR');}
  }
  background():void{this.sessions.forEach((frame:PerformanceFrame):void=>{frame.reset();});}
  foregrounded():void{this.background();}
  dispose():void{this.disposed=true;const frames:PerformanceFrame[]=[];this.sessions.forEach((frame:PerformanceFrame):void=>{frames.push(frame);});for(const frame of frames)this.close(frame);}
}
