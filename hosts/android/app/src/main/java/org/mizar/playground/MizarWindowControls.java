package org.mizar.playground;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.view.*;
import org.json.JSONObject;
import java.lang.ref.WeakReference;
import java.util.*;

/** Public Window APIs only; no default layout/manifest/cutout changes. */
final class MizarWindowControls {
    static final List<String> OPERATIONS=MizarWindowControlPolicy.OPERATIONS;
    private static final Map<MainActivity,MizarWindowControlPolicy.Engine> ENGINES=new WeakHashMap<>();
    private final MizarWindowControlPolicy.Owner owner;private final Port port;
    MizarWindowControls(MainActivity activity){MizarWindowControlPolicy.Engine engine=ENGINES.get(activity);if(engine==null){engine=new MizarWindowControlPolicy.Engine(new Port(activity));ENGINES.put(activity,engine);}port=(Port)engine.port;owner=engine.owner();}
    static void background(MainActivity activity){MizarWindowControlPolicy.Engine engine=ENGINES.get(activity);if(engine!=null)engine.background();}
    static void retire(MainActivity activity){MizarWindowControlPolicy.Engine engine=ENGINES.remove(activity);if(engine!=null)engine.background();}
    void dispose(){owner.dispose();}
    Map<String,Object> perform(String action,String json){try{
        if(json==null||json.length()>4096||!MizarSecureStoragePolicy.validWire(json))throw new MizarWindowControlPolicy.Failure("INVALID_ARGUMENT");Map<String,Object> args=object(new JSONObject(json));if(!OPERATIONS.contains(action))throw new MizarWindowControlPolicy.Failure("UNSUPPORTED");if(!port.alive())throw new MizarWindowControlPolicy.Failure("CANCELLED");
        if(Arrays.asList("getWindowControlCapabilities","getSystemBars","getScreenOrientation").contains(action)){MizarWindowControlPolicy.exact(args);return BridgeResult.success("getWindowControlCapabilities".equals(action)?capabilities():"getSystemBars".equals(action)?systemBars():orientation());}
        String id=MizarWindowControlPolicy.id(args.get("ownerId"));if("setSystemBars".equals(action)){owner.setBars(id,MizarWindowControlPolicy.barFields(args));return BridgeResult.success(receipt("requested",true));}
        if("lockScreenOrientation".equals(action)){MizarWindowControlPolicy.exact(args,"ownerId","orientation");Object direction=args.get("orientation");if(!Arrays.asList("portrait","landscape").contains(direction))throw new MizarWindowControlPolicy.Failure("INVALID_ARGUMENT");owner.lock(id,(String)direction);return BridgeResult.success(receipt("requested",true));}
        MizarWindowControlPolicy.exact(args,"ownerId");return BridgeResult.success(receipt("restored",owner.restore(id,"restoreSystemBars".equals(action))));
    }catch(MizarWindowControlPolicy.Failure error){return BridgeResult.failure(error.code,"Owned window control did not complete.");}catch(Exception error){return BridgeResult.failure("SYSTEM_ERROR","Owned window control did not complete.");}}
    private Map<String,Object> receipt(String field,boolean value){return map(field,value,"scope","window","source","android-window");}
    private Map<String,Object> capabilities(){Map<String,Object> result=map("scope","window","source","android-window","edgeToEdge","host-managed");result.put("systemBars",map("statusBar",barCapabilities("statusBar"),"navigationBar",barCapabilities("navigationBar")));List<String> modes=new ArrayList<>();for(String mode:Arrays.asList("portrait","landscape"))if(port.supportsOrientation(mode))modes.add(mode);result.put("orientation",map("policies",modes,"immediateRotation",port.immediateRotation()));return result;}
    private Map<String,Object> barCapabilities(String name){return map("styles",port.supported(name+".style")?Arrays.asList("light","dark"):Collections.emptyList(),"visibility",port.supported(name+".hidden"),"color",port.supported(name+".color"));}
    private Map<String,Object> systemBars(){Map<String,Object> values=port.bars();return map("scope","window","source","android-window","edgeToEdge","host-managed","statusBar",bar(values,"statusBar"),"navigationBar",bar(values,"navigationBar"));}
    private Map<String,Object> bar(Map<String,Object> values,String prefix){return map("style",values.get(prefix+".style"),"hidden",values.get(prefix+".hidden"),"color",values.get(prefix+".color"));}
    private Map<String,Object> orientation(){return map("scope","window","source","android-window","orientation",port.orientation(),"policy",port.orientationPolicy(),"immediateRotation",port.immediateRotation());}
    private static Map<String,Object> object(JSONObject input)throws Exception{Map<String,Object> result=new LinkedHashMap<>();Iterator<String> keys=input.keys();while(keys.hasNext()){String key=keys.next();Object value=input.opt(key);result.put(key,value instanceof JSONObject?object((JSONObject)value):value==JSONObject.NULL?null:value);}return result;}
    private static Map<String,Object> map(Object...args){Map<String,Object> result=new LinkedHashMap<>();for(int i=0;i<args.length;i+=2)result.put((String)args[i],args[i+1]);return result;}
    private static final class HiddenBits{final int ui,flags;HiddenBits(int ui,int flags){this.ui=ui;this.flags=flags;}}
    private static final class Port implements MizarWindowControlPolicy.Port{
        final WeakReference<MainActivity> reference;Port(MainActivity activity){reference=new WeakReference<>(activity);}MainActivity activity(){return reference.get();}Window window(){MainActivity activity=activity();return activity==null?null:activity.getWindow();}
        public boolean alive(){MainActivity activity=activity();return activity!=null&&!activity.isDestroyed()&&window()!=null;}public boolean foreground(){return alive()&&activity().isBundleForeground();}
        boolean colors(){return alive()&&!(Build.VERSION.SDK_INT>=35&&activity().getApplicationInfo().targetSdkVersion>=35);}
        public boolean supported(String field){if(!alive())return false;if(field.endsWith(".color"))return colors();if(field.endsWith(".style"))return (!field.startsWith("navigation")||Build.VERSION.SDK_INT>=26)&&(Build.VERSION.SDK_INT<30||window().getInsetsController()!=null);return field.endsWith(".hidden")&&(Build.VERSION.SDK_INT<30||window().getDecorView().getRootWindowInsets()!=null&&window().getInsetsController()!=null);}
        public boolean supportsOrientation(String value){if(!alive()||!Arrays.asList("portrait","landscape").contains(value))return false;if(Build.VERSION.SDK_INT>=24&&activity().isInMultiWindowMode())return false;return !(Build.VERSION.SDK_INT>=36&&activity().getApplicationInfo().targetSdkVersion>=36&&activity().getResources().getConfiguration().smallestScreenWidthDp>=600);}public boolean immediateRotation(){return supportsOrientation("portrait");}
        public Map<String,Object> bars(){Map<String,Object> values=new LinkedHashMap<>();if(!alive())return values;Window window=window();int ui=window.getDecorView().getSystemUiVisibility();WindowInsets insets=window.getDecorView().getRootWindowInsets();int appearance=Build.VERSION.SDK_INT>=30&&window.getInsetsController()!=null?window.getInsetsController().getSystemBarsAppearance():0;
            values.put("statusBar.style",supported("statusBar.style")?((Build.VERSION.SDK_INT>=30?(appearance&WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS)!=0:(ui&View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR)!=0)?"dark":"light"):null);
            values.put("navigationBar.style",supported("navigationBar.style")?((Build.VERSION.SDK_INT>=30?(appearance&WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS)!=0:(ui&View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR)!=0)?"dark":"light"):null);
            values.put("statusBar.hidden",Build.VERSION.SDK_INT>=30?(insets==null?null:!insets.isVisible(WindowInsets.Type.statusBars())):(ui&View.SYSTEM_UI_FLAG_FULLSCREEN)!=0||(window.getAttributes().flags&WindowManager.LayoutParams.FLAG_FULLSCREEN)!=0);
            values.put("navigationBar.hidden",Build.VERSION.SDK_INT>=30?(insets==null?null:!insets.isVisible(WindowInsets.Type.navigationBars())):(ui&View.SYSTEM_UI_FLAG_HIDE_NAVIGATION)!=0);
            values.put("statusBar.color",colors()?hex(window.getStatusBarColor()):null);values.put("navigationBar.color",colors()?hex(window.getNavigationBarColor()):null);return values;}
        public Map<String,Object> baselineBars(){Map<String,Object> values=bars();if(!alive())return values;Window window=window();if(colors()){values.put("statusBar.color",window.getStatusBarColor());values.put("navigationBar.color",window.getNavigationBarColor());}if(Build.VERSION.SDK_INT<30){int ui=window.getDecorView().getSystemUiVisibility();values.put("statusBar.hidden",new HiddenBits(ui&View.SYSTEM_UI_FLAG_FULLSCREEN,window.getAttributes().flags&WindowManager.LayoutParams.FLAG_FULLSCREEN));values.put("navigationBar.hidden",new HiddenBits(ui&View.SYSTEM_UI_FLAG_HIDE_NAVIGATION,0));}return values;}
        public void applyBars(Map<String,Object> fields)throws Exception{if(!alive())throw new IllegalStateException();Window window=window();View decor=window.getDecorView();int ui=decor.getSystemUiVisibility(),appearance=0,mask=0,hide=0,show=0;
            for(Map.Entry<String,Object> entry:fields.entrySet()){boolean status=entry.getKey().startsWith("statusBar");String field=entry.getKey().substring(entry.getKey().indexOf('.')+1);Object value=entry.getValue();
                if("color".equals(field)){if(!colors())throw new IllegalStateException();int color=value instanceof Number?((Number)value).intValue():Color.parseColor((String)value);if(status)window.setStatusBarColor(color);else window.setNavigationBarColor(color);}
                else if("style".equals(field)){boolean dark="dark".equals(value);if(Build.VERSION.SDK_INT>=30){int bit=status?WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS:WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;mask|=bit;if(dark)appearance|=bit;}else{int bit=status?View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR:View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;ui=dark?ui|bit:ui&~bit;}}
                else if(Build.VERSION.SDK_INT>=30){int type=status?WindowInsets.Type.statusBars():WindowInsets.Type.navigationBars();if(Boolean.TRUE.equals(value))hide|=type;else show|=type;}
                else {int bit=status?View.SYSTEM_UI_FLAG_FULLSCREEN:View.SYSTEM_UI_FLAG_HIDE_NAVIGATION;if(value instanceof HiddenBits){HiddenBits previous=(HiddenBits)value;ui=(ui&~bit)|previous.ui;if(status){if(previous.flags!=0)window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);else window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);}}else{ui=Boolean.TRUE.equals(value)?ui|bit:ui&~bit;if(status){if(Boolean.TRUE.equals(value))window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);else window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);}}}}
            if(Build.VERSION.SDK_INT>=30){WindowInsetsController controller=window.getInsetsController();if(controller==null)throw new IllegalStateException();if(mask!=0)controller.setSystemBarsAppearance(appearance,mask);if(hide!=0)controller.hide(hide);if(show!=0)controller.show(show);}else decor.setSystemUiVisibility(ui);decor.requestApplyInsets();activity().windowControlChanged();}
        public Object orientationBaseline(){return alive()?activity().getRequestedOrientation():null;}public String orientation(){if(!alive())return null;int value=activity().getResources().getConfiguration().orientation;return value==Configuration.ORIENTATION_PORTRAIT?"portrait":value==Configuration.ORIENTATION_LANDSCAPE?"landscape":null;}
        public String orientationPolicy(){if(!alive())return null;int value=activity().getRequestedOrientation();return value==ActivityInfo.SCREEN_ORIENTATION_PORTRAIT?"portrait":value==ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE?"landscape":null;}
        public void applyOrientation(Object value){if(!alive()||value==null)throw new IllegalStateException();int requested=value instanceof Number?((Number)value).intValue():"portrait".equals(value)?ActivityInfo.SCREEN_ORIENTATION_PORTRAIT:ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE;activity().setRequestedOrientation(requested);if(activity().getRequestedOrientation()!=requested)throw new IllegalStateException();activity().windowControlChanged();}
        // The public RGB query cannot represent translucent OS ARGB. Retain
        // its exact int only for private restoration, and return null publicly.
        private String hex(int value){return(value>>>24)==255?String.format(Locale.ROOT,"#%06X",value&0xFFFFFF):null;}
    }
}
