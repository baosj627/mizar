package org.mizar.playground;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

/** Project the fixed SDK's report, never change LynxError or the SDK reporter. */
final class MizarLynxDiagnostics {
    private static final int SUMMARY_BYTES=32768;
    private static final String FALLBACK="Lynx runtime error (SDK summary unavailable)";
    private static boolean shallow(String value){int depth=0;boolean string=false,escape=false;for(int i=0;i<value.length();i++){char c=value.charAt(i);if(string){if(escape)escape=false;else if(c=='\\')escape=true;else if(c=='\"')string=false;}else if(c=='\"')string=true;else if(c=='{'||c=='['){if(++depth>32)return false;}else if(c=='}'||c==']'){if(--depth<0)return false;}}return depth==0&&!string;}
    static Map<String,Object> packet(String summary){
      String message=FALLBACK,stack=null;
      if(summary!=null&&!summary.isEmpty()&&summary.length()<=SUMMARY_BYTES&&summary.getBytes(StandardCharsets.UTF_8).length<=SUMMARY_BYTES){
        if(summary.trim().startsWith("{")||summary.trim().startsWith("[")){if(shallow(summary))try{JSONObject report=new JSONObject(summary);Object raw=report.opt("rawError");if(raw instanceof JSONObject){Object value=((JSONObject)raw).opt("message"),trace=((JSONObject)raw).opt("stack");if(value instanceof String&&!((String)value).isEmpty()){message=(String)value;if(trace instanceof String)stack=(String)trace;}}}catch(Exception ignored){/* Unknown SDK shapes stay generic; do not forward cause/sentry. */}}
        else if(summary.length()<=2048||summary.startsWith("unhandled rejection:"))message=summary;
      }
      Map<String,Object> result=new LinkedHashMap<>();result.put("kind",message.startsWith("unhandled rejection:")?"unhandledRejection":"error");result.put("message",message.substring(0,Math.min(2048,message.length())));result.put("stack",stack==null?null:stack.substring(0,Math.min(4096,stack.length())));return result;
    }
}
