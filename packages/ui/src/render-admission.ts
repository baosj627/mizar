import { inject, onUnmounted, provide, watch } from '@mizar/vue';
import { createRenderTaskQueue } from './render-task-queue.ts';

export interface RenderAdmission {
  busy(): boolean;
  enqueue(run: () => void): () => void;
}
const key = 'mizar.ui.private.render-admission';
// 独立弹层/组件预览也共用一条有限队列；没有任务时不保留定时器。
const fallbackQueue = createRenderTaskQueue({ busy: () => false, batchSize: 2 });
const fallback: RenderAdmission = { busy: () => false, enqueue: run => fallbackQueue.enqueue(run) };

/** 只分批创建视图/交付图片源，不拦截页面 setup、请求发送或响应模型赋值。 */
export function provideRenderAdmission(busy: () => boolean): RenderAdmission {
  const queue = createRenderTaskQueue({ busy, batchSize: 2 });
  const port = { busy, enqueue: (run: () => void) => queue.enqueue(run) };
  provide(key, port);
  const stop = watch(busy, () => queue.wake(), { flush: 'sync' });
  onUnmounted(() => { stop(); queue.dispose(); });
  return port;
}

export function useRenderAdmission(): RenderAdmission { return inject<RenderAdmission>(key, fallback); }
