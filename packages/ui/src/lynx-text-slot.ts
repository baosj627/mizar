import { h, isVNode, renderSlot, Text } from '@mizar/vue';

/** vue-lynx 会把插槽里的 #text 再建成一个原生 text；纯文本应直接使用根节点的文字属性。 */
export function useTextSlotRenderer(slots: Parameters<typeof renderSlot>[0]) {
  let direct = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx';
  return (attrs: Record<string, unknown>) => {
    const slot = renderSlot(slots, 'default');
    if (direct) {
      const nodes = slot.children;
      const only = Array.isArray(nodes) && nodes.length === 1 ? nodes[0] : undefined;
      if (isVNode(only) && only.type === Text && !only.props && !only.dirs && !only.transition &&
          typeof only.children === 'string' && !('text' in attrs)) {
        return h('text', attrs, only.children);
      }
      // 一旦挂过行内节点就保留原插槽结构。批末才摘除的旧子节点会使根文字更新被忽略。
      direct = false;
    }
    return h('text', attrs, [slot]);
  };
}
