// Copyright 2026 Mizar. All rights reserved.

import {
  abilityAccessCtrl,
  common,
  PermissionRequestResult,
  Permissions,
  Want
} from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { notificationManager } from '@kit.NotificationKit';
import { MizarPermissionDenialState } from './MizarPermissionDenialState';
import {
  MIZAR_HARMONY_SETTINGS_ABILITY,
  MIZAR_HARMONY_SETTINGS_BUNDLE,
  MIZAR_VIEW_DATA_ACTION,
  resolveMizarSystemSetting
} from './MizarPermissionSettingsPolicy';

export const MIZAR_PERMISSION_BANNER_VISIBLE: string = 'mizarPermissionBannerVisible';
export const MIZAR_PERMISSION_BANNER_TITLE: string = 'mizarPermissionBannerTitle';
export const MIZAR_PERMISSION_BANNER_MESSAGE: string = 'mizarPermissionBannerMessage';
export const MIZAR_PERMISSION_BANNER_ACTION: string = 'mizarPermissionBannerAction';
export const MIZAR_PERMISSION_BANNER_SETTING: string = 'mizarPermissionBannerSetting';
export const MIZAR_PERMISSION_BANNER_TONE: string = 'mizarPermissionBannerTone';

const PURPOSE_RENDER_DELAY_MS: number = 160;
const SUCCESS_VISIBLE_MS: number = 900;
const INFORMATION_VISIBLE_MS: number = 2600;
// NotificationKit's documented disabled/refused outcome, not an OS transport failure.
const NOTIFICATION_DISABLED_ERROR_CODE: number = 1600004;

export class MizarPermissionRequestError extends Error {
  readonly reason: string;

  constructor(reason: string, message: string) {
    super(message);
    this.reason = reason;
  }
}

export class MizarPermissionPurpose {
  readonly title: string;
  readonly message: string;
  readonly setting: string;

  constructor(title: string, message: string, setting: string = 'openAppSettings') {
    this.title = title;
    this.message = message;
    this.setting = setting;
  }
}

export const MIZAR_CAMERA_PERMISSION_PURPOSE: MizarPermissionPurpose = new MizarPermissionPurpose(
  '相机权限用途',
  '用于识别二维码、条码或拍摄业务凭证'
);

export const MIZAR_CAMERA_CAPTURE_PERMISSION_PURPOSE: MizarPermissionPurpose = new MizarPermissionPurpose(
  '相机权限用途',
  '用于拍摄业务图片或录制业务视频'
);

export const MIZAR_FACE_CAPTURE_PERMISSION_PURPOSE: MizarPermissionPurpose = new MizarPermissionPurpose(
  '相机权限用途',
  '用于人脸身份核验时采集人脸画面'
);

export const MIZAR_MEDIA_CAMERA_PERMISSION_PURPOSE: MizarPermissionPurpose = new MizarPermissionPurpose(
  '相机权限用途',
  '用于拍摄并上传业务图片'
);

export const MIZAR_MICROPHONE_PERMISSION_PURPOSE: MizarPermissionPurpose = new MizarPermissionPurpose(
  '麦克风权限用途',
  '用于直播、视频或语音功能'
);

export const MIZAR_LOCATION_PERMISSION_PURPOSE: MizarPermissionPurpose = new MizarPermissionPurpose(
  '定位权限用途',
  '用于展示附近商家及计算服务范围'
);

export const MIZAR_NOTIFICATION_PERMISSION_PURPOSE: MizarPermissionPurpose = new MizarPermissionPurpose(
  '通知权限用途',
  '用于接收订单、系统与会话提醒',
  'openNotificationSettings'
);

export const MIZAR_MEDIA_PERMISSION_PURPOSE: MizarPermissionPurpose = new MizarPermissionPurpose(
  '图片与视频用途',
  '用于选择、上传或保存业务图片/视频'
);

export const MIZAR_LIVE_PERMISSION_PURPOSE: MizarPermissionPurpose = new MizarPermissionPurpose(
  '直播权限用途',
  '相机用于直播画面采集；麦克风用于直播或视频收音'
);

