// Copyright 2026 Mizar. All rights reserved.
package org.mizar.sdk;

import android.Manifest;
import androidx.annotation.Nullable;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Host-owned, reviewable descriptions shown while Android requests sensitive permissions. */
public final class MizarPermissionUseCase {
  public static final String CAMERA = "用于识别二维码、条码或拍摄业务凭证";
  public static final String MICROPHONE = "用于直播、视频或语音功能";
  public static final String LOCATION = "用于展示附近商家及计算服务范围";
  public static final String NOTIFICATION = "用于接收订单、系统与会话提醒";
  public static final String MEDIA = "用于选择、上传或保存业务图片/视频";
  public static final String BUSINESS_CAMERA = "相机用于拍摄业务图片或录制业务视频";
  public static final String BUSINESS_VIDEO_AUDIO = "麦克风用于录制业务视频声音";
  public static final String FACE_CAPTURE = "相机用于人脸身份核验时采集人脸画面";
  public static final String IM_VIDEO_CAMERA = "相机用于拍摄会话视频";
  public static final String IM_VIDEO_AUDIO = "麦克风用于录制视频声音";
  public static final String LIVE_CAMERA = "相机用于直播画面采集";
  public static final String LIVE_AUDIO = "麦克风用于直播或视频收音";
  public static final String LIVE_CAPTURE =
      LIVE_CAMERA + "；" + LIVE_AUDIO;
  public static final String MEDIA_CAMERA = "相机用于拍摄并上传业务图片";

  private MizarPermissionUseCase() {}

  /**
   * Builds one non-modal disclosure from the exact Android permissions being requested.
   *
   * <p>The Bundle cannot provide this text. Keeping it native-owned prevents an untrusted or stale
   * page from presenting a purpose that does not match the actual permission request.
   */
  public static String describe(@Nullable String[] permissions) {
    boolean camera = false;
    boolean microphone = false;
    boolean location = false;
    boolean notification = false;
    boolean media = false;
    if (permissions != null) {
      for (String permission : permissions) {
        if (Manifest.permission.CAMERA.equals(permission)) camera = true;
        else if (Manifest.permission.RECORD_AUDIO.equals(permission)) microphone = true;
        else if (Manifest.permission.ACCESS_FINE_LOCATION.equals(permission)
            || Manifest.permission.ACCESS_COARSE_LOCATION.equals(permission)) location = true;
        else if (Manifest.permission.POST_NOTIFICATIONS.equals(permission)) notification = true;
        else if (Manifest.permission.READ_EXTERNAL_STORAGE.equals(permission)
            || "android.permission.READ_MEDIA_IMAGES".equals(permission)
            || "android.permission.READ_MEDIA_VIDEO".equals(permission)
            || "android.permission.READ_MEDIA_VISUAL_USER_SELECTED".equals(permission)) media = true;
      }
    }

    List<String> descriptions = new ArrayList<>();
    if (camera) descriptions.add("相机" + CAMERA);
    if (microphone) descriptions.add("麦克风" + MICROPHONE);
    if (location) descriptions.add("定位" + LOCATION);
    if (notification) descriptions.add("通知" + NOTIFICATION);
    if (media) descriptions.add("图片/存储" + MEDIA);
    if (descriptions.isEmpty()) descriptions.add("仅用于你当前主动使用的功能");
    return join(descriptions);
  }

  /** Maps a constrained business scene identifier to native-owned copy; arbitrary text is ignored. */
  public static String forScene(@Nullable String rawScene, @Nullable String[] permissions) {
    String scene = rawScene != null ? rawScene.trim().toLowerCase(Locale.US) : "";
    switch (scene) {
      case "scanner":
      case "offline-reward":
        return containsOnly(permissions, Manifest.permission.CAMERA)
            ? "相机" + CAMERA
            : describe(permissions);
      case "im-video":
        return containsOnly(
                permissions, Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO)
            ? describeCapturePermissions(permissions, IM_VIDEO_CAMERA, IM_VIDEO_AUDIO)
            : describe(permissions);
      case "live":
        return containsOnly(
                permissions, Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO)
            ? describeCapturePermissions(permissions, LIVE_CAMERA, LIVE_AUDIO)
            : describe(permissions);
      case "face":
        return containsOnly(permissions, Manifest.permission.CAMERA)
            ? FACE_CAPTURE
            : describe(permissions);
      case "media":
        return containsOnly(permissions, Manifest.permission.CAMERA)
            ? MEDIA_CAMERA
            : describe(permissions);
      case "location":
        return containsOnly(
                permissions,
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION)
            ? LOCATION
            : describe(permissions);
      default:
        return describe(permissions);
    }
  }

  private static String describeCapturePermissions(
      @Nullable String[] permissions, String cameraCopy, String microphoneCopy) {
    List<String> descriptions = new ArrayList<>();
    if (contains(permissions, Manifest.permission.CAMERA)) descriptions.add(cameraCopy);
    if (contains(permissions, Manifest.permission.RECORD_AUDIO)) descriptions.add(microphoneCopy);
    return descriptions.isEmpty() ? describe(permissions) : join(descriptions);
  }

  private static String join(List<String> values) {
    StringBuilder result = new StringBuilder();
    for (String value : values) {
      if (result.length() > 0) result.append("；");
      result.append(value);
    }
    return result.toString();
  }

  private static boolean contains(@Nullable String[] permissions, String expected) {
    if (permissions == null) return false;
    for (String permission : permissions) {
      if (expected.equals(permission)) return true;
    }
    return false;
  }

  /** Requires a non-empty permission set and rejects any permission outside the scene allowlist. */
  private static boolean containsOnly(
      @Nullable String[] permissions, String... allowedPermissions) {
    if (permissions == null || permissions.length == 0) return false;
    for (String permission : permissions) {
      boolean allowed = false;
      for (String allowedPermission : allowedPermissions) {
        if (allowedPermission.equals(permission)) {
          allowed = true;
          break;
        }
      }
      if (!allowed) return false;
    }
    return true;
  }
}

