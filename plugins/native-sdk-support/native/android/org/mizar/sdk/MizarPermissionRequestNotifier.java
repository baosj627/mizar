// Copyright 2026 Mizar. All rights reserved.
package org.mizar.sdk;

import android.app.Activity;
import android.content.pm.PackageManager;
import android.content.pm.PermissionInfo;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import androidx.annotation.Nullable;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.WeakHashMap;

/** The only Android runtime-permission dispatch path used by this Explorer host. */
public final class MizarPermissionRequestNotifier {
  private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
  private static final Map<Activity, Map<Integer, PendingRequest>> PENDING = new WeakHashMap<>();

  private MizarPermissionRequestNotifier() {}

  public interface DispatchFailureCallback {
    void onFailure(Throwable throwable);
  }

  public static void requestPermissions(
      Activity activity, String[] permissions, int requestCode) {
    requestPermissions(
        activity, permissions, requestCode, MizarPermissionUseCase.describe(permissions));
  }

  /**
   * Shows the host-owned non-modal purpose strip before dispatching Android's system dialog.
   *
   * <p>The purpose strip is informational only: it has no accept button and can never replace or
   * simulate the operating-system authorization result.
   */
  public static void requestPermissions(
      Activity activity, String[] permissions, int requestCode, String purpose) {
    requestPermissions(activity, permissions, requestCode, purpose, null);
  }

  public static void requestPermissions(
      Activity activity,
      String[] permissions,
      int requestCode,
      String purpose,
      @Nullable DispatchFailureCallback failureCallback) {
    if (activity == null) throw new IllegalArgumentException("activity is required");
    String[] safePermissions = normalizedPermissions(permissions);
    if (safePermissions.length == 0) {
      throw new IllegalArgumentException("permissions are required");
    }
    boolean confirmExpected = mayShowSystemDialog(activity, safePermissions);
    boolean requestAccepted = false;
    synchronized (PENDING) {
      Map<Integer, PendingRequest> requests = PENDING.get(activity);
      if (requests == null) {
        requests = new LinkedHashMap<>();
        PENDING.put(activity, requests);
      }
      if (MizarPermissionDialogPolicy.canStartRequest(requests.size())) {
        requests.put(
            requestCode,
            new PendingRequest(safePermissions, confirmExpected, failureCallback));
        requestAccepted = true;
      }
    }
    if (!requestAccepted) {
      IllegalStateException conflict =
          new IllegalStateException(
              "another runtime permission request is already active for this activity");
      if (failureCallback != null) {
        failureCallback.onFailure(conflict);
        return;
      }
      throw conflict;
    }

    MizarPermissionPurposeBanner.show(
        activity,
        requestCode,
        purpose != null && !purpose.trim().isEmpty()
            ? purpose.trim()
            : MizarPermissionUseCase.describe(safePermissions));
    MizarPermissionEventBus.dispatch(MizarPermissionEventBus.PHASE_REQUEST, safePermissions);
    scheduleSystemPrompt(activity, requestCode);
  }

  /** Completes and removes a request previously dispatched through this helper. */
  public static boolean complete(@Nullable Activity activity, int requestCode) {
    return complete(activity, requestCode, null);
  }

  /** Completes a request and updates the native disclosure with the real framework result. */
  public static boolean complete(
      @Nullable Activity activity, int requestCode, @Nullable int[] grantResults) {
    PendingRequest request = remove(activity, requestCode);
    if (request == null) return false;
    request.cancelScheduledDispatch();
    String overall = overallStatus(activity, request.permissions, grantResults);
    MizarPermissionPurposeBanner.complete(activity, requestCode, overall);
    MizarPermissionEventBus.dispatch(
        MizarPermissionEventBus.PHASE_COMPLETE, request.permissions);
    return true;
  }

  /** Closes requests for a destroyed Activity; destroyed runtime listeners discard queued events. */
  public static void releaseForActivity(@Nullable Activity activity) {
    if (activity == null) return;
    List<PendingRequest> abandoned = new ArrayList<>();
    synchronized (PENDING) {
      Map<Integer, PendingRequest> requests = PENDING.remove(activity);
      if (requests != null) abandoned.addAll(requests.values());
    }
    for (PendingRequest request : abandoned) {
      request.cancelScheduledDispatch();
      MizarPermissionEventBus.dispatch(
          MizarPermissionEventBus.PHASE_COMPLETE, request.permissions);
    }
    MizarPermissionPurposeBanner.releaseForActivity(activity);
  }

  private static void confirmIfPending(Activity activity, int requestCode) {
    String[] permissions = null;
    synchronized (PENDING) {
      Map<Integer, PendingRequest> requests = PENDING.get(activity);
      PendingRequest request = requests != null ? requests.get(requestCode) : null;
      if (request != null
          && request.dispatched
          && request.confirmExpected
          && !request.confirmed) {
        request.confirmed = true;
        permissions = request.permissions;
      }
    }
    if (permissions != null) {
      MizarPermissionEventBus.dispatch(MizarPermissionEventBus.PHASE_CONFIRM, permissions);
    }
  }

  private static @Nullable PendingRequest remove(
      @Nullable Activity activity, int requestCode) {
    if (activity == null) return null;
    synchronized (PENDING) {
      Map<Integer, PendingRequest> requests = PENDING.get(activity);
      if (requests == null) return null;
      PendingRequest request = requests.remove(requestCode);
      if (requests.isEmpty()) PENDING.remove(activity);
      return request;
    }
  }

