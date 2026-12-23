package org.mizar.playground;
import android.app.*;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.*;
import android.view.*;
import org.json.*;
import java.util.*;
import java.util.function.*;

/** Public OS signals only. No gallery access, foreground blocking or private
 * screenshot hacks; the white background cover is not a security boundary. */
final class MizarScreenPrivacy {
    static final List<String> OPERATIONS=Arrays.asList("getScreenPrivacyCapabilities","getScreenCaptureState","startScreenPrivacyListener","stopScreenPrivacyListener","configureBackgroundPrivacyMask");
    private final Activity activity;private final BooleanSupplier foreground;private final Consumer<Map<String,Object>> emit;private final Handler main=new Handler(Looper.getMainLooper());
    private final Map<String,Runnable> watches=new HashMap<>();private final Set<String> masks=new HashSet<>();private boolean disposed,paused;
    private Cover cover;
    private static final Map<Window,Cover> COVERS=new WeakHashMap<>();
    private static final class Cover {final Window window;final View view;final Set<MizarScreenPrivacy> owners=new HashSet<>();Cover(Activity activity){window=activity.getWindow();view=new View(activity);view.setBackgroundColor(Color.WHITE);view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);view.setClickable(true);}}
    private final Application.ActivityLifecycleCallbacks lifecycle=new Application.ActivityLifecycleCallbacks(){
      public void onActivityPaused(Activity a){if(a==activity){paused=true;syncCover();}}public void onActivityResumed(Activity a){if(a==activity){paused=false;syncCover();}}
      public void onActivityDestroyed(Activity a){if(a==activity)dispose();}public void onActivityCreated(Activity a,Bundle b){}public void onActivityStarted(Activity a){}public void onActivityStopped(Activity a){}public void onActivitySaveInstanceState(Activity a,Bundle b){}
    };
    MizarScreenPrivacy(Activity activity,BooleanSupplier foreground,Consumer<Map<String,Object>> emit){this.activity=activity;this.foreground=foreground;this.emit=emit;activity.getApplication().registerActivityLifecycleCallbacks(lifecycle);}
    static boolean handles(String action){return OPERATIONS.contains(action);}
    private static Map<String,Object> map(Object...pairs){Map<String,Object> out=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)out.put((String)pairs[i],pairs[i+1]);return out;}
    private boolean permission(String name){return activity.getPackageManager().checkPermission(name,activity.getPackageName())==PackageManager.PERMISSION_GRANTED;}
    private boolean screenshots(){return Build.VERSION.SDK_INT>=34&&permission("android.permission.DETECT_SCREEN_CAPTURE");}
    private boolean recording(){return Build.VERSION.SDK_INT>=35&&permission("android.permission.DETECT_SCREEN_RECORDING")&&activity.getSystemService(Context.WINDOW_SERVICE) instanceof WindowManager;}
    private Map<String,Object> capabilities(){boolean shots=screenshots(),capture=recording();return map("source","android-window","screenshotEvents",shots,"captureState",capture,"captureEvents",capture,"backgroundMask",activity.getWindow()!=null,"screenshotScope",shots?"activity":null,"captureScope",capture?"application-recording":null,"captureIncludesMirroring",false,"screenshotPrevention",false);}
    private Map<String,Object> state(boolean captured){return map("source","android-window","captured",captured,"scope","application-recording","includesMirroring",false);}
    private void publish(String id,Map<String,Object> event){if(disposed||!watches.containsKey(id)||!foreground.getAsBoolean())return;try{emit.accept(map("subscriptionId",id,"event",event));}catch(RuntimeException ignored){}}
    void invoke(String action,JSONObject args,BridgeResult.Once done){if(Looper.myLooper()!=Looper.getMainLooper()){main.post(()->invoke(action,args,done));return;}try{
      if(disposed&&!"stopScreenPrivacyListener".equals(action)&&!"configureBackgroundPrivacyMask".equals(action)){done.complete(BridgeResult.failure("CANCELLED","Screen owner retired."));return;}
      if("getScreenPrivacyCapabilities".equals(action)){keys(args);done.complete(BridgeResult.success(capabilities()));return;}
      if("getScreenCaptureState".equals(action)){keys(args);if(!recording()){done.complete(BridgeResult.failure("UNSUPPORTED","Screen recording state is unavailable."));return;}if(!foreground.getAsBoolean()){done.complete(BridgeResult.failure("CANCELLED","Screen owner is not foreground."));return;}done.complete(BridgeResult.success(state(Api35.query(activity))));return;}
      if("configureBackgroundPrivacyMask".equals(action)){keys(args,"ownerId","enabled");String id=identifier(args.opt("ownerId"));Object enabled=args.opt("enabled");if(!(enabled instanceof Boolean))throw new JSONException("Enabled");if((Boolean)enabled){if(disposed||!foreground.getAsBoolean()){done.complete(BridgeResult.failure("CANCELLED","Screen owner is not foreground."));return;}if(!masks.contains(id)&&masks.size()>=16){done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","Background mask owner quota reached."));return;}masks.add(id);}else masks.remove(id);syncCover();done.complete(BridgeResult.success(map("configured",true,"enabled",enabled,"source","android-window","behavior","background-overlay","screenshotPrevention",false)));return;}
      if("stopScreenPrivacyListener".equals(action)){keys(args,"subscriptionId");remove(identifier(args.opt("subscriptionId")));done.complete(BridgeResult.success(null));return;}
      if(!"startScreenPrivacyListener".equals(action))throw new JSONException("Action");keys(args,"subscriptionId","kind");String id=identifier(args.opt("subscriptionId"));Object kind=args.opt("kind");if(!Arrays.asList("screenshot","capture").contains(kind))throw new JSONException("Kind");if(!foreground.getAsBoolean()){done.complete(BridgeResult.failure("CANCELLED","Screen owner is not foreground."));return;}if(watches.containsKey(id)||watches.size()>=32){done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","Screen event listener quota reached."));return;}
      boolean shots="screenshot".equals(kind);if(shots?!screenshots():!recording()){done.complete(BridgeResult.failure("UNSUPPORTED","OS screen signal is unavailable."));return;}
      // Placeholder permits an OS's synchronous initial callback without ever
      // acknowledging an absent physical registration.
      watches.put(id,()->{});try{Runnable stop=shots?Api34.start(activity,()->publish(id,map("kind","screenshot","source","android-window","scope","activity"))):Api35.start(activity,captured->{Map<String,Object> event=state(captured);event.put("kind","capture");publish(id,event);});watches.put(id,stop);}catch(RuntimeException failure){watches.remove(id);throw failure;}done.complete(BridgeResult.success(null));
    }catch(JSONException invalid){done.complete(BridgeResult.failure("INVALID_ARGUMENT","Invalid screen privacy request."));}catch(SecurityException denied){done.complete(BridgeResult.failure("PERMISSION_DENIED","Screen signal declaration was denied."));}catch(RuntimeException failure){done.complete(BridgeResult.failure("SYSTEM_ERROR","Screen privacy operation failed."));}}
    private static void keys(JSONObject args,String...keys)throws JSONException{if(args.length()!=keys.length)throw new JSONException("Fields");List<String> allowed=Arrays.asList(keys);for(Iterator<String> names=args.keys();names.hasNext();)if(!allowed.contains(names.next()))throw new JSONException("Fields");}
    private static String identifier(Object value)throws JSONException{if(!(value instanceof String)||!((String)value).matches("[A-Za-z0-9_.:-]{1,160}"))throw new JSONException("Id");return (String)value;}
    private void remove(String id){Runnable stop=watches.get(id);if(stop!=null){stop.run();watches.remove(id);}}
    private void syncCover(){Window window=activity.getWindow();if(window==null)return;if(!masks.isEmpty()&&!disposed){if(cover==null){cover=COVERS.get(window);if(cover==null){cover=new Cover(activity);COVERS.put(window,cover);}cover.owners.add(this);}}else if(cover!=null){cover.owners.remove(this);}
      if(cover==null)return;boolean show=false;for(MizarScreenPrivacy owner:cover.owners)if(owner.paused&&!owner.disposed&&!owner.masks.isEmpty())show=true;
      ViewGroup root=window.getDecorView() instanceof ViewGroup?(ViewGroup)window.getDecorView():null;if(root!=null){if(show){if(cover.view.getParent()==null)root.addView(cover.view,new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT));cover.view.bringToFront();}else if(cover.view.getParent() instanceof ViewGroup)((ViewGroup)cover.view.getParent()).removeView(cover.view);}
      if(cover.owners.isEmpty()){COVERS.remove(window);cover=null;}}
    void dispose(){if(disposed)return;disposed=true;for(String id:new ArrayList<>(watches.keySet())){try{remove(id);}catch(RuntimeException ignored){/* OS owner destruction also unregisters; keep no new listener. */}}masks.clear();syncCover();activity.getApplication().unregisterActivityLifecycleCallbacks(lifecycle);}
    // Nested API classes prevent old Android verifiers loading new callbacks.
    private static class Api34 {static Runnable start(Activity activity,Runnable event){Activity.ScreenCaptureCallback callback=event::run;activity.registerScreenCaptureCallback(activity.getMainExecutor(),callback);return ()->activity.unregisterScreenCaptureCallback(callback);}}
    private static class Api35 {static WindowManager manager(Activity activity){return (WindowManager)activity.getSystemService(Context.WINDOW_SERVICE);}static Runnable start(Activity activity,Consumer<Boolean> event){WindowManager manager=manager(activity);Consumer<Integer> callback=value->event.accept(value==WindowManager.SCREEN_RECORDING_STATE_VISIBLE);int value=manager.addScreenRecordingCallback(activity.getMainExecutor(),callback);event.accept(value==WindowManager.SCREEN_RECORDING_STATE_VISIBLE);return ()->manager.removeScreenRecordingCallback(callback);}static boolean query(Activity activity){WindowManager manager=manager(activity);Consumer<Integer> callback=value->{};int result=manager.addScreenRecordingCallback(activity.getMainExecutor(),callback);manager.removeScreenRecordingCallback(callback);return result==WindowManager.SCREEN_RECORDING_STATE_VISIBLE;}}
}
