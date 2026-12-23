package org.mizar.playground;
import android.app.*;
import android.net.Uri;
import android.os.*;
import android.system.*;
import android.view.*;
import android.widget.*;
import androidx.media3.common.*;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.*;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import com.lynx.tasm.behavior.LynxContext;
import org.json.*;
import java.io.*;
import java.net.URI;
import java.util.*;

/** One actual Media3 decoder; managed files retain their original read lease. */
@UnstableApi
final class MizarVideoPlayer {
  static final List<String> OPERATIONS=Arrays.asList("createVideoPlayer","controlVideoPlayer","closeVideoPlayer");
  static final class Lease { final String token; final File file; Lease(String token,File file){this.token=token;this.file=file;} }
  interface Files { Activity activity(); Lease acquire(String id); boolean release(String token); boolean active(); }
  private static MizarVideoPlayer visible;
  private final Files files; private final LynxContext scope; private final Handler main=new Handler(Looper.getMainLooper());
  private MizarVideoUI.VideoSurface embedded; private String requestId; private Dialog dialog; private ExoPlayer player;
  private MizarVideoFullscreen fullscreen;
  private View surface; private FrameLayout canvas; private FileInputStream source; private Lease lease;
  private BridgeResult.Once prepared,commandReply; private Runnable expiry,commandExpiry,tick;
  private boolean disposed,ready,ended,sourceCloseFailed,remote,muted,loop,closing; private float rate=1;
  private String objectFit="contain"; private View.OnLayoutChangeListener layoutListener;
  private final Application.ActivityLifecycleCallbacks lifecycle=new Application.ActivityLifecycleCallbacks(){
    public void onActivityStopped(Activity a){if(a==files.activity())close();}
    public void onActivityDestroyed(Activity a){if(a==files.activity())close();}
    public void onActivityCreated(Activity a,Bundle b){} public void onActivityStarted(Activity a){}
    public void onActivityResumed(Activity a){} public void onActivityPaused(Activity a){} public void onActivitySaveInstanceState(Activity a,Bundle b){}
  };
  MizarVideoPlayer(Files files){this(files,null);}
  MizarVideoPlayer(Files files,LynxContext scope){this.files=files;this.scope=scope;files.activity().getApplication().registerActivityLifecycleCallbacks(lifecycle);}
  static boolean handles(String action){return OPERATIONS.contains(action);}
  private static Map<String,Object> map(Object...pairs){Map<String,Object> out=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)out.put((String)pairs[i],pairs[i+1]);return out;}
  private static void fields(JSONObject args,String...allowed)throws JSONException{for(Iterator<String> keys=args.keys();keys.hasNext();)if(!Arrays.asList(allowed).contains(keys.next()))throw new JSONException("Unknown video options");}
  private static boolean flag(JSONObject args,String key)throws JSONException{if(args.has(key)&&!(args.opt(key) instanceof Boolean))throw new JSONException("Invalid boolean");return args.optBoolean(key,false);}
  private static Uri networkSource(String value)throws JSONException{
    if(value.length()<1||value.length()>4096||!value.equals(value.trim()))throw new JSONException("Invalid video URL");
    for(int i=0;i<value.length();i++)if(value.charAt(i)<=32||value.charAt(i)==127||value.charAt(i)=='\\')throw new JSONException("Invalid video URL");
    URI uri;try{uri=new URI(value);}catch(java.net.URISyntaxException error){throw new JSONException("Invalid video URL");}String scheme=uri.getScheme();
    if(!("https".equalsIgnoreCase(scheme)||"http".equalsIgnoreCase(scheme))||uri.getHost()==null||uri.getRawUserInfo()!=null)throw new JSONException("Invalid video URL");
    return Uri.parse(value);
  }
  private Map<String,Object> state(){
    if(!ready||player==null)throw new IllegalStateException();VideoSize size=player.getVideoSize();
    return map("id",requestId,"state",ended?"ended":player.isPlaying()?"playing":"paused","currentTime",Math.max(0,player.getCurrentPosition())/1000.0,
      "duration",player.getDuration()/1000.0,"width",size.width,"height",size.height,"playbackRate",(double)rate,"muted",muted,"loop",loop);
  }
  private void emit(String event){if(embedded!=null&&ready)try{embedded.emit(map("event",event,"state",state()));}catch(RuntimeException ignored){}}
  private void emitError(String code){if(embedded!=null)embedded.emit(map("event","error","requestId",requestId,"code",code));}
  private void emitFullscreen(boolean value){if(embedded!=null&&ready)try{embedded.emit(map("event","fullscreenchange","fullscreen",value,"state",state()));}catch(RuntimeException ignored){}}
  void invoke(String action,JSONObject args,BridgeResult.Once done){
    if(Looper.myLooper()!=Looper.getMainLooper()){main.post(()->invoke(action,args,done));return;}
    try{
      fields(args,"createVideoPlayer".equals(action)?new String[]{"requestId","fileId","src","autoplay","viewId","muted","loop","objectFit"}:"controlVideoPlayer".equals(action)?new String[]{"requestId","command","value"}:new String[]{"requestId"});
      String id=args.getString("requestId");if(!id.matches("[A-Za-z0-9_.:-]{1,256}"))throw new JSONException("Invalid video request");
      if("closeVideoPlayer".equals(action)){boolean owned=id.equals(requestId);if(owned)close();done.complete(owned&&(lease!=null||source!=null)?BridgeResult.failure("MEDIA_ERROR","Original video source cleanup remains pending; close may be retried."):BridgeResult.success(null));return;}
      if(disposed||!files.active()){done.complete(BridgeResult.failure("CANCELLED","Video owner inactive."));return;}
      if("createVideoPlayer".equals(action)){create(id,args,done);return;}
      if(!id.equals(requestId)||!ready){done.complete(BridgeResult.failure("CANCELLED","Video viewer is closed or not ready."));return;}
      if(commandReply!=null){done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","A video seek is pending."));return;}
      String command=args.getString("command");
      if("play".equals(command)){ended=false;if(player.getPlaybackState()==Player.STATE_ENDED)player.seekTo(0);player.play();}
      else if("pause".equals(command))player.pause();
      else if("seek".equals(command)){
        double value=args.getDouble("value");if(!Double.isFinite(value)||value<0||value>player.getDuration()/1000.0)throw new JSONException("Invalid seek");
        commandReply=done;commandExpiry=()->{BridgeResult.Once reply=commandReply;commandReply=null;if(reply!=null)reply.complete(BridgeResult.failure("TIMEOUT","Video seek timed out."));};
        main.postDelayed(commandExpiry,5000);player.seekTo(Math.round(value*1000));main.post(this::finishSeek);return;
      }else if("rate".equals(command)){double value=args.getDouble("value");if(!Arrays.asList(.5,.75,1.0,1.25,1.5,2.0).contains(value))throw new JSONException("Invalid rate");player.setPlaybackSpeed((float)value);rate=(float)value;}
      else if("muted".equals(command)){if(!(args.opt("value") instanceof Boolean))throw new JSONException("Invalid mute");muted=args.getBoolean("value");player.setVolume(muted?0:1);}
      else if("loop".equals(command)){if(!(args.opt("value") instanceof Boolean))throw new JSONException("Invalid loop");loop=args.getBoolean("value");player.setRepeatMode(loop?Player.REPEAT_MODE_ONE:Player.REPEAT_MODE_OFF);}
      else if("objectFit".equals(command)){String value=args.getString("value");if(!Arrays.asList("contain","cover","fill").contains(value))throw new JSONException("Invalid fit");objectFit=value;fit();}
      else if("fullscreen".equals(command)||"requestFullscreen".equals(command)||"exitFullscreen".equals(command)){if(embedded==null){done.complete(BridgeResult.failure("UNSUPPORTED","This operation requires an embedded video surface."));return;}if("exitFullscreen".equals(command))exitFullscreen();else enterFullscreen();}
      else if(!"state".equals(command))throw new JSONException("Unknown video command");
      done.complete(BridgeResult.success(state()));
    }catch(JSONException error){done.complete(BridgeResult.failure("INVALID_ARGUMENT","Invalid video options."));}
    catch(Exception error){if(prepared==done)fail("MEDIA_ERROR");else done.complete(BridgeResult.failure("MEDIA_ERROR","Native video player failed."));}
  }
  private void create(String id,JSONObject args,BridgeResult.Once done)throws Exception{
    if(args.has("fileId")==args.has("src")||!(args.opt("autoplay") instanceof Boolean)||!(args.opt(args.has("src")?"src":"fileId") instanceof String))throw new JSONException("Invalid video source");
    boolean nextMuted=flag(args,"muted"),nextLoop=flag(args,"loop");String fit=args.optString("objectFit","contain");
    if(!Arrays.asList("contain","cover","fill").contains(fit))throw new JSONException("Invalid fit");
    Uri uri=args.has("src")?networkSource(args.getString("src")):null;
    if(visible!=null){done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","A video viewer is already visible."));return;}
    if(args.has("viewId")){String token=args.getString("viewId");if(scope==null||!token.matches("[A-Za-z0-9_.:-]{1,160}")){done.complete(BridgeResult.failure("UNSUPPORTED","Embedded video scope is unavailable."));return;}
      embedded=MizarVideoUI.resolve(scope,token);if(embedded==null){done.complete(BridgeResult.failure("CANCELLED","Video surface is not mounted in this runtime."));return;}}
    if(uri==null){Lease acquired=files.acquire(args.getString("fileId"));if(acquired==null){embedded=null;done.complete(BridgeResult.failure("INVALID_ARGUMENT","Video must be owned by this runtime."));return;}lease=acquired;}
    requestId=id;prepared=done;visible=this;rate=1;ended=false;muted=nextMuted;loop=nextLoop;objectFit=fit;remote=uri!=null;
    DataSource.Factory dataSources;
    if(lease!=null){
      StructStat before=Os.lstat(lease.file.getPath());if(!OsConstants.S_ISREG(before.st_mode)||before.st_nlink!=1||before.st_size<=0||before.st_size>52428800)throw new IOException("Invalid bounded video");
      FileDescriptor fd=Os.open(lease.file.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);source=new FileInputStream(fd);StructStat actual=Os.fstat(fd);
      if(actual.st_ino!=before.st_ino||actual.st_dev!=before.st_dev||actual.st_size!=before.st_size)throw new IOException("Changed video");
      FileDescriptor owned=source.getFD();long length=before.st_size;dataSources=()->new OwnedDataSource(owned,length);uri=Uri.parse("mizar-owned://video");
    }else dataSources=new DefaultDataSource.Factory(files.activity());
    player=new ExoPlayer.Builder(files.activity()).setMediaSourceFactory(new DefaultMediaSourceFactory(dataSources)).build();
    ExoPlayer created=player;player.setVolume(muted?0:1);player.setRepeatMode(loop?Player.REPEAT_MODE_ONE:Player.REPEAT_MODE_OFF);
    player.addListener(new Player.Listener(){
      @Override public void onPlayerError(PlaybackException error){if(player==created)fail(remote&&error.errorCode>=2000&&error.errorCode<3000?"NETWORK_ERROR":"MEDIA_ERROR");}
      @Override public void onPlaybackStateChanged(int value){if(player!=created)return;if(value==Player.STATE_ENDED){ended=true;emit("ended");}else if(value==Player.STATE_READY){maybePrepared(args.optBoolean("autoplay"));finishSeek();}}
      @Override public void onVideoSizeChanged(VideoSize size){if(player==created){fit();maybePrepared(args.optBoolean("autoplay"));}}
      @Override public void onIsPlayingChanged(boolean playing){if(player==created)emit(playing?"play":"pause");}
      @Override public void onPositionDiscontinuity(Player.PositionInfo oldPosition,Player.PositionInfo newPosition,int reason){if(player==created&&reason==Player.DISCONTINUITY_REASON_SEEK){ended=false;main.post(()->{if(player==created)finishSeek();});}}
    });
    LinearLayout root=null,controls=null;if(embedded!=null){canvas=embedded;embedded.invalidated=this::close;}else{dialog=new Dialog(files.activity(),android.R.style.Theme_Black_NoTitleBar_Fullscreen);root=new LinearLayout(files.activity());root.setOrientation(LinearLayout.VERTICAL);canvas=new FrameLayout(files.activity());root.addView(canvas,new LinearLayout.LayoutParams(-1,0,1));controls=new LinearLayout(files.activity());}
    attachOutput();
    if(controls!=null){
      button(controls,"播放/暂停",()->{if(ready){if(player.isPlaying())player.pause();else player.play();}});
      button(controls,"−10秒",()->seekBy(-10000));button(controls,"+10秒",()->seekBy(10000));
      button(controls,"倍速",()->{if(ready){rate=rate==1?1.5f:rate==1.5f?2:1;player.setPlaybackSpeed(rate);}});
      button(controls,"关闭",this::close);root.addView(controls);dialog.setContentView(root);dialog.setOnDismissListener(d->close());dialog.show();
    }
    expiry=()->fail("TIMEOUT");main.postDelayed(expiry,30000);player.setMediaItem(MediaItem.fromUri(uri));player.prepare();
  }
  private void attachOutput(){
    // Embedded video shares the normal View hierarchy with Lynx controls.
    // Standalone playback retains SurfaceView's more efficient video output.
    surface=embedded!=null?new TextureView(files.activity()):new SurfaceView(files.activity());
    canvas.addView(surface,new FrameLayout.LayoutParams(-1,-1,Gravity.CENTER));
    layoutListener=(v,left,top,right,bottom,oldLeft,oldTop,oldRight,oldBottom)->fit();canvas.addOnLayoutChangeListener(layoutListener);
    // Media3 owns the TextureView listener and its SurfaceTexture lifecycle.
    if(surface instanceof TextureView)player.setVideoTextureView((TextureView)surface);
    else player.setVideoSurfaceView((SurfaceView)surface);
  }
  private void useCanvas(FrameLayout value){if(canvas!=null&&layoutListener!=null)canvas.removeOnLayoutChangeListener(layoutListener);canvas=value;if(canvas!=null&&layoutListener!=null)canvas.addOnLayoutChangeListener(layoutListener);fit();}
  private void enterFullscreen(){
    if(fullscreen!=null)return;if(embedded==null||surface==null||!ready||player==null||closing)throw new IllegalStateException("Video is unavailable");
    MizarVideoFullscreen next=new MizarVideoFullscreen(files.activity(),new MizarVideoFullscreen.Controller(){
      public boolean playing(){return ready&&player!=null&&player.isPlaying();}
      public boolean muted(){return muted;}
      public boolean buffering(){return ready&&player!=null&&player.getPlaybackState()==Player.STATE_BUFFERING;}
      public boolean available(){return ready&&player!=null&&commandReply==null&&!closing;}
      public long position(){return ready&&player!=null?Math.max(0,player.getCurrentPosition()):0;}
      public long duration(){return ready&&player!=null?Math.max(0,player.getDuration()):0;}
      public long buffered(){return ready&&player!=null?Math.max(0,player.getBufferedPosition()):0;}
      public float rate(){return rate;}
      public void togglePlayback(){if(!available())return;if(player.isPlaying())player.pause();else{ended=false;if(player.getPlaybackState()==Player.STATE_ENDED)player.seekTo(0);player.play();}}
      public void seek(long milliseconds){if(available()){ended=false;player.seekTo(Math.max(0,Math.min(player.getDuration(),milliseconds)));}}
      public void cycleRate(){if(!available())return;float[] rates={.5f,.75f,1,1.25f,1.5f,2};int index=0;for(int i=0;i<rates.length;i++)if(rate==rates[i])index=i;rate=rates[(index+1)%rates.length];player.setPlaybackSpeed(rate);}
      public void toggleMute(){if(available()){muted=!muted;player.setVolume(muted?0:1);}}
      public void exit(){try{exitFullscreen();}catch(RuntimeException error){fail("MEDIA_ERROR");}}
    });
    fullscreen=next;
    try{VideoSize size=player.getVideoSize();next.open(surface,size.width,size.height);useCanvas(next.stage());emitFullscreen(true);}
    catch(RuntimeException failure){fullscreen=null;try{next.close(true);}finally{useCanvas(embedded);}throw failure;}
  }
  private void exitFullscreen(){
    MizarVideoFullscreen window=fullscreen;if(window==null)return;fullscreen=null;
    try{window.close(true);}catch(RuntimeException failure){emitFullscreen(false);close();throw failure;}finally{useCanvas(embedded);}
    emitFullscreen(false);
  }
  private void maybePrepared(boolean autoplay){
    if(ready||player==null||player.getPlaybackState()!=Player.STATE_READY)return;VideoSize size=player.getVideoSize();
    if(size.width<=0||size.height<=0)return;if(player.getDuration()<=0||player.getDuration()==C.TIME_UNSET){fail("MEDIA_ERROR");return;}
    ready=true;if(expiry!=null)main.removeCallbacks(expiry);fit();if(autoplay)player.play();BridgeResult.Once reply=prepared;prepared=null;if(reply!=null)reply.complete(BridgeResult.success(state()));emit("ready");
    tick=()->{if(!ready||player==null)return;emit("timeupdate");main.postDelayed(tick,250);};main.postDelayed(tick,250);
  }
  private void finishSeek(){if(commandReply==null||!ready||player==null||player.getPlaybackState()!=Player.STATE_READY)return;ended=false;if(commandExpiry!=null)main.removeCallbacks(commandExpiry);BridgeResult.Once reply=commandReply;commandReply=null;reply.complete(BridgeResult.success(state()));emit("timeupdate");}
  private void button(LinearLayout row,String text,Runnable action){Button button=new Button(files.activity());button.setText(text);button.setTextSize(12);row.addView(button,new LinearLayout.LayoutParams(0,-2,1));button.setOnClickListener(v->action.run());}
  private void fit(){if(!ready||canvas==null||surface==null||player==null)return;int width=canvas.getWidth(),height=canvas.getHeight();VideoSize size=player.getVideoSize();if(width<1||height<1||size.width<1||size.height<1)return;double scale="cover".equals(objectFit)?Math.max(width/(double)size.width,height/(double)size.height):Math.min(width/(double)size.width,height/(double)size.height);surface.setLayoutParams(new FrameLayout.LayoutParams("fill".equals(objectFit)?width:Math.max(1,(int)Math.round(size.width*scale)),"fill".equals(objectFit)?height:Math.max(1,(int)Math.round(size.height*scale)),Gravity.CENTER));}
  private void seekBy(int delta){if(ready&&commandReply==null){player.seekTo(Math.max(0,Math.min(player.getDuration(),player.getCurrentPosition()+delta)));ended=false;}}
  private void fail(String code){BridgeResult.Once reply=prepared;prepared=null;MizarVideoUI.VideoSurface target=embedded;String id=requestId;close();if(target!=null)target.emit(map("event","error","requestId",id,"code",code));if(reply!=null)reply.complete(BridgeResult.failure(code,"Native video player failed to prepare or decode."));}
  private void close(){
    if(Looper.myLooper()!=Looper.getMainLooper()){main.post(this::close);return;}
    if(closing)return;closing=true;
    try{
    MizarVideoFullscreen full=fullscreen;fullscreen=null;if(full!=null)emitFullscreen(false);
    BridgeResult.Once pending=prepared,seeking=commandReply;prepared=null;commandReply=null;ready=false;
    if(expiry!=null)main.removeCallbacks(expiry);if(commandExpiry!=null)main.removeCallbacks(commandExpiry);if(tick!=null)main.removeCallbacks(tick);tick=null;
    ExoPlayer nativePlayer=player;player=null;if(nativePlayer!=null){if(surface instanceof TextureView)nativePlayer.clearVideoTextureView((TextureView)surface);else if(surface instanceof SurfaceView)nativePlayer.clearVideoSurfaceView((SurfaceView)surface);else nativePlayer.clearVideoSurface();nativePlayer.release();}
    // View removal may reenter close. Retire references before native callbacks.
    MizarVideoUI.VideoSurface mounted=embedded;View removing=surface;if(canvas!=null&&layoutListener!=null)canvas.removeOnLayoutChangeListener(layoutListener);layoutListener=null;embedded=null;surface=null;canvas=null;
    if(full!=null)try{full.close(false);}catch(RuntimeException ignored){/* Retiring an OS window cannot skip original file cleanup. */}
    if(mounted!=null){mounted.invalidated=null;if(removing!=null)mounted.removeView(removing);}
    if(source!=null&&!sourceCloseFailed)try{source.close();source=null;}catch(IOException unknown){sourceCloseFailed=true;}
    if(source==null&&lease!=null&&files.release(lease.token))lease=null;
    Dialog window=dialog;dialog=null;if(window!=null)window.dismiss();
    if(visible==this&&lease==null&&source==null)visible=null;if(lease==null&&source==null)requestId=null;
    if(pending!=null)pending.complete(BridgeResult.failure("CANCELLED","Video viewer closed."));if(seeking!=null)seeking.complete(BridgeResult.failure("CANCELLED","Video seek owner closed."));
    }finally{closing=false;}
  }
  void dispose(){disposed=true;close();files.activity().getApplication().unregisterActivityLifecycleCallbacks(lifecycle);}
  /** pread leaves the checked original descriptor and its lease owned by the session. */
  private static final class OwnedDataSource extends BaseDataSource {
    private final FileDescriptor descriptor;private final long length;private long position,remaining;private Uri uri;private boolean opened;
    OwnedDataSource(FileDescriptor descriptor,long length){super(false);this.descriptor=descriptor;this.length=length;}
    @Override public long open(DataSpec spec)throws IOException{transferInitializing(spec);if(spec.position<0||spec.position>length)throw new EOFException();uri=spec.uri;position=spec.position;remaining=length-position;if(spec.length!=C.LENGTH_UNSET)remaining=Math.min(remaining,spec.length);opened=true;transferStarted(spec);return remaining;}
    @Override public int read(byte[] buffer,int offset,int count)throws IOException{if(count==0)return 0;if(remaining==0)return C.RESULT_END_OF_INPUT;try{int size=Os.pread(descriptor,buffer,offset,(int)Math.min(count,remaining),position);if(size<=0)throw new EOFException();position+=size;remaining-=size;bytesTransferred(size);return size;}catch(ErrnoException error){throw new IOException("Owned video read failed",error);}}
    @Override public Uri getUri(){return uri;}
    @Override public void close(){uri=null;if(opened){opened=false;transferEnded();}}
  }
}
