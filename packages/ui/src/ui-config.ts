import { computed, inject, provide } from '@mizar/vue';
import type { ComputedRef } from '@mizar/vue';
import { mergeUiTheme, uiThemes } from './ui-theme.ts';
import type { MzUiColorMode, MzUiTheme } from './ui-theme.ts';
import { validateFontScale } from './font-scale.ts';
export interface MzUiMessages { confirm: string; cancel: string; choose: string; empty: string }
export interface MzUiConfig { locale: 'zh-CN' | 'en-US'; disabled: boolean; buttonSize: 'small' | 'medium' | 'large'; messages: MzUiMessages; colorMode: MzUiColorMode; theme: MzUiTheme; fontScale?: number }
export interface MzUiConfigOptions { locale?: MzUiConfig['locale']; disabled?: boolean; buttonSize?: MzUiConfig['buttonSize']; messages?: Partial<MzUiMessages>; colorMode?: MzUiColorMode; theme?: Partial<MzUiTheme>; fontScale?: number }
export const uiConfigKey = 'mizar.ui.config';
const messages: Record<MzUiConfig['locale'], MzUiMessages> = { 'zh-CN': { confirm: '确认', cancel: '取消', choose: '请选择', empty: '暂无可选项' }, 'en-US': { confirm: 'Confirm', cancel: 'Cancel', choose: 'Please select', empty: 'No options' } };
export function useUiConfig(): ComputedRef<MzUiConfig> { return inject<ComputedRef<MzUiConfig>>(uiConfigKey, computed(() => ({ locale: 'zh-CN', disabled: false, buttonSize: 'medium', messages: { ...messages['zh-CN'] }, colorMode: 'light', theme: { ...uiThemes.light } }))); }
export function provideUiConfig(getter: () => MzUiConfigOptions) {
  const parent = useUiConfig();
  const config = computed<MzUiConfig>(() => { const next = getter(); const locale = next.locale ?? parent.value.locale; const colorMode = next.colorMode ?? parent.value.colorMode; if (colorMode !== 'light' && colorMode !== 'dark') throw new TypeError('Unknown UI colorMode'); return { locale, disabled: next.disabled ?? parent.value.disabled, buttonSize: next.buttonSize ?? parent.value.buttonSize, messages: { ...(next.locale ? messages[locale] : parent.value.messages), ...next.messages }, colorMode, theme: mergeUiTheme(next.colorMode ? uiThemes[colorMode] : parent.value.theme, next.theme), fontScale: validateFontScale(next.fontScale ?? parent.value.fontScale) }; });
  provide(uiConfigKey, config); return config;
}
