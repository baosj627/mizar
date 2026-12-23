// #ifndef MP
import { runOnMainThread } from 'vue-lynx';
export function installCompatMessageViewport() {
	return runOnMainThread((..._args: unknown[]) => {
		'main thread';
		void _args;
		type Box = { top: number; bottom: number; height: number; width?: number };
		type Element = { tagName: string; style: { contentVisibility: string; containIntrinsicHeight: string }; getBoundingClientRect(): Box; setAttribute(name: string, value: string): void };
		type Container = { clientHeight: number; getBoundingClientRect(): Box; addEventListener(name: string, listener: () => void, options: { passive: boolean }): void; removeEventListener?(name: string, listener: () => void): void };
		type Cell = { itemKey: string; index: number; top: number; bottom: number };
		type Geometry = { width: number; height: number; cells: Cell[]; latest: boolean };
		type Observation = { active: boolean; geometry: Geometry; layoutOnly: boolean; layoutTop: number; refresh(): void; capture(): void; resume(): void; stop(): void; dispose(): void };
		type List = { isConnected: boolean; children: ArrayLike<Element>; shadowRoot?: { querySelector(selector: string): Container | null }; scrollTop: number; scrollHeight: number; __mzCompatKeys?: string[]; __mzCompatGesture?: number; __mzCompatViewport?: Observation };
		type Observer = { observe(target: Container): void; disconnect(): void };
		type Runtime = { parent?: Runtime; top?: Runtime; ResizeObserver?: new (callback: () => void) => Observer; customElements?: { get(name: string): { prototype?: Record<string, unknown> } | undefined } };
		const runtime = globalThis as unknown as Runtime;
		const candidates = [runtime, runtime.parent, runtime.top];
		let installed = false;
		for (const candidate of candidates) {
			let prototype: Record<string, unknown> | undefined;
			try { prototype = candidate?.customElements?.get('x-list')?.prototype; } catch { continue; }
			if (!prototype) continue;
			installed = true;
			if (prototype.mzCompatMessageViewport) continue;
			prototype.mzCompatMessageViewport = function (this: List, params: { keys?: string[]; position?: number; offset?: number; latest?: boolean; gesture?: number; active?: boolean; dispose?: boolean }) {
				if (params.dispose) { this.__mzCompatViewport?.dispose(); delete this.__mzCompatViewport; return {}; }
				if (params.active === false) { this.__mzCompatViewport?.stop(); return {}; }
				if (params.active === true) { this.__mzCompatViewport?.resume(); return {}; }
				if (!this.isConnected) throw new Error('Detached message list');
				const rows = Array.from(this.children).filter(row => row.tagName === 'LIST-ITEM');
				const container = this.shadowRoot?.querySelector('#content');
				if (!container) throw new Error('Message list viewport unavailable');
				if (container.clientHeight <= 0) throw new Error('Message list viewport has no height');
				const measureRows = () => {
					const visibility = rows.map(row => row.style.contentVisibility);
					rows.forEach(row => { row.style.contentVisibility = 'visible'; });
					try {
						const heights = rows.map(row => row.getBoundingClientRect().height);
						if (heights.some(height => !Number.isFinite(height) || height < 0)) throw new Error('Invalid message row geometry');
						rows.forEach((row, index) => { row.style.containIntrinsicHeight = `${heights[index]}px`; });
					} finally { rows.forEach((row, index) => { row.style.contentVisibility = visibility[index]!; }); }
				};
				// Rows are in vertical order. Read only the visible window after a
				// binary search, not every historical row on every scroll frame.
				const visible = (): Cell[] => {
					const bounds = container.getBoundingClientRect();
					let low = 0, high = rows.length;
					while (low < high) { const middle = (low + high) >>> 1; if (rows[middle]!.getBoundingClientRect().bottom <= bounds.top) low = middle + 1; else high = middle; }
					const cells: Cell[] = [];
					for (let index = low; index < rows.length; index += 1) {
						const box = rows[index]!.getBoundingClientRect();
						if (box.top >= bounds.bottom) break;
						if (box.bottom > bounds.top) cells.push({ itemKey: this.__mzCompatKeys![index]!, index, top: box.top - bounds.top, bottom: box.bottom - bounds.top });
					}
					return cells;
				};
				if (params.keys) {
					if (params.keys.length !== rows.length || new Set(params.keys).size !== rows.length || params.keys.some(key => typeof key !== 'string' || !key)) throw new Error('Message list key mismatch');
					this.__mzCompatKeys = [...params.keys];
					// Do not replace the Web list or disable its offscreen rendering.
					// Measure the just-created rows once, then give content-visibility
					// their real intrinsic sizes instead of a viewport-sized guess.
					rows.forEach((row, index) => row.setAttribute('item-key', params.keys![index]!));
					measureRows();
					this.__mzCompatViewport?.dispose();
					this.__mzCompatGesture ??= 0;
					let observer: Observer | undefined;
					const dimensions = () => ({ width: container.getBoundingClientRect().width ?? 0, height: container.clientHeight });
					const state: Observation = {
						active: true, layoutOnly: false, layoutTop: 0,
						geometry: { ...dimensions(), cells: [], latest: Boolean(params.latest) },
						capture: () => { state.geometry = { ...dimensions(), cells: visible(), latest: state.geometry.latest }; },
						refresh: () => {
							if (!state.active || !this.isConnected) return;
							const size = dimensions(), previous = state.geometry;
							if (size.width <= 0 || size.height <= 0 || Math.abs(size.width - previous.width) < 0.5 && Math.abs(size.height - previous.height) < 0.5) return;
							// Use the pre-layout keyed snapshot. A post-resize top index
							// is already wrong and must not become the new reading anchor.
							const anchor = previous.cells.find(cell => cell.index > 0 && cell.index < rows.length - 1) ?? previous.cells[0];
							if (Math.abs(size.width - previous.width) >= 0.5) measureRows();
							if (previous.latest) this.scrollTop = Math.max(0, this.scrollHeight - size.height);
							else if (anchor && this.__mzCompatKeys?.[anchor.index] === anchor.itemKey) this.scrollTop += rows[anchor.index]!.getBoundingClientRect().top - container.getBoundingClientRect().top - anchor.top;
							state.layoutOnly = true;
							state.layoutTop = this.scrollTop;
							state.capture();
						},
						resume: () => { state.active = true; observer?.observe(container); state.refresh(); },
						stop: () => { state.active = false; observer?.disconnect(); },
						dispose: () => { state.stop(); for (const event of ['wheel', 'touchstart', 'pointerdown']) container.removeEventListener?.(event, input); container.removeEventListener?.('scroll', scrolled); }
					};
					const input = () => { if (state.active) { this.__mzCompatGesture = (this.__mzCompatGesture ?? 0) + 1; state.layoutOnly = false; } };
					const scrolled = () => {
						if (!state.active) return;
						state.refresh();
						// Keyboard/assistive scrolling need not emit a pointer event.
						// Only our own restored position is a layout-only scroll frame.
						if (state.layoutOnly && Math.abs(this.scrollTop - state.layoutTop) > 0.5) state.layoutOnly = false;
						if (!state.layoutOnly) state.geometry.latest = this.scrollHeight - this.scrollTop - container.clientHeight <= 80;
						state.capture();
					};
					for (const event of ['wheel', 'touchstart', 'pointerdown']) container.addEventListener(event, input, { passive: true });
					container.addEventListener('scroll', scrolled, { passive: true });
					this.__mzCompatViewport = state;
					if (candidate?.ResizeObserver) { observer = new candidate.ResizeObserver(state.refresh); observer.observe(container); }
				}
				const keys = this.__mzCompatKeys;
				if (!keys || keys.length !== rows.length) throw new Error('Unprepared message list');
				this.__mzCompatViewport?.refresh();
				if (params.position !== undefined) {
					if (!Number.isInteger(params.position) || params.position < 0 || params.position >= rows.length || !Number.isFinite(params.offset)) throw new Error('Invalid message target');
					if (params.gesture !== undefined && params.gesture !== this.__mzCompatGesture) throw new Error('Message scroll interrupted');
					const bounds = container.getBoundingClientRect();
					const target = rows[params.position]!.getBoundingClientRect();
					this.scrollTop = params.latest ? Math.max(0, this.scrollHeight - container.clientHeight) : this.scrollTop + target.top - bounds.top - params.offset!;
					if (this.__mzCompatViewport) { this.__mzCompatViewport.geometry.latest = Boolean(params.latest); this.__mzCompatViewport.layoutOnly = false; }
				}
				this.__mzCompatViewport?.capture();
				return { listHeight: container.clientHeight, scrollTop: this.scrollTop, scrollHeight: this.scrollHeight, gesture: this.__mzCompatGesture,
					layoutOnly: this.__mzCompatViewport?.layoutOnly ?? false, attachedCells: visible() };
			};
		}
		return installed;
	})();
}
// #endif
// #ifdef MP
/** WeChat uses the native scroll-view query adapter, not the H5 x-list DOM
 * extension. False explicitly reports that this web-only addon is absent. */
export function installCompatMessageViewport(): Promise<boolean> { return Promise.resolve(false); }
// #endif
