// Copyright 2026 Mizar. All rights reserved.

export const MIZAR_APP_DETAILS_SETTINGS_ACTION: string = 'ohos.settings.application.details';
export const MIZAR_WIRELESS_SETTINGS_ACTION: string = 'ohos.settings.wireless';
export const MIZAR_HARMONY_SETTINGS_BUNDLE: string = 'com.huawei.hmos.settings';
export const MIZAR_HARMONY_SETTINGS_ABILITY: string = 'com.huawei.hmos.settings.MainAbility';
export const MIZAR_VIEW_DATA_ACTION: string = 'ohos.want.action.viewData';

export class MizarSystemSettingTarget {
  readonly uri: string;
  readonly packageScoped: boolean;
  readonly fallbackAction: string;
  readonly fallbackPackageScoped: boolean;
  readonly failureMessage: string;

  constructor(uri: string, packageScoped: boolean, fallbackAction: string,
    fallbackPackageScoped: boolean, failureMessage: string) {
    this.uri = uri;
    this.packageScoped = packageScoped;
    this.fallbackAction = fallbackAction;
    this.fallbackPackageScoped = fallbackPackageScoped;
    this.failureMessage = failureMessage;
  }
}

/** Keep the classic Vue permission names stable while normalizing host checks. */
export function canonicalMizarPermission(rawName: string): string {
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  switch (name) {
    case 'Camera':
      return 'camera';
    case 'Photos':
      return 'photos';
    case 'Videos':
      return 'videos';
    case 'Location':
    case 'LocationWhenInUse':
      return 'location';
    case 'Microphone':
      return 'microphone';
    case 'Speech':
      return 'speech';
    case 'Notification':
      return 'notification';
    default:
      return name.toLowerCase();
  }
}

/** Permissions that the branded Harmony host can explicitly request. */
export function isMizarHarmonyRequestablePermission(rawName: string): boolean {
  const key = canonicalMizarPermission(rawName);
  return key === 'camera' || key === 'location' || key === 'microphone' ||
    key === 'speech' || key === 'notification' || isMizarBluetoothPermission(key);
}

export function isMizarBluetoothPermission(rawName: string): boolean {
  const key = canonicalMizarPermission(rawName);
  return key === 'bluetooth' || key === 'bluetoothscan' || key === 'bluetoothconnect' ||
    key === 'bluetoothadvertise';
}

/**
 * PhotoViewPicker grants access only to the media selected by the user. Photos
 * and Videos therefore have a scoped picker capability, not a requestable
 * READ_IMAGEVIDEO permission in this host.
 */
export function isMizarHarmonyPickerPermission(rawName: string): boolean {
  const key = canonicalMizarPermission(rawName);
  return key === 'photos' || key === 'videos';
}

/**
 * The Huawei Harmony settings app exposes these URI skills in its installed
 * MainAbility manifest. Use them first so current HarmonyOS devices do not show
 * an empty implicit-action picker, then retain the portable OpenHarmony action
 * as a fallback for non-Huawei distributions.
 */
export function resolveMizarSystemSetting(setting: string): MizarSystemSettingTarget | undefined {
  // Restore the URI destinations used by the original cz-appsetting Harmony plugin.
  let restoredUri = '';
  switch (setting) {
    case 'openSecuritySettings': restoredUri = 'privacy_settings'; break;
    case 'openLockAndPasswordSettings': restoredUri = 'biometrics_and_password_settings'; break;
    case 'openDataRoamingSettings': restoredUri = 'mobile_network_entry'; break;
    case 'openDateSettings': restoredUri = 'date_and_time'; break;
    case 'openDisplaySettings': restoredUri = 'display_settings'; break;
    case 'openSoundSettings': restoredUri = 'volume_settings'; break;
    case 'openInternalStorageSettings': restoredUri = 'storage_settings'; break;
    case 'openBatteryOptimizationSettings': restoredUri = 'battery'; break;
    case 'openNFCSettings': restoredUri = 'nfc_settings'; break;
    case 'openDeviceSettings': restoredUri = 'about_device'; break;
    case 'openAccessibilitySettings': restoredUri = 'accessibility_feature'; break;
    case 'openDevelopmentSettings': restoredUri = 'developer_options_settings'; break;
    case 'openHotspotSettings': restoredUri = 'hotspot_data_settings'; break;
  }
  if (restoredUri.length > 0) {
    return new MizarSystemSettingTarget(restoredUri, false, MIZAR_APP_DETAILS_SETTINGS_ACTION,
      true, 'cannot open system settings');
  }
  if (setting === 'openVPNSettings') {
    // The original plugin opens the Settings root for this entry.
    return new MizarSystemSettingTarget('', false, MIZAR_WIRELESS_SETTINGS_ACTION,
      false, 'cannot open wireless settings');
  }
  if (setting === 'openAppSettings') {
    return new MizarSystemSettingTarget(
      'application_info_entry',
      true,
      MIZAR_APP_DETAILS_SETTINGS_ACTION,
      true,
      'cannot open app details'
    );
  }
  if (setting === 'openLocationSettings') {
    return new MizarSystemSettingTarget(
      'location_manager_settings',
      false,
      MIZAR_APP_DETAILS_SETTINGS_ACTION,
      true,
      'cannot open location settings'
    );
  }
  if (setting === 'openWIFISettings') {
    return new MizarSystemSettingTarget(
      'wifi_entry',
      false,
      MIZAR_WIRELESS_SETTINGS_ACTION,
      false,
      'cannot open Wi-Fi settings'
    );
  }
  if (setting === 'openBluetoothSettings') {
    return new MizarSystemSettingTarget(
      'bluetooth_entry',
      false,
      MIZAR_WIRELESS_SETTINGS_ACTION,
      false,
      'cannot open Bluetooth settings'
    );
  }
  if (setting === 'openWirelessSettings') {
    return new MizarSystemSettingTarget(
      'network_settings',
      false,
      MIZAR_WIRELESS_SETTINGS_ACTION,
      false,
      'cannot open wireless settings'
    );
  }
  return undefined;
}

