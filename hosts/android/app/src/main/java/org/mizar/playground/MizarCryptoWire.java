package org.mizar.playground;

import org.json.JSONObject;
import java.util.*;

final class MizarCryptoWire {
    static Map<String,Object> perform(String json) {
        try {
            if (json == null || json.length() > 256 || !StorageMigration.validJson(json)) return invalid();
            // Do not let JSONObject silently overwrite a duplicate top-level key.
            java.util.regex.Matcher fields = java.util.regex.Pattern.compile("\"(?:[^\"\\\\]|\\\\.)*\"\\s*:").matcher(json);
            int count = 0; while (fields.find()) count++; if (count != 1) return invalid();
            JSONObject input = new JSONObject(json); if (input.length()!=1 || !input.has("length")) return invalid();
            Map<String,Object> args = new LinkedHashMap<>(); args.put("length",input.opt("length")); return MizarCrypto.perform(args);
        } catch (Exception error) { return invalid(); }
    }
    private static Map<String,Object> invalid() { return BridgeResult.failure("INVALID_ARGUMENT","Secure random arguments must contain only a bounded length."); }
}
