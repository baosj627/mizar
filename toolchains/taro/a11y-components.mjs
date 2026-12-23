/** Supported transport metadata only, not a claim about a client's screen-reader behavior. */
export const WEAPP_A11Y_ATTRIBUTES = Object.freeze({
  'aria-role': '', 'aria-label': '', 'aria-hidden': '!1',
  'aria-checked': '!1', 'aria-selected': '!1', 'aria-disabled': '!1',
  'aria-roledescription': '', 'aria-valuemin': '', 'aria-valuemax': '',
  'aria-valuenow': '', 'aria-valuetext': '',
});
export const WEAPP_A11Y_COMPONENTS = Object.freeze(Object.fromEntries([
  'View', 'Text', 'Button', 'Input', 'Textarea', 'Image', 'ScrollView',
  'Slider', 'Switch', 'Checkbox', 'Radio', 'Swiper', 'SwiperItem', 'Label',
].map(name => [name, { ...WEAPP_A11Y_ATTRIBUTES }])));
