import { computed, inject, onScopeDispose, provide, ref } from '@mizar/vue';
import type { Ref } from '@mizar/vue';
import { readRouteReducedMotion } from './route-motion.ts';
import { readLightMotion } from './motion-profile.ts';
import { useWindowContext, type WindowController } from './window-context.ts';

const key = 'mizar.ui.private.reduced-motion';
const lightKey = 'mizar.ui.private.light-motion';
const ordinary: Readonly<Ref<boolean>> = ref(false);
/** 一份真实窗口快照供整棵组件树使用；卡片/按钮本身不查询系统、不注册原生监听。 */
export function provideMotionPreference(explicit?: () => boolean, windows?: WindowController) {
  const source = windows ?? useWindowContext();
  const snapshot = source?.getSnapshot();
  const system = ref(readRouteReducedMotion(snapshot));
  const light = ref(readLightMotion(snapshot));
  const stop = source?.subscribe(info => {
    system.value = readRouteReducedMotion(info);
    light.value = readLightMotion(info);
  });
  if (stop) onScopeDispose(stop);
  const reduced = computed(() => system.value || explicit?.() === true);
  provide(key, reduced);
  provide(lightKey, light);
  return reduced;
}
export function useReducedMotion(): Readonly<Ref<boolean>> { return inject(key, ordinary); }
export function useLightMotion(): Readonly<Ref<boolean>> { return inject(lightKey, ordinary); }
