import type { Configuration } from '@rspack/core';

// PrimJS cannot compile a yield inside the sequence expression of a for-of
// iterable. SWC can introduce that shape when combining an await and a loop.
// Keep minification, but leave those statements separate in native bundles.
export const nativeMinimizerOptions = { compress: { sequences: false } };

/** Native hosts distribute one Lynx template, with its main/background entries
 * embedded by Vue-Lynx. Keep import() asynchronous and evaluated on demand,
 * but include its modules in those existing entries instead of external JS
 * files that the native template transport does not distribute or fetch. */
export function applyLynxAppOutput(config: Configuration, target: 'lynx' | 'web'): void {
  if (target !== 'lynx') return;
  config.output ??= {};
  config.output.asyncChunks = false;
}
