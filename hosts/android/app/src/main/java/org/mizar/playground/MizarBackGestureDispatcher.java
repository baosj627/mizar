package org.mizar.playground;

import android.app.Activity;
import android.os.Build;
import android.window.BackEvent;
import android.window.OnBackAnimationCallback;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

/** API-specific classes are only loaded on supported Android versions. */
final class MizarBackGestureDispatcher {
    interface Gate { boolean available(); }
    interface Registration { void close(); }

    static Registration register(Activity activity, MizarBackGestureEvents events, Gate gate) {
        if (Build.VERSION.SDK_INT >= 34) return new Api34Registration(activity, events, gate);
        if (Build.VERSION.SDK_INT >= 33) return new Api33Registration(activity, events, gate);
        return null;
    }

    private static class Api33Registration implements Registration, OnBackInvokedCallback {
        final Activity activity;
        final MizarBackGestureEvents events;
        final Gate gate;
        boolean retired;

        Api33Registration(Activity activity, MizarBackGestureEvents events, Gate gate) {
            this.activity = activity;
            this.events = events;
            this.gate = gate;
            activity.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this);
        }

        final boolean available() { return !retired && gate.available(); }

        @Override public void onBackInvoked() {
            if (available()) events.invoke();
        }

        @Override public void close() {
            if (retired) return;
            retired = true;
            if (gate.available()) events.cancel(); else events.reset();
            activity.getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(this);
        }
    }

    private static final class Api34Registration extends Api33Registration implements OnBackAnimationCallback {
        Api34Registration(Activity activity, MizarBackGestureEvents events, Gate gate) {
            super(activity, events, gate);
        }

        @Override public void onBackStarted(BackEvent event) {
            if (!available()) return;
            // Android 16 may animate a hardware/three-button back with EDGE_NONE.
            // It has no finger edge and must use the normal button transition.
            if (event.getSwipeEdge() != BackEvent.EDGE_LEFT && event.getSwipeEdge() != BackEvent.EDGE_RIGHT) {
                events.cancel();
                return;
            }
            events.start(event.getProgress(), event.getSwipeEdge() == BackEvent.EDGE_RIGHT);
        }

        @Override public void onBackProgressed(BackEvent event) {
            if (available()) events.progress(event.getProgress());
        }

        @Override public void onBackCancelled() {
            if (available()) events.cancel();
        }
    }
}
