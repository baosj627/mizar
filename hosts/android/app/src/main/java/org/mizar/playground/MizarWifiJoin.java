package org.mizar.playground;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.wifi.WifiNetworkSuggestion;
import android.net.wifi.WifiManager;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.BooleanSupplier;

/** Explicit OS configuration UI only. No process/network binding, permission request, credential log/store or rollback. */
final class MizarWifiJoin {
    static final String SOURCE = "android-system-wifi-settings";
    static final int REQUEST_CODE = 0x577a;
    static final List<String> OPERATIONS = Arrays.asList("getWifiJoinCapabilities", "requestWifiJoin", "cancelWifiJoin");
    interface Launcher { void launch(Intent intent, int requestCode); }
    interface Host {
        boolean alive(); boolean foreground(); boolean available(); long now();
        default boolean supportsWpa3() throws Failure { return false; }
        void launch(Input input, int requestCode) throws Failure;
        boolean delay(Runnable work, int milliseconds); void remove(Runnable work);
    }
    static final class Failure extends Exception { final String code; Failure(String code) { super("Wi-Fi join did not complete."); this.code=code; } }
    static final class Input { String ssid, security, passphrase; final String id; final int timeout;
        Input(String id,int timeout,String ssid,String security,String passphrase){this.id=id;this.timeout=timeout;this.ssid=ssid;this.security=security;this.passphrase=passphrase;}
        void clear(){ssid=null;security=null;passphrase=null;}
    }
    private static Pending physical;
    private final Host host; private boolean disposed; private Pending task;
    private static final class Pending {
        final MizarWifiJoin owner; final String id; final BridgeResult.Once reply;
        Runnable timer; String ended; long deadline; boolean launched, resultReceived, finished, cleanupUnknown;
        Pending(MizarWifiJoin owner, String id, BridgeResult.Once reply){this.owner=owner;this.id=id;this.reply=reply;}
    }
    MizarWifiJoin(Activity activity, BooleanSupplier foreground, BooleanSupplier alive, Launcher launcher){this(new AndroidHost(activity,foreground,alive,launcher));}
    MizarWifiJoin(Host host){this.host=host;}
    static boolean handles(String action){return OPERATIONS.contains(action);}
    private static Map<String,Object> map(Object... pairs){Map<String,Object> value=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)value.put((String)pairs[i],pairs[i+1]);return value;}
    private static void keys(Map<String,Object> raw,String... allowed)throws Failure{if(raw==null)throw new Failure("INVALID_ARGUMENT");for(String key:raw.keySet())if(!Arrays.asList(allowed).contains(key))throw new Failure("INVALID_ARGUMENT");}
    private static String identifier(Object raw)throws Failure{if(!(raw instanceof String)||!((String)raw).matches("[A-Za-z0-9_.:-]{1,128}"))throw new Failure("INVALID_ARGUMENT");return (String)raw;}
    private static boolean ssid(String value){if(value.isEmpty()||value.length()>32||value.getBytes(StandardCharsets.UTF_8).length>32)return false;for(int i=0;i<value.length();i++){char c=value.charAt(i);if(c<32||(c>=127&&c<=159)||c==0x2028||c==0x2029)return false;if(Character.isHighSurrogate(c)){if(++i>=value.length()||!Character.isLowSurrogate(value.charAt(i)))return false;}else if(Character.isLowSurrogate(c))return false;}return true;}
    private static int timeout(Object raw)throws Failure{if(!(raw instanceof Number))throw new Failure("INVALID_ARGUMENT");double n=((Number)raw).doubleValue();if(Double.isNaN(n)||Double.isInfinite(n)||n!=Math.floor(n)||n<1||n>300000)throw new Failure("INVALID_ARGUMENT");return(int)n;}
    static Input normalize(Map<String,Object> raw)throws Failure{
        keys(raw,"mode","ssid","security","passphrase","acknowledgeSystemStorage","requestId","timeout");
        String id=identifier(raw.get("requestId"));int timeout=timeout(raw.get("timeout"));Object mode=raw.get("mode");
        if(!Arrays.asList("device-configuration","temporary-device","app-local").contains(mode))throw new Failure("INVALID_ARGUMENT");
        if(!"device-configuration".equals(mode))throw new Failure("UNSUPPORTED");
        if(!Boolean.TRUE.equals(raw.get("acknowledgeSystemStorage"))||!(raw.get("ssid") instanceof String)||!ssid((String)raw.get("ssid")))throw new Failure("INVALID_ARGUMENT");
        Object security=raw.get("security"),passphrase=raw.get("passphrase");
        if(!Arrays.asList("open","wpa2-personal","wpa3-personal").contains(security)||"open".equals(security)&&raw.containsKey("passphrase")||!"open".equals(security)&&(!(passphrase instanceof String)||!((String)passphrase).matches("[\\x20-\\x7e]{8,63}")))throw new Failure("INVALID_ARGUMENT");
        return new Input(id,timeout,(String)raw.get("ssid"),(String)security,(String)passphrase);
    }
    private static void deliver(BridgeResult.Once reply,Map<String,Object> value){try{reply.complete(value);}catch(RuntimeException ignored){/* Consumer failure cannot strand physical retirement. */}}
    void invoke(String action,JSONObject args,BridgeResult.Once reply){try{Map<String,Object> raw=new LinkedHashMap<>();for(Iterator<String> keys=args.keys();keys.hasNext();){String key=keys.next();raw.put(key,args.get(key));}invoke(action,raw,reply);}catch(Exception error){deliver(reply,BridgeResult.failure("INVALID_ARGUMENT","Invalid Wi-Fi join request."));}}
    void invoke(String action,Map<String,Object> raw,BridgeResult.Once reply){
        Input input=null;Pending begun=null;
        try{
            if(!handles(action))throw new Failure("UNSUPPORTED");
            if(action.equals("getWifiJoinCapabilities")){keys(raw);if(disposed||!host.alive())throw new Failure("CANCELLED");boolean available=host.available();List<String> securityTypes=available?new ArrayList<>(Arrays.asList("open","wpa2-personal")):new ArrayList<>();if(available&&host.supportsWpa3())securityTypes.add("wpa3-personal");deliver(reply,BridgeResult.success(map("source",SOURCE,"modes",available?Arrays.asList("device-configuration"):Collections.emptyList(),"conditions",Arrays.asList("requires-foreground","requires-system-user-confirmation","os-may-persist-credentials"),"appLocal",false,"connectionVerification",false,"defaultRequestRouting","unchanged","securityTypes",securityTypes)));return;}
            if(action.equals("cancelWifiJoin")){keys(raw,"requestId");if(raw.size()!=1)throw new Failure("INVALID_ARGUMENT");String id=identifier(raw.get("requestId"));if(task!=null&&task.id.equals(id))mark(task,"CANCELLED");deliver(reply,BridgeResult.success(null));return;}
            input=normalize(raw);if(disposed||!host.alive()||!host.foreground())throw new Failure("CANCELLED");if(!host.available())throw new Failure("UNSUPPORTED");
            if("wpa3-personal".equals(input.security)&&!host.supportsWpa3())throw new Failure("UNSUPPORTED");
            Pending pending=new Pending(this,input.id,reply);
            synchronized(MizarWifiJoin.class){if(physical!=null)throw new Failure("RESOURCE_EXHAUSTED");physical=pending;task=pending;}
            begun=pending;
            pending.deadline=host.now()+input.timeout;pending.timer=()->mark(pending,"TIMEOUT");
            if(!host.delay(pending.timer,input.timeout)){finish(pending,"NETWORK_ERROR",null);return;}
            pending.launched=true;
            try{host.launch(input,REQUEST_CODE);}catch(Failure definite){pending.launched=false;finish(pending,definite.code,null);}catch(RuntimeException unknown){mark(pending,"NETWORK_ERROR"); /* UI dispatch may have happened; wait for exact original result. */}
        }catch(Exception error){if(begun!=null){begun.cleanupUnknown=true;mark(begun,"NETWORK_ERROR");}else deliver(reply,BridgeResult.failure(error instanceof Failure?((Failure)error).code:"NETWORK_ERROR","Wi-Fi join did not complete."));}
        finally{if(input!=null)input.clear();}
    }
    private void mark(Pending pending,String code){if(!pending.finished&&pending.ended==null)pending.ended=code;}
    private void finish(Pending pending,String error,String configuration){
        if(pending.finished)return;
        if(pending.ended==null&&host.now()>=pending.deadline)mark(pending,"TIMEOUT");
        if(pending.timer!=null){Runnable timer=pending.timer;pending.timer=null;try{host.remove(timer);}catch(RuntimeException unknown){pending.cleanupUnknown=true;mark(pending,"NETWORK_ERROR");}}
        if(pending.cleanupUnknown)return; // Unknown timer retirement is not a physical completion ACK.
        pending.finished=true;synchronized(MizarWifiJoin.class){if(physical==pending)physical=null;if(task==pending)task=null;}
        String ended=pending.ended!=null?pending.ended:error;
        if(ended!=null||disposed||!host.alive()){deliver(pending.reply,BridgeResult.failure(ended!=null?ended:"CANCELLED","Wi-Fi join did not complete."));return;}
        deliver(pending.reply,BridgeResult.success(map("source",SOURCE,"scope","device-configuration","configuration",configuration,"persistence","os-managed","connection","not-verified","internet","not-verified","defaultRequestRouting","unchanged")));
    }
    /** Exact result only; no blanket dismissal or cancellation of other system screens. */
    boolean onActivityResult(int requestCode,int resultCode,Intent data){
        if(requestCode!=REQUEST_CODE||task==null||!task.launched||task.resultReceived)return false;Pending pending=task;pending.resultReceived=true;
        String configuration=null,error=null;
        if(resultCode==Activity.RESULT_CANCELED)error="CANCELLED";
        else if(resultCode!=Activity.RESULT_OK||data==null)error="NETWORK_ERROR";
        else try{ArrayList<Integer> values=data.getIntegerArrayListExtra(Settings.EXTRA_WIFI_NETWORK_RESULT_LIST);if(values==null||values.size()!=1)error="NETWORK_ERROR";else if(values.get(0)==Settings.ADD_WIFI_RESULT_SUCCESS)configuration="accepted";else if(values.get(0)==Settings.ADD_WIFI_RESULT_ALREADY_EXISTS)configuration="already-existing";else error="NETWORK_ERROR";}catch(RuntimeException malformed){error="NETWORK_ERROR";}
        finish(pending,error,configuration);return true;
    }
    // Pure result port used by lifecycle tests; the Android method above normalizes the real result.
    void completeResult(String configuration,String error){Pending pending=task;if(pending==null||pending.resultReceived)return;pending.resultReceived=true;if(configuration==null&&error==null||configuration!=null&&!configuration.equals("accepted")&&!configuration.equals("already-existing"))error="NETWORK_ERROR";finish(pending,error,configuration);}
    boolean pendingSystemUI(){return task!=null&&task.launched&&!task.resultReceived;}
    void dispose(){disposed=true;if(task!=null)mark(task,"CANCELLED");}
    private static final class AndroidHost implements Host {
        final Activity activity;final BooleanSupplier foreground,alive;final Launcher launcher;final Handler handler=new Handler(Looper.getMainLooper());
        AndroidHost(Activity activity,BooleanSupplier foreground,BooleanSupplier alive,Launcher launcher){this.activity=activity;this.foreground=foreground;this.alive=alive;this.launcher=launcher;}
        public boolean alive(){return activity!=null&&!activity.isDestroyed()&&!activity.isFinishing()&&alive.getAsBoolean();}
        public boolean foreground(){return alive()&&foreground.getAsBoolean();}
        public long now(){return android.os.SystemClock.elapsedRealtime();}
        public boolean available(){return Build.VERSION.SDK_INT>=30&&activity.getPackageManager().resolveActivity(new Intent(Settings.ACTION_WIFI_ADD_NETWORKS),0)!=null;}
        public boolean supportsWpa3()throws Failure{
            if(Build.VERSION.SDK_INT<29)return false;
            WifiManager manager=(WifiManager)activity.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            try{return manager!=null&&manager.isWpa3SaeSupported();}catch(SecurityException denied){throw new Failure("PERMISSION_DENIED");}catch(RuntimeException failed){throw new Failure("NETWORK_ERROR");}
        }
        public void launch(Input input,int code)throws Failure{
            if(Build.VERSION.SDK_INT<30)throw new Failure("UNSUPPORTED");
            WifiNetworkSuggestion.Builder builder=new WifiNetworkSuggestion.Builder().setSsid(input.ssid);if("wpa2-personal".equals(input.security))builder.setWpa2Passphrase(input.passphrase);else if("wpa3-personal".equals(input.security)){if(!supportsWpa3())throw new Failure("UNSUPPORTED");builder.setWpa3Passphrase(input.passphrase);}
            ArrayList<WifiNetworkSuggestion> configurations=new ArrayList<>();configurations.add(builder.build());Intent intent=new Intent(Settings.ACTION_WIFI_ADD_NETWORKS).putParcelableArrayListExtra(Settings.EXTRA_WIFI_NETWORK_LIST,configurations);
            try{launcher.launch(intent,code);}catch(ActivityNotFoundException absent){throw new Failure("UNSUPPORTED");}catch(SecurityException denied){throw new Failure("PERMISSION_DENIED");}
        }
        public boolean delay(Runnable work,int milliseconds){return handler.postDelayed(work,milliseconds);}
        public void remove(Runnable work){handler.removeCallbacks(work);}
    }
}
