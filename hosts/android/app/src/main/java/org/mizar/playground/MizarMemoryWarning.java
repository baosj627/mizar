package org.mizar.playground;
import android.content.ComponentCallbacks2;
import android.content.Context;
import android.content.res.Configuration;
import android.os.Build;
import java.util.*;
import java.util.function.Consumer;
import org.json.JSONObject;

/** Only actual callbacks of this application process. API34 removed pressure
 * delivery; UI_HIDDEN/BACKGROUND are not substituted for memory warnings. */
final class MizarMemoryWarning {
  static final List<String> OPERATIONS=Arrays.asList("getMemoryWarningCapabilities","startMemoryWarningListener","stopMemoryWarningListener");
  private static final Set<MizarMemoryWarning> PHYSICAL=new HashSet<>();
  private final Context context;private final Consumer<Map<String,Object>> emit;
  private final Set<String> subscriptions=new LinkedHashSet<>();
  private ComponentCallbacks2 observer;
  private boolean disposed,registered,startTaken,stopTaken,unknown;private long sequence;
  MizarMemoryWarning(Context host,Consumer<Map<String,Object>> emit){this.context=host==null?null:host.getApplicationContext();this.emit=emit;}
  private boolean supported(){return !disposed&&context!=null&&emit!=null&&Build.VERSION.SDK_INT>=23&&Build.VERSION.SDK_INT<34&&!unknown;}
  void invoke(String action,String raw,BridgeResult.Once reply){
    try{
      if(raw==null||raw.length()>512)throw new IllegalArgumentException();JSONObject args=new JSONObject(raw);
      if("getMemoryWarningCapabilities".equals(action)){if(args.length()!=0)throw new IllegalArgumentException();boolean can=supported();Map<String,Object> result=new LinkedHashMap<>();result.put("subscribe",can);result.put("source",can?"android-component-callbacks":null);reply.complete(BridgeResult.success(result));return;}
      if(args.length()!=1||!args.has("subscriptionId")||!(args.opt("subscriptionId") instanceof String)||!args.getString("subscriptionId").matches("[A-Za-z0-9._:-]{1,128}"))throw new IllegalArgumentException();String id=args.getString("subscriptionId");
      if("stopMemoryWarningListener".equals(action)){subscriptions.remove(id);if(subscriptions.isEmpty()&&!retire()){reply.complete(BridgeResult.failure("SYSTEM_ERROR","Memory observer retirement remains unknown."));return;}reply.complete(BridgeResult.success(null));return;}
      if(!"startMemoryWarningListener".equals(action))throw new IllegalArgumentException();
      if(!supported()){reply.complete(BridgeResult.failure(disposed?"CANCELLED":"UNSUPPORTED","Actual pressure callbacks are unavailable on this OS."));return;}
      if(!subscriptions.contains(id)&&subscriptions.size()>=32){reply.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","Memory observer quota exceeded."));return;}
      if(!registered){
        synchronized(PHYSICAL){if(PHYSICAL.size()>=32&&!PHYSICAL.contains(this)){reply.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","Physical memory observers remain owned."));return;}PHYSICAL.add(this);}
        subscriptions.add(id);startTaken=true;observer=new ComponentCallbacks2(){
          public void onTrimMemory(int level){if(observer==this&&level>=5&&level<20)warning(level);}
          public void onLowMemory(){if(observer==this)warning(null);}
          public void onConfigurationChanged(Configuration configuration){}
        };
        try{context.registerComponentCallbacks(observer);registered=true;stopTaken=false;}catch(RuntimeException failure){unknown=true;subscriptions.remove(id);reply.complete(BridgeResult.failure("SYSTEM_ERROR","Memory observer registration remains unknown."));return;}
      }else subscriptions.add(id);
      reply.complete(BridgeResult.success(null));
    }catch(Exception error){reply.complete(BridgeResult.failure("INVALID_ARGUMENT","Invalid memory observer request."));}
  }
  private boolean retire(){
    if(!startTaken)return true;if(stopTaken)return !unknown;
    stopTaken=true;
    try{context.unregisterComponentCallbacks(observer);observer=null;registered=false;startTaken=false;unknown=false;synchronized(PHYSICAL){PHYSICAL.remove(this);}return true;}
    catch(RuntimeException failure){unknown=true;return false;}
  }
  private void warning(Integer raw){
    if(disposed||unknown||context==null||Build.VERSION.SDK_INT>=34||subscriptions.isEmpty())return;
    String level=raw==null?null:raw>=15?"critical":raw>=10?"low":"moderate";long observed=System.currentTimeMillis(),serial=++sequence;
    for(String id:new ArrayList<>(subscriptions)){
      if(disposed||unknown||!subscriptions.contains(id))continue;
      Map<String,Object> value=new LinkedHashMap<>();value.put("subscriptionId",id);value.put("source","android-component-callbacks");value.put("level",level);value.put("rawLevel",raw);value.put("sequence",serial);value.put("timestamp",observed);
      try{emit.accept(value);}catch(RuntimeException ignored){/* Consumers cannot change source ownership. */}
    }
  }
  void dispose(){disposed=true;subscriptions.clear();retire();}
}
