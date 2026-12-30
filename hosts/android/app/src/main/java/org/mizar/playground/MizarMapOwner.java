package org.mizar.playground;

import android.app.Dialog;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.util.*;
import java.util.function.Consumer;

/** Adapted from MizarLocalMapActivity's sealed origin, WebMessageListener,
 * allowlisted SDK loads and document ownership. Uses a Dialog in the current
 * MainActivity so existing foreground GPS/permission services remain authoritative.
 * No provider file, business endpoint, native HTTP proxy or external-map SDK.
 */
final class MizarMapOwner {
    interface LocationPort {void invoke(String action,JSONObject args,BridgeResult.Once result);}
    static final List<String> OPERATIONS=Arrays.asList("chooseLocation","openLocation","cancelMap","createMapContext","mapContextCommand","closeMapContext");
    static boolean supported(){return WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER);}
    private static MizarMapOwner physicalOwner;
    private final MainActivity activity;private final LocationPort location;private final Handler main=new Handler(Looper.getMainLooper());
    private Dialog dialog;private WebView web;private JSONObject config;private BridgeResult.Once completion;private String request="",document="",locationId="",locationQuery="";private Runnable timer;private boolean disposed,loaded,terminal;
    private final Consumer<Map<String,Object>> emit;private MizarMapContextChannel context;
    MizarMapOwner(MainActivity activity,LocationPort location){this(activity,location,null);}
    MizarMapOwner(MainActivity activity,LocationPort location,Consumer<Map<String,Object>> emit){this.activity=activity;this.location=location;this.emit=emit;}
    void invoke(String action,String raw,BridgeResult.Once result){
      boolean created=false;
      try{if(disposed&&!"closeMapContext".equals(action)){result.complete(BridgeResult.failure("CANCELLED","Map owner disposed."));return;}if(raw==null||raw.length()>("mapContextCommand".equals(action)?65536:8192))throw new IllegalArgumentException();JSONObject args=new JSONObject(raw);
        if("mapContextCommand".equals(action)){if(context==null){result.complete(BridgeResult.failure("CANCELLED","Exact map context is unavailable."));return;}context.command(args,result);return;}
        if("closeMapContext".equals(action)){if(!MizarMapContextChannel.fields(args,"requestId","documentId")||!MizarMapPolicy.id(args.opt("requestId"),160)||args.has("documentId")&&!MizarMapPolicy.id(args.opt("documentId"),160))throw new IllegalArgumentException();if(request.equals(args.opt("requestId"))){if(context==null||!context.matches(args)){result.complete(BridgeResult.failure("CANCELLED","Map document mismatch."));return;}context.close(result);}else result.complete(BridgeResult.success(Collections.singletonMap("closed",true)));return;}
        if("cancelMap".equals(action)){if(args.length()!=1||!MizarMapPolicy.id(args.opt("requestId"),160))throw new IllegalArgumentException();if(args.getString("requestId").equals(request))finish(BridgeResult.failure("CANCELLED","Map cancelled."));result.complete(BridgeResult.success(null));return;}
        if(!supported()){result.complete(BridgeResult.failure("UNSUPPORTED","System WebView does not support scoped messages."));return;}
        validate(args,action);if("createMapContext".equals(action)&&emit==null){result.complete(BridgeResult.failure("UNSUPPORTED","Actual map event source is missing."));return;}if(physicalOwner!=null){result.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","A map window is already active."));return;}
        physicalOwner=this;config=args;request=args.getString("requestId");document="";loaded=false;terminal=false;completion=result;created=true;
        context="createMapContext".equals(action)?new MizarMapContextChannel(request,main,emit,value->script("__mizarMapContextCommand",value),code->finish(BridgeResult.failure(code,"Owned map context closed.")),result):null;
        timer=()->finish(BridgeResult.failure("TIMEOUT","Map operation timed out."));main.postDelayed(timer,args.getLong("timeout"));show();
      }catch(Exception error){if(created)finish(BridgeResult.failure("SYSTEM_ERROR","Sealed map could not open."));else result.complete(BridgeResult.failure("INVALID_ARGUMENT","Invalid map parameters."));}
    }
    private void validate(JSONObject args,String action)throws Exception{
      Set<String> allowed=new HashSet<>(Arrays.asList("requestId","mode","key","provider","coordinateSystem","inputCoordinateSystem","projection","version","sdkUrl","vectorTileUrl","labelTileUrl","latitude","longitude","name","address","title","timeout"));if("createMapContext".equals(action))allowed.add("zoom");for(Iterator<String> keys=args.keys();keys.hasNext();)if(!allowed.contains(keys.next()))throw new IllegalArgumentException();
      if(!MizarMapPolicy.id(args.opt("requestId"),160)||!MizarMapPolicy.key(args.opt("key"))||!"tianditu".equals(args.opt("provider"))||!"WGS84".equals(args.opt("coordinateSystem"))||!"wgs84".equals(args.opt("inputCoordinateSystem"))||!"EPSG:4326".equals(args.opt("projection"))||args.optInt("version")!=1||!"https://api.tianditu.gov.cn/api".equals(args.opt("sdkUrl"))||!"https://t0.tianditu.gov.cn/vec_c/wmts".equals(args.opt("vectorTileUrl"))||!"https://t0.tianditu.gov.cn/cva_c/wmts".equals(args.opt("labelTileUrl")))throw new IllegalArgumentException();
      String mode="chooseLocation".equals(action)?"choose":"openLocation".equals(action)?"open":"createMapContext".equals(action)?"context":"";if(mode.isEmpty()||!mode.equals(args.opt("mode")))throw new IllegalArgumentException();
      if((!"choose".equals(mode)||args.has("latitude")||args.has("longitude"))&&!MizarMapPolicy.coordinates(args.opt("longitude"),args.opt("latitude")))throw new IllegalArgumentException();
      if("context".equals(mode)&&(!(args.opt("zoom") instanceof Number)||!Double.isFinite(args.getDouble("zoom"))||args.getDouble("zoom")<0||args.getDouble("zoom")>17))throw new IllegalArgumentException();
      Object timeout=args.opt("timeout");if(!(timeout instanceof Number)||((Number)timeout).doubleValue()!=((Number)timeout).longValue()||((Number)timeout).longValue()<1||((Number)timeout).longValue()>600000)throw new IllegalArgumentException();
      for(String field:Arrays.asList("title","name","address"))if(!(args.opt(field) instanceof String)||args.getString(field).length()>("title".equals(field)?80:1000))throw new IllegalArgumentException();
    }
    private void show(){
      dialog=new Dialog(activity);dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);web=new WebView(activity);dialog.setContentView(web);dialog.setCancelable(true);dialog.setOnCancelListener(value->finish(BridgeResult.failure("CANCELLED","Map cancelled.")));
      dialog.setOnDismissListener(value->{if(!terminal)finish(BridgeResult.failure("CANCELLED","Map closed."));});
      WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);settings.setGeolocationEnabled(false);settings.setSupportMultipleWindows(false);settings.setJavaScriptCanOpenWindowsAutomatically(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
      WebViewCompat.addWebMessageListener(web,"MizarLocationPicker",Collections.singleton(MizarMapPolicy.ORIGIN),(view,message,origin,mainFrame,proxy)->{if(view!=web||terminal||!MizarMapPolicy.messageSource(origin.toString(),mainFrame,view.getUrl()))return;try{receive(message.getData());}catch(IllegalStateException ignored){}});
      web.setWebChromeClient(new WebChromeClient());web.setDownloadListener((url,agent,disposition,mime,length)->{});
      web.setWebViewClient(new WebViewClient(){
        @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest target){if(terminal||!"GET".equals(target.getMethod()))return denied();String url=target.getUrl().toString(),path=MizarMapPolicy.assetPath(url);if(target.isForMainFrame()&&!MizarMapPolicy.ENTRY.equals(url))return denied();if(path!=null){try{String mime=path.endsWith(".js")?"application/javascript":path.endsWith(".css")?"text/css":path.endsWith(".html")?"text/html":"text/plain";Map<String,String> headers=new HashMap<>();headers.put("Cache-Control","no-store");headers.put("X-Content-Type-Options","nosniff");return new WebResourceResponse(mime,"UTF-8",200,"OK",headers,activity.getAssets().open(path));}catch(Exception error){return denied();}}return !target.isForMainFrame()&&MizarMapPolicy.browserResource(url,"https://api.tianditu.gov.cn/api")?null:denied();}
        @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){return true;}
        @Override public boolean shouldOverrideUrlLoading(WebView view,String url){return true;}
        @Override public void onPageStarted(WebView view,String url,Bitmap icon){if(loaded||!MizarMapPolicy.ENTRY.equals(url)){finish(BridgeResult.failure("CANCELLED","Map document replaced."));return;}loaded=true;}
        @Override public boolean onRenderProcessGone(WebView view,RenderProcessGoneDetail detail){finish(BridgeResult.failure("SYSTEM_ERROR","Map renderer closed."));return true;}
      });
      dialog.show();Window window=dialog.getWindow();if(window!=null){window.setLayout(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT);window.setStatusBarColor(Color.WHITE);window.setNavigationBarColor(Color.WHITE);window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);}web.loadUrl(MizarMapPolicy.ENTRY);
    }
    private static WebResourceResponse denied(){return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",Collections.singletonMap("Cache-Control","no-store"),new ByteArrayInputStream(new byte[0]));}
    private void script(String name,JSONObject value){if(web!=null&&!terminal&&MizarMapPolicy.ENTRY.equals(web.getUrl()))web.evaluateJavascript("window."+name+"&&window."+name+"("+value+")",null);}
    private void receive(String raw){if(raw==null||raw.length()>(context==null?16384:65536)||terminal)return;try{JSONObject message=new JSONObject(raw);String doc=message.optString("documentId"),type=message.optString("type");if(!MizarMapPolicy.id(doc,160))return;
      if ("map-ready".equals(type)) {
        if (!document.isEmpty()) return;
        document = doc;
        JSONObject init = new JSONObject(config.toString());
        init.put("navigationSupported", false);
        if ("choose".equals(config.optString("mode"))) {
          // 手动选点不应再次触发授权；粗略位置也可用于初始定位。
          init.put("locateOnOpen", activity.checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED
              || activity.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED);
        }
        script("__mizarLocalMapInit", init);
        return;
      }
      if(!doc.equals(document)||!request.equals(message.opt("requestId")))return;
      if(context!=null&&context.receive(message,document)){if("map-context-ready".equals(type))main.removeCallbacks(timer);return;}
      if("cancel".equals(type)){finish("open".equals(config.optString("mode"))?BridgeResult.success(Collections.singletonMap("opened",true)):BridgeResult.failure("CANCELLED","Map selection cancelled."));return;}
      if("locate".equals(type)){String query=message.optString("queryId");if(!MizarMapPolicy.id(query,80)||!locationId.isEmpty())return;locationId="map-gps-"+UUID.randomUUID();locationQuery=query;String id=locationId;JSONObject args=new JSONObject().put("requestId",id).put("accuracy","high").put("timeout",12000);location.invoke("getLocation",args,new BridgeResult.Once(envelope->{if(!id.equals(locationId)||terminal||!doc.equals(document))return;locationId="";locationQuery="";try{JSONObject reply=new JSONObject().put("documentId",doc).put("requestId",request).put("queryId",query).put("ok",!envelope.containsKey("error"));if(!envelope.containsKey("error"))reply.put("data",new JSONObject((Map<?,?>)envelope.get("data")));script("__mizarMapLocationReply",reply);}catch(Exception ignored){}}));return;}
      if("location-cancel".equals(type)){if(locationQuery.equals(message.opt("queryId")))cancelLocation();return;}
      if("success".equals(type)&&"choose".equals(config.opt("mode"))){JSONObject selected=message.optJSONObject("payload");if(selected==null||!MizarMapPolicy.coordinates(selected.opt("longitude"),selected.opt("latitude"))||!"WGS84".equals(selected.opt("coordinateSystem"))||!"EPSG:4326".equals(selected.opt("projection"))||!"tianditu".equals(selected.opt("provider")))return;String name=selected.optString("name"),address=selected.optString("address");if(name.length()>1000||address.length()>1000)return;Map<String,Object> result=new LinkedHashMap<>();result.put("latitude",selected.getDouble("latitude"));result.put("longitude",selected.getDouble("longitude"));result.put("name",name);result.put("address",address);result.put("coordinateSystem","wgs84");result.put("provider","tianditu");finish(BridgeResult.success(result));}
    }catch(Exception ignored){/* No bridge payload, coordinates or provider keys in logs. */}}
    private void cancelLocation(){String id=locationId;locationId="";locationQuery="";if(!id.isEmpty())try{location.invoke("cancelLocationRequest",new JSONObject().put("requestId",id),new BridgeResult.Once(value->{}));}catch(Exception ignored){}}
    private void finish(Map<String,Object> result){if(terminal||completion==null)return;terminal=true;cancelLocation();main.removeCallbacks(timer);BridgeResult.Once callback=completion;completion=null;WebView old=web;web=null;Dialog window=dialog;dialog=null;if(old!=null){try{WebViewCompat.removeWebMessageListener(old,"MizarLocationPicker");old.stopLoading();old.loadUrl("about:blank");old.removeAllViews();old.destroy();}catch(RuntimeException ignored){}}if(window!=null)window.dismiss();config=null;document="";request="";if(physicalOwner==this)physicalOwner=null;if(context!=null){Object error=result.get("error");String code=error instanceof Map?String.valueOf(((Map<?,?>)error).get("code")):"CANCELLED";context.retired(code);context=null;}callback.complete(result);}
    void dispose(){disposed=true;finish(BridgeResult.failure("CANCELLED","Map owner disposed."));}
}
