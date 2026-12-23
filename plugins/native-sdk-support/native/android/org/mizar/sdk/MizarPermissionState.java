// Copyright 2026 Mizar. All rights reserved.
package org.mizar.sdk;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import androidx.annotation.Nullable;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

/** Android permission-state classifier shared by every native plugin bridge. */
public final class MizarPermissionState {
  public static final String AUTHORIZED = "authorized";
  public static final String NOT_DETERMINED = "notDetermined";
  public static final String DENIED = "denied";
  public static final String PERMANENTLY_DENIED = "permanentlyDenied";
  public static final String LIMITED = "limited";

  private static final String PREFERENCES = "mizar_permission_request_events";
  private static final String REQUESTED_PREFIX = "requested:";
  private static final String READ_MEDIA_IMAGES = "android.permission.READ_MEDIA_IMAGES";
  private static final String READ_MEDIA_VIDEO = "android.permission.READ_MEDIA_VIDEO";
  private static final String READ_MEDIA_VISUAL_USER_SELECTED =
      "android.permission.READ_MEDIA_VISUAL_USER_SELECTED";

  private MizarPermissionState() {}

  public static String current(
      Context context, @Nullable Activity activity, String permission) {
    boolean granted =
        ContextCompat.checkSelfPermission(context, permission)
            == PackageManager.PERMISSION_GRANTED;
    boolean requestedBefore = wasRequested(context, permission);
    boolean showRationale =
        activity != null
            && !activity.isFinishing()
            && !activity.isDestroyed()
            && ActivityCompat.shouldShowRequestPermissionRationale(activity, permission);
    if (!granted && requestedBefore && activity == null) {
      // Application-only callers cannot distinguish an ordinary denial from "don't ask again".
      // Never manufacture a permanentlyDenied state without an Activity rationale signal.
      return DENIED;
    }
    return classify(granted, requestedBefore, showRationale);
  }

  public static String afterRequest(
      Activity activity, String permission, int grantResult) {
    boolean granted = grantResult == PackageManager.PERMISSION_GRANTED;
    boolean showRationale =
        !granted && ActivityCompat.shouldShowRequestPermissionRationale(activity, permission);
    return classify(granted, true, showRationale);
  }

  static String classify(boolean granted, boolean requestedBefore, boolean showRationale) {
    if (granted) return AUTHORIZED;
    if (!requestedBefore) return NOT_DETERMINED;
    return showRationale ? DENIED : PERMANENTLY_DENIED;
  }

  static boolean wasRequested(Context context, String permission) {
    return preferences(context).getBoolean(REQUESTED_PREFIX + permission, false);
  }

  /** Aggregates one Android request without treating selected-media access as a denial. */
  static String aggregate(String[] permissions, String[] states) {
    boolean allAuthorized = permissions != null && permissions.length > 0;
    boolean selectedMediaAccess = false;
    boolean mediaPermanentlyDenied = false;
    boolean nonMediaPermanentlyDenied = false;
    boolean hasMediaPermission = false;
    boolean hasNonMediaPermission = false;
    boolean allNonMediaAuthorized = true;
    int requestedFullMediaPermissions = 0;
    int authorizedFullMediaPermissions = 0;
    int permissionCount = permissions != null ? permissions.length : 0;
    for (int index = 0; index < permissionCount; index++) {
      String state = states != null && index < states.length ? states[index] : DENIED;
      boolean authorized = AUTHORIZED.equals(state);
      allAuthorized &= authorized;
      boolean fullMediaPermission =
          READ_MEDIA_IMAGES.equals(permissions[index])
              || READ_MEDIA_VIDEO.equals(permissions[index]);
      boolean selectedMediaPermission =
          READ_MEDIA_VISUAL_USER_SELECTED.equals(permissions[index]);
      if (fullMediaPermission) {
        hasMediaPermission = true;
        requestedFullMediaPermissions += 1;
        if (authorized) authorizedFullMediaPermissions += 1;
        mediaPermanentlyDenied |= PERMANENTLY_DENIED.equals(state);
      } else if (selectedMediaPermission) {
        hasMediaPermission = true;
        selectedMediaAccess = authorized;
        mediaPermanentlyDenied |= PERMANENTLY_DENIED.equals(state);
      } else {
        hasNonMediaPermission = true;
        allNonMediaAuthorized &= authorized;
        nonMediaPermanentlyDenied |= PERMANENTLY_DENIED.equals(state);
      }
    }
    if (hasNonMediaPermission && !allNonMediaAuthorized) {
      return nonMediaPermanentlyDenied ? PERMANENTLY_DENIED : DENIED;
    }
    if (hasMediaPermission) {
      if (requestedFullMediaPermissions > 0
          && authorizedFullMediaPermissions == requestedFullMediaPermissions) {
        return AUTHORIZED;
      }
      if (selectedMediaAccess || authorizedFullMediaPermissions > 0) return LIMITED;
      return mediaPermanentlyDenied ? PERMANENTLY_DENIED : DENIED;
    }
    if (allAuthorized) return AUTHORIZED;
    return nonMediaPermanentlyDenied ? PERMANENTLY_DENIED : DENIED;
  }

  static void rememberRequested(Context context, String[] permissions) {
    SharedPreferences.Editor editor = preferences(context).edit();
    for (String permission : permissions) {
      if (permission != null && !permission.trim().isEmpty()) {
        editor.putBoolean(REQUESTED_PREFIX + permission, true);
      }
    }
    editor.apply();
  }

  private static SharedPreferences preferences(Context context) {
    return context
        .getApplicationContext()
        .getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
  }
}

