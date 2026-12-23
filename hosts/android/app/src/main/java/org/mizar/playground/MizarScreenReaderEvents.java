package org.mizar.playground;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.view.accessibility.AccessibilityManager;
import java.util.*;
import java.util.function.Consumer;
import org.json.JSONObject;

/** Actual OS accessibility invalidations only. Android cannot identify an
 * exact reader; getAccessibilityInfo retains screenReaderEnabled:null. */
final class MizarScreenReaderEvents {
  static final List<String> OPERATIONS=Arrays.asList("startScreenReaderListener","stopScreenReaderListener");
  private static final Set<MizarScreenReaderEvents> PHYSICAL=new HashSet<>();
  private final AccessibilityManager manager;private final Consumer<Map<String,Object>> emit;private final Handler main=new Handler(Looper.getMainLooper());
  private final Set<String> subscriptions=new LinkedHashSet<>();
  private AccessibilityManager.AccessibilityStateChangeListener enabled;
  private AccessibilityManager.TouchExplorationStateChangeListener touch;
  private boolean disposed,unknown,enabledTaken,touchTaken,removalTaken;private long sequence,generation;
  MizarScreenReaderEvents(Context context,Consumer<Map<String,Object>> emit){Object service=context==null?null:context.getApplicationContext().getSystemService(Context.ACCESSIBILITY_SERVICE);this.manager=service instanceof AccessibilityManager?(AccessibilityManager)service:null;this.emit=emit;}
  boolean available(){return !disposed&&!unknown&&manager!=null&&emit!=null;}
  void invoke(String action,String raw,BridgeResult.Once reply){
    if(Looper.myLooper()!=Looper.getMainLooper()){main.post(()->invoke(action,raw,reply));return;}
    try{
      if(raw==null||raw.length()>512)throw new IllegalArgumentException();JSONObject args=new JSONObject(raw);Object value=args.opt("subscriptionId");
      if(args.length()!=1||!(value instanceof String)||!((String)value).matches("[A-Za-z0-9._:-]{1,128}"))throw new IllegalArgumentException();String id=(String)value;
      if("stopScreenReaderListener".equals(action)){subscriptions.remove(id);reply.complete(subscriptions.isEmpty()&&!retire()?BridgeResult.failure("SYSTEM_ERROR","Original reader observer retirement remains unknown."):BridgeResult.success(null));return;}
      if(!"startScreenReaderListener".equals(action))throw new IllegalArgumentException();
      if(!available()){reply.complete(BridgeResult.failure(disposed?"CANCELLED":"UNSUPPORTED","Actual reader event source is unavailable."));return;}
      if(!subscriptions.contains(id)&&subscriptions.size()>=32){reply.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","Reader listener quota exceeded."));return;}
      if(enabled==null&&touch==null){
        synchronized(PHYSICAL){if(PHYSICAL.size()>=32){reply.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","Original physical reader observers remain owned."));return;}PHYSICAL.add(this);}
        long captured=++generation;subscriptions.add(id);removalTaken=false;
        enabled=valueIgnored->changed(captured);touch=valueIgnored->changed(captured);
        // The one-argument methods are API14/API19 and use the process main
        // handler. Handler overloads require API26, beyond the App minimum23.
        try{enabledTaken=true;manager.addAccessibilityStateChangeListener(enabled);touchTaken=true;manager.addTouchExplorationStateChangeListener(touch);}
        catch(RuntimeException failure){unknown=true;subscriptions.remove(id);retire();reply.complete(BridgeResult.failure("SYSTEM_ERROR","Original reader registration did not complete."));return;}
      }else subscriptions.add(id);
      reply.complete(BridgeResult.success(null));
    }catch(Exception invalid){reply.complete(BridgeResult.failure("INVALID_ARGUMENT","Invalid reader listener reference."));}
  }
  private void changed(long captured){
    if(Looper.myLooper()!=Looper.getMainLooper()){main.post(()->changed(captured));return;}
    if(disposed||unknown||generation!=captured||subscriptions.isEmpty())return;long observed=System.currentTimeMillis(),serial=++sequence;
    for(String id:new ArrayList<>(subscriptions)){if(disposed||unknown||!subscriptions.contains(id))continue;Map<String,Object> packet=new LinkedHashMap<>();packet.put("subscriptionId",id);packet.put("source","android-accessibility");packet.put("sequence",serial);packet.put("timestamp",observed);try{emit.accept(packet);}catch(RuntimeException ignored){}}
  }
  private boolean retire(){
    if(enabled==null&&touch==null)return !unknown;if(removalTaken)return !unknown;removalTaken=true;generation++;boolean settled=true;
    // Both actual removal results (removed / already absent) confirm absence.
    // Exceptions remain unknown and keep the exact source in PHYSICAL.
    if(enabledTaken)try{manager.removeAccessibilityStateChangeListener(enabled);enabledTaken=false;enabled=null;}catch(RuntimeException failure){settled=false;}
    else enabled=null;
    if(touchTaken)try{manager.removeTouchExplorationStateChangeListener(touch);touchTaken=false;touch=null;}catch(RuntimeException failure){settled=false;}
    else touch=null;
    unknown=!settled;if(settled)synchronized(PHYSICAL){PHYSICAL.remove(this);}return settled;
  }
  void dispose(){if(Looper.myLooper()!=Looper.getMainLooper()){main.post(this::dispose);return;}disposed=true;subscriptions.clear();retire();}
}
