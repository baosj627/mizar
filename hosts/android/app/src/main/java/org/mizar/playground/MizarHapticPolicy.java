package org.mizar.playground;

import java.util.Map;

/** Native-only strict semantic feedback policy. No implicit vibration fallback. */
final class MizarHapticPolicy {
    private MizarHapticPolicy() {}
    static String type(String action, Map<String, Object> args) {
        if (args == null) throw new IllegalArgumentException("Feedback arguments must be an object");
        if ("selectionFeedback".equals(action)) {
            if (!args.isEmpty()) throw new IllegalArgumentException("Selection feedback takes no arguments");
            return "selection";
        }
        if (!"notificationFeedback".equals(action) || args.size() != 1 || !args.containsKey("type"))
            throw new IllegalArgumentException("Notification feedback requires its type only");
        Object value = args.get("type");
        if (!(value instanceof String) || !("success".equals(value) || "warning".equals(value) || "error".equals(value)))
            throw new IllegalArgumentException("Unknown notification feedback type");
        return (String)value;
    }
    /** Explicit framework waveforms: finite, no repeat, no intensity-equivalence claim. */
    static long[] notificationPattern(String type) {
        if ("success".equals(type)) return new long[]{0, 35, 65, 55};
        if ("warning".equals(type)) return new long[]{0, 35, 55, 35, 55, 90};
        if ("error".equals(type)) return new long[]{0, 70, 50, 70, 50, 120};
        throw new IllegalArgumentException("Unknown notification feedback type");
    }
}
