import { sensor } from '@kit.SensorServiceKit';
import { BusinessError } from '@kit.BasicServicesKit';
interface SensorArgs {subscriptionId?:string;type?:string;intervalMs?:number}
interface SensorCaps {source:string;accelerometer:boolean;gyroscope:boolean;compass:boolean;deviceMotion:boolean;minIntervalMs:number;maxIntervalMs:number;maxSubscriptions:number;coordinateSystem:string;accelerationConvention:string}
interface Sample {kind:string;type:string;source:string;sequence:number;timestamp:number;coordinateSystem:string;unit:string;referenceFrame:string;values:number[];accuracy:null}
interface Stopped {kind:string;type:string;source:string;reason:string;code:string}
export interface PhysicalSensorEvent {subscriptionId:string;event:Sample|Stopped}
export class MizarPhysicalSensorError extends Error {code:string;constructor(code:string){super('Physical sensor operation did not complete.');this.code=code;}}
class SensorWatch {id:string;type:string;interval:number;sequence:number=0;last:number=-1;acceleration:((data:sensor.AccelerometerResponse)=>void)|undefined=undefined;gyro:((data:sensor.GyroscopeResponse)=>void)|undefined=undefined;rotation:((data:sensor.RotationVectorResponse)=>void)|undefined=undefined;
  constructor(id:string,type:string,interval:number){this.id=id;this.type=type;this.interval=interval;}}
