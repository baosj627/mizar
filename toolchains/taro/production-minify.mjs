/** Mini-program-only production encoding/compression. No API/property rename,
 * unsafe optimizations, assumed pure getters, or feature subtraction. These
 * options are merged with the installed Taro runner's ES5 output defaults.
 */
export function taroProductionMinifyOptions() {
  return {
    compress: {
      ecma: 5,
      passes: 3,
      collapse_vars: true,
      reduce_vars: true,
      reduce_funcs: true,
      hoist_props: true,
      inline: 2,
      comparisons: true,
      computed_props: true,
      loops: true,
      negate_iife: true,
      properties: true,
      switches: true,
      typeofs: true,
      pure_getters: false,
      unsafe: false,
      arrows: false,
      toplevel: false,
    },
    mangle: { properties: false },
    output: { ecma: 5, ascii_only: false, comments: false },
  };
}
