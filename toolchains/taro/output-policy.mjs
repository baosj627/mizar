/** Keep a running Alipay IDE's last complete project while its compiler restarts.
 * Release builds retain Taro's clean-output default; old development routes and
 * artifacts must never survive into a distribution build.
 */
export function taroOutputOptions(target, mode) {
  return target === 'mp-alipay' && mode === 'development' ? { clean: false } : {};
}
