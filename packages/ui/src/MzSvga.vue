<script setup lang="ts">
import { computed, onMounted, onHide, onUnload, onUnmounted, shallowRef, watch } from '@mizar/vue';
import { MzView, MzText, MzSvgaControl } from '@mizar/ui-platform';
import { bindSvgaView } from '../../core/src/svga-binding.ts';
import type { SvgaSnapshot, SvgaViewPort } from '../../core/src/svga.ts';
import { MizarError, mz } from '@mizar/core';
const props = withDefaults(defineProps<{ animationId: string; height?: number; label?: string; cache?: boolean }>(), { label: 'SVGA 动画', cache: true });
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
const height = computed(() => props.height === undefined ? designPx(220) : Number.isFinite(props.height) ? Math.max(80, Math.min(1024, props.height)) : 220);
const emit = defineEmits<{ change: [value: SvgaSnapshot]; error: [error: MizarError] }>();
const state = shallowRef<SvgaSnapshot>({ state: 'idle' });
const binding = mz.getCapabilities().modules?.svga === false ? undefined : bindSvgaView(props.animationId, value => { state.value = value; emit('change', value); if (value.error) emit('error', value.error); }, { cache: () => props.cache });
const attach = (port: SvgaViewPort) => { try { if (!binding) throw new MizarError('UNSUPPORTED', 'SVGA module is disabled'); binding.attach(port); } catch (error) { port.dispose(); emit('error', error as MizarError); } };
const stop = () => { void binding?.stop().catch(() => {}); };
const unbind = () => binding?.unbind();
watch(() => props.animationId, () => { if (!binding) return; binding.unbind(); emit('error', new MizarError('INVALID_ARGUMENT', 'animationId is immutable; remount MzSvga with a new key')); });
onMounted(() => { if (!binding) emit('error', new MizarError('UNSUPPORTED', 'Enable svga in mizar.modules.json and rebuild')); });
onHide(stop); onUnload(unbind); onUnmounted(unbind);
</script>
<template><MzView class="mz-svga" data-test="svga-animation"><MzSvgaControl v-if="binding" :view-id="binding.viewId" class="mz-svga__surface" :style="{ height: height + 'px' }" :aria-label="label" :accessibility-label="label" @ready="attach" @state="binding.observe" /><MzText v-else class="mz-svga__status" role="status">本构建未启用 SVGA 模块</MzText><MzText v-if="binding" class="mz-svga__status" role="status">{{ state.state }}</MzText></MzView></template>
<style lang="scss">@use './theme' as theme;
.mz-svga { display: flex; flex-direction: column; min-width: 0; width: 100%; }
.mz-svga__surface { display: flex; width: 100%; min-width: 0; background: theme.$color-background; border-radius: 32rpx; overflow: hidden; }
.mz-svga__status { font-size: 24rpx; color: theme.$color-text-secondary; line-height: 40rpx; margin-top: 16rpx; }
</style>
