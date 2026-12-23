/** Semantic runtime tokens. These do not imply CSS/native text inheritance. */
export type MzUiColorMode = 'light' | 'dark';
export interface MzUiTheme {
  primary: string; primarySoft: string; onPrimary: string; background: string;
  surface: string; surfaceMuted: string; text: string; textSecondary: string;
  textMuted: string; border: string; danger: string; overlay: string;
  brand?: string; primaryPressed?: string; surfaceBorderSoft?: string;
  accent?: string; accentSoft?: string; success?: string; successSoft?: string;
  warning?: string; warningSoft?: string; loadingOverlay?: string;
}
export const uiThemes: Readonly<Record<MzUiColorMode, Readonly<MzUiTheme>>> = Object.freeze({
  light: Object.freeze({ primary: '#d83a48', primarySoft: '#fff2f0', onPrimary: '#ffffff', background: '#fcfcfd', surface: '#ffffff', surfaceMuted: '#f3f4f6', text: '#242629', textSecondary: '#6f747d', textMuted: '#9499a1', border: '#e7e9ee', danger: '#bd3047', overlay: '#181c2252', brand: '#ff655c', primaryPressed: '#bf2e3a', surfaceBorderSoft: '#eff0f4', accent: '#8566b1', accentSoft: '#f3eff9', success: '#28785d', successSoft: '#edf7f0', warning: '#95620e', warningSoft: '#fff5df', loadingOverlay: '#000000c2' }),
  dark: Object.freeze({ primary: '#ff8078', primarySoft: '#42282c', onPrimary: '#261b1d', background: '#15161a', surface: '#212329', surfaceMuted: '#2c2f37', text: '#f2f3f6', textSecondary: '#b6bac5', textMuted: '#9499a8', border: '#3b3f49', danger: '#ff8f9e', overlay: '#00000080', brand: '#ff8078', primaryPressed: '#f26561', surfaceBorderSoft: '#30333c', accent: '#c3a5ec', accentSoft: '#352b45', success: '#8cd5ad', successSoft: '#20372d', warning: '#f0c271', warningSoft: '#3d3223', loadingOverlay: '#000000c2' }),
});
/** Values go on each provider and portal root, including nested/teleported slots. */
export function uiThemeVariables(theme: MzUiTheme): Record<string, string> {
  return Object.fromEntries(Object.keys(uiThemes.light).map(key => {
    const name = key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
    return ['--mz-color-' + name, theme[key as keyof MzUiTheme] ?? uiThemes.light[key as keyof MzUiTheme]!];
  }));
}
const color = /^#[\da-f]{6}(?:[\da-f]{2})?$/i;
/** Portable colors only; no arbitrary CSS, accessors, external URLs or global mutation. */
export function mergeUiTheme(parent: MzUiTheme, overrides?: Partial<MzUiTheme>): MzUiTheme {
  const next = { ...parent };
  if (overrides === undefined) return next;
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) throw new TypeError('theme must be a semantic color object');
  for (const key of Object.keys(overrides)) {
    const entry = Object.getOwnPropertyDescriptor(overrides, key);
    if (!Object.prototype.hasOwnProperty.call(parent, key) || !entry || !('value' in entry) || typeof entry.value !== 'string' || !color.test(entry.value)) throw new TypeError('Invalid semantic theme color: ' + key);
    next[key as keyof MzUiTheme] = entry.value;
  }
  return next;
}
export function uiButtonColors(theme: MzUiTheme, variant: 'primary' | 'outline' | 'text', disabled = false) {
  return { backgroundColor: variant === 'text' ? 'transparent' : variant === 'outline' ? (disabled ? theme.primarySoft : theme.surface) : theme.primary, borderColor: variant === 'text' ? 'transparent' : theme.primary, color: variant === 'primary' ? theme.onPrimary : theme.primary };
}
