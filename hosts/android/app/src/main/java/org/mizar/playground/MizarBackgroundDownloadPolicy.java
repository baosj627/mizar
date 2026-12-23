package org.mizar.playground;

import java.io.IOException;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Pure bounded authenticated-table contract. Filenames or OS job ids are not
 * capabilities; only the original token + namespace + business binding are. */
final class MizarBackgroundDownloadPolicy {
    static final int MAX_RECORDS=16,MAX_ACTIVE=4;
    static final List<String> OPERATIONS=Collections.unmodifiableList(Arrays.asList("getBackgroundDownloadCapabilities","startBackgroundDownload","queryBackgroundDownload","cancelBackgroundDownload","claimBackgroundDownload","releaseBackgroundDownload","abandonBackgroundDownload"));
    static final List<String> STATES=Arrays.asList("scheduled","running","succeeded","cancelling","cancelled","failed","claimed","unknown");
    static final String UUID="[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
    static String hash(String input)throws IOException{try{byte[] bytes=MessageDigest.getInstance("SHA-256").digest(MizarSecureStoragePolicy.utf8(input));StringBuilder result=new StringBuilder();for(byte item:bytes)result.append(String.format(Locale.ROOT,"%02x",item&255));return result.toString();}catch(Exception error){throw new IOException("Digest unavailable.");}}
    static String binding(Object value)throws IOException{if(!(value instanceof String)||((String)value).isEmpty()||((String)value).length()>512||((String)value).matches("(?s).*[\\x00-\\x1f\\x7f].*"))throw new IOException();try{MizarSecureStoragePolicy.utf8((String)value);}catch(Exception error){throw new IOException();}return(String)value;}
    static String tokenId(Object value)throws IOException{if(!(value instanceof String)||!((String)value).matches("bd1\\."+UUID+"\\.[0-9a-f]{64}"))throw new IOException();return((String)value).substring(4,40);}
    static long number(Object value,long low,long high)throws IOException{if(!(value instanceof Number)||((Number)value).doubleValue()!=((Number)value).longValue()||((Number)value).longValue()<low||((Number)value).longValue()>high)throw new IOException();return((Number)value).longValue();}
    static boolean authenticated(Map<String,Object> row,String namespace,String binding,String token)throws IOException{return row.get("id").equals(tokenId(token))&&MessageDigest.isEqual(hash(token).getBytes(StandardCharsets.US_ASCII),((String)row.get("tokenHash")).getBytes(StandardCharsets.US_ASCII))&&hash(namespace).equals(row.get("namespaceHash"))&&hash(binding).equals(row.get("bindingHash"));}
    static boolean active(String state){return Arrays.asList("scheduled","running","cancelling","unknown").contains(state);}
    static void validate(Map<String,Object> row,String productHash)throws IOException{
        List<String> fields=Arrays.asList("id","tokenHash","namespaceHash","bindingHash","productHash","epoch","ownerId","resourceId","state","receivedBytes","totalBytes","maximumBytes","errorCode","interrupted","revision","fileHash","fileInode","fileDevice");
        if(row.size()!=fields.size()||!row.keySet().containsAll(fields)||!productHash.equals(row.get("productHash")))throw new IOException();
        for(String name:Arrays.asList("id","epoch","ownerId"))if(!(row.get(name) instanceof String)||!((String)row.get(name)).matches(UUID))throw new IOException();
        for(String name:Arrays.asList("tokenHash","namespaceHash","bindingHash","productHash"))if(!(row.get(name) instanceof String)||!((String)row.get(name)).matches("[0-9a-f]{64}"))throw new IOException();
        if(row.get("resourceId")!=null&&(!(row.get("resourceId") instanceof String)||!((String)row.get("resourceId")).matches(UUID)))throw new IOException();
        if(!STATES.contains(row.get("state"))||!(row.get("interrupted") instanceof Boolean))throw new IOException();
        long maximum=number(row.get("maximumBytes"),1,MizarDownloadPolicy.FILE_LIMIT),received=number(row.get("receivedBytes"),0,maximum);if(row.get("totalBytes")!=null)number(row.get("totalBytes"),received,maximum);number(row.get("revision"),0,9007199254740991L);
        Object code=row.get("errorCode");if(code!=null&&!Arrays.asList("CANCELLED","TIMEOUT","NETWORK_ERROR","MEDIA_ERROR","STORAGE_ERROR","SYSTEM_ERROR","RESOURCE_EXHAUSTED").contains(code))throw new IOException();
        if(Arrays.asList("scheduled","running","succeeded","claimed").contains(row.get("state"))&&code!=null)throw new IOException();
        for(String name:Arrays.asList("fileHash","fileInode","fileDevice"))if(row.get(name)!=null&&(!(row.get(name) instanceof String)||!((String)row.get(name)).matches(name.equals("fileHash")?"[0-9a-f]{64}":"0|[1-9][0-9]{0,19}")))throw new IOException();
        if("succeeded".equals(row.get("state"))&&(row.get("resourceId")==null||row.get("fileHash")==null||row.get("fileInode")==null||row.get("fileDevice")==null))throw new IOException();
    }
    static Map<String,Object> capabilities(){return map("source","android-uidt","start",true,"query",true,"cancel",true,"claim",true,"release",true,"minimumAndroidApi",34,"survivesRuntimeDispose",true,"survivesProcessDeath",false,"automaticReplay",false);}
    static Map<String,Object> receipt(Map<String,Object> row,String token){return map("token",token,"source","android-uidt","state",row.get("state"),"receivedBytes",row.get("receivedBytes"),"totalBytes",row.get("totalBytes"),"errorCode",row.get("errorCode"),"interrupted",row.get("interrupted"),"survivesRuntimeDispose",true,"survivesProcessDeath",false,"automaticReplay",false);}
    static Map<String,Object> map(Object... values){Map<String,Object> result=new LinkedHashMap<>();for(int index=0;index<values.length;index+=2)result.put((String)values[index],values[index+1]);return result;}
}
