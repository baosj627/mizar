import { wifiManager } from '@kit.ConnectivityKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
interface WifiArgs { requestId?:string;timeout?:number;limit?:number }
interface WifiFeature { supported:boolean;reason:string|null }
interface WifiConnectionFeature extends WifiFeature { scopes:string[] }
interface WifiCapabilities { currentInfo:WifiFeature;cachedList:WifiFeature;activeScan:WifiFeature;connection:WifiConnectionFeature;source:string }
interface WifiRecord { ssid:string|null;bssid:string|null;bssidKind:string;security:string;rssiDbm:number|null;frequencyMHz:number|null }
interface WifiCurrent { enabled:boolean|null;connected:boolean|null;wifi:WifiRecord|null;metadata:string;source:string }
interface WifiCache { networks:WifiRecord[];source:string;observedAt:number;updatedAfterRequest:boolean }
export class MizarWifiError extends Error { code:string;constructor(code:string){super('Wi-Fi operation did not complete.');this.code=code;} }
/** API20 ordinary application queries only. The non-deprecated public scanner
 * is API21; this host does not fall back to system/enterprise Wi-Fi APIs, ask
 * for permissions, enable Wi-Fi, install credentials or route request traffic.
 */
export class MizarWifi {
  static operations:string[]=['getWifiCapabilities','getConnectedWifi','getWifiList','scanWifi','cancelWifiTask'];
  private foreground:()=>boolean;private disposed:boolean=false;
  constructor(foreground:()=>boolean){this.foreground=foreground;}
  static handles(action:string):boolean{return MizarWifi.operations.includes(action);}
  private error(error:BusinessError):MizarWifiError{return new MizarWifiError(error.code===201?'PERMISSION_DENIED':error.code===801?'UNSUPPORTED':'NETWORK_ERROR');}
  private text(value:string,maximum:number):string|null{if(typeof value!=='string'||!value.length||/[\u0000-\u001f\u007f]/.test(value))return null;for(let index:number=0;index<value.length;index++){const c:number=value.charCodeAt(index);if(c>=0xd800&&c<=0xdbff){if(++index>=value.length||value.charCodeAt(index)<0xdc00||value.charCodeAt(index)>0xdfff)return null;}else if(c>=0xdc00&&c<=0xdfff)return null;}return new util.TextEncoder().encodeInto(value).byteLength<=maximum?value:null;}
  private address(value:string):string|null{return typeof value==='string'&&/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(value)&&value.toLowerCase()!=='02:00:00:00:00:00'&&value.toLowerCase()!=='00:00:00:00:00:00'?value.toLowerCase():null;}
  private security(type:wifiManager.WifiSecurityType):string{switch(type){case wifiManager.WifiSecurityType.WIFI_SEC_TYPE_OPEN:return 'open';case wifiManager.WifiSecurityType.WIFI_SEC_TYPE_WEP:return 'wep';case wifiManager.WifiSecurityType.WIFI_SEC_TYPE_PSK:case wifiManager.WifiSecurityType.WIFI_SEC_TYPE_SAE:return 'personal';case wifiManager.WifiSecurityType.WIFI_SEC_TYPE_EAP:case wifiManager.WifiSecurityType.WIFI_SEC_TYPE_EAP_SUITE_B:return 'enterprise';case wifiManager.WifiSecurityType.WIFI_SEC_TYPE_OWE:return 'enhanced-open';default:return 'unknown';}}
  private record(ssid:string,bssid:string,rssi:number,frequency:number,security:string,kind:string):WifiRecord{const address:string|null=this.address(bssid);return {ssid:this.text(ssid,32),bssid:address,bssidKind:address?kind:'redacted',security:security,rssiDbm:Number.isFinite(rssi)&&rssi>=-200&&rssi<=0?rssi:null,frequencyMHz:Number.isInteger(frequency)&&frequency>=1&&frequency<=100000?frequency:null};}
  private active():void{if(this.disposed||!this.foreground())throw new MizarWifiError('CANCELLED');}
  private fields(value:Object,allowed:string[]):void{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==allowed.length||Object.keys(value).some((key:string):boolean=>!allowed.includes(key)))throw new MizarWifiError('INVALID_ARGUMENT');}
  async invoke(action:string,raw:string):Promise<Object|null>{
    if(typeof raw!=='string'||raw.length>4096)throw new MizarWifiError('INVALID_ARGUMENT');let args:WifiArgs;try{args=JSON.parse(raw) as WifiArgs;}catch(_){throw new MizarWifiError('INVALID_ARGUMENT');}
    if(!MizarWifi.handles(action))throw new MizarWifiError('UNSUPPORTED');
    if(action==='getWifiCapabilities'){this.fields(args,[]);if(this.disposed)throw new MizarWifiError('CANCELLED');const available:boolean=canIUse('SystemCapability.Communication.WiFi.STA');const result:WifiCapabilities={currentInfo:{supported:available,reason:available?'requires-get-wifi-info-permission':'system-capability'},cachedList:{supported:available,reason:available?'requires-get-wifi-info-permission':'system-capability'},activeScan:{supported:false,reason:'requires-public-api-21'},connection:{supported:false,reason:'not-implemented',scopes:[]},source:'harmony-wifi-manager'};return result;}
    const cancel:boolean=action==='cancelWifiTask',list:boolean=action==='getWifiList'||action==='scanWifi';this.fields(args,cancel?['requestId']:list?['requestId','timeout','limit']:['requestId','timeout']);if(typeof args.requestId!=='string'||!/^[A-Za-z0-9_.:-]{1,128}$/.test(args.requestId))throw new MizarWifiError('INVALID_ARGUMENT');if(cancel)return null;
    if(typeof args.timeout!=='number'||!Number.isInteger(args.timeout)||args.timeout<1||args.timeout>30000||list&&(typeof args.limit!=='number'||!Number.isInteger(args.limit)||args.limit<1||args.limit>64))throw new MizarWifiError('INVALID_ARGUMENT');this.active();if(action==='scanWifi')throw new MizarWifiError('UNSUPPORTED');
    try{
      if(action==='getWifiList'){const scanned:wifiManager.WifiScanInfo[]=wifiManager.getScanInfoList(),networks:WifiRecord[]=[];for(let index:number=0;index<scanned.length&&networks.length<(args.limit as number);index++){const scan:wifiManager.WifiScanInfo=scanned[index];const kind:string=scan.bssidType===wifiManager.DeviceAddressType.RANDOM_DEVICE_ADDRESS?'randomized':scan.bssidType===wifiManager.DeviceAddressType.REAL_DEVICE_ADDRESS?'hardware':'unknown';networks.push(this.record(scan.ssid,scan.bssid,scan.rssi,scan.frequency,this.security(scan.securityType),kind));}this.active();const value:WifiCache={networks:networks,source:'os-cache',observedAt:Date.now(),updatedAfterRequest:false};return value;}
      const enabled:boolean=wifiManager.isWifiActive();if(!enabled){const disabled:WifiCurrent={enabled:false,connected:false,wifi:null,metadata:'unknown',source:'harmony-wifi-manager'};return disabled;}
      const linked:wifiManager.WifiLinkedInfo=wifiManager.getLinkedInfoSync(),connected:boolean=linked.connState===wifiManager.ConnState.CONNECTED;
      // linked.macType describes the *device* address, never the AP BSSID.
      const record:WifiRecord|null=connected?this.record(linked.ssid,linked.bssid,linked.rssi,linked.frequency,'unknown','unknown'):null;this.active();const result:WifiCurrent={enabled:true,connected:connected,wifi:record,metadata:record?record.ssid?'available':'redacted':'unknown',source:'harmony-wifi-manager'};return result;
    }catch(error){if(error instanceof MizarWifiError)throw error;throw this.error(error as BusinessError);}
  }
  dispose():void{this.disposed=true;}
  background():void{ /* Synchronous API20 reads own no OS listener/query. */ }
}
