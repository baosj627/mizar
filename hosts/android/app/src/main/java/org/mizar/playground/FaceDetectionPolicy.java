package org.mizar.playground;

import java.util.*;

/** Geometry-only limits. SDK/file lifetime is independent from logical cancellation. */
final class FaceDetectionPolicy {
    static final class Arguments {
        final String requestId, fileId; final int maxFaces; final long timeout;
        Arguments(String requestId, String fileId, int maxFaces, long timeout) { this.requestId=requestId; this.fileId=fileId; this.maxFaces=maxFaces; this.timeout=timeout; }
    }
    static Arguments arguments(String action, Map<String,Object> args) throws CameraPreviewPolicy.Failure {
        Set<String> expected = new HashSet<>(Collections.singletonList("requestId"));
        if ("detectFaces".equals(action)) expected.addAll(Arrays.asList("fileId","maxFaces","timeout"));
        else if (!"cancelFaceDetection".equals(action)) throw new CameraPreviewPolicy.Failure("INVALID_ARGUMENT","Unknown face operation.");
        if (!expected.equals(args.keySet())) throw new CameraPreviewPolicy.Failure("INVALID_ARGUMENT","Unknown or missing face arguments.");
        String id=CameraPreviewPolicy.identifier(args.get("requestId"));
        if ("cancelFaceDetection".equals(action)) return new Arguments(id,null,0,0);
        String file=CameraPreviewPolicy.identifier(args.get("fileId"));
        return new Arguments(id,file,integer(args.get("maxFaces"),1,32),integer(args.get("timeout"),1,600000));
    }
    static int integer(Object value,int min,int max) throws CameraPreviewPolicy.Failure {
        if (!(value instanceof Number) || !Double.isFinite(((Number)value).doubleValue()) || ((Number)value).doubleValue()!=((Number)value).longValue()
                || ((Number)value).longValue()<min || ((Number)value).longValue()>max) throw new CameraPreviewPolicy.Failure("INVALID_ARGUMENT","Invalid bounded integer.");
        return ((Number)value).intValue();
    }
    static void source(long bytes,int width,int height) throws CameraPreviewPolicy.Failure {
        if (bytes<1 || bytes>50L*1024*1024 || width<1 || height<1 || width>8192 || height>8192 || (long)width*height>24000000)
            throw new CameraPreviewPolicy.Failure("RESOURCE_EXHAUSTED","Face input exceeds its byte or pixel budget.");
    }
    static int sample(int width,int height) { int result=1; while ((width+result-1)/result>640 || (height+result-1)/result>640) result*=2; return result; }
    static Map<String,Object> box(double left,double top,double right,double bottom,int width,int height) throws CameraPreviewPolicy.Failure {
        if (!Double.isFinite(left) || !Double.isFinite(top) || !Double.isFinite(right) || !Double.isFinite(bottom) || right<=left || bottom<=top)
            throw new CameraPreviewPolicy.Failure("MEDIA_ERROR","Face backend returned invalid geometry.");
        double x=unit(left/width),y=unit(top/height),r=unit(right/width),b=unit(bottom/height);
        if (r<=x || b<=y) return null;
        Map<String,Object> result=new LinkedHashMap<>(); result.put("x",x);result.put("y",y);result.put("width",r-x);result.put("height",b-y);return result;
    }
    static double unit(double value) throws CameraPreviewPolicy.Failure {
        if (!Double.isFinite(value)) throw new CameraPreviewPolicy.Failure("MEDIA_ERROR","Face backend returned invalid geometry.");
        return Math.max(0,Math.min(1,value));
    }
}
