import { definePlugin } from '@mizar/plugin-sdk';
import { MizarError } from '@mizar/core';
// #ifdef H5
import { historyOnMainThread, bindBrowserNavigationEvents } from './bridge.ts';
// #endif
export const browserNavigationPlugin = definePlugin({
  name: 'browser-navigation', version: '0.1.0', targets: ['web', 'lynx', 'taro'],
  setup(context) {
    // #ifdef H5
    const stop = bindBrowserNavigationEvents(value => context.api.emit('browser-navigation:pop', value));
    context.onDispose(stop);
    // #endif
    return { methods: { command(args: unknown) {
      if (!Array.isArray(args) || typeof args[0] !== 'string' || !['attach', 'push', 'replace', 'go', 'title', 'exit'].includes(args[0])) {
        throw new MizarError('INVALID_ARGUMENT', 'Unknown browser navigation command');
      }
      // #ifdef H5
      return historyOnMainThread(...args);
      // #endif
      // #ifndef H5
      throw new MizarError('UNSUPPORTED', 'Browser history is only available in H5');
      // #endif
    } } };
  },
});
