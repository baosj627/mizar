package org.mizar.playground;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.res.Configuration;
import android.os.Build;
import java.util.*;

/** A single, exact Activity's configuration and owned system broadcasts, not a global Activity lookup. */
final class MizarSystemPreferencesHost implements MizarSystemPreferencesEvents.Source {
    private final MainActivity activity;
    private final MizarSystemPreferencesEvents events;
    private BroadcastReceiver receiver;
    private long generation;
    MizarSystemPreferencesHost(MainActivity activity) {
        this.activity = activity; events = new MizarSystemPreferencesEvents(this, System::currentTimeMillis);
    }
    MizarSystemPreferencesEvents events() { return events; }
    void refresh() { events.refresh(); }
    void close() { events.close(); }
    @Override public Map<String, Object> read(long timestamp) {
        Configuration configuration = activity.getResources().getConfiguration();
        Locale locale = Build.VERSION.SDK_INT >= 24
                ? configuration.getLocales().isEmpty() ? null : configuration.getLocales().get(0)
                : configuration.locale;
        int night = configuration.uiMode & Configuration.UI_MODE_NIGHT_MASK;
        String theme = night == Configuration.UI_MODE_NIGHT_YES ? "dark" : night == Configuration.UI_MODE_NIGHT_NO ? "light" : null;
        String language = locale == null ? null : locale.toLanguageTag();
        if (language != null && (language.isEmpty() || "und".equals(language))) language = null;
        String region = locale == null || locale.getCountry().isEmpty() ? null : locale.getCountry();
        TimeZone zone = TimeZone.getDefault();
        String zoneId = zone == null || zone.getID().isEmpty() ? null : zone.getID();
        Integer offset = zone == null ? null : zone.getOffset(timestamp) / 60000;
        if (offset != null && (offset < -840 || offset > 840)) offset = null;
        Float scale = !Float.isNaN(configuration.fontScale) && !Float.isInfinite(configuration.fontScale) && configuration.fontScale > 0 ? configuration.fontScale : null;
        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("theme", theme); snapshot.put("language", language); snapshot.put("region", region);
        snapshot.put("timeZone", zoneId); snapshot.put("utcOffsetMinutes", offset); snapshot.put("fontScale", scale);
        snapshot.put("source", "android-configuration"); snapshot.put("timestamp", timestamp); return snapshot;
    }
    @Override public void start(Runnable refresh) {
        if (receiver != null) throw new IllegalStateException("Preference observer is already active.");
        long token = ++generation;
        BroadcastReceiver next = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) {
                if (receiver != this || generation != token || activity.isDestroyed()) return;
                // Read actual OS state, never trust arbitrary Intent extras as configuration.
                refresh.run();
            }
        };
        IntentFilter filter = new IntentFilter();
        filter.addAction(Intent.ACTION_LOCALE_CHANGED); filter.addAction(Intent.ACTION_TIMEZONE_CHANGED);
        filter.addAction(Intent.ACTION_TIME_CHANGED); filter.addAction(Intent.ACTION_DATE_CHANGED);
        receiver = next;
        try {
            if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(next, filter, Context.RECEIVER_NOT_EXPORTED);
            else activity.registerReceiver(next, filter);
        } catch (RuntimeException failure) { receiver = null; generation++; throw failure; }
    }
    @Override public void stop() {
        generation++; BroadcastReceiver previous = receiver; receiver = null;
        if (previous != null) activity.unregisterReceiver(previous);
    }
}
