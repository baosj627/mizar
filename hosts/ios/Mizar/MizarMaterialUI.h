#import <Lynx/LynxUI.h>

// 纯装饰层：按钮、无障碍标签和所有手势均由现有父控件拥有。
@interface MizarMaterialUI : LynxUI<UIView *> @end
@interface MizarLightMaterialUI : MizarMaterialUI @end
