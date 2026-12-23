/**
 * Keep the native swiper / swiper-item relationship across Taro's recursive
 * template boundary. A virtualHost comp is visually transparent, but WeChat
 * still cannot register its swiper-item as a direct native swiper child.
 * Only this required parent/child relationship bypasses the comp boundary;
 * slide contents and all other components keep Taro's normal recursion.
 */
export function keepNativeSwiperChildren(template) {
  if (!template || typeof template.getChildren !== 'function' || typeof template.dataKeymap !== 'function') {
    throw new Error('Mizar swiper requires the supported Taro template extension.');
  }
  const previous = template.modifyLoopBody;
  template.modifyLoopBody = function (body, nodeName) {
    if (nodeName !== 'swiper') return typeof previous === 'function' ? previous.call(this, body, nodeName) : body;
    const alias = template.componentsAlias?.['swiper-item']?._num;
    if (alias === undefined) throw new Error('Mizar swiper-item template alias is unavailable.');
    const adapter = template.Adapter;
    const data = template.dataKeymap(template.isUseXS ? "i:item,c:1,l:xs.f('',item.nn)" : 'i:item,c:1');
    // Vue's v-for fragment anchors are comment nodes in i.cn. Skip those rather
    // than rendering an extra comp alongside the actual swiper-item nodes.
    return `<block ${adapter.for}="{{i.cn}}" ${adapter.key}="sid"><template ${adapter.if}="{{item.nn === '${alias}'}}" is="tmpl_0_${alias}" data="{{${data}}}" /></block>`;
  };
}

export default function mizarWeappSwiperChildren(ctx) {
  ctx.registerMethod({
    name: 'onSetupClose',
    fn(program) {
      if (program.platform === 'weapp') keepNativeSwiperChildren(program.template);
    },
  });
}
