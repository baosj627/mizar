package org.mizar.playground;

import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.wifi.WifiNetworkSpecifier;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import okhttp3.ConnectionPool;
import okhttp3.OkHttpClient;

/** User-confirmed, local-only network lease. No process binding, permission prompt, credentials journal or HTTP replacement. */
final class MizarWifiLocal {
    static final String SOURCE="android-local-wifi";
    static final List<String> OPERATIONS=Collections.unmodifiableList(Arrays.asList("getWifiLocalCapabilities","requestWifiLocalConnection","getWifiLocalState","closeWifiLocalConnection","cancelWifiLocalConnection","wifiLocalSocketConnect","wifiLocalSocketSend","wifiLocalSocketClose","wifiLocalSocketDispose"));
    interface BoundSockets {Map<String,Object> invoke(String action,Map<String,Object> input);boolean close();}
    interface Listener {void available(Object network);void unavailable();void lost(Object network);}
    interface Host {
        boolean alive();boolean foreground();boolean available();boolean permission();long now();
        Object callback(Listener listener);void request(Input input,Object callback);void unregister(Object callback);
        boolean delay(Runnable work,int timeout);void remove(Runnable work);BoundSockets sockets(Object network);
    }
    static final class Failure extends Exception {final String code;Failure(String code){super("App-local Wi-Fi did not complete.");this.code=code;}}
    static final class Input {final String id;final int timeout;String ssid,security,password;Input(String id,int timeout,String ssid,String security,String password){this.id=id;this.timeout=timeout;this.ssid=ssid;this.security=security;this.password=password;}void clear(){ssid=null;security=null;password=null;}}
    private static Lease physical;
    private final Host host;private Lease lease;private boolean disposed;
    private static final class Lease {
        final MizarWifiLocal owner;final String id;final BridgeResult.Once reply;final long deadline;
        Object callback,network;BoundSockets sockets;Runnable timer;String state="requesting",reason;
        boolean entered,unregistered,timerRemoved,unknown,retired,replied,socketRetirementTaken;String terminal="closed";
        Lease(MizarWifiLocal owner,Input input,BridgeResult.Once reply){this.owner=owner;id=input.id;deadline=owner.host.now()+input.timeout;this.reply=reply;}
    }
    MizarWifiLocal(Activity activity,BooleanSupplier foreground,BooleanSupplier alive,Consumer<Runnable> delivery,Consumer<Map<String,Object>> events){this(new AndroidHost(activity,foreground,alive,delivery,events));}
    MizarWifiLocal(Host host){this.host=host;}
    static boolean handles(String action){return OPERATIONS.contains(action);}
    static boolean supported(){return Build.VERSION.SDK_INT>=29;}
    private static Map<String,Object> map(Object... pairs){Map<String,Object> value=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)value.put((String)pairs[i],pairs[i+1]);return value;}
    private static void keys(Map<String,Object> raw,String... allowed)throws Failure {if(raw==null||raw.size()!=allowed.length||!raw.keySet().equals(new HashSet<>(Arrays.asList(allowed))))throw new Failure("INVALID_ARGUMENT");}
    private static String id(Object value)throws Failure{if(!(value instanceof String)||!((String)value).matches("[A-Za-z0-9_.:-]{1,128}"))throw new Failure("INVALID_ARGUMENT");return(String)value;}
    static Input normalize(Map<String,Object> raw)throws Failure {
        if(raw==null)throw new Failure("INVALID_ARGUMENT");String security=(String)(raw.get("security") instanceof String?raw.get("security"):"");
        if("open".equals(security))keys(raw,"requestId","timeout","ssid","security");else if("wpa2-personal".equals(security))keys(raw,"requestId","timeout","ssid","security","passphrase");else throw new Failure("INVALID_ARGUMENT");
        String identifier=id(raw.get("requestId"));Object number=raw.get("timeout"),ssid=raw.get("ssid"),password=raw.get("passphrase");
        if(!(number instanceof Number)||!Double.isFinite(((Number)number).doubleValue())||((Number)number).doubleValue()!=((Number)number).intValue()||((Number)number).intValue()<1||((Number)number).intValue()>300000)throw new Failure("INVALID_ARGUMENT");
        if(!(ssid instanceof String)||((String)ssid).isEmpty()||((String)ssid).getBytes(StandardCharsets.UTF_8).length>32||((String)ssid).matches("(?s).*[\\x00-\\x1f\\x7f-\\x9f\\u2028\\u2029].*"))throw new Failure("INVALID_ARGUMENT");
        String name=(String)ssid;for(int i=0;i<name.length();i++){char c=name.charAt(i);if(Character.isHighSurrogate(c)){if(++i>=name.length()||!Character.isLowSurrogate(name.charAt(i)))throw new Failure("INVALID_ARGUMENT");}else if(Character.isLowSurrogate(c))throw new Failure("INVALID_ARGUMENT");}
        if("wpa2-personal".equals(security)&&(!(password instanceof String)||!((String)password).matches("[\\x20-\\x7e]{8,63}")))throw new Failure("INVALID_ARGUMENT");
        return new Input(identifier,((Number)number).intValue(),name,security,(String)password);
    }
    private static void reply(BridgeResult.Once reply,Map<String,Object> value){try{reply.complete(value);}catch(RuntimeException ignored){}}
    private static Map<String,Object> state(Lease task){return map("source",SOURCE,"scope","app-local","state",task.unknown?"unknown":task.state,"internet","not-verified","defaultRequestRouting","unchanged");}
    private Map<String,Object> capabilities(){boolean yes=!disposed&&host.alive()&&host.available();return map("source",SOURCE,"scope","app-local","request",yes,"getState",yes,"close",yes,"socket",yes,"internet","not-verified","defaultRequestRouting","unchanged");}
    synchronized void invoke(String action,Map<String,Object> raw,BridgeResult.Once done){
        Input input=null;Lease begun=null;
        try {
            if(!handles(action))throw new Failure("UNSUPPORTED");
            if("getWifiLocalCapabilities".equals(action)){keys(raw);if(disposed)throw new Failure("CANCELLED");reply(done,BridgeResult.success(capabilities()));return;}
            if("requestWifiLocalConnection".equals(action)){
                input=normalize(raw);if(disposed||!host.alive()||!host.foreground())throw new Failure("CANCELLED");if(!host.available())throw new Failure("UNSUPPORTED");if(!host.permission())throw new Failure("PERMISSION_DENIED");
                Lease task=new Lease(this,input,done);synchronized(MizarWifiLocal.class){if(physical!=null)throw new Failure("RESOURCE_EXHAUSTED");physical=task;lease=task;}begun=task;
                task.callback=host.callback(new Listener(){public void available(Object network){onAvailable(task,network);}public void unavailable(){onUnavailable(task);}public void lost(Object network){onLost(task,network);}});
                task.timer=()->cancel(task,"TIMEOUT","closed");if(!host.delay(task.timer,input.timeout)){cancel(task,"NETWORK_ERROR","closed");return;}
                task.entered=true;
                try{host.request(input,task.callback);}catch(SecurityException known){task.entered=false;cancel(task,"PERMISSION_DENIED","closed");}catch(RuntimeException unknown){task.unknown=true;cancel(task,"NETWORK_ERROR","closed");}
                return;
            }
            if("cancelWifiLocalConnection".equals(action)){keys(raw,"requestId");String identifier=id(raw.get("requestId"));if(lease!=null&&lease.id.equals(identifier))cancel(lease,"CANCELLED","closed");reply(done,BridgeResult.success(null));return;}
            Object rawId=raw==null?null:raw.get("connectionId");String identifier=id(rawId);Lease task=lease;if(task==null||!task.id.equals(identifier))throw new Failure("INVALID_ARGUMENT");
            if("getWifiLocalState".equals(action)){keys(raw,"connectionId");reply(done,BridgeResult.success(state(task)));return;}
            if("closeWifiLocalConnection".equals(action)){keys(raw,"connectionId");cancel(task,"CANCELLED","closed");if(!task.retired)throw new Failure("NETWORK_ERROR");Map<String,Object> result=state(task);result.put("closed",true);reply(done,BridgeResult.success(result));return;}
            if(disposed||task.retired||task.unknown||!"available".equals(task.state)||task.sockets==null)throw new Failure("CANCELLED");
            Map<String,Object> socket=new LinkedHashMap<>(raw);socket.remove("connectionId");String operation="socket"+action.substring("wifiLocalSocket".length());
            // This leaf never permits cleartext, even a Debug localhost exception.
            if(operation.equals("socketConnect")&&(!(socket.get("url") instanceof String)||!((String)socket.get("url")).startsWith("wss://")))throw new Failure("INVALID_ARGUMENT");
            reply(done,task.sockets.invoke(operation,socket));
        }catch(Exception error){if(begun!=null){if(begun.entered)begun.unknown=true;cancel(begun,error instanceof Failure?((Failure)error).code:"NETWORK_ERROR","closed");}else reply(done,BridgeResult.failure(error instanceof Failure?((Failure)error).code:"NETWORK_ERROR","App-local Wi-Fi operation did not complete."));}
        finally{if(input!=null)input.clear();}
    }
    private synchronized void onAvailable(Lease task,Object network){
        if(task.retired)return;if(task!=lease||disposed||task.reason!=null||task.unknown||!host.alive()||host.now()>=task.deadline){cancel(task,task.reason==null?"CANCELLED":task.reason,"closed");return;}
        if(task.network!=null){if(task.network!=network)cancel(task,"NETWORK_ERROR","lost");return;}
        task.network=network;
        try{task.sockets=host.sockets(network);if(task.sockets==null)throw new IllegalStateException();removeTimer(task);if(task.unknown){cancel(task,"NETWORK_ERROR","closed");return;}task.state="available";Map<String,Object> receipt=state(task);receipt.put("connectionId",task.id);task.replied=true;reply(task.reply,BridgeResult.success(receipt));}
        catch(RuntimeException unknown){task.unknown=true;cancel(task,"NETWORK_ERROR","closed");}
    }
    private synchronized void onUnavailable(Lease task){if(task.retired)return;cancel(task,"NETWORK_ERROR","closed");}
    private synchronized void onLost(Lease task,Object network){if(task.retired||task.network!=network)return;cancel(task,"NETWORK_ERROR","lost");}
    private void removeTimer(Lease task){if(task.timerRemoved)return;task.timerRemoved=true;try{if(task.timer!=null)host.remove(task.timer);}catch(RuntimeException unknown){task.unknown=true;}}
    private synchronized void cancel(Lease task,String reason,String terminal){
        if(task.retired)return;if(task.reason==null)task.reason=reason;task.terminal="lost".equals(task.terminal)?"lost":terminal;task.state="closing";removeTimer(task);
        if(!task.socketRetirementTaken){task.socketRetirementTaken=true;try{if(task.sockets!=null&&!task.sockets.close())task.unknown=true;}catch(RuntimeException unknown){task.unknown=true;}}
        if(!task.unregistered){task.unregistered=true;try{if(task.entered&&task.callback!=null)host.unregister(task.callback);}catch(RuntimeException unknown){task.unknown=true;}}
        if(task.unknown){task.state="unknown";if(!task.replied){task.replied=true;reply(task.reply,BridgeResult.failure(task.reason,"App-local Wi-Fi physical retirement is unknown."));}return;}
        task.retired=true;task.state=task.terminal;task.network=null;task.callback=null;task.sockets=null;
        synchronized(MizarWifiLocal.class){if(physical==task)physical=null;}
        if(!task.replied){task.replied=true;reply(task.reply,BridgeResult.failure(task.reason,"App-local Wi-Fi operation did not complete."));}
    }
    synchronized void background(){if(lease!=null)cancel(lease,"CANCELLED","closed");}
    synchronized void dispose(){disposed=true;if(lease!=null)cancel(lease,"CANCELLED","closed");}
    private static final class AndroidHost implements Host {
        final Activity activity;final BooleanSupplier foreground,alive;final Consumer<Runnable> delivery;final Consumer<Map<String,Object>> events;final Handler handler=new Handler(Looper.getMainLooper());final ConnectivityManager manager;
        AndroidHost(Activity activity,BooleanSupplier foreground,BooleanSupplier alive,Consumer<Runnable> delivery,Consumer<Map<String,Object>> events){this.activity=activity;this.foreground=foreground;this.alive=alive;this.delivery=delivery;this.events=events;manager=(ConnectivityManager)activity.getApplicationContext().getSystemService(Context.CONNECTIVITY_SERVICE);}
        public boolean alive(){return alive.getAsBoolean()&&!activity.isFinishing()&&!activity.isDestroyed();}public boolean foreground(){return alive()&&foreground.getAsBoolean();}public boolean available(){return Build.VERSION.SDK_INT>=29&&manager!=null;}public long now(){return android.os.SystemClock.elapsedRealtime();}
        public boolean permission(){return activity.checkSelfPermission("android.permission.ACCESS_FINE_LOCATION")==PackageManager.PERMISSION_GRANTED&&(Build.VERSION.SDK_INT<33||activity.checkSelfPermission("android.permission.NEARBY_WIFI_DEVICES")==PackageManager.PERMISSION_GRANTED);}
        public Object callback(Listener listener){return new ConnectivityManager.NetworkCallback(){@Override public void onAvailable(Network network){listener.available(network);}@Override public void onUnavailable(){listener.unavailable();}@Override public void onLost(Network network){listener.lost(network);}};}
        public void request(Input input,Object callback){WifiNetworkSpecifier.Builder wifi=new WifiNetworkSpecifier.Builder().setSsid(input.ssid);if("wpa2-personal".equals(input.security))wifi.setWpa2Passphrase(input.password);NetworkRequest request=new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).setNetworkSpecifier(wifi.build()).build();manager.requestNetwork(request,(ConnectivityManager.NetworkCallback)callback,handler,input.timeout);}
        public void unregister(Object callback){manager.unregisterNetworkCallback((ConnectivityManager.NetworkCallback)callback);}
        public boolean delay(Runnable work,int timeout){return handler.postDelayed(work,timeout);}public void remove(Runnable work){handler.removeCallbacks(work);}
        public BoundSockets sockets(Object value){Network network=(Network)value;
            // New private pool: no preexisting/default-route connection can be reused.
            OkHttpClient client=new OkHttpClient.Builder().socketFactory(network.getSocketFactory()).dns(hostname->Arrays.asList(network.getAllByName(hostname))).connectionPool(new ConnectionPool()).retryOnConnectionFailure(false).followRedirects(false).followSslRedirects(false).readTimeout(0,java.util.concurrent.TimeUnit.MILLISECONDS).build();
            MizarSockets sockets=new MizarSockets(false,client,delivery,events);return new BoundSockets(){public Map<String,Object> invoke(String action,Map<String,Object> input){return sockets.invoke(action,input);}public boolean close(){return sockets.closeOwned();}};
        }
    }
}
