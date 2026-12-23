package org.mizar.playground;

import java.util.*;
import org.json.*;

/** Decode only shallow, bounded socket wire objects before the independent policy. */
final class MizarSocketBridge {
    private MizarSocketBridge(){}
    static Map<String,Object> parse(String json)throws JSONException{
        if(json==null || json.length()>8*1024*1024 || !StorageMigration.validJson(json) || !shallow(json))throw new JSONException("Invalid WebSocket payload");
        JSONObject root=new JSONObject(json);Map<String,Object> result=new LinkedHashMap<>();
        Iterator<String> keys=root.keys();
        while(keys.hasNext()){
            String key=keys.next();Object value=root.opt(key);
            if("headers".equals(key) && value instanceof JSONObject){
                Map<String,Object> headers=new LinkedHashMap<>();JSONObject object=(JSONObject)value;Iterator<String> names=object.keys();
                while(names.hasNext()){String name=names.next();headers.put(name,object.opt(name));}value=headers;
            }else if("protocols".equals(key) && value instanceof JSONArray){
                List<Object> protocols=new ArrayList<>();JSONArray array=(JSONArray)value;for(int i=0;i<array.length();i++)protocols.add(array.opt(i));value=protocols;
            }
            result.put(key,value);
        }
        return result;
    }
    private static boolean shallow(String text){
        boolean quote=false,escape=false;int depth=0;
        for(int i=0;i<text.length();i++){char c=text.charAt(i);if(quote){if(escape)escape=false;else if(c=='\\')escape=true;else if(c=='"')quote=false;}
            else if(c=='"')quote=true;else if(c=='{' || c=='['){if(++depth>2)return false;}else if(c=='}' || c==']')depth--;}
        return depth==0;
    }
}
