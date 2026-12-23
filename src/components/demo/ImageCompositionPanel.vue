<script setup lang="ts">
import type { ImageSignatureStroke } from '@mizar/core';
import type { MzSignatureError } from '@mizar/ui';
import { createImageCompositionDemo } from './image-composition-demo.ts';
import type { ImageCompositionSnapshot } from './image-composition-demo.ts';
import { describeDetailError } from '../../detail-result.ts';
declare const __MIZAR_DEMO_API__: string;
const props = defineProps<{ disabled?: boolean }>(); const emit = defineEmits<{ result: [value: unknown] }>();
const strokes = ref<ImageSignatureStroke[]>([]), signatureDisabled = ref(false), translucent = ref(false), signatureError = ref<unknown>(null), state = ref<ImageCompositionSnapshot>();
const detailsOpen = ref(false);
let retired = false;
const controller = createImageCompositionDemo(mz, __MIZAR_DEMO_API__, { change: value => { if (!retired) state.value = value; }, result: value => { if (!retired) emit('result', value); } });
state.value = controller.snapshot();
const blocked = computed(() => props.disabled || state.value!.busy || state.value!.hidden || state.value!.retired);
const json = computed(() => JSON.stringify({ phase: state.value!.phase, source: state.value!.source, composed: state.value!.composed, signature: state.value!.signature, error: state.value!.error ? describeDetailError(state.value!.error) : null, signatureError: signatureError.value ? describeDetailError(signatureError.value) : null, ownedCount: state.value!.ownedCount }, null, 2));
const capabilityJson = computed(() => JSON.stringify(state.value!.capabilities, null, 2));
function signatureFailure(event: MzSignatureError) { signatureError.value = event.error; }
function hide() { strokes.value = []; signatureError.value = null; void controller.hide(); }
function dispose() { retired = true; strokes.value = []; void controller.dispose(); }
onHide(hide); onShow(() => { if (!retired) controller.show(); }); onUnload(dispose); onUnmounted(dispose);
</script>
<template>
  <MzView v-if="state" class="image-composition-panel" data-test="image-composition-panel">
    <MzText class="image-composition-panel__title">本地图片合成与手写签名</MzText>
    <MzText class="image-composition-panel__note">合成仅显式下载自有四色示例，不选私人图片。签名由下方实际触摸或鼠标笔迹生成；只是本地图片，不是身份认证、电子签约或法律效力证明。不上传、不写相册。</MzText>
    <MzView class="image-composition-panel__actions"><MzButton class="image-composition-panel__download" :disabled="blocked || !controller.fixture.enabled || !state.capabilities.operations.downloadFile || !state.capabilities.operations.getImageInfo" @tap="controller.downloadFixture">下载示例图</MzButton>
    <MzButton class="image-composition-panel__compose" variant="outline" :disabled="blocked || !state.source || !state.capabilities.operations.composeImage" @tap="controller.compose">合成图片</MzButton></MzView>
    <MzText class="image-composition-panel__note">仅 development 本机 fixture 可用；下载只建立本示例自有资源，不自动合成。</MzText>
    <MzImage v-if="state.source" class="image-composition-panel__source" :src="state.source.path" mode="aspectFit" alt="自有四色示例" />
    <MzText class="image-composition-panel__note">白底、珊瑚色顶条、居中 contain 四色图、半透明蓝矩形与折线。下方展示实际输出，而非 CSS 合成截图。</MzText>
    <MzImage v-if="state.composed" class="image-composition-panel__output" :src="state.composed.path" mode="aspectFit" alt="真实图片合成输出" />
    <MzText class="image-composition-panel__note">请在白色区域手写，灰边不接收落笔。区域内手势用于写字，页面滚动请从区域外开始；手指或鼠标离开、滚动、改尺寸会取消当前笔。撤销按整笔，限 64 笔、每笔 1024 点、合计 4096 点，不支持压感。</MzText>
    <MzView class="image-composition-panel__actions"><MzButton class="image-composition-panel__toggle" variant="text" :disabled="blocked" @tap="signatureDisabled = !signatureDisabled">{{ signatureDisabled ? '启用手写' : '暂停手写' }}</MzButton>
    <MzButton class="image-composition-panel__alpha" variant="text" :disabled="blocked" @tap="translucent = !translucent">{{ translucent ? '不透明笔' : '半透明笔' }}</MzButton></MzView>
    <MzSignature v-model="strokes" :width="640" :height="320" :surface-height="200" :color="translucent ? '#1E233080' : '#1E2330'" background="#FFFFFF" :disabled="blocked || signatureDisabled || !state.capabilities.operations.renderSignature || !state.capabilities.operations.releaseFiles" label="合成示例手写签名区域" @confirm="controller.receiveSignature" @error="signatureFailure" />
    <MzImage v-if="state.signature" class="image-composition-panel__signature" :src="state.signature.path" mode="aspectFit" alt="实际手写导出 PNG" />
    <MzView class="image-composition-panel__actions"><MzButton v-if="state.busy" class="image-composition-panel__cancel" variant="text" :disabled="!state.busy" @tap="controller.cancel">取消合成</MzButton>
    <MzButton v-if="state.ownedCount" class="image-composition-panel__release" variant="text" :disabled="blocked || !state.ownedCount" @tap="controller.release">清除示例图片</MzButton><MzButton variant="text" :aria-expanded="detailsOpen ? 'true' : 'false'" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起详情' : '支持与结果' }}</MzButton></MzView>
    <MzText class="image-composition-panel__note">离页清空本示例笔迹并取消、释放未领取及本示例领取的图片。导出不会自动保存，未保留到其它存储。</MzText>
    <MzView v-if="detailsOpen"><MzText class="image-composition-panel__capabilities" :selectable="true">{{ capabilityJson }}</MzText><MzText class="image-composition-panel__json" :selectable="true">{{ json }}</MzText></MzView>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.image-composition-panel { display: flex; flex-direction: column; min-width: 0; margin-top: 36rpx; }
.image-composition-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; margin-top: 28rpx; }
.image-composition-panel__actions > .mz-button { width: auto; min-width: 208rpx; max-width: 100%; min-height: 88rpx; padding: 20rpx 32rpx; }
.image-composition-panel__title { color: theme.$color-text; font-size: 32rpx; line-height: 50rpx; font-weight: 600; }
.image-composition-panel__note { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 44rpx; margin-top: 16rpx; }
.image-composition-panel__source { width: 512rpx; height: 320rpx; max-width: 100%; margin-top: 24rpx; }
.image-composition-panel__output { width: 480rpx; height: 360rpx; max-width: 100%; margin-top: 24rpx; }
.image-composition-panel__signature { width: 480rpx; height: 240rpx; max-width: 100%; margin-top: 24rpx; }
.image-composition-panel__capabilities, .image-composition-panel__json { color: theme.$color-text-secondary; font-family: monospace; font-size: 22rpx; line-height: 40rpx; margin-top: 20rpx; white-space: pre-wrap; word-break: break-all; }
</style>
