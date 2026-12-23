package org.mizar.playground;
import android.app.*;
import android.content.Context;
import android.hardware.*;
import android.os.*;
import org.json.*;
import java.util.*;
import java.util.function.*;

/** Device-fixed physical axes, never layout orientation or GPS course. */
final class MizarPhysicalSensors {
    static final List<String> OPERATIONS=Arrays.asList("getSensorCapabilities","startSensorListener","stopSensorListener");
    private final Activity activity;private final SensorManager manager;private final BooleanSupplier foreground;private final Consumer<Map<String,Object>> emit;private final Handler main=new Handler(Looper.getMainLooper());private final Map<String,Watch> watches=new HashMap<>();private boolean disposed;
    private final Application.ActivityLifecycleCallbacks lifecycle=new Application.ActivityLifecycleCallbacks(){public void onActivityStopped(Activity a){if(a==activity)background();}public void onActivityDestroyed(Activity a){if(a==activity)dispose();}public void onActivityCreated(Activity a,Bundle b){}public void onActivityStarted(Activity a){}public void onActivityResumed(Activity a){}public void onActivityPaused(Activity a){}public void onActivitySaveInstanceState(Activity a,Bundle b){}};
    MizarPhysicalSensors(Activity activity,BooleanSupplier foreground,Consumer<Map<String,Object>> emit){this.activity=activity;this.foreground=foreground;this.emit=emit;manager=(SensorManager)activity.getSystemService(Context.SENSOR_SERVICE);activity.getApplication().registerActivityLifecycleCallbacks(lifecycle);}
    static boolean handles(String action){return OPERATIONS.contains(action);}
    private static Map<String,Object> map(Object...pairs){Map<String,Object> out=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)out.put((String)pairs[i],pairs[i+1]);return out;}
    private Sensor sensor(String type){if(manager==null)return null;int nativeType="accelerometer".equals(type)?Sensor.TYPE_ACCELEROMETER:"gyroscope".equals(type)?Sensor.TYPE_GYROSCOPE:Sensor.TYPE_ROTATION_VECTOR;Sensor value=manager.getDefaultSensor(nativeType);if(value==null&&"compass".equals(type))value=manager.getDefaultSensor(Sensor.TYPE_ORIENTATION);return value;}
    private Map<String,Object> capabilities(){return map("source","android-sensor-manager","accelerometer",sensor("accelerometer")!=null,"gyroscope",sensor("gyroscope")!=null,"compass",sensor("compass")!=null,"deviceMotion",sensor("deviceMotion")!=null,"minIntervalMs",20,"maxIntervalMs",1000,"maxSubscriptions",16,"coordinateSystem","device-fixed","accelerationConvention","android-proper");}
    void invoke(String action,JSONObject args,BridgeResult.Once done){if(Looper.myLooper()!=Looper.getMainLooper()){main.post(()->invoke(action,args,done));return;}try{
      if("getSensorCapabilities".equals(action)){if(args.length()!=0)throw new JSONException("Fields");done.complete(BridgeResult.success(capabilities()));return;}
      List<String> allowed="stopSensorListener".equals(action)?Arrays.asList("subscriptionId"):Arrays.asList("subscriptionId","type","intervalMs");if(args.length()!=allowed.size())throw new JSONException("Fields");for(Iterator<String> keys=args.keys();keys.hasNext();)if(!allowed.contains(keys.next()))throw new JSONException("Fields");Object identifier=args.opt("subscriptionId");if(!(identifier instanceof String)||!((String)identifier).matches("[A-Za-z0-9_.:-]{1,160}"))throw new JSONException("Id");String id=(String)identifier;
      if("stopSensorListener".equals(action)){remove(id);done.complete(BridgeResult.success(null));return;}
      if(!"startSensorListener".equals(action))throw new JSONException("Action");if(disposed||!foreground.getAsBoolean()){done.complete(BridgeResult.failure("CANCELLED","Sensor owner is not foreground."));return;}
      Object type=args.opt("type"),interval=args.opt("intervalMs");if(!(type instanceof String)||!Arrays.asList("accelerometer","gyroscope","compass","deviceMotion").contains(type)||!(interval instanceof Number)||((Number)interval).doubleValue()!=((Number)interval).intValue()||((Number)interval).intValue()<20||((Number)interval).intValue()>1000)throw new JSONException("Options");
      if(watches.containsKey(id)||watches.size()>=16){done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","Sensor owner quota reached."));return;}Sensor source=sensor((String)type);if(source==null){done.complete(BridgeResult.failure("UNSUPPORTED","Physical sensor is unavailable."));return;}
      Watch watch=new Watch(id,(String)type,((Number)interval).intValue(),source);watches.put(id,watch);try{if(!manager.registerListener(watch,source,watch.interval*1000,main)){remove(id);done.complete(BridgeResult.failure("UNSUPPORTED","Physical sensor registration failed."));return;}}catch(RuntimeException failed){remove(id);throw failed;}done.complete(BridgeResult.success(null));
    }catch(JSONException invalid){done.complete(BridgeResult.failure("INVALID_ARGUMENT","Invalid sensor registration."));}catch(SecurityException denied){done.complete(BridgeResult.failure("PERMISSION_DENIED","Sensor permission was denied."));}catch(RuntimeException failed){done.complete(BridgeResult.failure("SYSTEM_ERROR","Sensor operation failed."));}}
    private final class Watch implements SensorEventListener {
      final String id,type;final int interval;final Sensor source;long last=-1,sequence;Watch(String id,String type,int interval,Sensor source){this.id=id;this.type=type;this.interval=interval;this.source=source;}
      public void onAccuracyChanged(Sensor sensor,int accuracy){}
      public void onSensorChanged(SensorEvent event){if(disposed||watches.get(id)!=this||event.sensor!=source)return;if(!foreground.getAsBoolean()){background();return;}long timestamp=event.timestamp;if(timestamp<0||last>=0&&timestamp-last<interval*1000000L)return;last=timestamp;
        List<Double> values=new ArrayList<>();String unit="m/s2",reference="device";
        if("accelerometer".equals(type)||"gyroscope".equals(type)){if(event.values.length<3)return;for(int i=0;i<3;i++)values.add((double)event.values[i]);if("gyroscope".equals(type))unit="rad/s";}
        else if("compass".equals(type)){double degrees;if(source.getType()==Sensor.TYPE_ORIENTATION){if(event.values.length<1)return;degrees=event.values[0];}else{float[] rotation=new float[9],angles=new float[3];SensorManager.getRotationMatrixFromVector(rotation,event.values);SensorManager.getOrientation(rotation,angles);degrees=Math.toDegrees(angles[0]);}values.add((degrees%360+360)%360);unit="degrees";reference="magnetic-north";}
        else{float[] quaternion=new float[4];SensorManager.getQuaternionFromVector(quaternion,event.values);values.add((double)quaternion[1]);values.add((double)quaternion[2]);values.add((double)quaternion[3]);values.add((double)quaternion[0]);unit="quaternion";reference="east-north-up";}
        for(Double value:values)if(!Double.isFinite(value))return;
        Map<String,Object> data=map("kind","sample","type",type,"source","android-sensor-manager","sequence",++sequence,"timestamp",timestamp/1000000.0,"coordinateSystem","device-fixed","unit",unit,"referenceFrame",reference,"values",values,"accuracy",null);publish(id,data);
      }
    }
    private void publish(String id,Map<String,Object> event){try{emit.accept(map("subscriptionId",id,"event",event));}catch(RuntimeException ignored){}}
    private void remove(String id){Watch watch=watches.remove(id);if(watch!=null&&manager!=null)manager.unregisterListener(watch);}
    void background(){for(Watch watch:new ArrayList<>(watches.values())){remove(watch.id);publish(watch.id,map("kind","stopped","type",watch.type,"source","android-sensor-manager","reason","background","code","CANCELLED"));}}
    void dispose(){if(disposed)return;disposed=true;for(String id:new ArrayList<>(watches.keySet()))remove(id);activity.getApplication().unregisterActivityLifecycleCallbacks(lifecycle);}
}
