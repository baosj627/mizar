import { sources } from '@rspack/core';
import { createConditionalContext, preprocessConditional } from './transform.mjs';
import { liveConditionalContext } from './live-context.mjs';

export default function mizarConditionalLoader(source, inputMap) {
  this.cacheable(true);
  const callback = this.async();
  void (async () => {
    try {
      const options = this.getOptions();
      let context = options.context ?? createConditionalContext(options);
      if (options.configurationFile) {
        this.addDependency(options.configurationFile);
        context = await liveConditionalContext(context, options.configurationFile);
      }
      const filename = this.resourcePath + (this.resourceQuery ?? '');
      const result = preprocessConditional(source, { filename, context });
      if (!result) { callback(null, source, inputMap); return; }
      const map = inputMap ? new sources.SourceMapSource(
        result.code, this.resourcePath, result.map, source, inputMap, true,
      ).map() : result.map;
      callback(null, result.code, map);
    } catch (error) { callback(error); }
  })();
}
