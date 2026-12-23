package org.mizar.playground;

import java.util.*;

/** Independent native-boundary validation. This is a compose request, never a send request. */
final class MizarSmsPolicy {
    private MizarSmsPolicy() {}
    static boolean boundedWire(String json) {
        if (json == null || json.length() > 128 * 1024) return false;
        boolean quote = false, escape = false; int depth = 0;
        for (int index = 0; index < json.length(); index++) {
            char value = json.charAt(index);
            if (quote) {
                if (escape) escape = false;
                else if (value == '\\') escape = true;
                else if (value == '"') quote = false;
            } else if (value == '"') quote = true;
            else if (value == '{' || value == '[') { if (++depth > 2) return false; }
            else if (value == '}' || value == ']') { if (--depth < 0) return false; }
        }
        return depth == 0 && !quote;
    }
    static final class Request {
        final List<String> to;
        final String body;
        Request(List<String> to, String body) {
            this.to = Collections.unmodifiableList(new ArrayList<>(to)); this.body = body;
        }
    }
    static Request arguments(Map<String, Object> args) {
        if (args == null || !args.containsKey("to") || args.size() > 2) throw invalid();
        for (String key : args.keySet()) if (!"to".equals(key) && !"body".equals(key)) throw invalid();
        Object rawTo = args.get("to");
        if (!(rawTo instanceof List) || ((List<?>)rawTo).size() < 1 || ((List<?>)rawTo).size() > 10) throw invalid();
        List<String> to = new ArrayList<>();
        Set<String> unique = new HashSet<>();
        for (Object recipient : (List<?>)rawTo) {
            if (!(recipient instanceof String) || !((String)recipient).matches("\\+?[0-9]{1,20}")) throw invalid();
            if (!unique.add((String)recipient)) throw invalid();
            to.add((String)recipient);
        }
        String body = "";
        if (args.containsKey("body")) {
            if (!(args.get("body") instanceof String)) throw invalid(); body = (String)args.get("body");
        }
        if (body.length() > 10000) throw invalid();
        for (int index = 0; index < body.length(); index++) {
            char value = body.charAt(index);
            if ((value <= 0x1f && value != '\t' && value != '\n' && value != '\r') || (value >= 0x7f && value <= 0x9f)) throw invalid();
            if (Character.isHighSurrogate(value)) {
                if (++index >= body.length() || !Character.isLowSurrogate(body.charAt(index))) throw invalid();
            } else if (Character.isLowSurrogate(value)) throw invalid();
        }
        return new Request(to, body);
    }
    private static IllegalArgumentException invalid() { return new IllegalArgumentException("Invalid SMS compose arguments."); }
}
