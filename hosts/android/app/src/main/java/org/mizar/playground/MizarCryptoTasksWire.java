package org.mizar.playground;
import java.util.*;
import java.util.function.Consumer;
import org.json.JSONObject;

/** Flat exact private wire; no arbitrary algorithm or key export. */
final class MizarCryptoTasksWire {
    static void invoke(MizarCryptoTasks owner,String action,String json,Consumer<Map<String,Object>> callback){
        try{
            if(json==null||json.length()>2802688||!StorageMigration.validJson(json))throw new IllegalArgumentException();
            JSONObject parsed=new JSONObject(json);java.util.regex.Matcher keys=java.util.regex.Pattern.compile("\"(?:[^\"\\\\]|\\\\.)*\"\\s*:").matcher(json);int count=0;while(keys.find())count++;
            if(count!=parsed.length())throw new IllegalArgumentException();Map<String,Object> input=new LinkedHashMap<>();Iterator<String> names=parsed.keys();while(names.hasNext()){String name=names.next();input.put(name,parsed.opt(name));}
            owner.invoke(action,input,callback);
        }catch(Exception error){callback.accept(BridgeResult.failure("INVALID_ARGUMENT","Invalid bounded cryptographic arguments."));}
    }
}