export const MIZAR_LIVE_CAMERA_PERMISSION_PURPOSE: MizarPermissionPurpose = new MizarPermissionPurpose(
  '直播相机权限用途',
  '用于直播画面采集'
);

export const MIZAR_LIVE_MICROPHONE_PERMISSION_PURPOSE: MizarPermissionPurpose = new MizarPermissionPurpose(
  '直播麦克风权限用途',
  '用于直播或视频收音'
);

export const MIZAR_IM_VIDEO_PERMISSION_PURPOSE: MizarPermissionPurpose = new MizarPermissionPurpose(
  '会话视频权限用途',
  '相机用于拍摄会话视频；麦克风用于视频收音'
);

export const MIZAR_IM_VIDEO_CAMERA_PERMISSION_PURPOSE: MizarPermissionPurpose = new MizarPermissionPurpose(
  '会话视频相机权限用途',
  '用于拍摄会话视频'
);

export const MIZAR_IM_VIDEO_MICROPHONE_PERMISSION_PURPOSE: MizarPermissionPurpose = new MizarPermissionPurpose(
  '会话视频麦克风权限用途',
  '用于会话视频收音'
);

export function initializeMizarPermissionPurposeState(): void {
  AppStorage.setOrCreate(MIZAR_PERMISSION_BANNER_VISIBLE, false);
  AppStorage.setOrCreate(MIZAR_PERMISSION_BANNER_TITLE, '');
  AppStorage.setOrCreate(MIZAR_PERMISSION_BANNER_MESSAGE, '');
  AppStorage.setOrCreate(MIZAR_PERMISSION_BANNER_ACTION, '');
  AppStorage.setOrCreate(MIZAR_PERMISSION_BANNER_SETTING, '');
  AppStorage.setOrCreate(MIZAR_PERMISSION_BANNER_TONE, 'info');
}

/**
 * The only host-owned permission-purpose presenter.
 *
 * It is deliberately a non-modal banner. It explains why the capability is
 * needed without replacing, imitating, or adding a confirmation step in front
 * of the system permission dialog.
 */
export class MizarPermissionPurposeController {
  private static readonly INSTANCE: MizarPermissionPurposeController = new MizarPermissionPurposeController();
  private generation: number = 0;
  private systemRequestInFlight: boolean = false;
  private readonly denialState: MizarPermissionDenialState = MizarPermissionDenialState.getInstance();

  static getInstance(): MizarPermissionPurposeController {
    return MizarPermissionPurposeController.INSTANCE;
  }

  isPermissionSettingsRequired(rawPermission: string): boolean {
    return this.denialState.isSettingsRequired(rawPermission);
  }

  clearPermissionSettingsRequired(rawPermission: string): void {
    this.denialState.clearSettingsRequired(rawPermission);
  }

  async requestPermissions(context: common.UIAbilityContext, permissions: Permissions[],
    purpose: MizarPermissionPurpose, isOwnerLive?: () => boolean): Promise<PermissionRequestResult> {
    this.assertOwnerLive(isOwnerLive);
    if (this.systemRequestInFlight) {
      throw new Error('another system permission request is in progress');
    }
    this.clearGrantedPermissionStates(context, permissions);
    const settingsRequired: boolean = permissions.some((permission: Permissions): boolean =>
      this.denialState.isSettingsRequired(permission));
    if (settingsRequired) {
      this.showDenied(purpose, true);
      throw new MizarPermissionRequestError('settingsRequired', 'permission settings required');
    }
    if (!this.tryBeginSystemRequest()) {
      throw new Error('another system permission request is in progress');
    }
    this.showRequest(purpose);
    const bannerGeneration: number = this.generation;
    try {
      await this.delay(PURPOSE_RENDER_DELAY_MS);
      this.assertOwnerLive(isOwnerLive);
      const result: PermissionRequestResult = await abilityAccessCtrl.createAtManager()
        .requestPermissionsFromUser(context, permissions);
      this.assertOwnerLive(isOwnerLive);
      const granted: boolean = result.authResults.length === permissions.length &&
        result.authResults.every((status: number): boolean =>
          status === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED);
      const resultSettingsRequired: boolean = this.updatePermissionDenialState(permissions, result);
      if (granted) {
        this.showGranted(purpose);
      } else {
        this.showDenied(purpose, resultSettingsRequired);
      }
      return result;
    } catch (_) {
      // An OS/query failure is not a user's refusal. Only retire our own banner.
      this.hideGeneration(bannerGeneration);
      throw new Error('permission request failed');
    } finally {
      this.systemRequestInFlight = false;
    }
  }

