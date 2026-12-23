const installed = new WeakSet();
const openingTag = /<scroll-view\b(?:[^>"']|"[^"]*"|'[^']*')*>/g;
const closingTag = '</scroll-view>';

/**
 * 仅框架自有、生命周期内标记不变的滚动宿主使用原生位置。
 * 私有标记不加入组件属性表：Taro 按原名 mizarNativeScroll 序列化，现有 pN 别名完全不变。
 */
export function keepNativeScrollUncontrolled(template) {
  if (!template || typeof template.buildComponentTemplate !== 'function' || !template.Adapter?.if || !template.Adapter?.else) {
    throw new Error('Mizar 原生滚动需要受支持的 Taro 模板扩展。');
  }
  if (installed.has(template)) return;
  const previous = template.modifyTemplateResult;
  template.modifyTemplateResult = function (result, nodeName, level, children) {
    // 保留平台的键盘附件等扩展，以及接入方已经安装的模板处理。
    const output = typeof previous === 'function' ? previous.call(this, result, nodeName, level, children) : result;
    if (nodeName !== 'scroll-view') return output;
    if (typeof output !== 'string' || this.componentsAlias?.['scroll-view']?.mizarNativeScroll !== undefined) {
      throw new Error('Mizar 原生滚动的私有模板标记契约发生变化。');
    }
    const matches = [...output.matchAll(openingTag)];
    if (matches.length !== 1) throw new Error('Mizar 无法定位唯一的原生滚动模板。');
    const opening = matches[0], end = output.indexOf(closingTag, opening.index + opening[0].length);
    if (end < 0 || !/\sscroll-top="[^"]*"/.test(opening[0]) || !/\sscroll-left="[^"]*"/.test(opening[0])) {
      throw new Error('Mizar 原生滚动模板的位置绑定契约发生变化。');
    }
    const raw = output.slice(opening.index, end + closingTag.length);
    // 只改自有分支的起始标签；内容递归、事件和 raw/第三方分支均保持原生成结果。
    const nativeOpening = opening[0]
      .replace(/\s(?:scroll-top|scroll-left|enhanced)="[^"]*"/g, '')
      .replace('<scroll-view', '<scroll-view enhanced="{{true}}"');
    const native = nativeOpening + raw.slice(opening[0].length);
    return output.slice(0, opening.index)
      + `<block ${this.Adapter.if}="{{i.mizarNativeScroll === true}}">${native}</block>`
      + `<block ${this.Adapter.else}>${raw}</block>`
      + output.slice(end + closingTag.length);
  };
  installed.add(template);
}

export default function mizarWeappNativeScroll(ctx) {
  ctx.registerMethod({
    name: 'onSetupClose',
    fn(program) { if (program.platform === 'weapp') keepNativeScrollUncontrolled(program.template); },
  });
}
