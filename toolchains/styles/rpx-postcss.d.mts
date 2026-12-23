import type { Plugin } from 'postcss';
import type { RpxValueOptions } from '../../packages/ui/src/rpx-value.mjs';
export function mizarRpxPostcss(options?: RpxValueOptions & { nativeSpacing?: boolean }): Plugin;
export default mizarRpxPostcss;
