package org.mizar.playground;
import android.app.Activity;
import android.app.Dialog;
import android.graphics.Bitmap;
import android.os.Handler;
import android.os.Looper;
import android.view.Window;
import android.view.ViewGroup;
import android.webkit.*;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import java.util.function.Consumer;
/** Isolated package/message authority; Android's default cookie profile is not
 * claimed cleared/partitioned. No global CookieManager/WebStorage mutations. */
final class MizarWebViewOwner {
  static final List<String> OPERATIONS=Arrays.asList("createWebViewContext","webViewContextPostMessage","closeWebViewContext","reloadWebViewContext","prepareEditorImage","bindEditorImages","releaseEditorImages");
  static boolean supported(){return WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER);}
  static boolean editorAvailable(android.content.Context context){try{
    byte[] manifest=editorResource(context,"manifest.json",65536);MizarWebViewPolicy compiled=new MizarWebViewPolicy(new String(manifest,StandardCharsets.UTF_8));
    JSONObject wire=new JSONObject().put("requestId","editor-probe").put("target","mizar-editor").put("entry","editor.html").put("resources",new JSONArray(Arrays.asList("editor.html","editor.css","editor.js","channel.js"))).put("timeout",1);
    JSONObject own=compiled.declaration(wire);if(own==null)return false;for(String name:Arrays.asList("editor.html","editor.css","editor.js","channel.js"))if(!compiled.bytes(name,editorResource(context,name,2097152)))return false;return true;
  }catch(Exception error){return false;}}
  private static byte[] editorResource(android.content.Context context,String name,int maximum)throws Exception{try(InputStream input=context.getAssets().open(MizarWebViewPolicy.ROOT+name);ByteArrayOutputStream bytes=new ByteArrayOutputStream()){byte[] chunk=new byte[8192];int count;while((count=input.read(chunk))!=-1){if(bytes.size()+count>maximum)throw new IOException();bytes.write(chunk,0,count);}return bytes.toByteArray();}}
  private static MizarWebViewOwner physical;
  private final Activity activity;private final Consumer<Map<String,Object>> emit;private final java.util.function.BooleanSupplier foreground;private final Handler main=new Handler(Looper.getMainLooper());
  private Dialog dialog;private WebView web;private MizarWebViewPolicy policy;private JSONObject input;private BridgeResult.Once creating,posting,reloading;private final List<BridgeResult.Once> closes=new ArrayList<>();private final Set<String> resources=new HashSet<>(),documents=new HashSet<>();
  private String reloadPrevious="",reloadId="";private int reloadCount;
  private final Set<String> nonces=new HashSet<>();
  private JSONObject pendingReady;private String request="",document="",message="",nonce="",prefix="",entry="",closingCode="CANCELLED";private long sequence;private boolean disposed,closing,retired,started,opened,initialized,ready,showAttempted,dismissed;private Runnable creationTimer,postTimer;private MizarWebViewRetirement retirement;
  MizarWebViewOwner(Activity activity,Consumer<Map<String,Object>> emit){this(activity,emit,()->false);}
  private MizarEditorAssets editorAssets;private final java.util.concurrent.atomic.AtomicLong editorEpoch=new java.util.concurrent.atomic.AtomicLong();
  private boolean editorStreamsClosing,editorStreamsClosed,editorStreamsUnknown;
  void setEditorAssets(MizarEditorAssets value){if(editorAssets!=null&&editorAssets!=value)throw new IllegalStateException("Original editor pool cannot be replaced.");editorAssets=value;}
  private boolean editorActive(String identifier){return editorAssets!=null&&ready&&trusted()&&input!=null&&"mizar-editor".equals(input.opt("target"))&&request.equals(identifier);}
  MizarWebViewOwner(Activity activity,Consumer<Map<String,Object>> emit,java.util.function.BooleanSupplier foreground){this.activity=activity;this.emit=emit;this.foreground=foreground;}
  void invoke(String action,String raw,BridgeResult.Once result){main.post(()->dispatch(action,raw,result));}
  private void dispatch(String action,String raw,BridgeResult.Once result){try{
    if(disposed&&!"closeWebViewContext".equals(action)&&!"releaseEditorImages".equals(action)){result.complete(BridgeResult.failure("CANCELLED","WebView owner retired."));return;}if(raw==null||raw.getBytes(StandardCharsets.UTF_8).length>65536)throw new IllegalArgumentException();JSONObject args=new JSONObject(raw);
    if(Arrays.asList("prepareEditorImage","bindEditorImages","releaseEditorImages").contains(action)){
      if(editorAssets==null){result.complete(BridgeResult.failure("UNSUPPORTED","The private editor image pool is not registered."));return;}
      if("prepareEditorImage".equals(action)){if(args.length()!=2||!MizarWebViewPolicy.fields(args,"requestId","fileId")||!MizarWebViewPolicy.id(args.opt("requestId"))||!(args.opt("fileId") instanceof String)||args.getString("fileId").length()<1||args.getString("fileId").length()>256)throw new IllegalArgumentException();if(!editorActive(args.getString("requestId"))){result.complete(BridgeResult.failure("CANCELLED","Exact editor document is not active."));return;}long epoch=editorEpoch.get();editorAssets.prepare(args.getString("fileId"),()->editorEpoch.get()==epoch,result);return;}
      boolean binding="bindEditorImages".equals(action);if(args.length()!=(binding?2:1)||!MizarWebViewPolicy.fields(args,binding?new String[]{"requestId","assetIds"}:new String[]{"assetIds"})||!(args.opt("assetIds") instanceof JSONArray))throw new IllegalArgumentException();JSONArray rawIds=args.getJSONArray("assetIds");if(rawIds.length()>8)throw new IllegalArgumentException();List<String> ids=new ArrayList<>();for(int n=0;n<rawIds.length();n++){Object id=rawIds.get(n);if(!(id instanceof String)||!((String)id).matches("editor-asset-[a-f0-9]{32}")||ids.contains(id))throw new IllegalArgumentException();ids.add((String)id);}
      if(binding){if(!MizarWebViewPolicy.id(args.opt("requestId"))||!editorActive(args.getString("requestId"))){result.complete(BridgeResult.failure("CANCELLED","Exact editor document is not active."));return;}try{editorAssets.bind(request,ids);result.complete(BridgeResult.success(Collections.singletonMap("bound",true)));}catch(Exception error){result.complete(BridgeResult.failure(MizarEditorAssets.failureCode(error),"Editor assets are not owned by this pool."));}}
      else result.complete(editorAssets.release(ids)?BridgeResult.success(Collections.singletonMap("released",true)):BridgeResult.failure("RESOURCE_EXHAUSTED","The exact image is still bound, read or awaiting physical cleanup."));return;
    }
    if("closeWebViewContext".equals(action)){if(!MizarWebViewPolicy.fields(args,"requestId","documentId")||!MizarWebViewPolicy.id(args.opt("requestId"))||args.has("documentId")&&!MizarWebViewPolicy.id(args.opt("documentId")))throw new IllegalArgumentException();if(request.equals(args.opt("requestId"))&&!retired){if(args.has("documentId")&&!document.equals(args.opt("documentId"))){result.complete(BridgeResult.failure("CANCELLED","Exact document mismatch."));return;}if(closes.size()>=16){result.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","Close quota exceeded."));return;}closes.add(result);close("CANCELLED");}else result.complete(BridgeResult.success(Collections.singletonMap("closed",true)));return;}
    if("webViewContextPostMessage".equals(action)){if(!MizarWebViewPolicy.fields(args,"requestId","documentId","messageId","channel","data")||args.length()!=5||!MizarWebViewPolicy.id(args.opt("requestId"))||!MizarWebViewPolicy.id(args.opt("documentId"))||!MizarWebViewPolicy.id(args.opt("messageId"))||!(args.opt("channel") instanceof String)||!args.getString("channel").matches("[A-Za-z][A-Za-z0-9_.:-]{0,63}")||!MizarWebViewPolicy.data(args.opt("data")))throw new IllegalArgumentException();if(!trusted()||!ready||!request.equals(args.opt("requestId"))||!document.equals(args.opt("documentId"))){result.complete(BridgeResult.failure("CANCELLED","Exact document retired."));return;}if(posting!=null){result.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","A real message is pending."));return;}posting=result;message=args.getString("messageId");postTimer=()->close("TIMEOUT");main.postDelayed(postTimer,8000);JSONObject value=new JSONObject(args.toString());value.put("type","webview-post");send(value);return;}
    if("reloadWebViewContext".equals(action)){reload(args,result);return;}
    if(!"createWebViewContext".equals(action))throw new IllegalArgumentException();if(!supported()||emit==null){result.complete(BridgeResult.failure("UNSUPPORTED","Registered scoped WebView source is required."));return;}
    if(activity==null||activity.isDestroyed()||activity.isFinishing()||!foreground.getAsBoolean()){result.complete(BridgeResult.failure("CANCELLED","The exact packaged-page owner is not foreground."));return;}
    MizarWebViewPolicy compiled;try{compiled=new MizarWebViewPolicy(new String(read(MizarWebViewPolicy.ROOT+"manifest.json",65536),StandardCharsets.UTF_8));}catch(Exception unavailable){result.complete(BridgeResult.failure("NOT_INITIALIZED","Packaged WebView manifest unavailable."));return;}JSONObject declared=compiled.declaration(args);if(declared==null){result.complete(BridgeResult.failure("NOT_INITIALIZED","Target absent from compiled package."));return;}if(physical!=null){result.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","Physical WebView still owned."));return;}
    physical=this;editorStreamsClosing=false;editorStreamsClosed=false;editorStreamsUnknown=false;policy=compiled;input=args;request=args.getString("requestId");creating=result;reloading=null;reloadPrevious="";reloadId="";reloadCount=0;documents.clear();document="";message="";sequence=0;closing=false;retired=false;started=false;opened=false;ready=false;initialized=false;showAttempted=false;dismissed=false;retirement=new MizarWebViewRetirement();pendingReady=null;resources.clear();for(int n=0;n<declared.getJSONArray("resources").length();n++)resources.add(declared.getJSONArray("resources").getString(n));byte[] random=new byte[16];new SecureRandom().nextBytes(random);StringBuilder token=new StringBuilder();for(byte value:random)token.append(String.format(Locale.ROOT,"%02x",value&255));nonce=token.toString();prefix="/r/"+request+"/";entry=MizarWebViewPolicy.ORIGIN+prefix+declared.getString("entry")+"#nonce="+nonce;creationTimer=()->close("TIMEOUT");main.postDelayed(creationTimer,args.getLong("timeout"));show();
  }catch(Exception error){if(physical==this&&!retired&&creating==result)close("SYSTEM_ERROR");else result.complete(BridgeResult.failure("INVALID_ARGUMENT","Invalid packaged WebView request."));}}
  private byte[] read(String path,int maximum)throws Exception{try(InputStream stream=activity.getAssets().open(path);ByteArrayOutputStream bytes=new ByteArrayOutputStream()){byte[] chunk=new byte[8192];int count;while((count=stream.read(chunk))!=-1){if(bytes.size()+count>maximum)throw new IOException("Bounded resource required");bytes.write(chunk,0,count);}return bytes.toByteArray();}}
  private void reload(JSONObject args,BridgeResult.Once result)throws Exception{
    if(args.length()!=4||!MizarWebViewPolicy.fields(args,"requestId","documentId","reloadId","timeout")||!MizarWebViewPolicy.id(args.opt("requestId"))||!MizarWebViewPolicy.id(args.opt("documentId"))||!MizarWebViewPolicy.id(args.opt("reloadId"))||!MizarWebViewPolicy.integer(args.opt("timeout"),600000)||args.getLong("timeout")<1)throw new IllegalArgumentException();
    if(input==null||"mizar-editor".equals(input.opt("target"))){result.complete(BridgeResult.failure("UNSUPPORTED","The sealed editor document cannot reload."));return;}
    if(reloading!=null||reloadCount>=32){result.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","The original reload remains pending or its history is full."));return;}
    if(!trusted()||!ready||!opened||!request.equals(args.opt("requestId"))||!document.equals(args.opt("documentId"))||!foreground.getAsBoolean()||activity.isFinishing()||activity.isDestroyed()){result.complete(BridgeResult.failure("CANCELLED","The original packaged window is not foreground."));return;}
    byte[] random=new byte[16];new SecureRandom().nextBytes(random);StringBuilder token=new StringBuilder();for(byte value:random)token.append(String.format(Locale.ROOT,"%02x",value&255));String nextNonce=token.toString();if(nonces.contains(nextNonce)){result.complete(BridgeResult.failure("SYSTEM_ERROR","The new document nonce was not fresh."));return;}
    send(new JSONObject().put("type","webview-retire").put("requestId",request).put("documentId",document));
    reloading=result;reloadPrevious=document;reloadId=args.getString("reloadId");reloadCount++;ready=false;initialized=false;started=false;pendingReady=null;document="";sequence=0;
    BridgeResult.Once oldPost=posting;posting=null;message="";if(postTimer!=null)main.removeCallbacks(postTimer);postTimer=null;
    nonce=nextNonce;nonces.add(nonce);prefix="/r/"+request+"/"+reloadId+"/";entry=MizarWebViewPolicy.ORIGIN+prefix+input.getString("entry")+"#nonce="+nonce;
    complete(oldPost,BridgeResult.failure("CANCELLED","The previous document permanently retired."));
    creationTimer=()->close("TIMEOUT");main.postDelayed(creationTimer,args.getLong("timeout"));
    try{web.stopLoading();web.loadUrl(entry);}catch(RuntimeException error){close("SYSTEM_ERROR");}
  }
  private void show(){dialog=new Dialog(activity);dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);web=new WebView(activity);android.widget.LinearLayout root=new android.widget.LinearLayout(activity);root.setOrientation(android.widget.LinearLayout.VERTICAL);android.widget.Button closeButton=new android.widget.Button(activity);closeButton.setText("关闭");closeButton.setContentDescription("关闭应用内页面");closeButton.setOnClickListener(value->close("CANCELLED"));root.addView(closeButton,new android.widget.LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.WRAP_CONTENT));root.addView(web,new android.widget.LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,0,1));dialog.setContentView(root);dialog.setCancelable(true);dialog.setOnCancelListener(value->close("CANCELLED"));dialog.setOnShowListener(value->{opened=true;if(pendingReady!=null)completeReady(pendingReady);});dialog.setOnDismissListener(value->{dismissed=true;if(!closing){closing=true;closingCode="CANCELLED";}retire();});WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(false);settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);settings.setGeolocationEnabled(false);settings.setSupportMultipleWindows(false);settings.setJavaScriptCanOpenWindowsAutomatically(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
    WebViewCompat.addWebMessageListener(web,"MizarPackagedWebView",Collections.singleton(MizarWebViewPolicy.ORIGIN),(view,value,origin,mainFrame,proxy)->{if(view!=web||!mainFrame||origin==null||!MizarWebViewPolicy.ORIGIN.equals(origin.toString())||!trusted())return;try{receive(value.getData());}catch(IllegalStateException ignored){/* Binary/unknown messages do not become string packets. */}});web.setDownloadListener((url,agent,disposition,mime,size)->{});web.setWebChromeClient(new WebChromeClient());web.setWebViewClient(new WebViewClient(){
      @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest target){if(closing||retired||!"GET".equals(target.getMethod())||target.isForMainFrame()&&!mainURL(target.getUrl().toString()))return denied();String imagePrefix=MizarWebViewPolicy.ORIGIN+prefix+"_editor-image/",url=target.getUrl().toString();if(!target.isForMainFrame()&&editorAssets!=null&&input!=null&&"mizar-editor".equals(input.opt("target"))&&url.startsWith(imagePrefix)){String id=url.substring(imagePrefix.length());if(!id.matches("editor-asset-[a-f0-9]{32}"))return denied();try{InputStream bytes=editorAssets.open(request,id);if(bytes==null)return denied();Map<String,String> headers=new HashMap<>();headers.put("Cache-Control","no-store");headers.put("X-Content-Type-Options","nosniff");return new WebResourceResponse(editorAssets.mime(id),null,200,"OK",headers,bytes);}catch(Exception error){return denied();}}String file=policy.resource(url,prefix,resources);if(file==null||!target.isForMainFrame()&&file.endsWith(".html"))return denied();try{byte[] bytes=read(MizarWebViewPolicy.ROOT+file,2097152);if(!policy.bytes(file,bytes))return denied();Map<String,String> headers=new HashMap<>();headers.put("Content-Security-Policy",MizarWebViewPolicy.CSP);headers.put("Cache-Control","no-store");headers.put("X-Content-Type-Options","nosniff");return new WebResourceResponse(mime(file),"UTF-8",200,"OK",headers,new ByteArrayInputStream(bytes));}catch(Exception error){return denied();}}
      @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest target){close("CANCELLED");return true;}
      @Override public boolean shouldOverrideUrlLoading(WebView view,String target){close("CANCELLED");return true;}
      @Override public void onPageStarted(WebView view,String target,Bitmap icon){if(started||!mainURL(target)){close("CANCELLED");return;}started=true;}
      @Override public boolean onRenderProcessGone(WebView view,RenderProcessGoneDetail detail){close("SYSTEM_ERROR");return true;}
    });showAttempted=true;dialog.show();Window window=dialog.getWindow();if(window!=null)window.setLayout(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT);web.loadUrl(entry);
  }
  static String mime(String file){return file.endsWith(".js")?"application/javascript":file.endsWith(".css")?"text/css":file.endsWith(".html")?"text/html":file.endsWith(".svg")?"image/svg+xml":file.endsWith(".png")?"image/png":file.endsWith(".jpg")||file.endsWith(".jpeg")?"image/jpeg":file.endsWith(".webp")?"image/webp":"text/plain";}
  private static WebResourceResponse denied(){return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",Collections.singletonMap("Cache-Control","no-store"),new ByteArrayInputStream(new byte[0]));}
  private boolean mainURL(String url){return entry.equals(url)||!entry.isEmpty()&&entry.split("#",2)[0].equals(url);}
  private void completeReady(JSONObject value){try{if(closing||retired||ready||!opened)return;if(documents.contains(document)||reloading!=null&&(!foreground.getAsBoolean()||document.equals(reloadPrevious))){close("CANCELLED");return;}ready=true;documents.add(document);if(reloading==null)nonces.clear();nonces.add(nonce);pendingReady=null;main.removeCallbacks(creationTimer);Map<String,Object> result=new LinkedHashMap<>();result.put("requestId",request);result.put("target",input.getString("target"));result.put("documentId",document);result.put("source","android-webview");result.put("messaging",true);result.put("timestamp",value.opt("timestamp"));if(reloading!=null){result.put("previousDocumentId",reloadPrevious);result.put("reloadId",reloadId);result.put("reloaded",true);BridgeResult.Once callback=reloading;reloading=null;complete(callback,BridgeResult.success(result));}else{BridgeResult.Once callback=creating;creating=null;complete(callback,BridgeResult.success(result));}}catch(Exception error){close("SYSTEM_ERROR");}}
  private boolean trusted(){return !closing&&!retired&&physical==this&&web!=null&&mainURL(web.getUrl());}
  private void send(JSONObject value)throws Exception{if(!trusted())return;JSONObject envelope=new JSONObject().put("mizarPackagedWebView",true).put("nonce",nonce).put("message",value);String json=envelope.toString();if(json.getBytes(StandardCharsets.UTF_8).length>65536)throw new IllegalArgumentException();web.evaluateJavascript("window.__mizarWebViewContextReceive&&window.__mizarWebViewContextReceive("+json+")",null);}
  private void receive(String raw){try{if(raw==null||raw.getBytes(StandardCharsets.UTF_8).length>65536||!trusted())return;JSONObject envelope=new JSONObject(raw);if(!MizarWebViewPolicy.fields(envelope,"mizarPackagedWebView","nonce","message")||envelope.length()!=3||!Boolean.TRUE.equals(envelope.opt("mizarPackagedWebView"))||!nonce.equals(envelope.opt("nonce"))||!(envelope.opt("message") instanceof JSONObject))return;JSONObject value=envelope.getJSONObject("message");if(!MizarWebViewPolicy.id(value.opt("documentId")))return;
    if("webview-ready".equals(value.opt("type"))){if(!MizarWebViewPolicy.fields(value,"type","documentId")||value.length()!=2)return;if(!document.isEmpty()&&!document.equals(value.getString("documentId"))){close("CANCELLED");return;}if(initialized)return;document=value.getString("documentId");initialized=true;send(new JSONObject().put("type","webview-init").put("requestId",request).put("target",input.getString("target")).put("documentId",document));return;}
    if(!document.equals(value.opt("documentId"))||!request.equals(value.opt("requestId")))return;
    if("webview-initialized".equals(value.opt("type"))&&!ready&&initialized){if(!MizarWebViewPolicy.fields(value,"type","requestId","target","documentId","timestamp")||value.length()!=5||!input.getString("target").equals(value.opt("target"))||!MizarWebViewPolicy.integer(value.opt("timestamp"),9007199254740991L))return;if(!opened)pendingReady=value;else completeReady(value);return;}
    if(!ready)return;if(("webview-ack".equals(value.opt("type"))||"webview-nack".equals(value.opt("type")))&&posting!=null&&message.equals(value.opt("messageId"))&&MizarWebViewPolicy.integer(value.opt("timestamp"),9007199254740991L)){boolean ack="webview-ack".equals(value.opt("type"));if(value.length()!=6||!MizarWebViewPolicy.fields(value,"type","requestId","documentId","messageId","timestamp",ack?"received":"errorCode")||ack&&!Boolean.TRUE.equals(value.opt("received"))||!ack&&!Arrays.asList("INVALID_ARGUMENT","UNSUPPORTED","RESOURCE_EXHAUSTED").contains(value.opt("errorCode")))return;BridgeResult.Once callback=posting;posting=null;main.removeCallbacks(postTimer);if(ack){Map<String,Object> result=new LinkedHashMap<>();result.put("requestId",request);result.put("documentId",document);result.put("messageId",message);result.put("received",true);result.put("timestamp",value.opt("timestamp"));callback.complete(BridgeResult.success(result));}else callback.complete(BridgeResult.failure(value.getString("errorCode"),"Fixed channel rejected message."));return;}
    if("webview-message".equals(value.opt("type"))&&value.length()==7&&MizarWebViewPolicy.fields(value,"type","requestId","documentId","sequence","channel","data","timestamp")&&MizarWebViewPolicy.integer(value.opt("sequence"),9007199254740991L)&&((Number)value.opt("sequence")).longValue()>sequence&&MizarWebViewPolicy.integer(value.opt("timestamp"),9007199254740991L)&&value.opt("channel") instanceof String&&value.getString("channel").matches("[A-Za-z][A-Za-z0-9_.:-]{0,63}")&&MizarWebViewPolicy.data(value.opt("data"))){sequence=((Number)value.opt("sequence")).longValue();Map<String,Object> payload=new LinkedHashMap<>();payload.put("channel",value.getString("channel"));payload.put("data",MizarWebViewPolicy.plain(value.opt("data")));publish("message",payload,((Number)value.opt("timestamp")).longValue());}
  }catch(Exception ignored){/* No payload, path, token or app data in logs. */}}
  private void publish(String type,Object payload,long timestamp){Map<String,Object> event=new LinkedHashMap<>();event.put("requestId",request);event.put("documentId",document);event.put("sequence",sequence);event.put("type",type);event.put("message",payload);event.put("timestamp",timestamp);event.put("errorCode",null);try{emit.accept(event);}catch(RuntimeException ignored){}}
  private static void complete(BridgeResult.Once callback,Map<String,Object> result){if(callback!=null)try{callback.complete(result);}catch(RuntimeException ignored){/* A caller cannot prevent actual retirement or other deliveries. */}}
  private void closeFailed(){List<BridgeResult.Once> waiters=new ArrayList<>(closes);closes.clear();for(BridgeResult.Once callback:waiters)complete(callback,BridgeResult.failure("SYSTEM_ERROR","Owned WebView retirement remains unconfirmed."));}
  private void close(String code){
    if(retired)return;
    if(!closing){closing=true;editorEpoch.incrementAndGet();closingCode=code;if(creationTimer!=null)main.removeCallbacks(creationTimer);if(postTimer!=null)main.removeCallbacks(postTimer);}
    if(dismissed||!showAttempted){retire();return;}
    // isShowing=false alone is not OnDismiss. Keep the exact renderer, callback
    // and lease while a real window dismissal callback is still outstanding.
    try{if(dialog!=null)dialog.dismiss();else closeFailed();}catch(RuntimeException failure){closeFailed();}
  }
  private void retire(){
    if(retired)return;
    if(showAttempted&&!dismissed)return;
    final WebView old=web;
    if(old!=null){
      if(retirement==null)retirement=new MizarWebViewRetirement();
      boolean actual=retirement.retire(new MizarWebViewRetirement.Steps(){
        public void removeListener(){WebViewCompat.removeWebMessageListener(old,"MizarPackagedWebView");}
        public void stopLoading(){old.stopLoading();}
        public void removeViews(){old.removeAllViews();}
        public void destroy(){old.destroy();}
      });
      if(!actual){closeFailed();return;}
    }
    // Only acknowledged window dismissal + successful actual renderer cleanup
    // can repay physical capacity. Consumer failures cannot undo this boundary.
    if(editorAssets!=null&&!editorStreamsClosed){if(editorStreamsUnknown){closeFailed();return;}if(editorStreamsClosing)return;editorStreamsClosing=true;editorAssets.closeDocument(request,settled->{editorStreamsClosing=false;if(!settled){editorStreamsUnknown=true;closeFailed();return;}editorStreamsClosed=true;retire();});return;}
    retired=true;web=null;dialog=null;editorEpoch.incrementAndGet();
    BridgeResult.Once oldPosting=posting,oldCreating=creating,oldReload=reloading;posting=null;creating=null;reloading=null;
    List<BridgeResult.Once> waiters=new ArrayList<>(closes);closes.clear();
    if(ready){sequence++;publish("closed",null,System.currentTimeMillis());}
    if(physical==this)physical=null;
    complete(oldPosting,BridgeResult.failure(closingCode,"Owned WebView actually closed."));
    complete(oldCreating,BridgeResult.failure(closingCode,"Owned WebView actually closed."));
    complete(oldReload,BridgeResult.failure(closingCode,"Owned reload window actually closed."));
    for(BridgeResult.Once callback:waiters)complete(callback,BridgeResult.success(Collections.singletonMap("closed",true)));
    input=null;policy=null;resources.clear();request="";document="";nonce="";
  }
  void background(){editorEpoch.incrementAndGet();main.post(()->close("CANCELLED"));}
  void dispose(){disposed=true;if(editorAssets!=null)editorAssets.dispose();background();}
}
