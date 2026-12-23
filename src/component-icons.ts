import type { DemoIconName } from './icon-assets.ts';

// Demo navigation metadata only. The SDK component catalog stays unchanged;
// each example has its own recognizable metaphor rather than a category cube.
export const componentIcons = {
  button: 'button', container: 'list', 'form-basic': 'input', 'form-controls': 'ui-form-controls',
  picker: 'picker', 'date-picker': 'ui-date-picker', cascader: 'layers', calendar: 'calendar', dropdown: 'ui-dropdown',
  toast: 'ui-toast', 'loading-overlay': 'ui-loading-toast', modal: 'ui-confirm-dialog', popup: 'sheet',
  'action-sheet': 'ui-action-menu', 'top-tips': 'ui-notice', fab: 'ui-fab', state: 'empty',
  choice: 'ui-multi-check', rate: 'star', tabs: 'tabs', slider: 'sliders', swiper: 'swiper',
  flow: 'ui-steps', collapse: 'ui-collapse', pagination: 'ui-pagination', loading: 'ui-linear-progress',
  'circle-progress': 'progress', skeleton: 'skeleton', 'no-network': 'ui-offline', transition: 'ui-transition',
  content: 'grid', layout: 'ui-layout', gesture: 'ui-swipe-actions', scroll: 'scroll', interaction: 'gesture',
  space: 'ui-space', 'style-utilities': 'ui-style', signature: 'drawing', uploader: 'transfer',
  field: 'ui-field', 'password-input': 'ui-password', 'picker-group': 'ui-picker-group', 'time-picker': 'ui-time',
  'action-bar': 'ui-action-bar', sidebar: 'ui-sidebar', 'tree-select': 'ui-tree-select',
  'toast-component': 'ui-status-toast', 'dialog-component': 'ui-controlled-dialog', 'loading-component': 'ui-spinner',
  barrage: 'ui-barrage', 'floating-panel': 'ui-floating-panel', 'floating-bubble': 'ui-floating-bubble',
  overlay: 'ui-overlay', 'pull-refresh': 'ui-pull-refresh', 'share-sheet': 'ui-share-sheet',
  highlight: 'ui-highlight', qrcode: 'scan', 'image-preview': 'media', video: 'demo-video', list: 'ui-load-list',
  popover: 'ui-popover', 'rolling-text': 'ui-rolling-text', 'text-ellipsis': 'ui-text-ellipsis', watermark: 'ui-watermark',
  'product-card': 'ui-product', 'address-list': 'ui-address-list', 'address-edit': 'ui-address-edit',
  'contact-card': 'ui-contact-card', 'contact-list': 'ui-contact-list', 'contact-edit': 'ui-contact-edit',
  coupon: 'ui-coupon', 'coupon-list': 'ui-coupon-list', 'submit-bar': 'ui-submit-bar', area: 'ui-area',
} as const satisfies Record<string, DemoIconName>;

export function componentIconName(id: string): DemoIconName {
  return Object.prototype.hasOwnProperty.call(componentIcons, id)
    ? componentIcons[id as keyof typeof componentIcons] : 'info';
}
