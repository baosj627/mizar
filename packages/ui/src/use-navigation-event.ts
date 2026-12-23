import { useOptionalPageContext } from '@mizar/vue';
import { withNavigationSource } from '@mizar/core';

/** 原生 tap 发生时保留真正触发事件的页面，而不是已经切换的逻辑栈顶。 */
export function useNavigationEvent() {
  const page = useOptionalPageContext();
  return <T>(action: () => T): T => page ? withNavigationSource(page.key, action) : action();
}
