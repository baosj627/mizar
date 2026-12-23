package org.mizar.playground;

import java.security.SecureRandom;
import java.util.*;
import org.mizar.tasks.TaskPolicy;

/** OS-backed secure randomness only; not a SubtleCrypto implementation. */
final class MizarCrypto {
    static final List<String> OPERATIONS = Collections.singletonList("getRandomValues");
    interface RandomPort { void fill(byte[] destination) throws Exception; }
    static Map<String,Object> perform(Map<String,?> arguments) {
        // Construct/select the security provider only for actual requested work.
        return perform(arguments, bytes -> new SecureRandom().nextBytes(bytes));
    }
    static Map<String,Object> perform(Map<String,?> arguments, RandomPort provider) {
        byte[] bytes = null;
        try {
            if (arguments == null || arguments.size() != 1 || !arguments.containsKey("length") || !(arguments.get("length") instanceof Number)) return invalid();
            double value = ((Number)arguments.get("length")).doubleValue();
            if (Double.isNaN(value) || Double.isInfinite(value) || value != Math.floor(value) || value < 1 || value > 65536) return invalid();
            bytes = new byte[(int)value]; provider.fill(bytes);
            Map<String,Object> result = new LinkedHashMap<>(); result.put("data",TaskPolicy.encodeBase64(bytes)); result.put("length",bytes.length); result.put("source","android-security"); return BridgeResult.success(result);
        } catch (Exception error) { return BridgeResult.failure("SYSTEM_ERROR","System secure randomness did not complete; no fallback."); }
        catch (OutOfMemoryError error) { return BridgeResult.failure("RESOURCE_EXHAUSTED","Secure random allocation exceeded the bounded budget."); }
        finally { if (bytes != null) Arrays.fill(bytes,(byte)0); }
    }
    private static Map<String,Object> invalid() { return BridgeResult.failure("INVALID_ARGUMENT","Secure random length must be an integer from 1 to 65536."); }
}
