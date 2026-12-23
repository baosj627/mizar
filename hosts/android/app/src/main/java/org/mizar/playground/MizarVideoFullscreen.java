package org.mizar.playground;

import android.app.Activity;
import android.app.Dialog;
import android.content.pm.ActivityInfo;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Insets;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.SeekBar;
import android.widget.TextView;
import java.util.Locale;

/** A window/chrome owner only: it never opens a source or creates a decoder. */
final class MizarVideoFullscreen {
  interface Controller {
    boolean playing(); boolean muted(); boolean buffering(); boolean available();
    long position(); long duration(); long buffered(); float rate();
    void togglePlayback(); void seek(long milliseconds); void cycleRate(); void toggleMute(); void exit();
  }
  private final Activity activity;
  private final Controller controller;
  private final Handler main=new Handler(Looper.getMainLooper());
  private final Dialog dialog;
  private final FrameLayout root,stage,top;
  private final LinearLayout bottom;
  private final SeekBar seek;
  private final TextView time,speed;
  private final ImageButton play,mute;
  private final ProgressBar loading;
  private View output;
  private ViewGroup originalParent;
  private ViewGroup.LayoutParams originalParams;
  private int originalIndex,originalOrientation;
  private boolean opened,closed,orientationOwned,dragging,controlsVisible=true,presented,lastPlaying,lastMuted;
  private float lastRate;
  private Runnable removeBackCallback;
  private final Runnable hide=this::autoHide;
  private final Runnable tick=new Runnable(){public void run(){if(closed||!opened)return;refresh();main.postDelayed(this,250);}};

