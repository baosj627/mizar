export type ComponentCategory = 'foundation' | 'form' | 'selection' | 'feedback' | 'display' | 'navigation' | 'business' | 'extended';

export interface ComponentExample {
  id: string;
  category: ComponentCategory;
  title: string;
  components: readonly string[];
  panel?: 'vant-core' | 'vant-forms' | 'vant-feedback' | 'vant-business' | 'qrcode' | 'video';
  independentScroll?: boolean;
}

// Only entries backed by an existing, interactive Demo subtree belong here.
// This is application navigation data, not a framework component inventory.
export const componentExamples: readonly ComponentExample[] = [
  { id: 'button', category: 'foundation', title: '按钮', components: ['MzButton'] },
  { id: 'container', category: 'foundation', title: '列表与标签', components: ['MzCard', 'MzCell', 'MzBadge', 'MzTag'] },
  { id: 'form-basic', category: 'form', title: '输入与表单', components: ['MzForm', 'MzFormItem', 'MzInput', 'MzSwitch', 'MzCheckbox'] },
  { id: 'form-controls', category: 'form', title: '搜索与输入控件', components: ['MzSearch', 'MzRadioGroup', 'MzNumberBox', 'MzTextarea'] },
  { id: 'picker', category: 'selection', title: '单项选择', components: ['MzPicker'] },
  { id: 'date-picker', category: 'selection', title: '日期选择', components: ['MzDatePicker'] },
  { id: 'cascader', category: 'selection', title: '级联选择', components: ['MzCascader'] },
  { id: 'calendar', category: 'selection', title: '日历', components: ['MzCalendar'] },
  { id: 'dropdown', category: 'selection', title: '下拉筛选', components: ['MzDropdown'] },
  { id: 'toast', category: 'feedback', title: '轻提示', components: ['MzOverlayHost'] },
  { id: 'loading-overlay', category: 'feedback', title: '加载提示', components: ['MzOverlayHost'] },
  { id: 'modal', category: 'feedback', title: '确认弹窗', components: ['MzOverlayHost'] },
  { id: 'popup', category: 'feedback', title: '弹出层', components: ['MzPopup'] },
  { id: 'action-sheet', category: 'feedback', title: '操作菜单', components: ['MzActionSheet'] },
  { id: 'top-tips', category: 'feedback', title: '顶部提示', components: ['MzTopTips'] },
  { id: 'fab', category: 'feedback', title: '浮动按钮', components: ['MzFab'] },
  { id: 'state', category: 'feedback', title: '空状态与错误状态', components: ['MzEmpty', 'MzLoadingState'] },
  { id: 'choice', category: 'extended', title: '多选框', components: ['MzCheckboxGroup'] },
  { id: 'rate', category: 'extended', title: '评分', components: ['MzRate'] },
  { id: 'tabs', category: 'extended', title: '页签', components: ['MzTabs'] },
  { id: 'slider', category: 'extended', title: '滑块', components: ['MzSlider'] },
  { id: 'swiper', category: 'extended', title: '轮播', components: ['MzSwiper'] },
  { id: 'flow', category: 'extended', title: '步骤条', components: ['MzSteps'] },
  { id: 'collapse', category: 'extended', title: '折叠面板', components: ['MzCollapse'] },
  { id: 'pagination', category: 'extended', title: '分页', components: ['MzPagination'] },
  { id: 'loading', category: 'extended', title: '进度条', components: ['MzProgress'] },
  { id: 'circle-progress', category: 'extended', title: '圆环进度', components: ['MzCircleProgress'] },
  { id: 'skeleton', category: 'extended', title: '骨架屏', components: ['MzSkeleton'] },
  { id: 'no-network', category: 'extended', title: '离线提示', components: ['MzNoNetwork'] },
  { id: 'transition', category: 'extended', title: '进入与退出', components: ['MzTransition'] },
  { id: 'content', category: 'extended', title: '内容与数据', components: ['MzAvatar', 'MzGrid', 'MzNoticeBar', 'MzReadMore', 'MzTimeline', 'MzTable', 'MzLoadMore', 'MzCountdown', 'MzCountTo', 'MzCodeInput', 'MzVerificationCode', 'MzKeyboard'] },
  { id: 'layout', category: 'extended', title: '布局与导航', components: ['MzNavbar', 'MzSection', 'MzRow', 'MzCol', 'MzIcon', 'MzGap', 'MzAlert', 'MzCellGroup', 'MzLink', 'MzConfigProvider', 'MzWaterfall', 'MzIndexList', 'MzFullScreen'] },
  { id: 'gesture', category: 'extended', title: '侧滑与懒加载', components: ['MzSwipeAction', 'MzTabsSwiper', 'MzLazyLoad'] },
  { id: 'scroll', category: 'extended', title: '长列表与滚动', components: ['MzVirtualList', 'MzVirtualListItem'], independentScroll: true },
  { id: 'interaction', category: 'extended', title: '手势与动画', components: ['MzGesture', 'MzMotion', 'MzConfigProvider', 'MzInput', 'MzTextarea'] },
  { id: 'space', category: 'foundation', title: '间距组合', components: ['MzSpace'], panel: 'vant-forms' },
  { id: 'style-utilities', category: 'foundation', title: '公共样式', components: ['MzText'], panel: 'vant-core' },
  { id: 'signature', category: 'form', title: '手写签名', components: ['MzSignature'], panel: 'vant-core' },
  { id: 'uploader', category: 'form', title: '媒体上传', components: ['MzUpload'], panel: 'vant-core' },
  { id: 'field', category: 'form', title: '输入字段', components: ['MzField'], panel: 'vant-forms' },
  { id: 'password-input', category: 'form', title: '密码输入', components: ['MzPasswordInput'], panel: 'vant-forms' },
  { id: 'picker-group', category: 'selection', title: '选择器组', components: ['MzPickerGroup'], panel: 'vant-forms' },
  { id: 'time-picker', category: 'selection', title: '时间选择', components: ['MzTimePicker'], panel: 'vant-forms' },
  { id: 'action-bar', category: 'navigation', title: '动作栏', components: ['MzActionBar'], panel: 'vant-forms' },
  { id: 'sidebar', category: 'navigation', title: '侧边导航', components: ['MzSidebar'], panel: 'vant-forms' },
  { id: 'tree-select', category: 'selection', title: '跨分类多选', components: ['MzTreeSelect'], panel: 'vant-forms' },
  { id: 'toast-component', category: 'feedback', title: '状态轻提示', components: ['MzToast'], panel: 'vant-core' },
  { id: 'dialog-component', category: 'feedback', title: '受控对话框', components: ['MzDialog'], panel: 'vant-core' },
  { id: 'loading-component', category: 'feedback', title: '加载指示器', components: ['MzLoading'], panel: 'vant-core' },
  { id: 'barrage', category: 'feedback', title: '弹幕', components: ['MzBarrage'], panel: 'vant-feedback' },
  { id: 'floating-panel', category: 'feedback', title: '浮动面板', components: ['MzFloatingPanel'], panel: 'vant-feedback' },
  { id: 'floating-bubble', category: 'feedback', title: '浮动气泡', components: ['MzFloatingBubble'], panel: 'vant-feedback' },
  { id: 'overlay', category: 'feedback', title: '遮罩层', components: ['MzOverlay'], panel: 'vant-feedback' },
  { id: 'pull-refresh', category: 'feedback', title: '下拉刷新', components: ['MzPullRefresh'], panel: 'vant-feedback', independentScroll: true },
  { id: 'share-sheet', category: 'feedback', title: '分享面板', components: ['MzShareSheet'], panel: 'vant-feedback' },
  { id: 'highlight', category: 'display', title: '高亮文本', components: ['MzHighlight'], panel: 'vant-feedback' },
  { id: 'qrcode', category: 'display', title: '二维码', components: ['MzQRCode'], panel: 'qrcode' },
  { id: 'image-preview', category: 'display', title: '图片预览', components: ['MzImagePreview'], panel: 'vant-feedback' },
  { id: 'video', category: 'display', title: '视频播放', components: ['MzVideo'], panel: 'video' },
  { id: 'list', category: 'display', title: '滚动加载列表', components: ['MzList'], panel: 'vant-feedback', independentScroll: true },
  { id: 'popover', category: 'display', title: '气泡弹出框', components: ['MzPopover'], panel: 'vant-feedback' },
  { id: 'rolling-text', category: 'display', title: '翻滚文本', components: ['MzRollingText'], panel: 'vant-feedback' },
  { id: 'text-ellipsis', category: 'display', title: '文本省略', components: ['MzTextEllipsis'], panel: 'vant-feedback' },
  { id: 'watermark', category: 'display', title: '水印', components: ['MzWatermark'], panel: 'vant-feedback' },
  { id: 'product-card', category: 'business', title: '商品卡片', components: ['MzProductCard'], panel: 'vant-business' },
  { id: 'address-list', category: 'business', title: '地址列表', components: ['MzAddressList'], panel: 'vant-business' },
  { id: 'address-edit', category: 'business', title: '地址编辑', components: ['MzAddressEdit'], panel: 'vant-business' },
  { id: 'contact-card', category: 'business', title: '联系人卡片', components: ['MzContactCard'], panel: 'vant-business' },
  { id: 'contact-list', category: 'business', title: '联系人列表', components: ['MzContactList'], panel: 'vant-business' },
  { id: 'contact-edit', category: 'business', title: '联系人编辑', components: ['MzContactEdit'], panel: 'vant-business' },
  { id: 'coupon', category: 'business', title: '优惠券卡片', components: ['MzCoupon'], panel: 'vant-business' },
  { id: 'coupon-list', category: 'business', title: '优惠券列表', components: ['MzCouponList'], panel: 'vant-business' },
  { id: 'submit-bar', category: 'business', title: '提交订单栏', components: ['MzSubmitBar'], panel: 'vant-business' },
  { id: 'area', category: 'selection', title: '省市区选择器', components: ['MzArea'], panel: 'vant-business' },
];

export function getComponentExamples(category: ComponentCategory): readonly ComponentExample[] {
  return componentExamples.filter(example => example.category === category);
}

export function componentExampleCaption(example: ComponentExample): string {
  return ({ toast: 'mz.showToast', 'loading-overlay': 'mz.showLoading', modal: 'mz.showModal' } as Record<string, string>)[example.id] ?? example.components.join(' · ');
}

export function resolveComponentExample(category: unknown, example: unknown): ComponentExample {
  const inCategory = componentExamples.filter(item => item.category === category);
  const choices = inCategory.length ? inCategory : getComponentExamples('foundation');
  return choices.find(item => item.id === example) ?? choices[0]!;
}