/** Public SensorServiceKit; orientation comes from actual ENU rotation fusion. */
export class MizarPhysicalSensors {
  static operations:string[]=['getSensorCapabilities','startSensorListener','stopSensorListener'];
  private foreground:()=>boolean;private emit:(value:PhysicalSensorEvent)=>void;private watches:Map<string,SensorWatch>=new Map();private disposed:boolean=false;
  constructor(foreground:()=>boolean,emit:(value:PhysicalSensorEvent)=>void){this.foreground=foreground;this.emit=emit;}
  static handles(action:string):boolean{return MizarPhysicalSensors.operations.includes(action);}
  private exists(id:sensor.SensorId):boolean{try{return typeof sensor.getSingleSensorSync==='function'&&sensor.getSingleSensorSync(id).sensorId===id;}catch(_){return false;}}
  private capabilities():SensorCaps{return {source:'harmony-sensor',accelerometer:this.exists(sensor.SensorId.ACCELEROMETER),gyroscope:this.exists(sensor.SensorId.GYROSCOPE),compass:this.exists(sensor.SensorId.ROTATION_VECTOR),deviceMotion:this.exists(sensor.SensorId.ROTATION_VECTOR),minIntervalMs:20,maxIntervalMs:1000,maxSubscriptions:16,coordinateSystem:'device-fixed',accelerationConvention:'harmony-proper'};}
  invoke(action:string,json:string):Object|null{
    let args:SensorArgs;try{if(typeof json!=='string'||json.length>1024)throw new Error();args=JSON.parse(json) as SensorArgs;}catch(_){throw new MizarPhysicalSensorError('INVALID_ARGUMENT');}
    if(!args||typeof args!=='object'||Array.isArray(args))throw new MizarPhysicalSensorError('INVALID_ARGUMENT');const keys=Object.keys(args);
    if(action==='getSensorCapabilities'){if(keys.length)throw new MizarPhysicalSensorError('INVALID_ARGUMENT');return this.capabilities();}
    const allowed=action==='stopSensorListener'?['subscriptionId']:['subscriptionId','type','intervalMs'];if(keys.length!==allowed.length||keys.some((key:string):boolean=>!allowed.includes(key))||typeof args.subscriptionId!=='string'||!/^[A-Za-z0-9_.:-]{1,160}$/.test(args.subscriptionId))throw new MizarPhysicalSensorError('INVALID_ARGUMENT');
    if(action==='stopSensorListener'){this.remove(args.subscriptionId);return null;}if(action!=='startSensorListener')throw new MizarPhysicalSensorError('INVALID_ARGUMENT');
    if(this.disposed||!this.foreground())throw new MizarPhysicalSensorError('CANCELLED');if(!['accelerometer','gyroscope','compass','deviceMotion'].includes(args.type??'')||!Number.isInteger(args.intervalMs)||args.intervalMs!<20||args.intervalMs!>1000)throw new MizarPhysicalSensorError('INVALID_ARGUMENT');
    const type=args.type!,caps=this.capabilities(),available=type==='accelerometer'?caps.accelerometer:type==='gyroscope'?caps.gyroscope:type==='compass'?caps.compass:caps.deviceMotion;if(!available)throw new MizarPhysicalSensorError('UNSUPPORTED');
    if(this.watches.has(args.subscriptionId)||this.watches.size>=16)throw new MizarPhysicalSensorError('RESOURCE_EXHAUSTED');const watch=new SensorWatch(args.subscriptionId,type,args.intervalMs!);this.watches.set(watch.id,watch);
    try{const options:sensor.Options={interval:watch.interval*1000000};
      if(type==='accelerometer'){watch.acceleration=(data:sensor.AccelerometerResponse):void=>this.sample(watch,[data.x,data.y,data.z],data.timestamp,'m/s2','device');sensor.on(sensor.SensorId.ACCELEROMETER,watch.acceleration,options);}
      else if(type==='gyroscope'){watch.gyro=(data:sensor.GyroscopeResponse):void=>this.sample(watch,[data.x,data.y,data.z],data.timestamp,'rad/s','device');sensor.on(sensor.SensorId.GYROSCOPE,watch.gyro,options);}
      else{watch.rotation=(data:sensor.RotationVectorResponse):void=>{if(type==='compass'){// Rotation matrix ENU azimuth for the fixed device +Y axis.
          const heading=Math.atan2(2*(data.x*data.y-data.z*data.w),1-2*(data.x*data.x+data.z*data.z))*180/Math.PI;this.sample(watch,[(heading%360+360)%360],data.timestamp,'degrees','magnetic-north');
        }else this.sample(watch,[data.x,data.y,data.z,data.w],data.timestamp,'quaternion','east-north-up');};sensor.on(sensor.SensorId.ROTATION_VECTOR,watch.rotation,options);}
      return null;
    }catch(error){try{this.remove(watch.id);}catch(_){}const code=(error as BusinessError).code;throw new MizarPhysicalSensorError(code===201?'PERMISSION_DENIED':code===801?'UNSUPPORTED':'SYSTEM_ERROR');}
  }
  private sample(watch:SensorWatch,values:number[],timestamp:number,unit:string,reference:string):void{if(this.disposed||this.watches.get(watch.id)!==watch)return;if(!this.foreground()){this.background();return;}const elapsed=timestamp/1000000;if(!Number.isFinite(elapsed)||elapsed<0||watch.last>=0&&elapsed-watch.last<watch.interval||values.some((value:number):boolean=>!Number.isFinite(value)))return;watch.last=elapsed;const sample:Sample={kind:'sample',type:watch.type,source:'harmony-sensor',sequence:++watch.sequence,timestamp:elapsed,coordinateSystem:'device-fixed',unit:unit,referenceFrame:reference,values:values,accuracy:null};try{this.emit({subscriptionId:watch.id,event:sample});}catch(_){} }
  private remove(id:string):void{const watch=this.watches.get(id);if(!watch)return;try{if(watch.acceleration)sensor.off(sensor.SensorId.ACCELEROMETER,watch.acceleration);if(watch.gyro)sensor.off(sensor.SensorId.GYROSCOPE,watch.gyro);if(watch.rotation)sensor.off(sensor.SensorId.ROTATION_VECTOR,watch.rotation);}catch(_){throw new MizarPhysicalSensorError('SYSTEM_ERROR');}this.watches.delete(id);}
  background():void{const watches:SensorWatch[]=[];let failed:boolean=false;this.watches.forEach((watch:SensorWatch):void=>{watches.push(watch);});for(const watch of watches){try{this.remove(watch.id);}catch(_){failed=true;continue;}const stopped:Stopped={kind:'stopped',type:watch.type,source:'harmony-sensor',reason:'background',code:'CANCELLED'};try{this.emit({subscriptionId:watch.id,event:stopped});}catch(_){}}if(failed)throw new MizarPhysicalSensorError('SYSTEM_ERROR');}
  dispose():void{this.disposed=true;const ids:string[]=[];let failed:boolean=false;this.watches.forEach((_:SensorWatch,id:string):void=>{ids.push(id);});for(const id of ids){try{this.remove(id);}catch(_){failed=true;}}if(failed)throw new MizarPhysicalSensorError('SYSTEM_ERROR');}
}
