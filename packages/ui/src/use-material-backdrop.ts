import { ref } from '@mizar/vue';
import type { MaterialSupport } from './material-capability.ts';
// #ifndef APP-ANDROID
import { onMounted } from '@mizar/vue';
import { mz } from '@mizar/core';
import { createMaterialCapability } from './material-capability.ts';
const discover = createMaterialCapability(() => mz.getSystemInfo());
// #endif

const nativeMaterial = ref<MaterialSupport>('none');
const nativeLiveMaterial = ref(false);
const material = { nativeMaterial, nativeLiveMaterial };
export function useNativeMaterialBackdrop() {
  // Android 的通用页面始终使用轻量底色，连能力查询和挂载回调也不创建。
  // #ifndef APP-ANDROID
  if (typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx') {
    onMounted(() => {
      if (nativeMaterial.value === 'none') void discover().then(({ tone, live }) => {
        nativeMaterial.value = tone;
        nativeLiveMaterial.value = live;
      });
    });
  }
  // #endif
  return material;
}
