import { usesLynxCatch } from './lynx-event-binding.ts';

type TapListener = ((event: any) => unknown) | ((event: any) => unknown)[];
export interface ForwardedTapProps {
  onTap?: TapListener;
  onTapOnce?: TapListener;
  onClick?: TapListener;
  onClickOnce?: TapListener;
}

/** 自定义组件转发一次原生点击（含可选 click 别名）。由调用方派发事件、处理禁用及 once。 */
export function useForwardedTap(props: Readonly<ForwardedTapProps>, dispatch: (event: unknown) => void) {
  const bind = { onTap: dispatch }, caught = { catchtap: dispatch };
  if (typeof __MIZAR_TARGET__ === 'undefined' || (__MIZAR_TARGET__ !== 'lynx' && __MIZAR_TARGET__ !== 'web')) return () => bind;
  return () => usesLynxCatch(props.onTap) || usesLynxCatch(props.onTapOnce)
    || usesLynxCatch(props.onClick) || usesLynxCatch(props.onClickOnce) ? caught : bind;
}
