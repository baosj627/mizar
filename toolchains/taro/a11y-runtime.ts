import { mergeInternalComponents } from '@tarojs/shared';
import { WEAPP_A11Y_COMPONENTS } from './a11y-components.mjs';

// Public Taro reconciler metadata extension, synchronized with the compiler-side template patch.
mergeInternalComponents(WEAPP_A11Y_COMPONENTS);