  async requestNotificationPermission(context: common.UIAbilityContext,
    purpose: MizarPermissionPurpose = MIZAR_NOTIFICATION_PERMISSION_PURPOSE,
    isOwnerLive?: () => boolean): Promise<boolean> {
    this.assertOwnerLive(isOwnerLive);
    const alreadyEnabled: boolean = await notificationManager.isNotificationEnabled();
    this.assertOwnerLive(isOwnerLive);
    if (alreadyEnabled) {
      this.denialState.clearSettingsRequired('notification');
      return true;
    }
    if (this.systemRequestInFlight) {
      // Preserve the legacy bool contract for callers without a Bundle owner.
      if (isOwnerLive !== undefined) {
        throw new Error('another system permission request is in progress');
      }
      return false;
    }
    if (this.denialState.isSettingsRequired('notification')) {
      this.showDenied(purpose, true);
      return false;
    }
    if (!this.tryBeginSystemRequest()) {
      return false;
    }
    this.showRequest(purpose);
    const bannerGeneration: number = this.generation;
    try {
      await this.delay(PURPOSE_RENDER_DELAY_MS);
      this.assertOwnerLive(isOwnerLive);
      try {
        await notificationManager.requestEnableNotification(context);
      } catch (error) {
        this.assertOwnerLive(isOwnerLive);
        const requestError = error as BusinessError;
        if (requestError === undefined || requestError === null ||
          requestError.code !== NOTIFICATION_DISABLED_ERROR_CODE) {
          // Internal/service/parameter/busy/unknown failures are not user refusals.
          throw new Error('notification permission request failed');
        }
        // Only the documented disabled outcome may use the post-request query.
      }
      this.assertOwnerLive(isOwnerLive);
      const enabled: boolean = await notificationManager.isNotificationEnabled();
      this.assertOwnerLive(isOwnerLive);
      if (enabled) {
        this.denialState.clearSettingsRequired('notification');
        this.showGranted(purpose);
      } else {
        // NotificationKit does not expose whether the system dialog can be shown
        // again. Always expose the public notification-settings route after a
        // refusal instead of repeatedly prompting.
        this.denialState.markSettingsRequired('notification');
        this.showDenied(purpose, true);
      }
      return enabled;
    } catch (_) {
      this.hideGeneration(bannerGeneration);
      throw new Error('notification permission request failed');
    } finally {
      // Even a retired owner keeps the mutex until an already-issued OS request settles.
      this.systemRequestInFlight = false;
    }
  }

  async announcePurpose(purpose: MizarPermissionPurpose): Promise<void> {
    this.showRequest(purpose);
    this.scheduleHide(INFORMATION_VISIBLE_MS);
    await this.delay(PURPOSE_RENDER_DELAY_MS);
  }

  showDenied(purpose: MizarPermissionPurpose, settingsRequired: boolean): void {
    const suffix: string = settingsRequired ? '，可点击“去设置”后手动开启' : '，您仍可继续使用其他功能';
    this.publish(
      purpose.title,
      '未获得授权' + suffix,
      settingsRequired ? '去设置' : '',
      purpose.setting,
      'warning'
    );
  }

  hide(): void {
    this.generation += 1;
    AppStorage.setOrCreate(MIZAR_PERMISSION_BANNER_VISIBLE, false);
    AppStorage.setOrCreate(MIZAR_PERMISSION_BANNER_ACTION, '');
    AppStorage.setOrCreate(MIZAR_PERMISSION_BANNER_SETTING, '');
  }

