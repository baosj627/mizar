<script setup lang="ts">
import { nextTick, onMounted, onHide, onShow, onUnmounted, shallowRef, useAttrs, usePageContext, useSlots, watch } from '@mizar/vue';
import { MzView, queryUiRects } from '@mizar/ui-platform';
import { getNavigationSource, mz } from '@mizar/core';
import { MizarError } from '../../core/src/errors.ts';
import { bindTabHost, getTabHostDefaults, notifyTabHostShown } from '../../core/src/tab-host-binding.ts';
import { tabHostId, tabHostRoute, validateTabHostItems } from '../../core/src/tab-host.ts';
import type { TabBarState, TabHostItem, TabHostPort } from '../../core/src/tab-host.ts';
import { uiMeasureId, uiRect } from './use-ui-measurement.ts';
import MzTabBar from './MzTabBar.vue';
import MzTabPanel from './MzTabPanel.vue';
import { useDockTabs } from './trailing-dock-tabs.ts';
import { useConfiguredDockTabHost } from './configured-dock-tabs.ts';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ url?: string; items?: readonly TabHostItem[]; modelValue?: string; initialTab?: string; panelClass?: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: string]; change: [value: string]; unavailable: [error: MizarError] }>();
const attrs = useAttrs();
const page = usePageContext(), slots = useSlots(), rootId = typeof attrs.id === 'string' ? attrs.id : uiMeasureId('tab-host'), nativeIds = new Map<string, string>(), retires = new Set<() => void>();
const defaults = getTabHostDefaults(props.url);
const configuredItems = props.items === undefined;
if ((props.url ?? defaults?.url) === undefined || (props.items ?? defaults?.items) === undefined) throw new MizarError('UNSUPPORTED', 'MzTabHost needs mizar.config.ts tabBar defaults or explicit url and items');
const items = validateTabHostItems(props.items ?? defaults?.items), url = tabHostRoute(props.url ?? defaults?.url);
if (page.path !== url) throw new MizarError('INVALID_ARGUMENT', 'MzTabHost must be mounted in its configured page route');
for (const item of items) { if (!slots[item.value]) throw new MizarError('INVALID_ARGUMENT', 'Every custom tab requires its named business slot'); nativeIds.set(item.value, uiMeasureId('tab-panel')); }
const initial = props.modelValue ?? props.initialTab ?? (configuredItems ? defaults?.initialTab : undefined) ?? items.find(item => !item.disabled)!.value;
if (!items.some(item => item.value === initial && !item.disabled)) throw new MizarError('INVALID_ARGUMENT', 'Initial custom tab must be an enabled declared item');
const state = shallowRef<TabBarState>({ url, tabId: initial, visible: true, items, style: { ...defaults?.style } });
const inDock = useDockTabs({ get key() { return page.key; }, state: () => state.value, select: (value, returnToHost) => { void select(value, returnToHost); } });
let alive = true, mounted = false, revision = 0, busy = false, unbind: (() => void) | undefined;
const active = () => alive && mounted && page.visible && !page.unloaded;
const retire = () => { revision++; for (const listener of [...retires]) listener(); };
const unavailable = (error: unknown) => emit('unavailable', new MizarError(error instanceof MizarError ? error.code : 'NAVIGATION_ERROR', 'The rendered custom tab operation did not complete'));
useConfiguredDockTabHost({ get key() { return page.key; }, state: () => state.value, unavailable, commit(value) {
  // 路由壳已原子切换到目标分支。这里只同步真实面板，不再次调用会退回根页的 mz.switchTab。
  revision++;
  state.value = { ...state.value, tabId: value };
  emit('update:modelValue', value); emit('change', value);
} });
const port: TabHostPort = {
  key: page.key, url, active, snapshot: () => ({ ...state.value, items: state.value.items.map(item => ({ ...item })), style: { ...state.value.style } }),
  onRetire(listener) { retires.add(listener); return () => retires.delete(listener); },
  async apply(patch, signal) {
    if (!active() || signal.cancelled) throw new MizarError('CANCELLED', 'The custom tab page is hidden or disposed');
    const previous = state.value, version = ++revision;
    const next = { ...previous, items: previous.items.map(item => ({ ...item })), style: { ...previous.style, ...patch.style }, ...(patch.visible === undefined ? {} : { visible: patch.visible }), ...(patch.tabId === undefined ? {} : { tabId: patch.tabId }) };
    if (patch.item) { const item = next.items.find(item => item.value === patch.item!.tabId); if (!item) throw new MizarError('INVALID_ARGUMENT', 'Unknown custom tab'); Object.assign(item, patch.item.values); }
    validateTabHostItems(next.items); if (!next.items.some(item => item.value === next.tabId && !item.disabled)) throw new MizarError('INVALID_ARGUMENT', 'The displayed tab must remain enabled');
    state.value = next;
    try {
      await nextTick(); if (!active() || signal.cancelled || version !== revision) throw new MizarError('CANCELLED', 'The custom tab page is hidden or disposed');
      const boxes = await queryUiRects([rootId, nativeIds.get(next.tabId)!], signal, rootId);
      if (!active() || signal.cancelled || version !== revision) throw new MizarError('CANCELLED', 'The custom tab page is hidden or disposed');
      if (boxes.length !== 2 || boxes.map(uiRect).some(box => !(box.width > 0 && box.height > 0))) throw new MizarError('UNSUPPORTED', 'The selected custom tab panel is not actually rendered');
      if (next.tabId !== previous.tabId) { emit('update:modelValue', next.tabId); emit('change', next.tabId); }
    } catch (error) { if (alive && version === revision) state.value = previous; throw error; }
  },
};
async function select(value: string, returnToHost = false) { if (busy || !active() || (state.value.tabId === value && !returnToHost)) return; busy = true; try { await mz.switchTab({ url, tabId: tabHostId(value), sourceKey: getNavigationSource() ?? page.key }); } catch (error) { unavailable(error); } finally { busy = false; } }
watch(() => props.modelValue, value => { if (value !== undefined && value !== state.value.tabId) void select(value); });
watch(() => props.url, value => { if ((value ?? defaults?.url) !== url) { unbind?.(); unbind = undefined; unavailable(new MizarError('INVALID_ARGUMENT', 'Tab host route is immutable; remount with a new key')); } });
function bind() { if (!mounted || !alive) return; if (unbind && port.key === page.key) return; unbind?.(); unbind = undefined; port.key = page.key; try { unbind = bindTabHost(port); notifyTabHostShown(); } catch (error) { unavailable(error); } }
const stopLoad = page.on('load', bind);
onMounted(() => { mounted = true; bind(); if (unbind && props.modelValue === undefined) emit('update:modelValue', state.value.tabId); });
onHide(retire); onShow(() => { void nextTick(() => { if (active()) notifyTabHostShown(); }); });
onUnmounted(() => { alive = false; mounted = false; retire(); stopLoad(); unbind?.(); retires.clear(); });
</script>
<template><MzView v-bind="$attrs" :id="rootId" :flatten="false" class="mz-tab-host"><MzView class="mz-tab-host__body"><MzTabPanel v-for="item in state.items" :key="item.value" :rendered-id="nativeIds.get(item.value)!" :active="item.value === state.tabId" :class="[panelClass, { [(panelClass || 'mz-tab-host__panel') + '--active']: item.value === state.tabId }]" :data-panel="item.value"><slot :name="item.value" /></MzTabPanel></MzView><MzTabBar :dock="false" v-if="state.visible && !inDock" :model-value="state.tabId" :items="state.items" :background-color="state.style.backgroundColor" :color="state.style.color" :selected-color="state.style.selectedColor" @change="select" /></MzView></template>
<style lang="scss">.mz-tab-host { display: flex; flex-direction: column; flex: 1; min-height: 0; width: 100%; }.mz-tab-host__body,.mz-tab-host__panel { display: flex; flex-direction: column; flex: 1; min-height: 0; width: 100%; }</style>
