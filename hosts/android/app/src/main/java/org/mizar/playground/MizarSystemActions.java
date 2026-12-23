package org.mizar.playground;

import android.app.Activity;
import android.content.*;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.os.VibrationEffect;
import android.media.AudioAttributes;
import android.provider.Settings;
import android.view.View;
import android.view.HapticFeedbackConstants;
import android.view.ViewParent;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityManager;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import org.json.*;
import java.util.*;
import java.util.regex.*;

/** External UI only: never sends email or places a call. All input is checked at the native boundary. */
final class MizarSystemActions {
    private final Activity activity;
    private final Set<String> owners = new HashSet<>();
    private final Set<String> brightnessOwners = new HashSet<>();
    private final String brightnessPrefix = UUID.randomUUID().toString() + ":";
    private View keepScreenView;
    MizarSystemActions(Activity activity) { this.activity = activity; }
    static boolean handles(String action) { return Arrays.asList("openURL", "makePhoneCall", "composeEmail", "composeSMS", "openSystemSettings", "getBatteryInfo", "setKeepScreenOn", "getHapticCapabilities", "vibrateShort", "vibrateLong", "vibrate", "getVibrationCapabilities", "vibratePattern", "selectionFeedback", "notificationFeedback", "getScreenBrightness", "setScreenBrightness", "restoreScreenBrightness", "getAccessibilityInfo", "announceForAccessibility").contains(action); }
    private boolean foreground() { return activity instanceof MainActivity && ((MainActivity)activity).isLocationForeground(); }
    private Vibrator vibrator() {
        if (Build.VERSION.SDK_INT >= 31) {
            VibratorManager manager = (VibratorManager)activity.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            return manager == null ? null : manager.getDefaultVibrator();
        }
        return (Vibrator)activity.getSystemService(Context.VIBRATOR_SERVICE);
    }
    private MizarBrightnessLeases.Port brightnessPort(Window window) {
        return new MizarBrightnessLeases.Port() {
            public float read() { return window.getAttributes().screenBrightness; }
            public void write(float value) { WindowManager.LayoutParams attrs = window.getAttributes(); attrs.screenBrightness = value; window.setAttributes(attrs); }
        };
    }
    private String brightnessOwner(JSONObject args) throws JSONException {
        String owner = string(args, "ownerId", 160, false);
        if (owner.isEmpty() || owner.matches("(?s).*[\\x00-\\x1f\\x7f-\\x9f].*")) throw new JSONException("Invalid brightness owner");
        return owner;
    }
    static void keys(JSONObject args, String... allowed) throws JSONException {
        Set<String> names = new HashSet<>(Arrays.asList(allowed));
        for (Iterator<String> it = args.keys(); it.hasNext();) if (!names.contains(it.next())) throw new JSONException("Unknown argument");
    }
    static String string(JSONObject args, String key, int maximum, boolean optional) throws JSONException {
        if (optional && !args.has(key)) return "";
        Object value = args.opt(key);
        if (!(value instanceof String) || ((String)value).length() > maximum) throw new JSONException("Invalid " + key);
        String text = (String)value;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (Character.isHighSurrogate(c)) { if (++i >= text.length() || !Character.isLowSurrogate(text.charAt(i))) throw new JSONException("Invalid Unicode"); }
            else if (Character.isLowSurrogate(c)) throw new JSONException("Invalid Unicode");
        }
        return text;
    }
    static String phone(JSONObject args) throws JSONException {
        keys(args, "phoneNumber"); String value = string(args, "phoneNumber", 64, false);
        String digits = value.replaceAll("[^0-9]", "");
        if (!value.matches("\\+?[0-9 ()-]+") || digits.length() < 1 || digits.length() > 20) throw new JSONException("Invalid phone number");
        return value.replaceAll("[ ()-]", "");
    }
    static Uri externalURL(JSONObject args) throws JSONException {
        keys(args, "url");
        return Uri.parse(externalURL(string(args, "url", 8192, false)));
    }
    static Intent externalURLIntent(JSONObject args) throws JSONException {
        Uri uri = externalURL(args);
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        // 自定义协议接收方可能只声明 DEFAULT，不能强制要求 BROWSABLE。
        if ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme())) intent.addCategory(Intent.CATEGORY_BROWSABLE);
        return intent;
    }
    /** 只验证外部 URI，不改写 query、不反序列化 Intent，也不维护厂商协议白名单。 */
    static String externalURL(String value) throws JSONException {
        if (value == null || value.length() > 8192 || value.matches("(?s).*[\\s\\p{Z}\\uFEFF\\x00-\\x1f\\x7f-\\x9f\\\\].*") || value.matches("(?is).*%(?:0[0-9a-f]|1[0-9a-f]|7f).*")) throw new JSONException("Invalid external URL");
        for (int index = 0; index < value.length(); index++) {
            char point = value.charAt(index);
            if (Character.isHighSurrogate(point)) {
                if (++index >= value.length() || !Character.isLowSurrogate(value.charAt(index))) throw new JSONException("Invalid Unicode");
            } else if (Character.isLowSurrogate(point)) throw new JSONException("Invalid Unicode");
        }
        Matcher protocol = Pattern.compile("(?i)^([a-z][a-z0-9+.-]*):(.+)$").matcher(value);
        if (!protocol.matches()) throw new JSONException("Expected an absolute external URL");
        String scheme = protocol.group(1).toLowerCase(Locale.ROOT);
        if (Arrays.asList("javascript", "vbscript", "data", "blob", "file", "content", "intent", "about").contains(scheme)) throw new JSONException("URL is not an external application link");
        if (scheme.equals("http") || scheme.equals("https")) {
            Matcher parts = Pattern.compile("(?i)^https?://(\\[[0-9a-f:]+\\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?(?:[/?#][\\s\\S]*)?$").matcher(value);
            if (!parts.matches() || !hostname(parts.group(1)) || (parts.group(2) != null && (Integer.parseInt(parts.group(2)) < 1 || Integer.parseInt(parts.group(2)) > 65535))) throw new JSONException("Invalid HTTP(S) authority");
        }
        return value;
    }
    static boolean hostname(String value) {
        if (value.length() > 253) return false;
        if (value.startsWith("[") && value.endsWith("]")) {
            String address = value.substring(1, value.length() - 1);
            if (!address.matches("[0-9a-fA-F:]+") || address.contains(":::") || (address.startsWith(":") && !address.startsWith("::")) || (address.endsWith(":") && !address.endsWith("::")) || address.indexOf("::") != address.lastIndexOf("::")) return false;
            int count = 0; for (String group : address.split(":")) { if (group.length() > 4) return false; if (!group.isEmpty()) count++; }
            return address.contains("::") ? count < 8 : count == 8;
        }
        if (value.matches("[0-9.]+")) {
            String[] parts = value.split("\\.", -1); if (parts.length != 4) return false;
            for (String part : parts) if (!part.matches("0|[1-9][0-9]{0,2}") || Integer.parseInt(part) > 255) return false;
            return true;
        }
        for (String label : value.split("\\.", -1)) if (!label.matches("[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?")) return false;
        return true;
    }
    static boolean mailbox(String value) {
        if (value.length() > 254 || !value.matches("[\\x21-\\x7e]+")) return false;
        String[] parts = value.split("@", -1); if (parts.length != 2 || parts[0].length() > 64 || !parts[0].matches("[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*")) return false;
        String[] labels = parts[1].split("\\.", -1); if (labels.length < 2 || parts[1].matches("[0-9.]+") || !hostname(parts[1])) return false;
        for (String label : labels) if (!label.matches("[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?")) return false;
        return true;
    }
    static Uri email(JSONObject args) throws JSONException {
        keys(args, "to", "subject", "body"); JSONArray to = args.optJSONArray("to");
        if (to == null || to.length() < 1 || to.length() > 20) throw new JSONException("Invalid recipients");
        List<String> recipients = new ArrayList<>();
        for (int i = 0; i < to.length(); i++) { Object entry = to.get(i); if (!(entry instanceof String) || !mailbox((String)entry)) throw new JSONException("Invalid recipient"); recipients.add(encode((String)entry)); }
        String subject = string(args, "subject", 200, true), body = string(args, "body", 10000, true);
        if (subject.matches("(?s).*[\\x00-\\x1f\\x7f-\\x9f].*") || body.matches("(?s).*[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f-\\x9f].*")) throw new JSONException("Invalid email text");
        return Uri.parse("mailto:" + android.text.TextUtils.join(",", recipients) + "?subject=" + encode(subject) + "&body=" + encode(body));
    }
    static MizarSmsPolicy.Request sms(JSONObject args) throws JSONException {
        keys(args, "to", "body");
        Map<String, Object> wire = new LinkedHashMap<>();
        if (args.has("to")) {
            Object value = args.opt("to");
            if (value instanceof JSONArray) {
                List<Object> to = new ArrayList<>(); JSONArray array = (JSONArray)value;
                if (array.length() < 1 || array.length() > 10) throw new JSONException("Invalid SMS recipients");
                for (int index = 0; index < array.length(); index++) to.add(array.opt(index));
                value = to;
            }
            wire.put("to", value);
        }
        if (args.has("body")) wire.put("body", args.opt("body"));
        try { return MizarSmsPolicy.arguments(wire); }
        catch (IllegalArgumentException invalid) { throw new JSONException("Invalid SMS compose arguments"); }
    }
    static String encode(String value) { return Uri.encode(value).replace("!", "%21").replace("'", "%27").replace("(", "%28").replace(")", "%29").replace("*", "%2A"); }
    void invoke(String action, JSONObject args, BridgeResult.Once reply) throws Exception {
        if (action.equals("getVibrationCapabilities") || action.equals("vibratePattern")) {
            List<MizarVibrationPatternPolicy.Segment> segments = null;
            if (action.equals("getVibrationCapabilities")) keys(args);
            else {
                keys(args, "segments"); JSONArray array = args.optJSONArray("segments");
                if (array == null || array.length() < 1 || array.length() > 16) throw new JSONException("Invalid vibration pattern");
                List<Object> entries = new ArrayList<>();
                for (int index = 0; index < array.length(); index++) {
                    JSONObject entry = array.optJSONObject(index); if (entry == null) throw new JSONException("Invalid vibration segment");
                    Map<String,Object> fields = new LinkedHashMap<>(); for (Iterator<String> it = entry.keys(); it.hasNext();) { String key = it.next(); fields.put(key, entry.opt(key)); } entries.add(fields);
                }
                try { segments = MizarVibrationPatternPolicy.normalize(Collections.singletonMap("segments", entries)); }
                catch (IllegalArgumentException invalid) { throw new JSONException("Invalid vibration pattern"); }
            }
            Vibrator device = vibrator(); boolean hardware = device != null && device.hasVibrator();
            boolean pattern = hardware && Build.VERSION.SDK_INT >= 26;
            boolean intensity = pattern && device.hasAmplitudeControl();
            if (action.equals("getVibrationCapabilities")) {
                reply.complete(BridgeResult.success(MizarDeviceFragment.map("platform", "android", "hardware", hardware, "pattern", pattern, "intensity", intensity, "maxSegments", 16, "maxDuration", 1000))); return;
            }
            if (!pattern || MizarVibrationPatternPolicy.requiresIntensity(segments) && !intensity) { reply.complete(BridgeResult.failure("UNSUPPORTED", "Requested vibration mode is unavailable.")); return; }
            if (!foreground() || activity.isFinishing() || activity.isDestroyed()) { reply.complete(BridgeResult.failure("CANCELLED", "Haptics require a foreground host.")); return; }
            long[] timings = new long[segments.size()]; int[] amplitudes = new int[segments.size()];
            for (int index = 0; index < segments.size(); index++) { MizarVibrationPatternPolicy.Segment segment = segments.get(index); timings[index] = segment.duration; amplitudes[index] = MizarVibrationPatternPolicy.amplitude(segment); }
            AudioAttributes attributes = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
            device.vibrate(VibrationEffect.createWaveform(timings, amplitudes, -1), attributes);
            reply.complete(BridgeResult.success(null)); return; // Acceptance only, never a loop or global cancellation.
        }
        if (action.equals("getAccessibilityInfo") || action.equals("announceForAccessibility")) {
            AccessibilityManager manager = (AccessibilityManager)activity.getSystemService(Context.ACCESSIBILITY_SERVICE);
            Boolean enabled = manager == null ? null : manager.isEnabled();
            Boolean touch = manager == null ? null : manager.isTouchExplorationEnabled();
            List<AccessibilityServiceInfo> spoken = manager == null ? null : manager.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_SPOKEN);
            Boolean spokenEnabled = spoken == null ? null : !spoken.isEmpty();
            if (action.equals("getAccessibilityInfo")) {
                keys(args); Object scale = null;
                if (activity instanceof MainActivity) try { scale = ((MainActivity)activity).systemPreferenceEvents().snapshot().get("fontScale"); }
                catch (MizarSystemPreferencesEvents.Failure unavailable) { /* A font query failure is unknown, not an assumed scale. */ }
                reply.complete(BridgeResult.success(MizarDeviceFragment.map("screenReaderEnabled", null, "accessibilityEnabled", enabled, "touchExplorationEnabled", touch,
                    "spokenFeedbackEnabled", spokenEnabled, "fontScale", scale, "source", "android-accessibility", "timestamp", System.currentTimeMillis()))); return;
            }
            Map<String, Object> fields = new LinkedHashMap<>(); for (Iterator<String> it = args.keys(); it.hasNext();) { String key = it.next(); fields.put(key, args.opt(key)); }
            final String text; try { text = MizarAccessibilityPolicy.announcement(fields); } catch (IllegalArgumentException invalid) { throw new JSONException("Invalid accessibility announcement"); }
            if (!(activity instanceof MainActivity) || !((MainActivity)activity).isBundleForeground()) { reply.complete(BridgeResult.failure("CANCELLED", "Announcement requires its foreground host.")); return; }
            if (!Boolean.TRUE.equals(enabled) || !Boolean.TRUE.equals(spokenEnabled)) { reply.complete(BridgeResult.failure("UNSUPPORTED", "No enabled spoken accessibility service can receive this announcement.")); return; }
            Window window = activity.getWindow(); View host = window == null ? null : window.getDecorView(); ViewParent parent = host == null ? null : host.getParent();
            if (host == null || !host.isAttachedToWindow() || parent == null) { reply.complete(BridgeResult.failure("CANCELLED", "Announcement host is unavailable.")); return; }
            AccessibilityEvent event = AccessibilityEvent.obtain(AccessibilityEvent.TYPE_ANNOUNCEMENT);
            event.getText().add(text); event.setPackageName(activity.getPackageName()); event.setClassName(host.getClass().getName()); event.setSource(host); event.setEnabled(host.isEnabled());
            boolean dispatched = false;
            try { dispatched = parent.requestSendAccessibilityEvent(host, event); }
            finally { if (!dispatched) event.recycle(); } // Accepted events belong to the OS, not this runtime.
            if (!dispatched) { reply.complete(BridgeResult.failure("SYSTEM_ERROR", "The OS did not accept the announcement event.")); return; }
            reply.complete(BridgeResult.success(MizarDeviceFragment.map("dispatched", true))); return;
        }
        if (action.equals("selectionFeedback") || action.equals("notificationFeedback")) {
            Map<String, Object> fields = new LinkedHashMap<>();
            for (Iterator<String> it = args.keys(); it.hasNext();) { String key = it.next(); fields.put(key, args.opt(key)); }
            final String type;
            try { type = MizarHapticPolicy.type(action, fields); }
            catch (IllegalArgumentException error) { throw new JSONException("Invalid semantic feedback arguments"); }
            Vibrator device = vibrator();
            if (device == null || !device.hasVibrator()) { reply.complete(BridgeResult.failure("UNSUPPORTED", "This device has no vibrator.")); return; }
            if (!foreground() || activity.isFinishing() || activity.isDestroyed()) { reply.complete(BridgeResult.failure("CANCELLED", "Feedback requires its foreground host.")); return; }
            Window window = activity.getWindow(); View host = window == null ? null : window.getDecorView();
            if (host == null || !host.isAttachedToWindow()) { reply.complete(BridgeResult.failure("CANCELLED", "Feedback host view is unavailable.")); return; }
            if (action.equals("selectionFeedback")) {
                // Never use ignore-global/view-setting flags. A refused OS
                // request is not an accepted effect or a cue to vibrate manually.
                int effect = Build.VERSION.SDK_INT >= 34 ? HapticFeedbackConstants.SEGMENT_TICK : HapticFeedbackConstants.CLOCK_TICK;
                if (!host.performHapticFeedback(effect)) { reply.complete(BridgeResult.failure("SYSTEM_ERROR", "The OS did not accept selection feedback.")); return; }
            } else {
                if (!host.isHapticFeedbackEnabled() || Settings.System.getInt(activity.getContentResolver(), Settings.System.HAPTIC_FEEDBACK_ENABLED, 1) == 0) {
                    reply.complete(BridgeResult.failure("CANCELLED", "Touch feedback is disabled by the current settings.")); return;
                }
                long[] pattern = MizarHapticPolicy.notificationPattern(type);
                AudioAttributes attributes = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
                if (Build.VERSION.SDK_INT >= 26) device.vibrate(VibrationEffect.createWaveform(pattern, -1), attributes);
                else device.vibrate(pattern, -1, attributes);
            }
            // Synchronous owned dispatch only. No timers, replays, global
            // cancellation or assertion that policy produced physical motion.
            reply.complete(BridgeResult.success(null)); return;
        }
        if (action.equals("getHapticCapabilities") || action.equals("vibrateShort") || action.equals("vibrateLong") || action.equals("vibrate")) {
            String type = "medium";
            long duration = action.equals("vibrateLong") ? 400 : 25;
            if (action.equals("vibrateShort")) {
                keys(args, "type"); type = string(args, "type", 8, false);
                if (!Arrays.asList("light", "medium", "heavy").contains(type)) throw new JSONException("Invalid haptic type");
            } else if (action.equals("vibrate")) {
                keys(args, "duration"); Object raw = args.opt("duration");
                if (!(raw instanceof Number)) throw new JSONException("Invalid vibration duration");
                double value = ((Number)raw).doubleValue();
                if (Double.isNaN(value) || Double.isInfinite(value) || value < 1 || value > 1000 || value != Math.floor(value)) throw new JSONException("Invalid vibration duration");
                duration = (long)value;
            } else keys(args);
            Vibrator device = vibrator(); boolean hardware = device != null && device.hasVibrator();
            boolean amplitude = hardware && Build.VERSION.SDK_INT >= 26 && device.hasAmplitudeControl();
            if (action.equals("getHapticCapabilities")) {
                reply.complete(BridgeResult.success(MizarDeviceFragment.map("platform", "android", "hardware", hardware, "intensityControl", amplitude,
                    "vibrateShort", hardware, "vibrateLong", hardware, "shortTypes", hardware ? amplitude ? Arrays.asList("light", "medium", "heavy") : Arrays.asList("medium") : Collections.emptyList(),
                    "selectionFeedback", hardware, "notificationFeedback", hardware, "notificationTypes", hardware ? Arrays.asList("success", "warning", "error") : Collections.emptyList()))); return;
            }
            if (!hardware || (action.equals("vibrateShort") && !amplitude && !type.equals("medium"))) { reply.complete(BridgeResult.failure("UNSUPPORTED", "This vibrator does not support the requested haptic mode.")); return; }
            if (!foreground() || activity.isFinishing() || activity.isDestroyed()) { reply.complete(BridgeResult.failure("CANCELLED", "Haptics require a foreground host.")); return; }
            AudioAttributes attributes = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
            if (Build.VERSION.SDK_INT >= 26) device.vibrate(VibrationEffect.createOneShot(duration, !action.equals("vibrateShort") || !amplitude ? VibrationEffect.DEFAULT_AMPLITUDE : type.equals("light") ? 64 : type.equals("heavy") ? 255 : 160), attributes);
            else device.vibrate(duration, attributes);
            // An accepted OS request is not proof of a physical effect: settings,
            // power policy and emulator hardware may suppress it. No global cancel.
            reply.complete(BridgeResult.success(null)); return;
        }
        if (action.equals("getScreenBrightness") || action.equals("setScreenBrightness") || action.equals("restoreScreenBrightness")) {
            Window host = activity.getWindow();
            if (host == null) { reply.complete(BridgeResult.failure("UNSUPPORTED", "Host window is unavailable.")); return; }
            MizarBrightnessLeases.Port port = brightnessPort(host);
            if (action.equals("getScreenBrightness")) {
                keys(args); float value = port.read();
                if (!MizarBrightnessLeases.valid(value)) { reply.complete(BridgeResult.failure("UNSUPPORTED", "Window brightness cannot be read reliably.")); return; }
                reply.complete(BridgeResult.success(MizarDeviceFragment.map("value", value == -1 ? null : (double)value, "scope", "window", "mode", value == -1 ? "system" : "application"))); return;
            }
            keys(args, action.equals("setScreenBrightness") ? new String[]{"value", "ownerId"} : new String[]{"ownerId"});
            String owner = brightnessOwner(args);
            if (action.equals("setScreenBrightness")) {
                Object raw = args.opt("value");
                if (!(raw instanceof Number) || Double.isNaN(((Number)raw).doubleValue()) || Double.isInfinite(((Number)raw).doubleValue()) || ((Number)raw).doubleValue() < 0 || ((Number)raw).doubleValue() > 1) throw new JSONException("Invalid brightness value");
                if (!foreground()) { reply.complete(BridgeResult.failure("CANCELLED", "Brightness changes require a foreground host.")); return; }
                try { MizarBrightnessLeases.set(host, brightnessPrefix + owner, ((Number)raw).floatValue(), port); }
                catch (UnsupportedOperationException error) { reply.complete(BridgeResult.failure("UNSUPPORTED", error.getMessage())); return; }
                brightnessOwners.add(owner);
            } else { MizarBrightnessLeases.restore(host, brightnessPrefix + owner, port); brightnessOwners.remove(owner); }
            reply.complete(BridgeResult.success(null)); return;
        }
        if (action.equals("setKeepScreenOn")) {
            keys(args, "keepScreenOn", "ownerId"); String owner = string(args, "ownerId", 160, false);
            if (owner.isEmpty() || owner.matches("(?s).*[\\x00-\\x1f\\x7f-\\x9f].*") || !(args.opt("keepScreenOn") instanceof Boolean)) throw new JSONException("Invalid screen lease");
            if (args.getBoolean("keepScreenOn")) {
                if (!(activity instanceof MainActivity) || !((MainActivity)activity).isLocationForeground()) { reply.complete(BridgeResult.failure("CANCELLED", "Screen leases require a foreground host.")); return; }
                if (keepScreenView == null) {
                    ViewGroup content = activity.findViewById(android.R.id.content);
                    if (content == null) { reply.complete(BridgeResult.failure("UNSUPPORTED", "Host content view is unavailable.")); return; }
                    keepScreenView = new View(activity); keepScreenView.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO); keepScreenView.setClickable(false);
                    content.addView(keepScreenView, new ViewGroup.LayoutParams(1, 1));
                }
                owners.add(owner); keepScreenView.setKeepScreenOn(true);
            } else { owners.remove(owner); if (owners.isEmpty()) releaseKeepScreen(); }
            reply.complete(BridgeResult.success(null)); return;
        }
        if (action.equals("getBatteryInfo")) {
            keys(args); Intent battery = activity.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            Object level = null, charging = null;
            if (battery != null && battery.getBooleanExtra(BatteryManager.EXTRA_PRESENT, true)) {
                int raw = battery.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), scale = battery.getIntExtra(BatteryManager.EXTRA_SCALE, -1), status = battery.getIntExtra(BatteryManager.EXTRA_STATUS, BatteryManager.BATTERY_STATUS_UNKNOWN);
                if (raw >= 0 && scale > 0 && raw <= scale) level = (double)raw / scale;
                if (status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL) charging = true;
                else if (status == BatteryManager.BATTERY_STATUS_DISCHARGING || status == BatteryManager.BATTERY_STATUS_NOT_CHARGING) charging = false;
            }
            reply.complete(BridgeResult.success(MizarDeviceFragment.map("level", level, "isCharging", charging))); return;
        }
        Intent intent; String section = null;
        if (action.equals("openURL")) intent = externalURLIntent(args);
        else if (action.equals("makePhoneCall")) intent = new Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", phone(args), null));
        else if (action.equals("composeEmail")) intent = new Intent(Intent.ACTION_SENDTO, email(args));
        else if (action.equals("composeSMS")) {
            MizarSmsPolicy.Request request = sms(args);
            if (!(activity instanceof MainActivity) || !((MainActivity)activity).isBundleForeground()) {
                reply.complete(BridgeResult.failure("CANCELLED", "SMS compose requires its foreground host.")); return;
            }
            // Public OS compose handoff only. Never request SEND_SMS, access an
            // SMS database or use SmsManager. The installed composer owns send.
            intent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + android.text.TextUtils.join(";", request.to)));
            intent.putExtra("sms_body", request.body);
        }
        else {
            keys(args, "section"); section = string(args, "section", 32, false);
            final String settingsAction;
            try { settingsAction = MizarSystemSettingsPolicy.action(section, Build.VERSION.SDK_INT); }
            catch (UnsupportedOperationException error) { reply.complete(BridgeResult.failure("UNSUPPORTED", "This settings category has no public entry on this Android version.")); return; }
            catch (IllegalArgumentException error) { throw new JSONException("Unknown settings section"); }
            intent = new Intent(settingsAction);
            if (section.equals("app")) intent.setData(Uri.parse("package:" + activity.getPackageName()));
            if (section.equals("notifications")) intent.putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName());
        }
        // Let the actual OS resolve and launch the public intent. A package
        // visibility query is not a reliable proof of handler availability.
        try { activity.startActivity(intent); }
        catch (ActivityNotFoundException error) { reply.complete(BridgeResult.failure("UNSUPPORTED", "No installed application handles this operation.")); return; }
        catch (SecurityException error) { reply.complete(BridgeResult.failure("PERMISSION_DENIED", "The operating system denied this external UI operation.")); return; }
        catch (RuntimeException error) { reply.complete(BridgeResult.failure("SYSTEM_ERROR", "The operating system could not open the requested UI.")); return; }
        reply.complete(BridgeResult.success(section == null ? MizarDeviceFragment.map("opened", true) : MizarDeviceFragment.map("opened", true, "section", section)));
    }
    // Each native module owns a separate View. Releasing it never clears window
    // flags or another module/plugin View's request. Background ends all leases.
    private void releaseKeepScreen() {
        owners.clear();
        if (keepScreenView != null) { keepScreenView.setKeepScreenOn(false); if (keepScreenView.getParent() instanceof ViewGroup) ((ViewGroup)keepScreenView.getParent()).removeView(keepScreenView); keepScreenView = null; }
    }
    void release() {
        releaseKeepScreen(); Window host = activity.getWindow();
        if (host == null) { brightnessOwners.clear(); return; }
        for (String owner : new ArrayList<>(brightnessOwners)) {
            try { MizarBrightnessLeases.restore(host, brightnessPrefix + owner, brightnessPort(host)); brightnessOwners.remove(owner); }
            catch (RuntimeException ignored) { MizarBrightnessLeases.retire(host, brightnessPrefix + owner); brightnessOwners.remove(owner); }
        }
    }
}