  MizarVideoFullscreen(Activity activity,Controller controller){
    this.activity=activity;this.controller=controller;
    dialog=new Dialog(activity,android.R.style.Theme_Black_NoTitleBar_Fullscreen){
      @Override public void onBackPressed(){controller.exit();}
    };
    dialog.setOwnerActivity(activity);dialog.setCancelable(true);dialog.setCanceledOnTouchOutside(false);
    dialog.setOnCancelListener(ignored->{if(!closed&&opened)controller.exit();});
    // Also covers predictive/system Back and a window dismissed by the OS.
    dialog.setOnDismissListener(ignored->{if(!closed&&opened)controller.exit();});
    root=new FrameLayout(activity);root.setBackgroundColor(Color.BLACK);
    stage=new FrameLayout(activity);stage.setClipChildren(true);root.addView(stage,new FrameLayout.LayoutParams(-1,-1));
    root.setOnClickListener(ignored->{if(controlsVisible&&controller.playing())setControlsVisible(false);else showControls();});
    loading=new ProgressBar(activity);loading.setIndeterminateTintList(ColorStateList.valueOf(Color.WHITE));
    root.addView(loading,new FrameLayout.LayoutParams(dp(40),dp(40),Gravity.CENTER));
    top=new FrameLayout(activity);top.setBackground(gradient(GradientDrawable.Orientation.TOP_BOTTOM));
    FrameLayout.LayoutParams header=new FrameLayout.LayoutParams(-1,dp(48),Gravity.TOP);root.addView(top,header);
    ImageButton back=icon("back","退出全屏",40,false);FrameLayout.LayoutParams backPosition=new FrameLayout.LayoutParams(dp(40),dp(40),Gravity.LEFT|Gravity.CENTER_VERTICAL);backPosition.leftMargin=dp(6);top.addView(back,backPosition);back.setOnClickListener(ignored->controller.exit());
    bottom=new LinearLayout(activity);bottom.setOrientation(LinearLayout.VERTICAL);bottom.setPadding(dp(14),dp(20),dp(14),dp(12));bottom.setBackground(gradient(GradientDrawable.Orientation.BOTTOM_TOP));
    root.addView(bottom,new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM));
    seek=new SeekBar(activity);seek.setMax(1000);seek.setPadding(0,0,0,0);
    seek.setProgressTintList(ColorStateList.valueOf(Color.WHITE));seek.setProgressBackgroundTintList(ColorStateList.valueOf(0x4DFFFFFF));seek.setSecondaryProgressTintList(ColorStateList.valueOf(0x66FFFFFF));
    GradientDrawable thumb=rounded(Color.WHITE,5);thumb.setSize(dp(10),dp(10));seek.setThumb(thumb);
    bottom.addView(seek,new LinearLayout.LayoutParams(-1,dp(30)));
    LinearLayout row=new LinearLayout(activity);row.setGravity(Gravity.CENTER_VERTICAL);bottom.addView(row,new LinearLayout.LayoutParams(-1,dp(44)));
    play=icon("play","播放",44,true);row.addView(play,new LinearLayout.LayoutParams(dp(44),dp(44)));play.setOnClickListener(ignored->{controller.togglePlayback();refresh();showControls();});
    time=text(13);LinearLayout.LayoutParams clock=new LinearLayout.LayoutParams(-2,-2);clock.leftMargin=dp(12);row.addView(time,clock);
    row.addView(new View(activity),new LinearLayout.LayoutParams(0,1,1));
    speed=text(12);speed.setGravity(Gravity.CENTER);speed.setPadding(dp(12),dp(5),dp(12),dp(5));speed.setBackground(rounded(0x73000000,16));speed.setContentDescription("切换播放倍速");
    LinearLayout.LayoutParams rate=new LinearLayout.LayoutParams(-2,dp(34));rate.rightMargin=dp(10);row.addView(speed,rate);speed.setOnClickListener(ignored->{controller.cycleRate();refresh();showControls();});
    mute=icon("volume","静音",34,false);LinearLayout.LayoutParams volume=new LinearLayout.LayoutParams(dp(34),dp(34));volume.rightMargin=dp(10);row.addView(mute,volume);mute.setOnClickListener(ignored->{controller.toggleMute();refresh();showControls();});
    ImageButton exit=icon("exit","退出全屏",34,false);row.addView(exit,new LinearLayout.LayoutParams(dp(34),dp(34)));exit.setOnClickListener(ignored->controller.exit());
    seek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
      public void onProgressChanged(SeekBar bar,int progress,boolean fromUser){if(fromUser)time.setText(clock(Math.round(controller.duration()*progress/1000.0))+" / "+clock(controller.duration()));}
      public void onStartTrackingTouch(SeekBar bar){dragging=true;showControls();}
      public void onStopTrackingTouch(SeekBar bar){dragging=false;controller.seek(Math.round(controller.duration()*bar.getProgress()/1000.0));showControls();}
    });
    root.setOnApplyWindowInsetsListener((view,insets)->{applyInsets(insets);return insets;});
    dialog.setContentView(root);
  }

  FrameLayout stage(){return stage;}
  void open(View output,int width,int height){
    if(opened)return;if(closed||activity.isFinishing()||activity.isDestroyed())throw new IllegalStateException("Video window is unavailable");
    originalOrientation=activity.getRequestedOrientation();
    Window window=dialog.getWindow();if(window==null)throw new IllegalStateException("Video window is unavailable");
    window.addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
    if(Build.VERSION.SDK_INT>=28){WindowManager.LayoutParams attributes=window.getAttributes();attributes.layoutInDisplayCutoutMode=WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;window.setAttributes(attributes);}
    dialog.show();window.setLayout(-1,-1);opened=true;
    try{
      moveOutput(output);
      // Only the temporary fullscreen owner changes orientation. The exact
      // prior Activity policy (including sensor/unspecified) is restored.
      orientationOwned=true;activity.setRequestedOrientation(width>height?ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE:ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
      immersive(window);if(Build.VERSION.SDK_INT>=33)removeBackCallback=Api33.back(dialog,controller::exit);
      root.requestApplyInsets();refresh();showControls();main.postDelayed(tick,250);
    }catch(RuntimeException failure){close(true);throw failure;}
  }
  private void moveOutput(View value){
    if(!(value.getParent() instanceof ViewGroup))throw new IllegalStateException("Video output has no owner");
    originalParent=(ViewGroup)value.getParent();originalIndex=originalParent.indexOfChild(value);originalParams=value.getLayoutParams();output=value;
    originalParent.removeView(value);stage.addView(value,new FrameLayout.LayoutParams(-1,-1,Gravity.CENTER));
  }
  private void restoreOutput(boolean restore){
    View value=output;ViewGroup parent=originalParent;ViewGroup.LayoutParams params=originalParams;int index=originalIndex;
    // Retire first: detach callbacks may synchronously close the video owner.
    output=null;originalParent=null;originalParams=null;
    if(value==null)return;ViewParent current=value.getParent();if(current instanceof ViewGroup)((ViewGroup)current).removeView(value);
    if(restore&&parent!=null)parent.addView(value,Math.max(0,Math.min(index,parent.getChildCount())),params);
  }
  void close(boolean restore){
    if(closed)return;closed=true;main.removeCallbacks(hide);main.removeCallbacks(tick);root.setKeepScreenOn(false);
    if(removeBackCallback!=null){try{removeBackCallback.run();}catch(RuntimeException ignored){}removeBackCallback=null;}
    try{restoreOutput(restore);}finally{
      try{dialog.dismiss();}finally{if(orientationOwned){orientationOwned=false;activity.setRequestedOrientation(originalOrientation);}}
    }
  }
  private void refresh(){
    boolean playing=controller.playing(),muted=controller.muted();float rate=controller.rate();
    if(!presented||playing!=lastPlaying){play.setImageDrawable(new Glyph(playing?"pause":"play"));play.setContentDescription(playing?"暂停":"播放");lastPlaying=playing;showControls();}
    if(!presented||muted!=lastMuted){mute.setImageDrawable(new Glyph(muted?"muted":"volume"));mute.setContentDescription(muted?"取消静音":"静音");lastMuted=muted;}
    if(!presented||rate!=lastRate){speed.setText(rate(rate));lastRate=rate;}
    presented=true;root.setKeepScreenOn(playing);loading.setVisibility(controller.buffering()?View.VISIBLE:View.GONE);
    boolean available=controller.available();play.setEnabled(available);mute.setEnabled(available);speed.setEnabled(available);seek.setEnabled(available&&controller.duration()>0);
    if(!dragging){long duration=controller.duration();seek.setProgress(duration>0?(int)Math.min(1000,controller.position()*1000.0/duration):0);seek.setSecondaryProgress(duration>0?(int)Math.min(1000,controller.buffered()*1000.0/duration):0);time.setText(clock(controller.position())+" / "+clock(duration));}
  }
  private void autoHide(){if(shouldHide(controller.playing(),controlsVisible,dragging))setControlsVisible(false);}
  private void showControls(){setControlsVisible(true);main.removeCallbacks(hide);if(shouldHide(controller.playing(),controlsVisible,dragging))main.postDelayed(hide,3000);}
  private void setControlsVisible(boolean value){controlsVisible=value;top.setVisibility(value?View.VISIBLE:View.GONE);bottom.setVisibility(value?View.VISIBLE:View.GONE);if(!value)main.removeCallbacks(hide);}
  static boolean shouldHide(boolean playing,boolean visible,boolean dragging){return playing&&visible&&!dragging;}
  static String clock(long milliseconds){long seconds=Math.max(0,milliseconds/1000);return seconds>=3600?String.format(Locale.US,"%d:%02d:%02d",seconds/3600,(seconds/60)%60,seconds%60):String.format(Locale.US,"%02d:%02d",seconds/60,seconds%60);}
  static String rate(float value){return value==(int)value?(int)value+"×":Float.toString(value)+"×";}
  private int dp(float value){return Math.round(value*activity.getResources().getDisplayMetrics().density);}
  private TextView text(int size){TextView label=new TextView(activity);label.setTextSize(size);label.setTextColor(Color.WHITE);label.setSingleLine(true);return label;}
  private GradientDrawable rounded(int color,int radius){GradientDrawable background=new GradientDrawable();background.setColor(color);background.setCornerRadius(dp(radius));return background;}
  private GradientDrawable gradient(GradientDrawable.Orientation direction){return new GradientDrawable(direction,new int[]{0xB3000000,Color.TRANSPARENT});}
  private ImageButton icon(String name,String description,int size,boolean circle){ImageButton button=new ImageButton(activity);button.setImageDrawable(new Glyph(name));button.setContentDescription(description);button.setBackground(rounded(name.equals("back")?Color.TRANSPARENT:0x73000000,circle?size/2:10));int padding=dp((size-22)/2f);button.setPadding(padding,padding,padding,padding);return button;}
  private void applyInsets(WindowInsets insets){
    int left,right,topInset,bottomInset;
    if(Build.VERSION.SDK_INT>=30){Insets safe=insets.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());left=safe.left;right=safe.right;topInset=safe.top;bottomInset=safe.bottom;}
    else{left=insets.getSystemWindowInsetLeft();right=insets.getSystemWindowInsetRight();topInset=insets.getSystemWindowInsetTop();bottomInset=insets.getSystemWindowInsetBottom();if(Build.VERSION.SDK_INT>=28&&insets.getDisplayCutout()!=null){left=Math.max(left,insets.getDisplayCutout().getSafeInsetLeft());right=Math.max(right,insets.getDisplayCutout().getSafeInsetRight());topInset=Math.max(topInset,insets.getDisplayCutout().getSafeInsetTop());bottomInset=Math.max(bottomInset,insets.getDisplayCutout().getSafeInsetBottom());}}
    top.setPadding(left,topInset,right,0);ViewGroup.LayoutParams header=top.getLayoutParams();header.height=dp(48)+topInset;top.setLayoutParams(header);
    bottom.setPadding(dp(14)+left,dp(20),dp(14)+right,dp(12)+bottomInset);
  }
  private static void immersive(Window window){
    if(Build.VERSION.SDK_INT>=30){window.setDecorFitsSystemWindows(false);WindowInsetsController controller=window.getInsetsController();if(controller!=null){controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);controller.hide(WindowInsets.Type.systemBars());}}
    else window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN|View.SYSTEM_UI_FLAG_HIDE_NAVIGATION|View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY|View.SYSTEM_UI_FLAG_LAYOUT_STABLE|View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN|View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
  }
  private static final class Api33 {
    static Runnable back(Dialog dialog,Runnable exit){android.window.OnBackInvokedCallback callback=exit::run;android.window.OnBackInvokedDispatcher dispatcher=dialog.getOnBackInvokedDispatcher();dispatcher.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,callback);return ()->dispatcher.unregisterOnBackInvokedCallback(callback);}
  }
  private static final class Glyph extends Drawable {
    private final String name;private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
    Glyph(String name){this.name=name;paint.setColor(Color.WHITE);paint.setStrokeWidth(2);paint.setStrokeCap(Paint.Cap.ROUND);paint.setStrokeJoin(Paint.Join.ROUND);}
    @Override public void draw(Canvas canvas){int save=canvas.save();canvas.translate(getBounds().left,getBounds().top);canvas.scale(getBounds().width()/24f,getBounds().height()/24f);paint.setStyle(Paint.Style.STROKE);Path path=new Path();
      switch(name){
        case "play":paint.setStyle(Paint.Style.FILL);path.moveTo(8,4);path.lineTo(21,12);path.lineTo(8,20);path.close();canvas.drawPath(path,paint);break;
        case "pause":paint.setStyle(Paint.Style.FILL);canvas.drawRoundRect(6,4,10,20,1,1,paint);canvas.drawRoundRect(14,4,18,20,1,1,paint);break;
        case "back":path.moveTo(15,4);path.lineTo(7,12);path.lineTo(15,20);canvas.drawPath(path,paint);break;
        case "exit":path.moveTo(3,8);path.lineTo(8,8);path.lineTo(8,3);path.moveTo(16,3);path.lineTo(16,8);path.lineTo(21,8);path.moveTo(3,16);path.lineTo(8,16);path.lineTo(8,21);path.moveTo(16,21);path.lineTo(16,16);path.lineTo(21,16);canvas.drawPath(path,paint);break;
        default:path.moveTo(3,9);path.lineTo(7,9);path.lineTo(12,5);path.lineTo(12,19);path.lineTo(7,15);path.lineTo(3,15);path.close();canvas.drawPath(path,paint);if(name.equals("muted")){canvas.drawLine(16,9,22,15,paint);canvas.drawLine(22,9,16,15,paint);}else{canvas.drawArc(new RectF(10,5,22,19),-50,100,false,paint);canvas.drawArc(new RectF(11,9,17,15),-65,130,false,paint);}break;
      }canvas.restoreToCount(save);
    }
    @Override public void setAlpha(int alpha){paint.setAlpha(alpha);}
    @Override public void setColorFilter(ColorFilter filter){paint.setColorFilter(filter);}
    @Override public int getOpacity(){return PixelFormat.TRANSLUCENT;}
  }
}
