// Copyright 2026 Mizar. All rights reserved.

import { common } from '@kit.AbilityKit';
import { display, window } from '@kit.ArkUI';
import {
  MIZAR_PERMISSION_BANNER_ACTION,
  MIZAR_PERMISSION_BANNER_MESSAGE,
  MIZAR_PERMISSION_BANNER_TITLE,
  MIZAR_PERMISSION_BANNER_TONE,
  MIZAR_PERMISSION_BANNER_VISIBLE,
  MizarPermissionPurposeController
} from '../common/MizarPermissionPurpose';

@Component
export struct MizarPermissionPurposeBanner {
  @StorageProp(MIZAR_PERMISSION_BANNER_VISIBLE) visible: boolean = false;
  @StorageProp(MIZAR_PERMISSION_BANNER_TITLE) title: string = '';
  @StorageProp(MIZAR_PERMISSION_BANNER_MESSAGE) message: string = '';
  @StorageProp(MIZAR_PERMISSION_BANNER_ACTION) action: string = '';
  @StorageProp(MIZAR_PERMISSION_BANNER_TONE) tone: string = 'info';
  @State safeAreaTop: number = 0;
  private refreshSafeArea():void {
    try{const host=AppStorage.get<window.Window>('mizarMainWindow');if(!host)return;const density=display.getDefaultDisplaySync().densityPixels;const system=host.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM),cutout=host.getWindowAvoidArea(window.AvoidAreaType.TYPE_CUTOUT);this.safeAreaTop=Math.max(system.topRect.height,cutout.topRect.height)/density;}catch(_){}
  }

  private accentColor(): ResourceColor {
    if (this.tone === 'warning') {
      return '#E47816';
    }
    if (this.tone === 'success') {
      return '#16865C';
    }
    return '#2A68D5';
  }

  build() {
    if (this.visible) {
      Row({ space: 10 }) {
        Rect()
          .width(4)
          .height(42)
          .radius(2)
          .fill(this.accentColor())

        Column({ space: 3 }) {
          Text(this.title)
            .fontSize(14)
            .fontWeight(FontWeight.Medium)
            .fontColor('#1D2433')
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(this.message)
            .fontSize(12)
            .fontColor('#596273')
            .maxLines(2)
            .lineHeight(18)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .layoutWeight(1)
        .alignItems(HorizontalAlign.Start)

        if (this.action.length > 0) {
          Text(this.action)
            .fontSize(13)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.accentColor())
            .padding({ left: 8, right: 8, top: 8, bottom: 8 })
            .onClick((): void => {
              const context = getContext(this) as common.UIAbilityContext;
              void MizarPermissionPurposeController.getInstance().openCurrentSettings(context);
            })
        }

        Text('×')
          .fontSize(20)
          .fontColor('#7B8494')
          .width(28)
          .height(32)
          .textAlign(TextAlign.Center)
          .onClick((): void => {
            MizarPermissionPurposeController.getInstance().hide();
          })
      }
      .width('calc(100% - 24vp)')
      .constraintSize({ minHeight: 62 })
      .padding({ left: 12, right: 8, top: 10, bottom: 10 })
      .margin({ left: 12, right: 12, top: Math.max(8, this.safeAreaTop + 8) })
      .backgroundColor('#FAFCFF')
      .border({ width: 1, color: '#DCE5F3' })
      .borderRadius(14)
      .shadow({ radius: 16, color: '#26000000', offsetX: 0, offsetY: 4 })
      .zIndex(2000000000)
      .onAppear(():void=>this.refreshSafeArea())
      .onAreaChange(():void=>this.refreshSafeArea())
    }
  }
}

