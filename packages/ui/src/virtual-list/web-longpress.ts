import { uiTouches, type UiTouch } from '../../../ui/src/interactive-geometry.ts';

/** Lynx Web 不派发 longpress；仅为实际绑定该事件的兼容节点补齐按住识别。 */
export function createCompatWebLongPress(listener: () => unknown, alive: () => boolean) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let origin: UiTouch | undefined;
  let fired = false, lastTouch = 0;
  const clear = () => { clearTimeout(timer); timer = undefined; origin = undefined; };
  const call = (value: any, receiver: unknown, args: any[]) => {
    for (const handler of Array.isArray(value) ? value.slice() : [value]) if (typeof handler === 'function') handler.apply(receiver, args);
  };
  const publish = (event: unknown) => {
    if (fired || !alive()) return;
    fired = true; clear();
    const payload = event && typeof event === 'object' ? { ...event, type: 'longpress' } : event;
    call(listener(), undefined, [payload]);
  };
  function start(event: unknown, touch: boolean) {
    if (touch) lastTouch = Date.now();
    else if (Date.now() - lastTouch < 1000) return; // 触摸后浏览器补发的鼠标事件不是第二次长按。
    clear(); fired = false;
    const points = uiTouches(event, 'viewport');
    if (!alive() || points?.length !== 1) return;
    origin = points[0];
    const began = Date.now();
    timer = setTimeout(() => {
      timer = undefined;
      // 后台节流后的迟到计时器不再触发保存等用户操作。
      if (origin && Date.now() - began < 1500) publish(event);
      else clear();
    }, 550);
  }
  function move(event: unknown) {
    if (!origin) return;
    const points = uiTouches(event, 'viewport');
    if (points?.length !== 1 || points[0]!.id !== origin.id || points[0]!.kind !== origin.kind || Math.hypot(points[0]!.x - origin.x, points[0]!.y - origin.y) > 8) clear();
  }
  function attrs(input: Record<string, any>) {
    const result = { ...input };
    const chain = (name: string, action: (event: unknown) => void) => {
      const previous = result[name];
      result[name] = function(this: unknown, ...args: any[]) { call(previous, this, args); if (alive()) action(args[0]); };
    };
    chain('onTouchstart', event => start(event, true));
    chain('onTouchmove', move);
    chain('onTouchend', clear);
    chain('onTouchcancel', clear);
    chain('onMousedown', event => start(event, false));
    chain('onMousemove', move);
    chain('onMouseup', clear);
    chain('onMouseleave', clear);
    chain('onMouseout', clear);
    // 若后续 Web 渲染器补上真实事件，同一次按住也只分发一次。
    result.onLongpress = publish;
    return result;
  }
  return { attrs, dispose: clear };
}
