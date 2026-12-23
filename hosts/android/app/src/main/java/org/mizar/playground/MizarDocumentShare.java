package org.mizar.playground;

import android.app.Activity;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.system.*;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

/** Bounded OS presentation. Acknowledgement never means read or delivered. */
final class MizarDocumentShare {
    static final List<String> OPERATIONS=Arrays.asList("openDocument","share","cancelDocumentShare");
    static final int REQUEST=715;
    interface Host {Activity activity();boolean active();boolean foreground();boolean claimPicker();void releasePicker();void settled();void start(Intent intent,int request);File acquire(String id);void release(String id);File directory();}
    private final Host host;private final Handler main=new Handler(Looper.getMainLooper());private final ExecutorService io=Executors.newSingleThreadExecutor();private boolean disposed;private Session session;
    private static final class Session {String action,id,fileId,type,text,url,title;File source;Uri uri;BridgeResult.Once reply;boolean cancelled,working,launched,acknowledged,sourcePinned;Runnable timer;}
    MizarDocumentShare(Host host){this.host=host;}
    static boolean handles(String action){return OPERATIONS.contains(action);}
    boolean pending(){return session!=null;}
    private boolean active(){return !disposed&&host.active();}
    private static String text(JSONObject args,String key,int maximum,boolean lines)throws JSONException {Object raw=args.opt(key);if(!(raw instanceof String)||((String)raw).trim().isEmpty()||((String)raw).getBytes(StandardCharsets.UTF_8).length>maximum||((String)raw).matches(lines?"(?s).*[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f].*":"(?s).*[\\x00-\\x1f\\x7f].*"))throw new JSONException("Invalid text");return (String)raw;}
    private static void keys(JSONObject args,String... allowed)throws JSONException {List<String> names=Arrays.asList(allowed);for(Iterator<String> it=args.keys();it.hasNext();)if(!names.contains(it.next()))throw new JSONException("Unknown field");}
    private static String mime(String type){switch(type){case "pdf":return "application/pdf";case "text":return "text/plain";case "doc":return "application/msword";case "docx":return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";case "xls":return "application/vnd.ms-excel";case "xlsx":return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";case "ppt":return "application/vnd.ms-powerpoint";case "pptx":return "application/vnd.openxmlformats-officedocument.presentationml.presentation";case "zip":return "application/zip";case "mp4":return "video/mp4";case "m4a":return "audio/mp4";default:return null;}}
    void invoke(String action,JSONObject args,BridgeResult.Once reply){
        try{
            if(!handles(action)){reply.complete(BridgeResult.failure("UNSUPPORTED","Unknown system handoff."));return;}
            if(!active()){reply.complete(BridgeResult.failure("CANCELLED","System handoff owner retired."));return;}
            if("cancelDocumentShare".equals(action)){keys(args,"requestId");String id=text(args,"requestId",160,false);if(session!=null&&id.equals(session.id))cancel(session,"CANCELLED");reply.complete(BridgeResult.success(null));return;}
            keys(args,"openDocument".equals(action)?new String[]{"requestId","timeout","fileId","fileType"}:new String[]{"requestId","timeout","text","url","title","imageFileId","fileId","fileType"});
            Session task=new Session();task.action=action;task.id=text(args,"requestId",160,false);task.reply=reply;Object raw=args.opt("timeout");if(!(raw instanceof Number)||((Number)raw).doubleValue()!=((Number)raw).longValue()||((Number)raw).longValue()<1||((Number)raw).longValue()>600000)throw new JSONException("Timeout");long timeout=((Number)raw).longValue();
            if("openDocument".equals(action)){task.fileId=text(args,"fileId",256,false);task.type=text(args,"fileType",16,false);if(!Arrays.asList("pdf","text","doc","docx","xls","xlsx","ppt","pptx").contains(task.type))throw new JSONException("Type");}
            else {if(args.has("text"))task.text=text(args,"text",16384,true);if(args.has("title"))task.title=text(args,"title",255,false);if(args.has("url")){task.url=text(args,"url",8192,false);Uri parsed=Uri.parse(task.url);if(!"https".equalsIgnoreCase(parsed.getScheme())||parsed.getHost()==null||parsed.getUserInfo()!=null||task.url.contains("\\")||task.url.matches("(?s).*\\s.*"))throw new JSONException("URL");}if(args.has("imageFileId"))task.fileId=text(args,"imageFileId",256,false);if(task.text==null&&task.url==null&&task.fileId==null&&!args.has("fileId"))throw new JSONException("Empty share");}
            if("share".equals(action)&&args.has("fileId")){if(args.has("imageFileId"))throw new JSONException("One file");task.fileId=text(args,"fileId",256,false);task.type=text(args,"fileType",16,false);if(!Arrays.asList("pdf","text","doc","docx","xls","xlsx","ppt","pptx","zip","mp4","m4a").contains(task.type))throw new JSONException("Type");}
            else if("share".equals(action)&&args.has("fileType"))throw new JSONException("No file");
            Activity activity=host.activity();if(!host.foreground()||activity==null||activity.isFinishing()||activity.isDestroyed()||!activity.hasWindowFocus()){reply.complete(BridgeResult.failure("CANCELLED","A foreground host is required."));return;}
            if(session!=null||!host.claimPicker()){reply.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","A system interaction is already open."));return;}
            session=task;task.timer=()->cancel(task,"TIMEOUT");main.postDelayed(task.timer,timeout);
            if(task.fileId!=null){task.source=host.acquire(task.fileId);if(task.source==null){fail(task,"INVALID_ARGUMENT");return;}File root=host.directory();if(root==null||!root.equals(task.source.getParentFile())){fail(task,"MEDIA_ERROR");return;}}
            if("share".equals(action)&&task.source!=null&&task.type==null){task.working=true;io.execute(()->{String code=null;Uri uri=null;try{byte[] bytes=snapshot(task.source);String imageType=imageMime(bytes);if(imageType==null)throw new IOException();uri=MizarHandoffProvider.image(host.activity().getPackageName()+".mizar.handoff",bytes,imageType);}catch(IllegalStateException error){code="RESOURCE_EXHAUSTED";}catch(Exception error){code="MEDIA_ERROR";}final String failure=code;final Uri output=uri;main.post(()->{task.working=false;task.uri=output;if(task.source!=null){host.release(task.fileId);task.source=null;}if(task.cancelled||!active()){fail(task,"CANCELLED");return;}if(failure!=null){fail(task,failure);return;}launch(task);});});}
            else if("share".equals(action)&&task.source!=null){task.working=true;final String authority=activity.getPackageName()+".mizar.handoff";final File cache=activity.getCacheDir();io.execute(()->{String code=null;Uri uri=null;try{uri=MizarHandoffProvider.documentSnapshot(authority,task.source,mime(task.type),"text".equals(task.type)?"txt":task.type,cache);}catch(IllegalStateException error){code="RESOURCE_EXHAUSTED";}catch(MizarHandoffProvider.SnapshotFailure error){task.sourcePinned=error.sourcePinned;code="MEDIA_ERROR";}catch(Exception error){code="MEDIA_ERROR";}final String failure=code;final Uri output=uri;main.post(()->{task.working=false;task.uri=output;if(task.source!=null&&!task.sourcePinned){host.release(task.fileId);task.source=null;}if(task.cancelled||!active()){fail(task,"CANCELLED");return;}if(failure!=null){fail(task,failure);return;}launch(task);});});}
            else {if(task.source!=null){try{task.uri=MizarHandoffProvider.document(activity.getPackageName()+".mizar.handoff",task.source,mime(task.type),"text".equals(task.type)?"txt":task.type);}catch(IllegalStateException error){fail(task,"RESOURCE_EXHAUSTED");return;}catch(Exception error){fail(task,"MEDIA_ERROR");return;}}launch(task);}
        }catch(JSONException error){reply.complete(BridgeResult.failure("INVALID_ARGUMENT","Invalid system handoff."));}catch(RuntimeException error){reply.complete(BridgeResult.failure("SYSTEM_ERROR","System handoff could not start."));}
    }
    private void launch(Session task){if(task.cancelled||!active()){fail(task,"CANCELLED");return;}Intent intent;
        if("openDocument".equals(task.action)){intent=new Intent(Intent.ACTION_VIEW).setDataAndType(task.uri,mime(task.type)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);intent.setClipData(ClipData.newRawUri("document",task.uri));}
        else {Intent send=new Intent(Intent.ACTION_SEND);send.setType(task.uri==null?"text/plain":MizarHandoffProviderType(task.uri));String content=task.text==null?task.url:task.url==null?task.text:task.text+"\n"+task.url;if(content!=null)send.putExtra(Intent.EXTRA_TEXT,content);if(task.title!=null)send.putExtra(Intent.EXTRA_SUBJECT,task.title);if(task.uri!=null){send.putExtra(Intent.EXTRA_STREAM,task.uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);send.setClipData(ClipData.newRawUri("image",task.uri));}intent=Intent.createChooser(send,null);}
        try{host.start(intent,REQUEST);task.launched=true;task.acknowledged=true;main.removeCallbacks(task.timer);Map<String,Object> value=new LinkedHashMap<>();value.put("source","openDocument".equals(task.action)?"android-intent":"android-sharesheet");value.put("acknowledgement","openDocument".equals(task.action)?"system-opened":"system-presented");value.put("openDocument".equals(task.action)?"opened":"handedOff",true);task.reply.complete(BridgeResult.success(value));}
        catch(ActivityNotFoundException error){fail(task,"UNSUPPORTED");}catch(RuntimeException error){fail(task,"SYSTEM_ERROR");}
    }
    private String MizarHandoffProviderType(Uri uri){return host.activity().getContentResolver().getType(uri);}
    private static byte[] snapshot(File file)throws Exception {StructStat before=Os.lstat(file.getPath());if(!OsConstants.S_ISREG(before.st_mode)||before.st_nlink!=1||before.st_size<1||before.st_size>2097152)throw new IOException();try(FileInputStream input=new FileInputStream(Os.open(file.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0))){StructStat opened=Os.fstat(input.getFD());if(opened.st_ino!=before.st_ino||opened.st_dev!=before.st_dev||opened.st_size!=before.st_size)throw new IOException();ByteArrayOutputStream out=new ByteArrayOutputStream((int)before.st_size);byte[] chunk=new byte[65536];int count;while((count=input.read(chunk))!=-1){if(count>before.st_size-out.size())throw new IOException();out.write(chunk,0,count);}StructStat after=Os.fstat(input.getFD());if(out.size()!=before.st_size||after.st_ino!=before.st_ino||after.st_size!=before.st_size)throw new IOException();return out.toByteArray();}}
    private static String imageMime(byte[] bytes){if(bytes.length>=8&&Arrays.equals(Arrays.copyOf(bytes,8),new byte[]{(byte)137,80,78,71,13,10,26,10}))return "image/png";if(bytes.length>=3&&(bytes[0]&255)==255&&(bytes[1]&255)==216&&(bytes[2]&255)==255)return "image/jpeg";return null;}
    private void cancel(Session task,String code){task.cancelled=true;main.removeCallbacks(task.timer);task.reply.complete(BridgeResult.failure(code,"System handoff waiting cancelled."));if(!task.working&&!task.launched)finish(task);/* An external app is not force-closed; hold physical lease until real return. */}
    private void fail(Session task,String code){task.reply.complete(BridgeResult.failure(code,"System handoff did not complete."));finish(task);}
    private void finish(Session task){if(task.working||task.sourcePinned)return;main.removeCallbacks(task.timer);if(task.source!=null){host.release(task.fileId);task.source=null;}if(task.uri!=null&&("openDocument".equals(task.action)||!task.acknowledged))MizarHandoffProvider.retire(task.uri);/* A presented share snapshot remains readable until its own TTL, not chooser return. */if(session==task)session=null;host.releasePicker();host.settled();}
    void result(int request){if(request==REQUEST&&session!=null)finish(session);}
    void dispose(){disposed=true;if(session!=null)cancel(session,"CANCELLED");io.shutdown();}
    void destroyed(){if(session!=null&&!session.working)finish(session);}
}
