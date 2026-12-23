import { common } from '@kit.AbilityKit';
import accessibility from '@ohos.accessibility';
import settings from '@ohos.settings';
import { IContext, UIBase } from '@lynx/lynx';

/** 在返回前台或系统偏好改变时读取一次，不在滚动或单个按钮渲染时查询。 */
export function updateMaterialPreference(context: common.UIAbilityContext, reduced?: boolean): void {
  let solid = true;
  try {
    if (reduced !== undefined) solid = reduced;
    else if (typeof accessibility.isAnimationReduceEnabledSync === 'function') {
      solid = accessibility.isAnimationReduceEnabledSync();
    } else {
      const scale = settings.getValueSync(context, settings.display.ANIMATOR_DURATION_SCALE, '');
      solid = scale.trim() === '' || !Number.isFinite(Number(scale)) || Number(scale) <= 0;
    }
    if (!solid && typeof accessibility.isScreenReaderOpenSync === 'function') solid = accessibility.isScreenReaderOpenSync();
  } catch (_) { solid = true; }
  AppStorage.setOrCreate<boolean>('mizarMaterialSolid', solid);
}

/** 仅绘制按钮底面；图标、朗读、触摸区域均归上层控件所有。 */
@Component
export struct MizarMaterialBackdrop {
  @Prop light: boolean = false;
  @StorageProp('mizarMaterialSolid') private solid: boolean = true;
  build() {
    Stack() {
      if (!this.solid) {
        Row().width('100%').height('100%')
          .backgroundBlurStyle(BlurStyle.COMPONENT_THIN, { colorMode: this.light ? ThemeColorMode.LIGHT : ThemeColorMode.DARK });
      }
      Row().width('100%').height('100%').backgroundColor(this.light
        ? (this.solid ? '#FFFAFAFC' : '#80FAFAFC') : (this.solid ? '#FF292C32' : '#BF3A404A'));
    }.width('100%').height('100%').borderRadius(999).clip(true)
      .hitTestBehavior(HitTestMode.None).accessibilityLevel('no-hide-descendants')
  }
}

@Builder
function buildMaterial(ui: UIBase): void { MizarMaterialBackdrop({ light: (ui as MizarMaterial).light }); }

export class MizarMaterial extends UIBase {
  readonly light: boolean = false;
  readonly builder: WrappedBuilder<[UIBase]> = wrapBuilder<[UIBase]>(buildMaterial);
  constructor(context: IContext, param?: Object) { super(context, param); }
  override layout(x: number, y: number, width: number, height: number): void {
    this.x = x; this.y = y; this.width = width; this.height = height;
  }
}
export class MizarLightMaterial extends MizarMaterial {
  override readonly light: boolean = true;
}
