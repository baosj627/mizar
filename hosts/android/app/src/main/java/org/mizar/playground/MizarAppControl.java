package org.mizar.playground;

import java.util.*;

/** Only the current owned Activity, never a process/task sweep. */
final class MizarAppControl {
    static final List<String> OPERATIONS=Arrays.asList("exitApp","minimizeApp");
    interface ActivityPort { boolean foreground();boolean alive();boolean taskRoot();void requestExit();boolean requestMinimize(); }
    static Map<String,Object> perform(String action,Map<String,?> args,ActivityPort activity) {
        if(!OPERATIONS.contains(action)||args==null||!args.isEmpty())return BridgeResult.failure("INVALID_ARGUMENT","Application lifecycle request accepts an empty object only.");
        if(activity==null)return BridgeResult.failure("UNSUPPORTED","No owned host Activity.");
        try {
            if(!activity.alive()||!activity.foreground())return BridgeResult.failure("CANCELLED","Owned host Activity is not foreground.");
            if("minimizeApp".equals(action)){
                if(!activity.taskRoot())return BridgeResult.failure("UNSUPPORTED","Only the current host task root can minimize its own task.");
                if(!activity.requestMinimize())return BridgeResult.failure("SYSTEM_ERROR","The OS declined the current task background request.");
            } else activity.requestExit();
            Map<String,Object> data=new LinkedHashMap<>();data.put("requested",true);data.put("operation","exitApp".equals(action)?"exit":"minimize");data.put("source","android-activity");return BridgeResult.success(data);
        }catch(SecurityException error){return BridgeResult.failure("PERMISSION_DENIED","The OS declined the owned lifecycle request.");}
        catch(RuntimeException error){return BridgeResult.failure("SYSTEM_ERROR","Owned application lifecycle request did not complete.");}
    }
}
