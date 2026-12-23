export interface RenderTaskQueueOptions {
	/** 读取真实页面转场/交互返回状态，不猜动画时长。 */
	busy(): boolean;
	/** 每轮异步让路，默认 16ms；返回取消函数。 */
	schedule?(run: () => void): () => void;
	batchSize?: number;
	/** 单轮同步执行预算，不代表垂直同步，也不能抢占一个已开始的回调。 */
	budgetMs?: number;
	now?(): number;
}

export interface RenderTaskQueue {
	/** 仅取消尚未执行的小任务，不抢占已开始的同步计算。 */
	enqueue(run: () => void): () => void;
	/** busy 状态变化时调用；暂停保留任务，空闲后分批恢复。 */
	wake(): void;
	dispose(): void;
	readonly size: number;
}

const nextTurn = (run: () => void) => {
	const timer = setTimeout(run, 16);
	return () => clearTimeout(timer);
};

/** 同一呈现场景共用有预算的后台 JS 队列；先拆成小任务，不把一次布局当成可抢占工作。 */
export function createRenderTaskQueue(options: RenderTaskQueueOptions): RenderTaskQueue {
	const batchSize = options.batchSize ?? 4;
	if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 16) {
		throw new RangeError('每轮任务数量必须是 1–16 的整数');
	}
	const schedule = options.schedule ?? nextTurn;
	const budgetMs = options.budgetMs ?? 3;
	if (!Number.isFinite(budgetMs) || budgetMs <= 0 || budgetMs > 16) throw new RangeError('单轮执行预算必须大于 0 且不超过 16ms');
	const now = options.now ?? (() => globalThis.performance?.now?.() ?? Date.now());
	const entries = new Set<{ run(): void }>();
	let disposed = false, flushing = false, sequence = 0;
	let pendingMicrotask = 0, pendingFrame = 0;
	let cancelFrame: (() => void) | undefined;

	function stopScheduled() {
		pendingMicrotask = 0;
		pendingFrame = 0;
		const cancel = cancelFrame;
		cancelFrame = undefined;
		cancel?.();
	}

	function requestFrame() {
		if (disposed || flushing || !entries.size || pendingMicrotask || pendingFrame || options.busy()) return;
		const turn = ++sequence;
		pendingMicrotask = turn;
		// 转场清旧/设新的同轮空闲缝不能提前执行呈现任务。
		void Promise.resolve().then(() => {
			if (disposed || pendingMicrotask !== turn) return;
			pendingMicrotask = 0;
			if (!entries.size || options.busy()) return;
			const frame = ++sequence;
			pendingFrame = frame;
			const cancel = schedule(() => {
				if (disposed || pendingFrame !== frame) return;
				pendingFrame = 0;
				cancelFrame = undefined;
				if (options.busy()) return;
				flushing = true;
				const started = now();
				try {
					for (let index = 0; index < batchSize && entries.size && !disposed && !options.busy(); index++) {
						if (index > 0 && now() - started >= budgetMs) break;
						const entry = entries.values().next().value!;
						entries.delete(entry);
						entry.run();
					}
				} finally {
					flushing = false;
					requestFrame();
				}
			});
			if (pendingFrame === frame) cancelFrame = cancel;
		});
	}

	return {
		enqueue(run) {
			if (disposed) return () => {};
			const entry = { run };
			entries.add(entry);
			requestFrame();
			return () => {
				entries.delete(entry);
				if (!entries.size) stopScheduled();
			};
		},
		wake() {
			if (disposed) return;
			if (options.busy() || !entries.size) stopScheduled();
			else requestFrame();
		},
		dispose() {
			if (disposed) return;
			disposed = true;
			entries.clear();
			stopScheduled();
		},
		get size() { return entries.size; }
	};
}
