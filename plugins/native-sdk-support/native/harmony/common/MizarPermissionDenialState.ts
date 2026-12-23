// Copyright 2026 Mizar. All rights reserved.

/** Process-owned record preventing a known non-repeatable permission request. */
export class MizarPermissionDenialState {
  private static readonly INSTANCE: MizarPermissionDenialState = new MizarPermissionDenialState();
  private readonly settingsRequiredKeys: Set<string> = new Set<string>();

  static getInstance(): MizarPermissionDenialState {
    return MizarPermissionDenialState.INSTANCE;
  }

  isSettingsRequired(rawPermission: string): boolean {
    const key: string = this.permissionKey(rawPermission);
    return key.length > 0 && this.settingsRequiredKeys.has(key);
  }

  markSettingsRequired(rawPermission: string): void {
    const key: string = this.permissionKey(rawPermission);
    if (key.length > 0) {
      this.settingsRequiredKeys.add(key);
    }
  }

  clearSettingsRequired(rawPermission: string): void {
    const key: string = this.permissionKey(rawPermission);
    if (key.length > 0) {
      this.settingsRequiredKeys.delete(key);
    }
  }

  private permissionKey(rawPermission: string): string {
    const permission: string = typeof rawPermission === 'string' ? rawPermission.trim().toLowerCase() : '';
    if (permission === 'ohos.permission.camera' || permission === 'camera') {
      return 'camera';
    }
    if (permission === 'ohos.permission.microphone' || permission === 'microphone' || permission === 'speech') {
      return 'microphone';
    }
    if (permission === 'ohos.permission.location' || permission === 'ohos.permission.approximately_location' ||
      permission === 'location' || permission === 'locationwheninuse') {
      return 'location';
    }
    if (permission === 'notification') {
      return 'notification';
    }
    if (permission === 'ohos.permission.access_bluetooth' || permission === 'bluetooth' ||
      permission === 'bluetoothscan' || permission === 'bluetoothconnect' ||
      permission === 'bluetoothadvertise') {
      return 'bluetooth';
    }
    return '';
  }
}

