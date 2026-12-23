import { onUnmounted, ref, watch } from '@mizar/vue';
import type { MzImageProps } from '../image.ts';
import { createImageSourceController } from '../image-source-cache.ts';
import { lynxImageSourceCache } from './lynx-image-source-cache.ts';

export function useImageSource(props: Readonly<MzImageProps>, cacheError: (error: unknown) => void, imageError?: (event: unknown) => void) {
  const source = ref(props.src);
  const controller = createImageSourceController(lynxImageSourceCache, value => { source.value = value; }, cacheError, imageError);
  watch(() => [props.src, props.cache, props.cacheMaxCount, props.cacheMaxAge] as const,
    () => controller.set({ src: props.src, cache: props.cache, cacheMaxCount: props.cacheMaxCount, cacheMaxAge: props.cacheMaxAge }),
    { immediate: true, flush: 'sync' });
  onUnmounted(() => controller.dispose());
  return { source, sourceLoaded: () => controller.loaded(), cacheFailed: (event?: unknown) => controller.error(event) };
}
