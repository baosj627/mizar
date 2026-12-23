package org.mizar.playground;

import android.Manifest;
import android.app.Activity;
import android.content.*;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.wifi.*;
import android.os.*;
import org.json.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.*;

/** Read-only Wi-Fi metadata and an explicitly requested OS scan. No credentials,
 * permission requests, Wi-Fi enable/connection, process routing or logs. Scan
 * events may belong to the platform/another app: updatedAfterRequest describes
 * observation after accepted startScan, not exclusive ownership of the radio.
 */
final class MizarWifi {
    static final List<String> OPERATIONS=Arrays.asList("getWifiCapabilities","getConnectedWifi","getWifiList","scanWifi","cancelWifiTask");
    static final String SOURCE="android-wifi-manager";
    interface Host {
        boolean available();
        boolean foreground();
        void permit(String operation)throws Exception;
        Map<String,Object> current()throws Exception;
        List<Map<String,Object>> cache(int limit)throws Exception;
        Object register(Consumer<Boolean> callback)throws Exception;
        boolean start()throws Exception;
        boolean unregister(Object token);
        boolean delay(Runnable work,int milliseconds);
        void remove(Runnable work);
    }
    static final class Failure extends Exception {final String code;Failure(String code){this.code=code;}}
    private static Pending physical;
    private final Host host;private boolean disposed;private Pending task;
    private static final class Pending {final MizarWifi owner;final String id;final int limit;final BridgeResult.Once reply;Object listener;Runnable timer;boolean registered,unregisterAttempted,timerCleanupUnknown,accepted,eventSeen,eventUpdated,finished,terminal;Pending(MizarWifi owner,String id,int limit,BridgeResult.Once reply){this.owner=owner;this.id=id;this.limit=limit;this.reply=reply;}}
    MizarWifi(Activity activity,BooleanSupplier foreground){this(new AndroidHost(activity,foreground));}
    MizarWifi(Host host){this.host=host;}
    static boolean handles(String action){return OPERATIONS.contains(action);}
    static Map<String,Object> map(Object... pairs){Map<String,Object> value=new LinkedHashMap<>();for(int index=0;index<pairs.length;index+=2)value.put((String)pairs[index],pairs[index+1]);return value;}
    static String text(String value,int bytes){if(value==null||value.isEmpty()||value.getBytes(StandardCharsets.UTF_8).length>bytes)return null;for(int index=0;index<value.length();index++){char c=value.charAt(index);if(c<=31||c==127)return null;if(Character.isHighSurrogate(c)){if(++index>=value.length()||!Character.isLowSurrogate(value.charAt(index)))return null;}else if(Character.isLowSurrogate(c))return null;}return value;}
    static String ssid(String value){if(value!=null&&value.length()>=2&&value.startsWith("\"")&&value.endsWith("\""))value=value.substring(1,value.length()-1);if("<unknown ssid>".equals(value))return null;return text(value,32);}
    static String bssid(String value){return value!=null&&value.matches("(?i)([0-9a-f]{2}:){5}[0-9a-f]{2}")&&!value.equalsIgnoreCase("02:00:00:00:00:00")&&!value.equalsIgnoreCase("00:00:00:00:00:00")?value.toLowerCase(Locale.ROOT):null;}
    static Map<String,Object> record(String ssid,String bssid,String security,int rssi,int frequency){String address=bssid(bssid);return map("ssid",ssid(ssid),"bssid",address,"bssidKind",address==null?"redacted":"unknown","security",security,"rssiDbm",rssi>=-200&&rssi<=0?rssi:null,"frequencyMHz",frequency>=1&&frequency<=100000?frequency:null);}
    static String security(int type){switch(type){case WifiInfo.SECURITY_TYPE_OPEN:return "open";case WifiInfo.SECURITY_TYPE_WEP:return "wep";case WifiInfo.SECURITY_TYPE_PSK:case WifiInfo.SECURITY_TYPE_SAE:return "personal";case WifiInfo.SECURITY_TYPE_EAP:case WifiInfo.SECURITY_TYPE_EAP_WPA3_ENTERPRISE:case WifiInfo.SECURITY_TYPE_EAP_WPA3_ENTERPRISE_192_BIT:return "enterprise";case WifiInfo.SECURITY_TYPE_OWE:return "enhanced-open";default:return "unknown";}}
    static String security(String raw){if(raw==null)return "unknown";String value=raw.toUpperCase(Locale.ROOT);if(value.contains("EAP"))return "enterprise";if(value.contains("OWE"))return "enhanced-open";if(value.contains("PSK")||value.contains("SAE"))return "personal";if(value.contains("WEP"))return "wep";return value.equals("[ESS]")?"open":"unknown";}
    private static int integer(Object value,int min,int max)throws Failure{if(!(value instanceof Number))throw new Failure("INVALID_ARGUMENT");double number=((Number)value).doubleValue();if(!Double.isFinite(number)||number!=Math.floor(number)||number<min||number>max)throw new Failure("INVALID_ARGUMENT");return (int)number;}
    private static void fields(Map<String,Object> args,String... allowed)throws Failure{if(args==null||args.size()!=allowed.length||!args.keySet().equals(new HashSet<>(Arrays.asList(allowed))))throw new Failure("INVALID_ARGUMENT");}
    private void active()throws Failure{if(disposed||!host.foreground())throw new Failure("CANCELLED");}
    void invoke(String action,JSONObject args,BridgeResult.Once reply){try{Map<String,Object> input=new LinkedHashMap<>();for(Iterator<String> keys=args.keys();keys.hasNext();){String key=keys.next();input.put(key,args.get(key));}invoke(action,input,reply);}catch(Exception invalid){safe(reply,BridgeResult.failure("INVALID_ARGUMENT","Invalid Wi-Fi request."));}}
    void invoke(String action,Map<String,Object> args,BridgeResult.Once reply){try{
        if(!handles(action))throw new Failure("UNSUPPORTED");if("getWifiCapabilities".equals(action)){fields(args);if(disposed)throw new Failure("CANCELLED");boolean available=host.available();safe(reply,BridgeResult.success(map("currentInfo",map("supported",available,"reason",available?"requires-access-wifi-state":"system-capability"),"cachedList",map("supported",available,"reason",available?"requires-location-authorization":"system-capability"),"activeScan",map("supported",available,"reason",available?"requires-scan-permissions-and-location-services":"system-capability"),"connection",map("supported",false,"reason","not-implemented","scopes",Collections.emptyList()),"source",SOURCE)));return;}
        boolean cancel=action.equals("cancelWifiTask"),list=action.equals("getWifiList")||action.equals("scanWifi");fields(args,cancel?new String[]{"requestId"}:list?new String[]{"requestId","timeout","limit"}:new String[]{"requestId","timeout"});Object raw=args.get("requestId");if(!(raw instanceof String)||!((String)raw).matches("[A-Za-z0-9_.:-]{1,128}"))throw new Failure("INVALID_ARGUMENT");String id=(String)raw;
        if(cancel){Pending current=task;if(current!=null&&current.id.equals(id))retire(current,"CANCELLED");safe(reply,BridgeResult.success(null));return;}
        int timeout=integer(args.get("timeout"),1,30000),limit=list?integer(args.get("limit"),1,64):0;active();host.permit(action);
        if(action.equals("getConnectedWifi")){Map<String,Object> current=host.current();active();safe(reply,BridgeResult.success(current));return;}
        if(action.equals("getWifiList")){List<Map<String,Object>> cache=host.cache(limit);active();safe(reply,BridgeResult.success(map("networks",cache,"source","os-cache","observedAt",System.currentTimeMillis(),"updatedAfterRequest",false)));return;}
        Pending pending=new Pending(this,id,limit,reply);synchronized(MizarWifi.class){if(physical!=null)throw new Failure("RESOURCE_EXHAUSTED");physical=pending;task=pending;}
        try{pending.registered=true;pending.listener=host.register(updated->{if(pending.finished||pending.terminal)return;if(!pending.accepted){pending.eventSeen=true;pending.eventUpdated=updated;return;}result(pending,updated);});
            boolean accepted=host.start();if(!accepted){retire(pending,"NETWORK_ERROR");return;}pending.accepted=true;pending.timer=()->retire(pending,"TIMEOUT");if(!host.delay(pending.timer,timeout)){retire(pending,"SYSTEM_ERROR");return;}if(pending.eventSeen)result(pending,pending.eventUpdated);
        }catch(Exception error){retire(pending,error instanceof SecurityException?"PERMISSION_DENIED":error instanceof Failure?((Failure)error).code:"NETWORK_ERROR");}
    }catch(Exception error){safe(reply,BridgeResult.failure(error instanceof Failure?((Failure)error).code:error instanceof SecurityException?"PERMISSION_DENIED":"NETWORK_ERROR","Wi-Fi operation did not complete."));}}
    private static void safe(BridgeResult.Once reply,Map<String,Object> value){try{reply.complete(value);}catch(RuntimeException ignored){/* A throwing JS callback cannot strand the physical listener. */}}
    private boolean close(Pending pending){if(pending.finished)return true;if(pending.timer!=null){Runnable timer=pending.timer;pending.timer=null;try{host.remove(timer);}catch(RuntimeException unknown){pending.timerCleanupUnknown=true;}}boolean closed=!pending.registered;if(pending.registered&&!pending.unregisterAttempted){pending.unregisterAttempted=true;try{closed=pending.listener!=null&&host.unregister(pending.listener);}catch(RuntimeException unknown){closed=false;}}if(!closed||pending.timerCleanupUnknown)return false;pending.finished=true;pending.listener=null;synchronized(MizarWifi.class){if(physical==pending)physical=null;if(task==pending)task=null;}return true;}
    private void retire(Pending pending,String code){boolean closed=close(pending);if(!pending.terminal){pending.terminal=true;safe(pending.reply,BridgeResult.failure(closed?code:"NETWORK_ERROR","Wi-Fi operation did not complete."));}}
    private void result(Pending pending,boolean updated){Map<String,Object> value=null;String code=null;try{if(disposed||!host.foreground())throw new Failure("CANCELLED");if(!updated)throw new Failure("NETWORK_ERROR");host.permit("getWifiList");value=map("networks",host.cache(pending.limit),"source","os-cache","observedAt",System.currentTimeMillis(),"updatedAfterRequest",true);}catch(Exception error){code=error instanceof Failure?((Failure)error).code:error instanceof SecurityException?"PERMISSION_DENIED":"NETWORK_ERROR";}boolean closed=close(pending);if(!pending.terminal){pending.terminal=true;safe(pending.reply,closed&&code==null?BridgeResult.success(value):BridgeResult.failure(closed?code:"NETWORK_ERROR","Wi-Fi operation did not complete."));}}
    void dispose(){disposed=true;if(task!=null)retire(task,"CANCELLED");}
    void background(){if(task!=null)retire(task,"CANCELLED");}
    private static final class AndroidHost implements Host {
        final Activity activity;final Context context;final BooleanSupplier foreground;final WifiManager wifi;final Handler handler=new Handler(Looper.getMainLooper());
        AndroidHost(Activity activity,BooleanSupplier foreground){this.activity=activity;this.context=activity.getApplicationContext();this.foreground=foreground;this.wifi=(WifiManager)context.getSystemService(Context.WIFI_SERVICE);}
        public boolean available(){return wifi!=null&&context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_WIFI);}
        public boolean foreground(){return activity!=null&&!activity.isFinishing()&&!activity.isDestroyed()&&foreground.getAsBoolean();}
        private boolean permission(String value){return context.checkSelfPermission(value)==PackageManager.PERMISSION_GRANTED;}
        public void permit(String action)throws Failure{if(wifi==null)throw new Failure("UNSUPPORTED");if(!permission(Manifest.permission.ACCESS_WIFI_STATE))throw new Failure("PERMISSION_DENIED");if(action.equals("scanWifi")||action.equals("getWifiList")){if(!(Build.VERSION.SDK_INT>=29?permission(Manifest.permission.ACCESS_FINE_LOCATION):permission(Manifest.permission.ACCESS_FINE_LOCATION)||permission(Manifest.permission.ACCESS_COARSE_LOCATION)))throw new Failure("PERMISSION_DENIED");if(Build.VERSION.SDK_INT>=28){LocationManager location=(LocationManager)context.getSystemService(Context.LOCATION_SERVICE);if(location==null||!location.isLocationEnabled())throw new Failure("PERMISSION_DENIED");}}if(action.equals("scanWifi")&&!permission(Manifest.permission.CHANGE_WIFI_STATE))throw new Failure("PERMISSION_DENIED");}
        @SuppressWarnings("deprecation") public Map<String,Object> current(){boolean enabled=wifi.isWifiEnabled();if(!enabled)return map("enabled",false,"connected",false,"wifi",null,"metadata","unknown","source",SOURCE);WifiInfo info=wifi.getConnectionInfo();if(info==null)return map("enabled",true,"connected",null,"wifi",null,"metadata","unknown","source",SOURCE);boolean connected=info.getSupplicantState()==SupplicantState.COMPLETED;Map<String,Object> record=connected?record(info.getSSID(),info.getBSSID(),Build.VERSION.SDK_INT>=31?security(info.getCurrentSecurityType()):"unknown",info.getRssi(),info.getFrequency()):null;return map("enabled",true,"connected",connected,"wifi",record,"metadata",record==null?"unknown":record.get("ssid")==null?"redacted":"available","source",SOURCE);}
        public List<Map<String,Object>> cache(int limit){List<Map<String,Object>> result=new ArrayList<>();List<ScanResult> scans=wifi.getScanResults();if(scans!=null)for(ScanResult scan:scans){if(result.size()>=limit)break;if(scan==null)continue;result.add(record(scan.SSID,scan.BSSID,security(scan.capabilities),scan.level,scan.frequency));}return result;}
        public Object register(Consumer<Boolean> callback){BroadcastReceiver receiver=new BroadcastReceiver(){public void onReceive(Context ignored,Intent intent){if(intent!=null&&WifiManager.SCAN_RESULTS_AVAILABLE_ACTION.equals(intent.getAction()))callback.accept(intent.getBooleanExtra(WifiManager.EXTRA_RESULTS_UPDATED,false));}};IntentFilter filter=new IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION);if(Build.VERSION.SDK_INT>=33)context.registerReceiver(receiver,filter,Context.RECEIVER_NOT_EXPORTED);else context.registerReceiver(receiver,filter);return receiver;}
        @SuppressWarnings("deprecation") public boolean start(){return wifi.startScan();}
        public boolean unregister(Object token){try{context.unregisterReceiver((BroadcastReceiver)token);return true;}catch(Exception unknown){return false;}}
        public boolean delay(Runnable work,int milliseconds){return handler.postDelayed(work,milliseconds);}public void remove(Runnable work){handler.removeCallbacks(work);}
    }
}
