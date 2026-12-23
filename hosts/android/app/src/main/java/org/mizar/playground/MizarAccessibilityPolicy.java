package org.mizar.playground;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/** Native announcement content policy only; it cannot identify Android screen readers. */
final class MizarAccessibilityPolicy {
    private MizarAccessibilityPolicy() {}
    static String announcement(Map<String, Object> args) {
        if (args == null || args.size() != 1 || !(args.get("text") instanceof String)) throw new IllegalArgumentException("Invalid announcement arguments");
        String text = (String)args.get("text");
        if (text.length() < 1 || text.length() > 1024) throw new IllegalArgumentException("Announcement text is bounded and nonempty");
        boolean content = false;
        for (int index = 0; index < text.length(); index++) { char c = text.charAt(index); if (!Character.isWhitespace(c) && !Character.isSpaceChar(c) && c != '\uFEFF') content = true; }
        if (!content) throw new IllegalArgumentException("Announcement text is bounded and nonempty");
        for (int index = 0; index < text.length(); index++) {
            char c = text.charAt(index);
            if (Character.isHighSurrogate(c)) { if (++index >= text.length() || !Character.isLowSurrogate(text.charAt(index))) throw new IllegalArgumentException("Invalid Unicode"); }
            else if (Character.isLowSurrogate(c) || (c < 32 && c != '\t' && c != '\n' && c != '\r') || c >= 127 && c <= 159) throw new IllegalArgumentException("Invalid announcement text");
        }
        if (text.getBytes(StandardCharsets.UTF_8).length > 4096) throw new IllegalArgumentException("Announcement text exceeds UTF8 quota");
        return text;
    }
}
