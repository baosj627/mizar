// Copyright 2026 Mizar. All rights reserved.
package org.mizar.sdk;

import android.app.Activity;
import android.content.pm.PackageManager;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

/** Routes runtime-permission results back to user-triggered Lynx native operations. */
public final class MizarPermissionCoordinator {
  public interface ResultCallback {
    void onResult(boolean granted);
  }

  public interface DetailedResultCallback {
    void onResult(PermissionResult result);
  }

  public static final class PermissionResult {
    private final boolean allGranted;
    private final String status;
    private final Map<String, String> permissionStates;

    PermissionResult(
        boolean allGranted, String status, Map<String, String> permissionStates) {
      this.allGranted = allGranted;
      this.status = status;
      this.permissionStates =
          java.util.Collections.unmodifiableMap(new LinkedHashMap<>(permissionStates));
    }

    public boolean isAllGranted() {
      return allGranted;
    }

    public String getStatus() {
      return status;
    }

    public Map<String, String> getPermissionStates() {
      return permissionStates;
    }
  }

  private static final AtomicInteger NEXT_REQUEST_CODE = new AtomicInteger(48_100);
  private static final Map<Integer, PendingRequest> PENDING = new LinkedHashMap<>();

  private MizarPermissionCoordinator() {}

  public static void request(
      @Nullable Activity activity, String[] permissions, ResultCallback callback) {
    request(
        activity,
        permissions,
        MizarPermissionUseCase.describe(permissions),
        callback);
  }

  public static void request(
      @Nullable Activity activity,
      String[] permissions,
      String purpose,
      ResultCallback callback) {
    requestDetailed(
        activity,
        permissions,
        purpose,
        result -> callback.onResult(result.isAllGranted()));
  }

  public static void requestDetailed(
      @Nullable Activity activity,
      String[] permissions,
      String purpose,
      DetailedResultCallback callback) {
    if (!isUsable(activity)) {
      callback.onResult(cancelledResult(permissions));
      return;
    }

    List<String> missing = new ArrayList<>();
    for (String permission : permissions) {
      if (permission != null
          && ContextCompat.checkSelfPermission(activity, permission)
              != PackageManager.PERMISSION_GRANTED) {
        missing.add(permission);
      }
    }
    if (missing.isEmpty()) {
      callback.onResult(authorizedResult(permissions));
      return;
    }

    int requestCode = nextRequestCode();
    synchronized (PENDING) {
      PENDING.put(
          requestCode,
          new PendingRequest(
              activity, missing.toArray(new String[0]), callback));
    }
    try {
      MizarPermissionRequestNotifier.requestPermissions(
          activity,
          missing.toArray(new String[0]),
          requestCode,
          purpose,
          ignored -> handleDispatchFailure(requestCode));
    } catch (Throwable throwable) {
      synchronized (PENDING) {
        PENDING.remove(requestCode);
      }
      callback.onResult(cancelledResult(missing.toArray(new String[0])));
    }
  }

  public static boolean handleRequestPermissionsResult(
      int requestCode, String[] permissions, int[] grantResults) {
    PendingRequest pending;
    synchronized (PENDING) {
      pending = PENDING.remove(requestCode);
    }
    if (pending == null) return false;

    Activity activity = pending.activity();
    MizarPermissionRequestNotifier.complete(activity, requestCode, grantResults);
    PermissionResult result =
        permissionResult(activity, pending.permissions, permissions, grantResults);
    if (isUsable(pending.activity())) {
      pending.callback.onResult(result);
    }
    return true;
  }

  public static void releaseForActivity(Activity activity) {
    if (activity == null) return;
    List<PendingRequest> cancelled = new ArrayList<>();
    synchronized (PENDING) {
      Iterator<Map.Entry<Integer, PendingRequest>> iterator = PENDING.entrySet().iterator();
      while (iterator.hasNext()) {
        PendingRequest pending = iterator.next().getValue();
        if (pending.activity() == activity) {
          cancelled.add(pending);
          iterator.remove();
        }
      }
    }
    for (PendingRequest pending : cancelled) {
      pending.callback.onResult(cancelledResult(pending.permissions));
    }
    MizarPermissionRequestNotifier.releaseForActivity(activity);
  }

  private static int nextRequestCode() {
    int next = NEXT_REQUEST_CODE.incrementAndGet();
    if (next > 49_000) {
      NEXT_REQUEST_CODE.set(48_100);
      next = NEXT_REQUEST_CODE.incrementAndGet();
    }
    return next;
  }

  private static void handleDispatchFailure(int requestCode) {
    PendingRequest pending;
    synchronized (PENDING) {
      pending = PENDING.remove(requestCode);
    }
    if (pending != null) {
      pending.callback.onResult(cancelledResult(pending.permissions));
    }
  }

  private static boolean isUsable(@Nullable Activity activity) {
    return activity != null && !activity.isFinishing() && !activity.isDestroyed();
  }

  private static final class PendingRequest {
    private final WeakReference<Activity> activityRef;
    private final String[] permissions;
    private final DetailedResultCallback callback;

    PendingRequest(
        Activity activity, String[] permissions, DetailedResultCallback callback) {
      this.activityRef = new WeakReference<>(activity);
      this.permissions = permissions.clone();
      this.callback = callback;
    }

    @Nullable
    Activity activity() {
      return activityRef.get();
    }
  }

  private static PermissionResult permissionResult(
      @Nullable Activity activity,
      String[] requestedPermissions,
      @Nullable String[] returnedPermissions,
      @Nullable int[] grantResults) {
    Map<String, Integer> resultByPermission = new LinkedHashMap<>();
    if (returnedPermissions != null && grantResults != null) {
      int count = Math.min(returnedPermissions.length, grantResults.length);
      for (int index = 0; index < count; index++) {
        resultByPermission.put(returnedPermissions[index], grantResults[index]);
      }
    }

    Map<String, String> states = new LinkedHashMap<>();
    String[] orderedStates = new String[requestedPermissions.length];
    for (int index = 0; index < requestedPermissions.length; index++) {
      String permission = requestedPermissions[index];
      Integer frameworkResult = resultByPermission.get(permission);
      if (frameworkResult == null && grantResults != null && index < grantResults.length) {
        frameworkResult = grantResults[index];
      }
      String state;
      if (activity != null && frameworkResult != null) {
        state = MizarPermissionState.afterRequest(activity, permission, frameworkResult);
      } else {
        state = MizarPermissionState.DENIED;
      }
      states.put(permission, state);
      orderedStates[index] = state;
    }
    String overall = MizarPermissionState.aggregate(requestedPermissions, orderedStates);
    boolean allGranted = MizarPermissionState.AUTHORIZED.equals(overall);
    return new PermissionResult(allGranted, overall, states);
  }

  private static PermissionResult authorizedResult(String[] permissions) {
    Map<String, String> states = new LinkedHashMap<>();
    if (permissions != null) {
      for (String permission : permissions) {
        if (permission != null) states.put(permission, MizarPermissionState.AUTHORIZED);
      }
    }
    return new PermissionResult(true, MizarPermissionState.AUTHORIZED, states);
  }

  private static PermissionResult cancelledResult(String[] permissions) {
    Map<String, String> states = new LinkedHashMap<>();
    if (permissions != null) {
      for (String permission : permissions) {
        if (permission != null) states.put(permission, MizarPermissionState.DENIED);
      }
    }
    return new PermissionResult(false, MizarPermissionState.DENIED, states);
  }
}

