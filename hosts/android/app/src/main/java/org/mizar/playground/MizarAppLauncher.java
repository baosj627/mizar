package org.mizar.playground;

import android.app.Activity;
import android.content.*;
import android.net.Uri;
import org.json.*;
import java.io.*;
import java.nio.*;
import java.nio.charset.*;
import java.net.URI;
import java.util.*;
import java.util.function.BooleanSupplier;

/** Only build-declared target keys. No package scan, arbitrary intent/extras,
 * browser fallback, installation listener or privileged query permission.
 */
final class MizarAppLauncher {
    static final List<String> OPERATIONS=Arrays.asList("getAppLauncherCapabilities","canOpenApp","launchApp");
    static final String SOURCE="android-app-launcher";
    private final Activity activity;private final BooleanSupplier foreground;private final Map<String,Target> targets=new LinkedHashMap<>();private final Set<String> keys=new LinkedHashSet<>(),queryPackages=new HashSet<>();private String configurationError;private boolean disposed;
    static final class Target {final String key,packageName,url;Target(String key,String packageName,String url){this.key=key;this.packageName=packageName;this.url=url;}}
    MizarAppLauncher(Activity activity,BooleanSupplier foreground){this.activity=activity;this.foreground=foreground;try{load(activity);}catch(Exception invalid){configurationError="SYSTEM_ERROR";}}
    static boolean handles(String action){return OPERATIONS.contains(action);}
    private static boolean key(String value){return value!=null&&value.matches("[A-Za-z][A-Za-z0-9_.-]{0,63}");}
    private static boolean packageName(String value){return value!=null&&value.length()<=255&&value.matches("[A-Za-z][A-Za-z0-9_]*(?:\\.[A-Za-z][A-Za-z0-9_]*)+");}
    private static void fields(JSONObject value,String... names)throws JSONException{for(Iterator<String> it=value.keys();it.hasNext();)if(!Arrays.asList(names).contains(it.next()))throw new JSONException("Unknown packaged launcher field.");}
    private static String string(JSONObject value,String name)throws JSONException{Object raw=value.opt(name);if(!(raw instanceof String))throw new JSONException("Packaged launcher string required.");return (String)raw;}
    static URI fixedURL(String value)throws Exception{
        if(value==null||value.isEmpty()||value.getBytes(StandardCharsets.UTF_8).length>2048||value.matches("(?s).*[\\s\\p{Z}\\p{Cc}\\p{Cf}\\\\].*"))throw new JSONException("Unsafe fixed app URL.");
        for(int index=0;index<value.length();index++){char unit=value.charAt(index);if(Character.isHighSurrogate(unit)){if(++index>=value.length()||!Character.isLowSurrogate(value.charAt(index)))throw new JSONException("Invalid URL Unicode.");}else if(Character.isLowSurrogate(unit))throw new JSONException("Invalid URL Unicode.");}
        URI uri=new URI(value);String scheme=uri.getScheme();if(scheme==null||!scheme.matches("[a-z][a-z0-9+.-]{0,63}")||Arrays.asList("http","https","file","content","intent","data","javascript","about","blob","tel","telprompt","sms","smsto","mms","mmsto","mailto","facetime","facetime-audio","app-settings","prefs","app-prefs").contains(scheme)||uri.getUserInfo()!=null)throw new JSONException("Custom app scheme required.");
        for(int index=0;index<value.length();index++)if(value.charAt(index)=='%'){ByteArrayOutputStream encoded=new ByteArrayOutputStream();while(index+2<value.length()&&value.charAt(index)=='%'){encoded.write(Integer.parseInt(value.substring(index+1,index+3),16));index+=3;}index--;String decoded=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(encoded.toByteArray())).toString();if(decoded.matches("(?s).*[\\p{Cc}\\p{Cf}\\\\].*"))throw new JSONException("Unsafe encoded URL.");}
        String decoded=uri.getSchemeSpecificPart();if(decoded==null||decoded.matches("(?s).*[\\p{Cc}\\p{Cf}\\\\].*"))throw new JSONException("Unsafe encoded app URL.");return uri;
    }
    private void load(Context context)throws Exception{
        byte[] bytes;try(InputStream input=context.getAssets().open("mizar-app-launcher.json")){ByteArrayOutputStream buffer=new ByteArrayOutputStream();byte[] part=new byte[4096];int count;while((count=input.read(part))!=-1){if(count>65536-buffer.size())throw new IOException();buffer.write(part,0,count);}bytes=buffer.toByteArray();}
        if(bytes.length<1)throw new IOException();String text=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();JSONObject data=new JSONObject(text);fields(data,"schema","platform","keys","targets","queryPackages");if(!(data.opt("schema") instanceof Number)||data.getDouble("schema")!=1||!"android".equals(data.opt("platform")))throw new JSONException("Wrong app-launcher schema/platform.");
        JSONArray declared=data.getJSONArray("keys"),entries=data.getJSONArray("targets");if(declared.length()>16||entries.length()>16)throw new JSONException("Launcher target bound exceeded.");for(int index=0;index<declared.length();index++){Object raw=declared.get(index);if(!(raw instanceof String)||!key((String)raw)||!keys.add((String)raw))throw new JSONException("Invalid declared key.");}
        JSONArray queries=data.optJSONArray("queryPackages");if(data.has("queryPackages")&&queries==null)throw new JSONException("Invalid visibility witness.");if(queries!=null){if(queries.length()>16)throw new JSONException("Visibility witness bound exceeded.");for(int index=0;index<queries.length();index++){Object raw=queries.get(index);if(!(raw instanceof String)||!packageName((String)raw)||!queryPackages.add((String)raw))throw new JSONException("Invalid visibility witness.");}}
        for(int index=0;index<entries.length();index++){JSONObject entry=entries.getJSONObject(index);fields(entry,"key","packageName","url");String key=string(entry,"key"),packageName=string(entry,"packageName"),url=entry.has("url")?string(entry,"url"):null;if(!keys.contains(key)||targets.containsKey(key)||!packageName(packageName))throw new JSONException("Invalid native target.");if(url!=null)fixedURL(url);targets.put(key,new Target(key,packageName,url));}
        for(String queried:queryPackages){boolean found=false;for(Target target:targets.values())if(target.packageName.equals(queried))found=true;if(!found)throw new JSONException("Undeclared query witness.");}
    }
    private Intent intent(Target target){if(target.url!=null)return new Intent(Intent.ACTION_VIEW,Uri.parse(target.url)).addCategory(Intent.CATEGORY_BROWSABLE).setPackage(target.packageName);return activity.getPackageManager().getLaunchIntentForPackage(target.packageName);}
    private void check()throws Failure{if(disposed||activity==null||activity.isFinishing()||activity.isDestroyed()||!foreground.getAsBoolean())throw new Failure("CANCELLED");}
    private static Map<String,Object> map(Object... pairs){Map<String,Object> value=new LinkedHashMap<>();for(int index=0;index<pairs.length;index+=2)value.put((String)pairs[index],pairs[index+1]);return value;}
    void invoke(String action,JSONObject args,BridgeResult.Once reply){try{
        if(disposed)throw new Failure("CANCELLED");if(configurationError!=null)throw new Failure(configurationError);if(!handles(action))throw new Failure("UNSUPPORTED");
        if("getAppLauncherCapabilities".equals(action)){if(args.length()!=0)throw new JSONException("Launcher capabilities take no options.");List<Object> entries=new ArrayList<>();for(String key:keys){Target target=targets.get(key);entries.add(map("key",key,"canQuery",target!=null&&queryPackages.contains(target.packageName),"canLaunch",target!=null));}reply.complete(BridgeResult.success(map("configured",!targets.isEmpty(),"targets",entries,"source",SOURCE)));return;}
        if(args.length()!=1||!args.has("target"))throw new JSONException("Only a declared target key is accepted.");String key=string(args,"target");if(!key(key))throw new JSONException("Invalid target key.");if(keys.isEmpty())throw new Failure("UNSUPPORTED");if(!keys.contains(key))throw new Failure("INVALID_ARGUMENT");Target target=targets.get(key);if(target==null)throw new Failure("UNSUPPORTED");check();
        if("canOpenApp".equals(action)){if(!queryPackages.contains(target.packageName)){reply.complete(BridgeResult.success(map("target",key,"available",null,"reason","query-unavailable","source",SOURCE)));return;}Boolean available;try{Intent intent=intent(target);available=intent!=null&&activity.getPackageManager().resolveActivity(intent,0)!=null;}catch(SecurityException blocked){available=null;}check();reply.complete(BridgeResult.success(map("target",key,"available",available,"reason",available==null?"query-unavailable":available?"handler":"no-handler","source",SOURCE)));return;}
        // Do not treat a successful external launch's normal onPause as failure.
        // getLaunchIntentForPackage needs visibility; URI intents themselves do not.
        if(target.url==null&&!queryPackages.contains(target.packageName))throw new Failure("UNSUPPORTED");Intent intent=intent(target);if(intent==null)throw new Failure("UNSUPPORTED");activity.startActivity(intent);if(disposed)throw new Failure("CANCELLED");reply.complete(BridgeResult.success(map("target",key,"accepted",true,"source",SOURCE)));
    }catch(JSONException invalid){reply.complete(BridgeResult.failure("INVALID_ARGUMENT","Only a configured app target key is accepted."));}catch(Exception error){String code=error instanceof Failure?((Failure)error).code:error instanceof SecurityException?"PERMISSION_DENIED":error instanceof ActivityNotFoundException?"UNSUPPORTED":"SYSTEM_ERROR";reply.complete(BridgeResult.failure(code,"Configured app operation did not complete."));}}
    void dispose(){disposed=true;}
    private static final class Failure extends Exception{final String code;Failure(String code){this.code=code;}}
}
