package org.mizar.playground;

import com.lynx.react.bridge.JavaOnlyArray;
import com.lynx.react.bridge.JavaOnlyMap;
import java.util.List;
import java.util.Map;

/** Real nested SQL rows and binary descriptors, never stringified bridge results. */
final class BridgeValues {
    private BridgeValues() {}
    @SuppressWarnings("unchecked")
    static JavaOnlyMap toMap(Map<String, Object> source) {
        JavaOnlyMap result = new JavaOnlyMap();
        for (Map.Entry<String, Object> entry : source.entrySet()) {
            String key = entry.getKey(); Object value = entry.getValue();
            if (value == null) result.putNull(key);
            else if (value instanceof String) result.putString(key, (String)value);
            else if (value instanceof Boolean) result.putBoolean(key, (Boolean)value);
            else if (value instanceof Number) result.putDouble(key, ((Number)value).doubleValue());
            else if (value instanceof Map) result.putMap(key, toMap((Map<String, Object>)value));
            else if (value instanceof List) result.putArray(key, toArray((List<?>)value));
            else throw new IllegalArgumentException("Unsupported bridge value.");
        }
        return result;
    }
    @SuppressWarnings("unchecked")
    static JavaOnlyArray toArray(List<?> source) {
        JavaOnlyArray result = new JavaOnlyArray();
        for (Object value : source) {
            if (value == null) result.pushNull();
            else if (value instanceof String) result.pushString((String)value);
            else if (value instanceof Boolean) result.pushBoolean((Boolean)value);
            else if (value instanceof Number) result.pushDouble(((Number)value).doubleValue());
            else if (value instanceof Map) result.pushMap(toMap((Map<String, Object>)value));
            else if (value instanceof List) result.pushArray(toArray((List<?>)value));
            else throw new IllegalArgumentException("Unsupported bridge array value.");
        }
        return result;
    }
}
