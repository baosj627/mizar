# 页面资源跟着谁走

生命周期以页面实例和创建资源的组件为界，不以 URL 为界。同一商品页开两次、折叠屏左右分栏或多个 Tab 保留时，各自持有自己的资源。

- 暂时隐藏：暂停可见期计时器，撤销本次展示的弹窗和加载遮罩，使旧的可见期信号失效。回来时恢复计时器，不重放过期确认。
- 页面卸载或组件先销毁：任一发生就清理，重复清理无副作用。异步晚到的资源传给 own 后也会立即释放。
- 已发送的交易、共享请求、登录态与应用常驻连接归服务管理。离页不能撤单、重发交易或关闭别人的连接。

## 新代码

在 setup 或同步组合函数内创建作用域，不能在事件、异步回调或模块顶层临时创建。短生命周期的弹窗也可单独创建作用域并在关闭时 dispose。

```ts
import { usePageScope } from '@mizar/ui';

const page = usePageScope();
const timer = page.setInterval(refreshVisibleContent, 1000);
const unsubscribe = page.on('goods:changed', refreshVisibleContent);
page.own(() => player.release());

async function load() {
  const current = page.capture();
  const loading = page.showLoading({ title: '加载中' });
  try {
    const data = await readDetail();
    if (current()) detail.value = data;
  } finally {
    await page.hideLoading(loading);
  }
}
```

- 手动提前释放用 page.clearInterval(timer)、unsubscribe() 或 own 返回的释放函数。资源跨组件共享时只释放自己的订阅，不能把一个作用域的计时器句柄传给另一个清理。
- 可中止的独享读取可以传入 page.signal。恢复显示后须重新获取。不可中止的异步结果用 capture() 在发起前取凭证，在 await 后校验；只检查 alive 无法区分隐藏后又显示的旧请求。
- showModal 取消会以 CANCELLED 拒绝，调用者须按取消处理。不要把取消当作确认。隐藏页不应新建展示任务。
- 隐藏时也要按真实时间执行的有限任务可以使用 page.lifetime；页面销毁仍会清理。倒计时用截止时间在恢复时校准。

## 已有代码与检查

项目构建在 src/pages 和 src/components 的 Vue script setup、顶层同步 useXxx 函数声明内，按词法绑定接管常规计时器和 mz 的 showLoading、hideLoading、showModal、hideModal、showToast、on 直接调用。原有一次性 setTimeout 按 lifetime 托管，setInterval 默认只在可见时运行；确需隐藏继续的调用在 setInterval 前标注 /* @page-lifetime */ 并说明原因。不会修改全局函数。

服务、局部同名绑定、别名、宿主监听、普通函数和 Promise 内用于结算的计时器不应依赖自动接管。手工取消等待时必须同时完成其 Promise。事件总线、观察者、音视频、文件等自定义资源要显式登记释放动作。

- pnpm run check:page-resources：合并各端条件编译分支，未接管的直接调用必须在上一行用 // @page-owned 说明持有者和释放条件，否则检查失败。说明不会代替实际清理，也不是堆分析。
- node --experimental-strip-types --test tests/page-resource-scope.test.mjs tests/ui-compat-countdown.test.mjs：验证重复进出、隐藏恢复、双栏隔离、迟到回调与释放异常。
- 从 @mizar/ui 导入 getPageResourceStats()，在进入前、离开且异步清理完成后比较 scopes、timers、loading、modals、cleanups。保留的 Tab 仍有作用域，比较同一页面栈的基线。late 与 errors 是累计诊断值。开发构建的告警使用源文件标签，不记录页面参数或业务数据。
