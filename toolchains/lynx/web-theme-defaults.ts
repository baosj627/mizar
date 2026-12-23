import { uiThemeVariables, uiThemes } from '../../packages/ui/src/ui-theme.ts';

/** Only the H5 host copy step calls this helper. Web Core 0.20.2 emits
 * var(--mz-color-*) without the Sass var() fallback. Define the same semantic
 * defaults on the actual browser host so they inherit across its shadow root;
 * nested providers and caller CSS retain the normal custom-property cascade.
 * No component colors, SDK patches or separate palette are introduced. */
export const mizarWebThemeMarker = '/* MIZAR_WEB_DEFAULT_THEME */';

export function mizarWebThemeDefaults(): string {
  return Object.entries(uiThemeVariables(uiThemes.light)).map(([name, value]) => {
    if (!/^--mz-color-[a-z][a-z-]*$/.test(name) || !/^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(value)) throw new TypeError('H5 theme defaults must be bounded semantic color tokens');
    return `${name}: ${value};`;
  }).join(' ');
}

export function applyMizarWebThemeDefaults(input: Buffer | string): string {
  if (!Buffer.isBuffer(input) && typeof input !== 'string') throw new TypeError('H5 host copy requires UTF-8 HTML');
  const html = Buffer.isBuffer(input) ? input.toString('utf8') : input;
  if (html.split(mizarWebThemeMarker).length !== 2) throw new TypeError('H5 host must contain exactly one default-theme marker');
  return html.replace(mizarWebThemeMarker, mizarWebThemeDefaults());
}
