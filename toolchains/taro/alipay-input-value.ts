import { FormElement, getComponentsAlias } from '@tarojs/runtime';
import { hooks } from '@tarojs/shared';

let installed = false;
const patched = new WeakSet<FormElement>();

/** 支付宝非受控输入由键盘持有当前文字；同步影子值，不回放同一次键盘编辑。 */
export function installAlipayInputValueSync(platform: unknown): void {
  if (platform !== 'ALIPAY' || installed) return;
  hooks.on('patchElement', patchInput);
  installed = true;
}

function patchInput(node: unknown): void {
  // patchElement 在父构造函数中执行，nodeName 此时尚未赋值，须在调用时再限定标签。
  if (!(node instanceof FormElement) || patched.has(node)) return;
  patched.add(node);
  const dispatch = node.dispatchEvent, setAttribute = node.setAttribute, enqueue = node.enqueueUpdate;
  let observed = false;
  let valuePath: string | undefined;
  const nativeText = () => (node.nodeName === 'input' || node.nodeName === 'textarea')
    && node.props.controlled !== true && node.props.controlled !== 'true';

  node.dispatchEvent = function (event) {
    const value = event.mpEvent?.detail?.value;
    if (this === node && nativeText() && event.type === 'input' && typeof value === 'string') {
      observed = true;
      node.props.value = value;
    }
    // 保留原分发、冒泡、返回值和异常语义；FormElement 的同值 setter 由下面去重。
    return dispatch.call(this, event);
  };

  node.setAttribute = function (name, value) {
    if (this !== node) return setAttribute.call(this, name, value);
    const isValue = name === 'value' && nativeText();
    // Vue 3.5 在 patchDOMProp 后还会 patchAttr，二者都不能把键盘回执变成新命令。
    if (isValue && observed && node.props.value === value) return;
    const previous = valuePath;
    valuePath = isValue ? `${node._path}.${getComponentsAlias()[node.nodeName]?.value || 'value'}` : undefined;
    try { return setAttribute.call(this, name, value); }
    finally { valuePath = previous; }
  };

  node.enqueueUpdate = function (payload) {
    if (this !== node || valuePath === undefined || payload.path !== valuePath) return enqueue.call(this, payload);
    // 原 value 命令尚未发送时，更新的键盘事件可能已经到达。沿用原路径/调度，
    // 在 Taro 正常 flush 时读取最新值，避免旧命令把刚删除的文字重新填回来。
    // 不改队列、不增加 setData；其他属性、祖先序列化及回调完全走原实现。
    return enqueue.call(this, { ...payload, value: () => node.props.value });
  };
}
