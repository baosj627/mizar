package org.mizar.playground;
import android.os.*;
import android.view.Choreographer;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.*;
import org.json.*;

/** Explicit self-process samples and display callback cadence, never Lynx FPS,
 * heap profiling, other-process reads or an automatic telemetry uploader. */
final class MizarPerformance {
  static final List<String> OPERATIONS=Arrays.asList("getPerformanceCapabilities","getPerformanceSnapshot","startPerformanceFrames","stopPerformanceFrames");
  private static final Set<Frame> PHYSICAL=new HashSet<>();private static final Set<Object> SNAPSHOTS=new HashSet<>();
  private final BooleanSupplier alive,foreground;private final Consumer<Map<String,Object>> emit;
  private final Handler main=new Handler(Looper.getMainLooper());private final ExecutorService worker=Executors.newSingleThreadExecutor();
  private final Map<String,Frame> sessions=new LinkedHashMap<>();private boolean disposed,snapshotPending;
  private final class Frame implements Choreographer.FrameCallback {
    final String id;final int interval;final Choreographer source;boolean wanted=true,stopTaken,unknown;double start,last;long intervals,sequence;
    Frame(String id,int interval){this.id=id;this.interval=interval;source=Choreographer.getInstance();}
    void reset(){start=last=0;intervals=0;}
    public void doFrame(long nativeNs){
      if(!wanted||disposed||sessions.get(id)!=this)return;
      if(!isVisible())reset();else{
        double now=nativeNs/1000000.0;if(!Double.isNaN(now)&&!Double.isInfinite(now)&&now>0){
          if(last==0||now<=last){reset();start=last=now;}else{
            double gap=now-last;last=now;intervals++;double span=now-start;
            if(gap>60000||span>60000||intervals>100000){reset();start=last=now;}
            else if(span>=interval&&intervals>0){Map<String,Object> event=map("subscriptionId",id,"source","android-choreographer","sequence",++sequence,"timestamp",System.currentTimeMillis(),"windowStartMs",start,"windowEndMs",now,"intervals",intervals,"callbackRate",intervals*1000.0/span,"lastIntervalMs",gap);start=now;intervals=0;try{emit.accept(event);}catch(RuntimeException ignored){}}
          }
        }else reset();
      }
      if(wanted&&!disposed&&sessions.get(id)==this)try{source.postFrameCallback(this);}catch(RuntimeException failed){unknown=true;wanted=false;/* Exact source remains owned until a once-only remove ACK. */}
    }
  }
  MizarPerformance(BooleanSupplier alive,BooleanSupplier foreground,Consumer<Map<String,Object>> emit){this.alive=alive;this.foreground=foreground;this.emit=emit;}
  static boolean handles(String action){return OPERATIONS.contains(action);}
  private boolean isAlive(){try{return !disposed&&alive!=null&&alive.getAsBoolean();}catch(RuntimeException ignored){return false;}}
  private boolean isVisible(){try{return isAlive()&&foreground!=null&&foreground.getAsBoolean();}catch(RuntimeException ignored){return false;}}
  private static Map<String,Object> map(Object... pairs){Map<String,Object> value=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)value.put((String)pairs[i],pairs[i+1]);return value;}
  private static void reply(BridgeResult.Once done,Map<String,Object> value){try{done.complete(value);}catch(RuntimeException ignored){}}
  private static Long value(long number){return number>=0&&number<=9007199254740991L?number:null;}
  private boolean close(Frame frame){frame.wanted=false;frame.reset();if(frame.stopTaken)return !frame.unknown;frame.stopTaken=true;try{frame.source.removeFrameCallback(frame);frame.unknown=false;sessions.remove(frame.id);synchronized(PHYSICAL){PHYSICAL.remove(frame);}return true;}catch(RuntimeException failed){frame.unknown=true;return false;}}
  void invoke(String action,String raw,BridgeResult.Once done){if(Looper.myLooper()!=Looper.getMainLooper()){main.post(()->invoke(action,raw,done));return;}
    try{
      if(raw==null||raw.length()>512)throw new IllegalArgumentException();JSONObject args=new JSONObject(raw);
      if("getPerformanceCapabilities".equals(action)){if(args.length()!=0)throw new IllegalArgumentException();boolean can=isAlive();reply(done,BridgeResult.success(map("version",1,"snapshot",can,"frames",can&&foreground!=null&&emit!=null,"snapshotSource",can?"android-process":null,"frameSource",can&&foreground!=null&&emit!=null?"android-choreographer":null,"maxFrameSessions",8,"minIntervalMs",500,"maxIntervalMs",10000)));return;}
      if("getPerformanceSnapshot".equals(action)){if(args.length()!=0)throw new IllegalArgumentException();if(!isVisible()){reply(done,BridgeResult.failure("CANCELLED","Exact performance owner is not foreground."));return;}
        final Object token=new Object();synchronized(SNAPSHOTS){if(snapshotPending||SNAPSHOTS.size()>=8){reply(done,BridgeResult.failure("RESOURCE_EXHAUSTED","Actual process snapshots remain pending."));return;}SNAPSHOTS.add(token);snapshotPending=true;}
        try{worker.execute(()->{Long cpu=null,pss=null,heap=null;try{cpu=value(android.os.Process.getElapsedCpuTime());}catch(RuntimeException ignored){}try{long kb=Debug.getPss();if(kb>=0&&kb<=9007199254740991L/1024)pss=kb*1024;}catch(RuntimeException ignored){}try{heap=value(Debug.getNativeHeapAllocatedSize());}catch(RuntimeException ignored){}
          final Map<String,Object> sample=map("source","android-process","timestamp",System.currentTimeMillis(),"monotonicMs",SystemClock.elapsedRealtime(),"cpuTimeMs",cpu,"cpuUsageRatio",null,"memory",map("residentBytes",null,"pssBytes",pss,"nativeHeapBytes",heap));
          main.post(()->{synchronized(SNAPSHOTS){SNAPSHOTS.remove(token);snapshotPending=false;}reply(done,isAlive()?BridgeResult.success(sample):BridgeResult.failure("CANCELLED","Original snapshot owner retired."));});
        });}catch(RejectedExecutionException rejected){synchronized(SNAPSHOTS){SNAPSHOTS.remove(token);snapshotPending=false;}reply(done,BridgeResult.failure("CANCELLED","Snapshot worker retired."));}return;
      }
      boolean stop="stopPerformanceFrames".equals(action);if(!stop&&!"startPerformanceFrames".equals(action))throw new IllegalArgumentException();if(args.length()!=(stop?1:2)||!(args.opt("subscriptionId") instanceof String)||!args.getString("subscriptionId").matches("[A-Za-z0-9_.:-]{1,128}")||!args.has("subscriptionId")||!stop&&!args.has("intervalMs"))throw new IllegalArgumentException();
      for(Iterator<String> keys=args.keys();keys.hasNext();){String key=keys.next();if(!key.equals("subscriptionId")&&(stop||!key.equals("intervalMs")))throw new IllegalArgumentException();}
      String id=args.getString("subscriptionId");Frame existing=sessions.get(id);
      if(stop){reply(done,existing==null||close(existing)?BridgeResult.success(null):BridgeResult.failure("SYSTEM_ERROR","Exact frame callback retirement remains unknown."));return;}
      Object rawInterval=args.opt("intervalMs");if(!(rawInterval instanceof Number)||((Number)rawInterval).doubleValue()!=((Number)rawInterval).intValue()||((Number)rawInterval).intValue()<500||((Number)rawInterval).intValue()>10000)throw new IllegalArgumentException();int interval=((Number)rawInterval).intValue();
      if(!isVisible()||emit==null){reply(done,BridgeResult.failure("CANCELLED","Exact frame owner is not foreground."));return;}
      if(existing!=null){reply(done,existing.unknown?BridgeResult.failure("RESOURCE_EXHAUSTED","Unknown frame source remains owned."):existing.interval==interval?BridgeResult.success(null):BridgeResult.failure("INVALID_ARGUMENT","Existing subscription interval differs."));return;}
      Frame frame=new Frame(id,interval);synchronized(PHYSICAL){if(PHYSICAL.size()>=8){reply(done,BridgeResult.failure("RESOURCE_EXHAUSTED","Actual frame sources reached the process bound."));return;}PHYSICAL.add(frame);}sessions.put(id,frame);
      try{frame.source.postFrameCallback(frame);reply(done,BridgeResult.success(null));}catch(RuntimeException failed){frame.unknown=true;frame.wanted=false;reply(done,BridgeResult.failure("SYSTEM_ERROR","Frame source registration remains unknown."));}
    }catch(Exception invalid){reply(done,BridgeResult.failure("INVALID_ARGUMENT","Invalid self-performance request."));}
  }
  void background(){if(Looper.myLooper()!=Looper.getMainLooper()){main.post(this::background);return;}for(Frame frame:sessions.values())frame.reset();}
  void foreground(){background();}
  void dispose(){if(Looper.myLooper()!=Looper.getMainLooper()){main.post(this::dispose);return;}disposed=true;for(Frame frame:new ArrayList<>(sessions.values()))close(frame);worker.shutdown();}
}