  async openCurrentSettings(context: common.UIAbilityContext): Promise<boolean> {
    const setting: string = AppStorage.get<string>(MIZAR_PERMISSION_BANNER_SETTING) ?? '';
    if (setting === 'openNotificationSettings') {
      try {
        await notificationManager.openNotificationSettings(context);
        this.hide();
        return true;
      } catch (_) {
        return false;
      }
    }
    const target = resolveMizarSystemSetting(setting.length > 0 ? setting : 'openAppSettings');
    if (target === undefined) {
      return false;
    }
    const primaryWant: Want = {
      bundleName: MIZAR_HARMONY_SETTINGS_BUNDLE,
      abilityName: MIZAR_HARMONY_SETTINGS_ABILITY,
      action: MIZAR_VIEW_DATA_ACTION,
      uri: target.uri
    };
    if (target.packageScoped) {
      primaryWant.parameters = { pushParams: context.applicationInfo.name };
    }
    const fallbackWant: Want = { action: target.fallbackAction };
    if (target.fallbackPackageScoped) {
      fallbackWant.uri = 'package:' + context.applicationInfo.name;
    }
    try {
      try {
        await context.startAbility(primaryWant);
      } catch (_) {
        await context.startAbility(fallbackWant);
      }
      this.hide();
      return true;
    } catch (_) {
      return false;
    }
  }

  private showRequest(purpose: MizarPermissionPurpose): void {
    this.publish(purpose.title, purpose.message, '', purpose.setting, 'info');
  }

  private tryBeginSystemRequest(): boolean {
    if (this.systemRequestInFlight) {
      return false;
    }
    this.systemRequestInFlight = true;
    return true;
  }

  private clearGrantedPermissionStates(context: common.UIAbilityContext, permissions: Permissions[]): void {
    for (const permission of permissions) {
      const granted: boolean = abilityAccessCtrl.createAtManager().checkAccessTokenSync(
        context.applicationInfo.accessTokenId, permission) === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED;
      if (granted) {
        this.denialState.clearSettingsRequired(permission);
      }
    }
  }

  private updatePermissionDenialState(permissions: Permissions[], result: PermissionRequestResult): boolean {
    let settingsRequired: boolean = false;
    for (let index = 0; index < permissions.length; index += 1) {
      const granted: boolean = result.authResults[index] === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED;
      if (granted) {
        this.denialState.clearSettingsRequired(permissions[index]);
        continue;
      }
      const dialogShown: boolean | undefined = result.dialogShownResults === undefined ? undefined :
        result.dialogShownResults[index];
      if (dialogShown === false) {
        this.denialState.markSettingsRequired(permissions[index]);
        settingsRequired = true;
      }
    }
    return settingsRequired;
  }

  private showGranted(purpose: MizarPermissionPurpose): void {
    this.publish(purpose.title, '已授权，可继续使用该功能', '', purpose.setting, 'success');
    this.scheduleHide(SUCCESS_VISIBLE_MS);
  }

  private publish(title: string, message: string, action: string, setting: string, tone: string): void {
    this.generation += 1;
    AppStorage.setOrCreate(MIZAR_PERMISSION_BANNER_TITLE, title);
    AppStorage.setOrCreate(MIZAR_PERMISSION_BANNER_MESSAGE, message);
    AppStorage.setOrCreate(MIZAR_PERMISSION_BANNER_ACTION, action);
    AppStorage.setOrCreate(MIZAR_PERMISSION_BANNER_SETTING, setting);
    AppStorage.setOrCreate(MIZAR_PERMISSION_BANNER_TONE, tone);
    AppStorage.setOrCreate(MIZAR_PERMISSION_BANNER_VISIBLE, true);
  }

  private scheduleHide(delayMs: number): void {
    const expectedGeneration: number = this.generation;
    setTimeout((): void => {
      if (expectedGeneration === this.generation) {
        this.hide();
      }
    }, delayMs);
  }

  private assertOwnerLive(isOwnerLive?: () => boolean): void {
    if (isOwnerLive !== undefined && !isOwnerLive()) {
      throw new MizarPermissionRequestError('ownerDestroyed', 'permission owner is no longer active');
    }
  }

  private hideGeneration(expectedGeneration: number): void {
    if (this.generation === expectedGeneration) {
      this.hide();
    }
  }

  private delay(delayMs: number): Promise<void> {
    return new Promise<void>((resolve: () => void): void => {
      setTimeout(resolve, delayMs);
    });
  }
}

