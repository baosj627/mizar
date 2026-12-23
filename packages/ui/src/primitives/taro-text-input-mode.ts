import Taro from '@tarojs/taro';
import { createAlipayAndroidInputProbe, createAlipayTextInputMode } from '../alipay-text-input-mode.ts';

const android = createAlipayAndroidInputProbe(() => Taro.getEnv(), () => Taro.getSystemInfoSync());

/** MzInput 与兼容输入组件共用探测缓存；不改变数字、密码或多行框。 */
export function createTaroTextInputMode() {
  return createAlipayTextInputMode(android);
}
