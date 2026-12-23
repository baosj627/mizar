package org.mizar.playground;

import android.content.Context;
import android.graphics.Color;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URI;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** 仅从已打包资源读取，不接触热更新、业务 JSON、账号或远端配置。 */
final class MizarPrivacyConfig {
    static final String ASSET = "mizar-privacy.json";
    static final String PREFERENCES = "mizar-native-privacy";
    static final String ACCEPTED_VERSION = "accepted-version";
    final boolean enabled;
    String version, title, acceptText, refuseText;
    final List<Segment> content = new ArrayList<>();
    final Map<String, Agreement> agreements = new LinkedHashMap<>();
    Style style;
    static final class Segment { final String text, link; Segment(String text, String link) { this.text = text; this.link = link; } }
    static final class Agreement {
        final String title, url;
        Agreement(String title, String url) { this.title = title; this.url = url; }
    }
    static final class Style {
        int background, title, text, link, acceptBackground, acceptText, refuseBackground, refuseText;
        float radius, maxWidth, titleSize, textSize, buttonSize;
    }
    private MizarPrivacyConfig(boolean enabled) { this.enabled = enabled; }
    static MizarPrivacyConfig read(Context context) throws Exception {
        String[] assets = context.getAssets().list("");
        if (assets == null) throw new IllegalArgumentException("隐私资源不可读取");
        // 只有文件确实不存在才兼容旧包；存在但损坏/读取失败必须拒绝启动。
        if (!Arrays.asList(assets).contains(ASSET)) return new MizarPrivacyConfig(false);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (InputStream input = context.getAssets().open(ASSET)) {
            byte[] buffer = new byte[4096]; int size;
            while ((size = input.read(buffer)) != -1) {
                if (output.size() + size > 65536) throw new IllegalArgumentException("隐私资源过大");
                output.write(buffer, 0, size);
            }
        }
        String json = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(output.toByteArray())).toString();
        if (!StorageMigration.validJson(json)) throw new IllegalArgumentException("隐私资源不是有效 JSON");
        JSONObject value = new JSONObject(json);
        if (!(value.opt("schema") instanceof Number) || value.getDouble("schema") != 1
                || !(value.opt("enabled") instanceof Boolean)) throw new IllegalArgumentException("隐私资源版本无效");
        if (!value.getBoolean("enabled")) return new MizarPrivacyConfig(false);
        keys(value, "schema", "enabled", "version", "title", "content", "agreements", "acceptText", "refuseText", "style");
        MizarPrivacyConfig config = new MizarPrivacyConfig(true);
        config.version = text(value, "version", 64);
        if (!trim(config.version).equals(config.version)) throw new IllegalArgumentException("隐私同意版本无效");
        config.title = text(value, "title", 120); config.acceptText = text(value, "acceptText", 24); config.refuseText = text(value, "refuseText", 24);
        if (trim(config.acceptText).equals(trim(config.refuseText))) throw new IllegalArgumentException("隐私按钮文案不能相同");
        JSONArray links = value.getJSONArray("agreements");
        if (links.length() < 1 || links.length() > 8) throw new IllegalArgumentException("隐私协议数量无效");
        for (int index = 0; index < links.length(); index++) {
            JSONObject link = links.getJSONObject(index);
            keys(link, "id", "title", "url");
            String id = text(link, "id", 48), title = text(link, "title", 80), url = text(link, "url", 2048);
            URI parsed = new URI(url);
            if (!"https".equalsIgnoreCase(parsed.getScheme()) || parsed.getHost() == null || parsed.getRawUserInfo() != null
                    || !id.matches("[a-zA-Z][a-zA-Z0-9_-]{0,47}") || config.agreements.containsKey(id))
                throw new IllegalArgumentException("隐私协议地址无效");
            for (int character = 0; character < url.length(); character++)
                if (whitespace(url.charAt(character)) || url.charAt(character) == '\\') throw new IllegalArgumentException("隐私协议地址无效");
            config.agreements.put(id, new Agreement(title, url));
        }
        JSONArray segments = value.getJSONArray("content");
        if (segments.length() < 1 || segments.length() > 50) throw new IllegalArgumentException("隐私正文数量无效");
        int length = 0;
        Set<String> linked = new HashSet<>();
        for (int index = 0; index < segments.length(); index++) {
            JSONObject segment = segments.getJSONObject(index);
            if (segment.length() != 1) throw new IllegalArgumentException("隐私正文无效");
            if (segment.has("text")) {
                String text = text(segment, "text", 12000, true); length += text.length();
                config.content.add(new Segment(text, null));
            } else {
                String id = text(segment, "link", 48); Agreement agreement = config.agreements.get(id);
                if (agreement == null) throw new IllegalArgumentException("隐私正文协议引用无效");
                linked.add(id); config.content.add(new Segment(null, id));
            }
        }
        if (length > 12000) throw new IllegalArgumentException("隐私正文过长");
        if (linked.size() != config.agreements.size()) throw new IllegalArgumentException("隐私正文缺少协议链接");
        JSONObject raw = value.getJSONObject("style"); Style style = new Style(); config.style = style;
        keys(raw, "backgroundColor", "titleColor", "textColor", "linkColor", "acceptBackgroundColor", "acceptTextColor",
                "refuseBackgroundColor", "refuseTextColor", "borderRadius", "maxWidth", "titleFontSize", "textFontSize", "buttonFontSize");
        style.background = color(raw, "backgroundColor"); style.title = color(raw, "titleColor");
        style.text = color(raw, "textColor"); style.link = color(raw, "linkColor");
        style.acceptBackground = color(raw, "acceptBackgroundColor"); style.acceptText = color(raw, "acceptTextColor");
        style.refuseBackground = color(raw, "refuseBackgroundColor"); style.refuseText = color(raw, "refuseTextColor");
        style.radius = number(raw, "borderRadius", 0, 48); style.maxWidth = number(raw, "maxWidth", 240, 640);
        style.titleSize = number(raw, "titleFontSize", 14, 32); style.textSize = number(raw, "textFontSize", 12, 24);
        style.buttonSize = number(raw, "buttonFontSize", 12, 24);
        return config;
    }
    private static String text(JSONObject value, String key, int max) throws Exception {
        return text(value, key, max, false);
    }
    private static String text(JSONObject value, String key, int max, boolean multiline) throws Exception {
        Object raw = value.opt(key);
        if (!(raw instanceof String) || trim((String) raw).isEmpty() || ((String) raw).length() > max)
            throw new IllegalArgumentException("隐私字段无效");
        String text = (String) raw;
        for (int index = 0; index < text.length(); index++) {
            char character = text.charAt(index);
            if ((character < 32 && !(multiline && (character == 9 || character == 10 || character == 13))) || character == 127)
                throw new IllegalArgumentException("隐私文本控制字符无效");
        }
        return text;
    }
    private static void keys(JSONObject value, String... allowed) throws Exception {
        for (java.util.Iterator<String> iterator = value.keys(); iterator.hasNext();)
            if (!Arrays.asList(allowed).contains(iterator.next())) throw new IllegalArgumentException("隐私配置含未知字段");
    }
    private static boolean whitespace(char value) {
        return value >= 9 && value <= 13 || value == 32 || value == 160 || value == 0xfeff || value == 0x1680
                || value >= 0x2000 && value <= 0x200a || value == 0x2028 || value == 0x2029 || value == 0x202f || value == 0x205f || value == 0x3000;
    }
    private static String trim(String value) {
        int start = 0, end = value.length();
        while (start < end && whitespace(value.charAt(start))) start++;
        while (end > start && whitespace(value.charAt(end - 1))) end--;
        return value.substring(start, end);
    }
    private static float number(JSONObject value, String key, float min, float max) throws Exception {
        Object raw = value.opt(key);
        if (!(raw instanceof Number)) throw new IllegalArgumentException("隐私样式数值无效");
        double number = ((Number) raw).doubleValue();
        if (Double.isNaN(number) || Double.isInfinite(number) || number < min || number > max)
            throw new IllegalArgumentException("隐私样式数值越界");
        return (float) number;
    }
    private static int color(JSONObject value, String key) throws Exception {
        String color = text(value, key, 7);
        if (!color.matches("#[0-9a-fA-F]{6}")) throw new IllegalArgumentException("隐私样式颜色无效");
        return Color.parseColor(color);
    }
    static MizarPrivacyDecision.Store store(Context context) {
        return new MizarPrivacyDecision.Store() {
            public String read() { return context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).getString(ACCEPTED_VERSION, ""); }
            public boolean write(String version) { return context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).edit().putString(ACCEPTED_VERSION, version).commit(); }
        };
    }
    static boolean allowed(Context context) {
        try {
            MizarPrivacyConfig config = read(context);
            return new MizarPrivacyDecision(config.enabled, config.version, store(context)).phase() == MizarPrivacyDecision.Phase.ALLOWED;
        } catch (Exception invalid) { return false; }
    }
}
