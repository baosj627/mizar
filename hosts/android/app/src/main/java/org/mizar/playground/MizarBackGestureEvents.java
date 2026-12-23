package org.mizar.playground;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/** Activity-local protocol state; Android callbacks and bridge delivery stay on the UI thread. */
final class MizarBackGestureEvents {
    interface Sink {
        void gesture(Map<String, Object> payload);
        void requested(Map<String, Object> payload);
    }

    private final Sink sink;
    // The frontend protocol accepts positive IDs; zero is never a gesture.
    private long nextId = 1;
    private long activeId = -1;
    private float progress;
    private String edge = "left";

    MizarBackGestureEvents(Sink sink) { this.sink = sink; }

    void start(float value, boolean rightEdge) {
        cancel();
        activeId = nextId++;
        progress = clamp(value);
        edge = rightEdge ? "right" : "left";
        sink.gesture(packet("start", activeId));
    }

    void progress(float value) {
        if (activeId < 0) return;
        progress = clamp(value);
        sink.gesture(packet("progress", activeId));
    }

    void cancel() {
        if (activeId < 0) return;
        long id = activeId;
        activeId = -1;
        sink.gesture(packet("cancel", id));
    }

    void reset() { activeId = -1; }

    void invokeLegacy(boolean dispatcherRegistered) {
        // API 33+ uses one native dispatcher for gesture and button back. A
        // legacy callback must not cancel its preview or repeat its decision.
        if (dispatcherRegistered || activeId >= 0) return;
        sink.requested(Collections.emptyMap());
    }

    void invoke() {
        if (activeId < 0) {
            // Three-button/keyboard back has no predictive-start callback.
            sink.requested(Collections.emptyMap());
            return;
        }
        long id = activeId;
        activeId = -1;
        sink.gesture(packet("commit", id));
        // Older bundles only subscribe to this event. New bundles consume the
        // commit above and deduplicate its matching legacy request by gestureId.
        sink.requested(Collections.singletonMap("gestureId", id));
    }

    private Map<String, Object> packet(String phase, long id) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("phase", phase);
        payload.put("gestureId", id);
        payload.put("progress", (double) progress);
        payload.put("edge", edge);
        return payload;
    }

    private static float clamp(float value) {
        return Float.isNaN(value) ? 0 : Math.max(0, Math.min(1, value));
    }
}
