package org.mizar.playground;

import java.util.*;

/** Strict extension commands and bounded frame geometry used by the real CameraX view. */
final class MizarCameraEngine {
    static final List<String> OPERATIONS=Arrays.asList("getCameraControls","switchCameraPreview","setCameraZoom","setCameraFlash","focusCamera","startCameraRecording","stopCameraRecording","sampleCameraFrame");
    static final long FRAME_LIMIT=4L*1024*1024;
    static final class Arguments {
        final String action,viewId,sessionId,requestId;final long timeout;final Map<String,Object> values;
        Arguments(String action,String view,String session,String request,long timeout,Map<String,Object> values){this.action=action;viewId=view;sessionId=session;requestId=request;this.timeout=timeout;this.values=values;}
        int integer(String key){return ((Number)values.get(key)).intValue();}
        double number(String key){return ((Number)values.get(key)).doubleValue();}
        String string(String key){return (String)values.get(key);}
    }
    static boolean handles(String action){return OPERATIONS.contains(action);}
    static Arguments arguments(String action,Map<String,Object> args) throws CameraPreviewPolicy.Failure {
        Set<String> keys=new HashSet<>(Arrays.asList("viewId","requestId","timeout"));
        if(!"getCameraControls".equals(action)||args.containsKey("sessionId"))keys.add("sessionId");
        switch(action){case "switchCameraPreview":keys.add("devicePosition");break;case "setCameraZoom":keys.add("zoom");break;case "setCameraFlash":keys.add("mode");break;case "focusCamera":keys.addAll(Arrays.asList("x","y"));break;case "startCameraRecording":keys.add("maxDuration");break;case "sampleCameraFrame":keys.addAll(Arrays.asList("maxWidth","maxHeight","quality"));break;default:break;}
        if(!handles(action)||!keys.equals(args.keySet()))throw new CameraPreviewPolicy.Failure("INVALID_ARGUMENT","Unknown or missing camera control arguments.");
        String view=CameraPreviewPolicy.identifier(args.get("viewId")),request=CameraPreviewPolicy.identifier(args.get("requestId"));
        String session=keys.contains("sessionId")?CameraPreviewPolicy.identifier(args.get("sessionId")):null;
        int timeout=FaceDetectionPolicy.integer(args.get("timeout"),1,600000);
        if("switchCameraPreview".equals(action)&&!Arrays.asList("front","back").contains(args.get("devicePosition")))throw new CameraPreviewPolicy.Failure("INVALID_ARGUMENT","Invalid camera position.");
        if("setCameraFlash".equals(action)&&!Arrays.asList("off","on","auto","torch").contains(args.get("mode")))throw new CameraPreviewPolicy.Failure("INVALID_ARGUMENT","Invalid flash mode.");
        if("setCameraZoom".equals(action))number(args.get("zoom"),Double.MIN_VALUE,1000);
        if("focusCamera".equals(action)){number(args.get("x"),0,1);number(args.get("y"),0,1);}
        if("startCameraRecording".equals(action))FaceDetectionPolicy.integer(args.get("maxDuration"),3,60);
        if("sampleCameraFrame".equals(action)){FaceDetectionPolicy.integer(args.get("maxWidth"),16,1024);FaceDetectionPolicy.integer(args.get("maxHeight"),16,1024);FaceDetectionPolicy.integer(args.get("quality"),1,100);}
        return new Arguments(action,view,session,request,timeout,new HashMap<>(args));
    }
    static double number(Object value,double minimum,double maximum)throws CameraPreviewPolicy.Failure{
        if(!(value instanceof Number)||!Double.isFinite(((Number)value).doubleValue())||((Number)value).doubleValue()<minimum||((Number)value).doubleValue()>maximum)throw new CameraPreviewPolicy.Failure("INVALID_ARGUMENT","Invalid bounded camera number.");return ((Number)value).doubleValue();
    }
    static int[] frameSize(int width,int height,int maxWidth,int maxHeight)throws CameraPreviewPolicy.Failure{
        if(width<1||height<1||width>8192||height>8192||(long)width*height>24000000)throw new CameraPreviewPolicy.Failure("RESOURCE_EXHAUSTED","Preview bitmap exceeds its pixel budget.");
        double scale=Math.min(1,Math.min((double)maxWidth/width,(double)maxHeight/height));return new int[]{Math.max(1,(int)Math.floor(width*scale)),Math.max(1,(int)Math.floor(height*scale))};
    }
}
