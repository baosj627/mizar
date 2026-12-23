package org.mizar.playground;
import android.content.Context;
import android.graphics.Color;
import android.widget.FrameLayout;
import com.lynx.tasm.behavior.*;
import com.lynx.tasm.behavior.ui.LynxUI;
import com.lynx.tasm.event.LynxCustomEvent;
import java.lang.ref.WeakReference;
import java.util.*;

/** Surface registration only. Mounting never opens files or starts a decoder. */
public final class MizarVideoUI extends LynxUI<MizarVideoUI.VideoSurface> {
  private static final Map<LynxContext,Map<String,WeakReference<VideoSurface>>> surfaces=new WeakHashMap<>();
  static final class VideoSurface extends FrameLayout {interface Events{void send(Map<String,Object> detail);}LynxContext scope;String token;Runnable invalidated;Events events;VideoSurface(Context context){super(context);setBackgroundColor(Color.BLACK);}void emit(Map<String,Object> detail){if(events!=null)events.send(detail);}void ended(){Runnable callback=invalidated;invalidated=null;if(callback!=null)callback.run();}}
  MizarVideoUI(LynxContext context){super(context);mView.scope=context;mView.events=detail->{LynxCustomEvent event=new LynxCustomEvent(getSign(),"videostate");for(Map.Entry<String,Object> item:detail.entrySet())event.addDetail(item.getKey(),item.getValue());try{getLynxContext().getEventEmitter().sendCustomEvent(event);}catch(RuntimeException ignored){}};}
  @Override protected VideoSurface createView(Context context){return new VideoSurface(context);}
  private void emit(boolean mounted){LynxCustomEvent event=new LynxCustomEvent(getSign(),"videostate");event.addDetail("mounted",mounted);try{getLynxContext().getEventEmitter().sendCustomEvent(event);}catch(RuntimeException ignored){}}
  @Override public void updatePropertiesInterval(StylesDiffMap props){super.updatePropertiesInterval(props);if(props==null||!props.hasKey("video-token"))return;String token=props.isNull("video-token")?null:props.getString("video-token");if(Objects.equals(token,mView.token))return;unregister();if(token==null||!token.matches("[A-Za-z0-9_.:-]{1,160}")){emit(false);return;}synchronized(surfaces){Map<String,WeakReference<VideoSurface>> map=surfaces.computeIfAbsent(mView.scope,k->new HashMap<>());VideoSurface old=map.get(token)==null?null:map.get(token).get();if(old!=null&&old!=mView){emit(false);return;}map.put(token,new WeakReference<>(mView));mView.token=token;}emit(true);}
  static VideoSurface resolve(LynxContext scope,String token){synchronized(surfaces){Map<String,WeakReference<VideoSurface>> map=surfaces.get(scope);WeakReference<VideoSurface> value=map==null?null:map.get(token);return value==null?null:value.get();}}
  private void unregister(){mView.ended();synchronized(surfaces){Map<String,WeakReference<VideoSurface>> map=surfaces.get(mView.scope);if(map!=null&&mView.token!=null&&map.get(mView.token)!=null&&map.get(mView.token).get()==mView){map.remove(mView.token);if(map.isEmpty())surfaces.remove(mView.scope);}}mView.token=null;}
  @Override public void destroy(){emit(false);unregister();mView.events=null;super.destroy();}
  static Behavior behavior(){return new Behavior("mizar-video",false){@Override public LynxUI createUI(LynxContext context){return new MizarVideoUI(context);}};}
}