  private static void scheduleSystemPrompt(Activity activity, int requestCode) {
    Runnable dispatch = () -> dispatchSystemPromptIfPending(activity, requestCode);
    View schedulingView =
        activity.getWindow() != null ? activity.getWindow().getDecorView() : null;
    synchronized (PENDING) {
      Map<Integer, PendingRequest> requests = PENDING.get(activity);
      PendingRequest request = requests != null ? requests.get(requestCode) : null;
      if (request == null || request.dispatchScheduled || request.dispatched) return;
      request.dispatchScheduled = true;
      request.schedulingView =
          schedulingView != null ? new java.lang.ref.WeakReference<>(schedulingView) : null;
      request.dispatchAction = dispatch;
    }
    if (schedulingView != null) {
      schedulingView.postDelayed(dispatch, MizarPermissionDialogPolicy.PROMPT_READY_DELAY_MS);
    } else {
      MAIN_HANDLER.postDelayed(dispatch, MizarPermissionDialogPolicy.PROMPT_READY_DELAY_MS);
    }
  }

  private static void dispatchSystemPromptIfPending(Activity activity, int requestCode) {
    PendingRequest request;
    synchronized (PENDING) {
      Map<Integer, PendingRequest> requests = PENDING.get(activity);
      request = requests != null ? requests.get(requestCode) : null;
      if (request == null || request.dispatched) return;
      if (activity.isFinishing() || activity.isDestroyed()) {
        requests.remove(requestCode);
        if (requests.isEmpty()) PENDING.remove(activity);
      } else {
        request.dispatched = true;
        request.dispatchAction = null;
        request.schedulingView = null;
      }
    }
    if (request == null) return;
    if (activity.isFinishing() || activity.isDestroyed()) {
      MizarPermissionPurposeBanner.releaseForActivity(activity);
      MizarPermissionEventBus.dispatch(
          MizarPermissionEventBus.PHASE_COMPLETE, request.permissions);
      return;
    }
    try {
      ActivityCompat.requestPermissions(activity, request.permissions, requestCode);
      MizarPermissionState.rememberRequested(activity, request.permissions);
      if (request.confirmExpected) {
        // Android exposes no dialog-shown callback. Report confirm only after the real framework
        // request has been dispatched and while it is still pending.
        MAIN_HANDLER.post(() -> confirmIfPending(activity, requestCode));
      }
    } catch (Throwable throwable) {
      PendingRequest failed = remove(activity, requestCode);
      MizarPermissionPurposeBanner.complete(
          activity, requestCode, MizarPermissionState.DENIED);
      MizarPermissionEventBus.dispatch(
          MizarPermissionEventBus.PHASE_COMPLETE, request.permissions);
      DispatchFailureCallback callback =
          failed != null ? failed.failureCallback : request.failureCallback;
      if (callback != null) callback.onFailure(throwable);
    }
  }

  private static boolean mayShowSystemDialog(Activity activity, String[] permissions) {
    PackageManager packageManager = activity.getPackageManager();
    for (String permission : permissions) {
      try {
        boolean granted =
            ContextCompat.checkSelfPermission(activity, permission)
                == PackageManager.PERMISSION_GRANTED;
        PermissionInfo info = packageManager.getPermissionInfo(permission, 0);
        int protection = info.protectionLevel & PermissionInfo.PROTECTION_MASK_BASE;
        if (MizarPermissionDialogPolicy.shouldEmitConfirm(
            granted,
            protection == PermissionInfo.PROTECTION_DANGEROUS,
            ActivityCompat.shouldShowRequestPermissionRationale(activity, permission),
            MizarPermissionState.wasRequested(activity, permission))) {
          return true;
        }
      } catch (Throwable ignored) {
        // Unknown/non-runtime permissions complete without a synthetic confirm event.
      }
    }
    return false;
  }

  private static String[] normalizedPermissions(String[] permissions) {
    List<String> result = new ArrayList<>();
    if (permissions != null) {
      for (String permission : permissions) {
        String value = permission != null ? permission.trim() : "";
        if (!value.isEmpty() && !result.contains(value)) result.add(value);
      }
    }
    return result.toArray(new String[0]);
  }

  private static String overallStatus(
      @Nullable Activity activity, String[] permissions, @Nullable int[] grantResults) {
    if (activity == null || grantResults == null || grantResults.length == 0) {
      return MizarPermissionState.DENIED;
    }
    String[] states = new String[permissions.length];
    for (int index = 0; index < permissions.length; index++) {
      states[index] =
          index < grantResults.length
              ? MizarPermissionState.afterRequest(
                  activity, permissions[index], grantResults[index])
              : MizarPermissionState.DENIED;
    }
    return MizarPermissionState.aggregate(permissions, states);
  }

  private static final class PendingRequest {
    final String[] permissions;
    final boolean confirmExpected;
    @Nullable final DispatchFailureCallback failureCallback;
    boolean confirmed;
    boolean dispatchScheduled;
    boolean dispatched;
    @Nullable Runnable dispatchAction;
    @Nullable java.lang.ref.WeakReference<View> schedulingView;

    PendingRequest(
        String[] permissions,
        boolean confirmExpected,
        @Nullable DispatchFailureCallback failureCallback) {
      this.permissions = permissions;
      this.confirmExpected = confirmExpected;
      this.failureCallback = failureCallback;
    }

    void cancelScheduledDispatch() {
      Runnable action = dispatchAction;
      View view = schedulingView != null ? schedulingView.get() : null;
      if (action != null) {
        if (view != null) view.removeCallbacks(action);
        MAIN_HANDLER.removeCallbacks(action);
      }
      dispatchAction = null;
      schedulingView = null;
    }
  }
}

