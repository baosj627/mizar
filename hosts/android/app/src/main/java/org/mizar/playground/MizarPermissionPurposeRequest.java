package org.mizar.playground;

import java.util.LinkedHashSet;
import java.util.Set;
import java.util.function.Consumer;

/** A disclosure delay is not an OS request: only dispatched work retains the real OS lease. */
final class MizarPermissionPurposeRequest implements Runnable {
    static final long PROMPT_READY_DELAY_MS = 120L;
    interface Port {
        boolean active();
        void show();
        boolean later(Runnable work, long delay);
        void remove(Runnable work);
        void hide();
    }
    static final class Cancelled extends RuntimeException {
        Cancelled() { super("Permission owner ended before the system request was dispatched."); }
    }
    private final Port port;
    private Runnable dispatch;
    private Consumer<RuntimeException> failure;
    private boolean started, dispatched, completed;

    MizarPermissionPurposeRequest(Port port, Runnable dispatch, Consumer<RuntimeException> failure) {
        this.port = port; this.dispatch = dispatch; this.failure = failure;
    }
    void start() {
        if (started || completed) return;
        started = true;
        try {
            if (!port.active()) throw new Cancelled();
            port.show();
            if (!port.later(this, PROMPT_READY_DELAY_MS)) throw new IllegalStateException("Permission disclosure could not be scheduled.");
        } catch (RuntimeException error) { fail(error); }
    }
    @Override public void run() {
        if (!started || dispatched || completed) return;
        try {
            if (!port.active()) throw new Cancelled();
            dispatched = true;
            Runnable work = dispatch; dispatch = null;
            work.run();
            failure = null;
        } catch (RuntimeException error) { fail(error); }
    }
    boolean cancelBeforeDispatch() {
        if (dispatched || completed) return false;
        fail(new Cancelled()); return true;
    }
    void complete() {
        if (completed) return;
        completed = true;
        dispatch = null; failure = null;
        try { port.remove(this); } finally { port.hide(); }
    }
    // Detaching a retained Fragment removes the old Activity's View, not a dispatched OS lease.
    void hide() { port.hide(); }
    private void fail(RuntimeException error) {
        Consumer<RuntimeException> callback = failure;
        try { complete(); }
        finally {
            if (callback != null) try { callback.accept(error); }
            catch (RuntimeException ignored) { /* A dead consumer cannot retain the prepared lease. */ }
        }
    }

    /** Native-owned generic purposes, derived only from the exact missing Android permissions. */
    static String describe(String[] permissions) {
        Set<String> purposes = new LinkedHashSet<>();
        if (permissions != null) for (String permission : permissions) {
            if (permission == null) continue;
            switch (permission) {
                case "android.permission.CAMERA": purposes.add("相机用于识别二维码、条码或拍摄照片、视频"); break;
                case "android.permission.RECORD_AUDIO": purposes.add("麦克风用于录制视频声音或语音"); break;
                case "android.permission.ACCESS_FINE_LOCATION": case "android.permission.ACCESS_COARSE_LOCATION":
                    purposes.add("位置用于提供当前功能所需的位置服务"); break;
                case "android.permission.POST_NOTIFICATIONS": purposes.add("通知用于接收应用消息和提醒"); break;
                case "android.permission.READ_EXTERNAL_STORAGE": case "android.permission.WRITE_EXTERNAL_STORAGE":
                case "android.permission.READ_MEDIA_IMAGES": case "android.permission.READ_MEDIA_VIDEO":
                case "android.permission.READ_MEDIA_VISUAL_USER_SELECTED":
                    purposes.add("照片和存储用于选择或保存当前功能所需的图片、视频"); break;
                case "android.permission.READ_CONTACTS": case "android.permission.WRITE_CONTACTS":
                    purposes.add("通讯录用于当前主动使用的联系人功能"); break;
                case "android.permission.READ_CALENDAR": case "android.permission.WRITE_CALENDAR":
                    purposes.add("日历用于读取或保存你选择的日程"); break;
                case "android.permission.BLUETOOTH": case "android.permission.BLUETOOTH_ADMIN":
                case "android.permission.BLUETOOTH_SCAN": case "android.permission.BLUETOOTH_CONNECT":
                case "android.permission.BLUETOOTH_ADVERTISE":
                    purposes.add("蓝牙用于连接你选择的附近设备"); break;
                default: break;
            }
        }
        if (purposes.isEmpty()) return "该权限仅用于你当前主动使用的功能";
        StringBuilder result = new StringBuilder();
        for (String purpose : purposes) {
            if (result.length() > 0) result.append("；");
            result.append(purpose);
        }
        return result.toString();
    }
}
