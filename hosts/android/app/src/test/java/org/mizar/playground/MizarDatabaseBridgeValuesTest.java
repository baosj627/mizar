package org.mizar.playground;

import com.lynx.react.bridge.JavaOnlyMap;
import com.lynx.react.bridge.ReadableArray;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.Test;
import static org.junit.Assert.*;

/** Uses actual Lynx bridge containers and the production serializer. */
public class MizarDatabaseBridgeValuesTest {
    @Test public void nestedRowsPreserveNumbersNullTextAndBlobDescriptors() {
        Map<String, Object> blob = new LinkedHashMap<>(); blob.put("type", "blob"); blob.put("data", "AP8=");
        Map<String, Object> result = new LinkedHashMap<>(); result.put("columns", Arrays.asList("n", "text", "missing", "blob"));
        result.put("rows", Collections.singletonList(Arrays.asList(9007199254740991L, "中文😀", null, blob)));
        result.put("rowsAffected", 0); result.put("lastInsertRowId", null);
        JavaOnlyMap envelope = BridgeValues.toMap(BridgeResult.success(Collections.singletonMap("results", Collections.singletonList(result))));
        ReadableArray row = envelope.getMap("data").getArray("results").getMap(0).getArray("rows").getArray(0);
        assertEquals(9007199254740991D, row.getDouble(0), 0D); assertEquals("中文😀", row.getString(1)); assertTrue(row.isNull(2));
        assertEquals("blob", row.getMap(3).getString("type")); assertEquals("AP8=", row.getMap(3).getString("data"));
    }
    @Test public void emptyQueryAndExecResultsStayRealArrays() {
        JavaOnlyMap result = BridgeValues.toMap(Collections.singletonMap("rows", Collections.emptyList()));
        assertEquals(0, result.getArray("rows").size());
    }
}
