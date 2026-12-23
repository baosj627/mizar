package org.mizar.playground;

import java.util.*;

/** Strict private bridge arguments and real still-image metadata bounds. */
final class CameraPreviewPolicy {
    static final long PHOTO_LIMIT = 50L * 1024 * 1024;
    static final class Failure extends Exception {
        private static final long serialVersionUID = 1L;
        final String code;
        Failure(String code, String message) { super(message); this.code = code; }
    }
    static final class Arguments {
        final String viewId, sessionId, devicePosition, requestId; final long timeout;
        Arguments(String viewId, String sessionId, String position, String requestId, long timeout) {
            this.viewId = viewId; this.sessionId = sessionId; this.devicePosition = position; this.requestId = requestId; this.timeout = timeout;
        }
    }
    static boolean handles(String action) {
        return "startCameraPreview".equals(action) || "stopCameraPreview".equals(action) || "takeCameraPhoto".equals(action);
    }
    static boolean canStop(String activeSession, String requestedSession) {
        // A registered view with no native session owns zero resources. An old
        // stop is harmless there, but must never stop a different live generation.
        return activeSession == null || activeSession.equals(requestedSession);
    }
    static String identifier(Object value) throws Failure {
        if (!(value instanceof String) || ((String)value).isEmpty() || ((String)value).length() > 256
                || ((String)value).matches("(?s).*[\\x00-\\x20\\x7f-\\x9f].*"))
            throw new Failure("INVALID_ARGUMENT", "Camera identity must be a bounded nonempty string.");
        return (String)value;
    }
    static Arguments arguments(String action, Map<String, Object> args) throws Failure {
        Set<String> keys = new HashSet<>(Arrays.asList("viewId", "sessionId"));
        if (!"stopCameraPreview".equals(action)) keys.add("timeout");
        if ("startCameraPreview".equals(action)) keys.add("devicePosition");
        if ("takeCameraPhoto".equals(action)) keys.add("requestId");
        if (!handles(action) || !keys.equals(args.keySet())) throw new Failure("INVALID_ARGUMENT", "Unknown or missing camera arguments.");
        String view = identifier(args.get("viewId")), session = identifier(args.get("sessionId"));
        String position = null, request = null; long timeout = 0;
        if (keys.contains("timeout")) {
            Object value = args.get("timeout");
            if (!(value instanceof Number) || !Double.isFinite(((Number)value).doubleValue())
                    || ((Number)value).doubleValue() != ((Number)value).longValue() || ((Number)value).longValue() < 1 || ((Number)value).longValue() > 600000)
                throw new Failure("INVALID_ARGUMENT", "Camera timeout must be an integer from 1 to 600000 ms.");
            timeout = ((Number)value).longValue();
        }
        if (keys.contains("devicePosition")) {
            Object value = args.get("devicePosition");
            if (!"back".equals(value) && !"front".equals(value)) throw new Failure("INVALID_ARGUMENT", "Camera position must be back or front.");
            position = (String)value;
        }
        if (keys.contains("requestId")) request = identifier(args.get("requestId"));
        return new Arguments(view, session, position, request, timeout);
    }
    static void photoMetadata(long size, String mime, int width, int height) throws Failure {
        if (size > PHOTO_LIMIT) throw new Failure("RESOURCE_EXHAUSTED", "Photo exceeds 50 MiB.");
        if (size <= 0 || !"image/jpeg".equals(mime) || width <= 0 || height <= 0 || width > 8192 || height > 8192 || (long)width * height > 24000000)
            throw new Failure("MEDIA_ERROR", "Photo metadata is invalid.");
    }
}
