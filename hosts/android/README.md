# Mizar Android — App / Explorer

独立 Android 宿主工程，一个 `:app` Gradle module、两种 `product` flavor。全部 Java 宿主、桥接、生命周期、Manifest 和前端 bundle 共用 `app/src/main/`；没有 `src/app` / `src/explorer` 原生代码副本。Java namespace 保持 `org.mizar.playground`，安装身份与源码包名分离。

| 产品 | flavor | 安装身份 | 显示名称 | Debug APK（相对本目录） |
| --- | --- | --- | --- | --- |
| App | `app` | `org.mizar.app` | `Mizar · 开阳` | `app/build/outputs/apk/app/debug/app-app-debug.apk` |
| Explorer | `explorer` | `org.mizar.explorer` | `Mizar Explorer` | `app/build/outputs/apk/explorer/debug/app-explorer-debug.apk` |

显示名称由 Gradle flavor 生成 `mizar_product_name` 资源，主 Manifest 统一引用；两个安装身份可共存，系统应用沙箱与持久存储各自隔离。每种产品的 Debug / Release 使用相同安装身份，不额外加 `.debug` 后缀。模板不包含生产证书或本地签名配置。

## 工具链

- 构建使用 JDK 21；Java 源码/字节码使用 Android 支持的 Java 17。
- Gradle wrapper 8.12.1，Android Gradle Plugin 8.10.1（内含 R8 8.10.24）。
- compile/target SDK 35，min SDK 23。
- Maven Central 官方发布：Lynx、Base、JS SDK、Trace、HTTP/Log Service、XElement/input/overlay/refresh/viewpager 4.3.0；PrimJS 4.3.0。
- XElement 使用 `new XElementBehaviors().create()`，保留 input/overlay/refresh/viewpager 的扩展依赖，关闭聚合包的全量传递依赖（它按反射发现实际存在的 BehaviorGenerator）。`MizarInput` 替换 input/x-input Behavior，将 `value` / `controlledvalue` 变更通过官方 `setValue` 方法受控回填；事件为 `detail.value`。显式依赖 AppCompat 1.7.0 并采用 AppCompat 主题，避免 SDK POM 漏依赖导致真实输入时缺类。

## Android 运行时选择

`mizar.config.ts` 是唯一配置入口：

```ts
native: {
  android: { javascriptEngine: 'v8' }, // 默认值；可改为 'primjs' 做同条件对比。
}
```

主线程脚本始终保留 PrimJS；这里只选择 Vue 业务所在的后台 JS 运行时，不修改 iOS / Harmony。
V8 模式实际打包匹配 Lynx bridge 的 `org.lynxsdk.lynx:v8so:11.1.277.4`，PrimJS 模式不打包完整
V8 provider。该版本用于 bridge ABI 匹配，不是 V8 最新版；不能只改一个版本号单独升级。
配置改变后重新运行 `pnpm dev:android`，仅前端重载不能切换原生引擎。

`await mz.getRuntimeInfo()` 的 `backgroundEngine` 与 `engineVerified` 用于核对实际引擎，
不能仅据 BuildConfig、库文件存在或配置值认定 V8 正在执行。WASM 能力另行报告；基础加法
探测通过也不代表复杂算法、多线程或性能提升已验证。

## 品牌图像

当前共享宿主接入官方 `lynx-service-image:4.3.0` 对应源码与 Fresco `3.10.0`，
在 `LynxEnv` 初始化之前完成图片管线和服务注册，不重复引入旧 image-service AAR。
App / Explorer 共用紫焰 Logo、白底自适应图标和居中的白底启动图。

## 构建与 bundle

### 日常开发：从根目录一键运行

```sh
pnpm dev:android
# 同一入口别名
pnpm run:android
```

根命令会列出 USB、已连接的无线设备和已启动模拟器；开发者选择一台后，自动构建 Debug、覆盖安装、建立本次会话的端口转发、启动前端监听并加载最新 Bundle。默认运行 App；Explorer 使用 `pnpm dev:android --profile explorer`。只看设备用 `pnpm devices:android` 或 `pnpm dev:android --list`；非交互终端传 `--device SERIAL`。`--no-watch` 只构建、安装和启动内置 Bundle 后退出，`--help` 只显示帮助。开发端口动态分配，不固定占用 4311、不覆盖已有转发；本命令不启动或代理业务接口。

保存共享前端后，编译成功自动整页重载，不保留页面内存状态。修改本目录原生代码或原生插件后，停止并重新运行；不是靠前端重载替换原生实现。`Ctrl+C` 仅停止本次服务及本次拥有的转发，不关闭 App、清除数据或停止全局 adb 服务。签名不匹配时命令报错，不自动卸载应用。

先在根目录执行 `pnpm doctor --platform android` 检查 SDK/JDK。以下 Gradle 任务用于手工构建与底层复核，不是日常运行到设备所必需的操作。

### 手工构建与底层复核

从 Mizar 根目录运行框架的 native bundle/staging 命令，将真实产物放入 `app/src/main/assets/main.lynx.bundle`；`.gitkeep` 必须保留。两个 flavor 打包这一份相同 asset，不为产品复制 bundle 或源码。宿主不会下载样例 bundle，也不生成假 bundle。缺少 bundle 时仍可编译，但运行时加载会明确失败，不能作为页面验收证据。

根工程 CLI 可以在 `hosts/android/` 调用下列明确任务；不依赖已变为聚合任务的 `assembleDebug`：

| 用途 | Gradle task |
| --- | --- |
| App Debug APK | `:app:assembleAppDebug` |
| Explorer Debug APK | `:app:assembleExplorerDebug` |
| App Debug / Release JVM tests | `:app:testAppDebugUnitTest` / `:app:testAppReleaseUnitTest` |
| Explorer Debug / Release JVM tests | `:app:testExplorerDebugUnitTest` / `:app:testExplorerReleaseUnitTest` |

在本目录构建两个 Debug 产品并运行四个变体的 JVM tests：

```sh
JAVA_HOME=$(/usr/libexec/java_home -v 21) ANDROID_HOME="$HOME/Library/Android/sdk" ./gradlew \
  :app:testAppDebugUnitTest :app:testExplorerDebugUnitTest \
  :app:testAppReleaseUnitTest :app:testExplorerReleaseUnitTest \
  :app:assembleAppDebug :app:assembleExplorerDebug
```

其他机器请把 `ANDROID_HOME` 换为本机路径，或使用不提交的 `local.properties`。Debug 包只采用 AGP 默认本地调试签名；这些任务不会配置或调用 Release 签名，不发布、安装或启动应用。旧 `app/build/outputs/apk/debug/app-debug.apk` 如仍在本机，是此前无 flavor 构建的历史文件，不是当前产品入口。

两个产品的 Debug 均可指定开发机的本地 bundle URL。先运行根目录的 `pnpm dev:app --platform android`，将下例的“本次端口”替换为终端显示的端口；该服务不固定使用 4311：

```sh
JAVA_HOME=$(/usr/libexec/java_home -v 21) ANDROID_HOME="$HOME/Library/Android/sdk" ./gradlew \
  :app:assembleAppDebug :app:assembleExplorerDebug \
  -PmizarDevUrl='http://10.0.2.2:本次端口/main.lynx.bundle'
```

Debug Activity 也接受字符串 extra `mizar_dev_url`，优先于构建配置。URL 只允许 HTTP(S) 的 `localhost`、loopback、模拟器 `10.0.2.2`/`10.0.3.2` 或私有 IPv4，不接受公开域名、用户凭据、fragment、重定向。URL loader 有 2.5 秒连接/5 秒读取超时，重试及完整请求共用 15 秒预算。开发 CLI 和基座对解码后的 Bundle 使用一致的 64 MiB 上限，与现有 OTA 包限额一致；内置 asset 也采用同一有界读取。声明长度用于提前拒绝，仍逐块检查实际字节，普通请求/媒体配额不变。模拟器访问开发机通常用 `10.0.2.2`；实体设备使用同网段私有 IPv4，须人工检查网络。

修改这个原生加载器后重新运行 `pnpm dev:android`，命令会先重建并覆盖安装 Debug 基座，再启动当前页面监听；不需要卸载应用。仅修改 CLI 上限不能让旧基座加载大包。

Debug 基座会保存最后一次成功显示的开发 Bundle：下载完成只是候选，必须经过加载成功、首屏绘制以及启动遮罩移除，才原子替换本地版本。退出开发命令或断开连接后，从桌面重新打开仍可使用这个版本；本地文件带完整性校验，损坏时回退内置页面。开发包加载失败不会覆盖上次可用版本，回退页面也不会冒充本次编译的成功回执。缓存位于应用私有、不参与系统备份的目录，与业务存储和正式 OTA 分离；Release 不读取它。接口数据、直播和外部网络图片仍然需要各自的网络连接。

缓存与当前应用、运行环境、App / Explorer 产品、能力模块和已安装基座绑定。正常重启、断网或拔线不会改变缓存；更新安装原生基座后不沿用旧基座的开发代码，首次连接成功会重新生成缓存，避免新插件配置加载不兼容的旧页面。

App 与 Explorer 的 Release 一律忽略 URL extra 和 Gradle dev URL，仅加载打包 asset；不存在 App Release 开放 URL 的入口。两个 Debug 使用同一 debug Manifest 允许本地明文 HTTP，两个 Release 保留主 Manifest 的明文流量禁用策略。URL 选择和 loader 实现不因产品 flavor 分叉。HTTP service 的请求仍需由框架调用方配置本地 demo 地址；它不是生产网络安全策略。

## MizarRuntime 契约

每次方法调用回调一次 `({ data, error?: { code, message } })`，回调函数本身不可用/抛错时不会二次调用。

| 方法 | data |
| --- | --- |
| `getStorage(key, callback)` | 原始 JSON 字符串或 `null` |
| `setStorage(key, jsonString, callback)` | `null` |
| `removeStorage(key, callback)` | `null` |
| `getWindowInfo(callback)` | `{ windowWidth, windowHeight, safeAreaInsets, pixelRatio }` |
| `getCapabilities(callback)` | `{ version: '0.1', storage: 'persistent', window: true }` |

SharedPreferences 持久存储在后台串行 worker 执行，`commit()` 的 false 结果及打开/读取/写入异常均返回 `STORAGE_ERROR`，不伪造成功。core 负责 JSON 序列化和 appId/environment 命名空间；宿主原样保留 key/value，不二次加前缀。空 key/null 或空序列化值返回 `INVALID_ARGUMENT`。

窗口数据取当前 `LynxView` 实际全边缘布局，除以 density 后返回逻辑单位；pixelRatio 为 density。system bars/cutout inset 由 Android 实际 `WindowInsets` 读取，尚不可知时为 `null`；宿主不加 safe-area padding，交给 `MzPage`。布局前返回 `NOT_INITIALIZED`，窗口消失/不可用返回 `UNSUPPORTED`。键盘、旋转、手势导航和刘海需模拟器/设备复核。

## 原生宿主事件

通过官方 `LynxView.sendGlobalEvent(name, JavaOnlyArray)` 向前端 `GlobalEventEmitter` 发送：

| 事件 | 参数数组 | 原生来源 |
| --- | --- | --- |
| `MizarVisibilityChanged` | `[{ hidden: boolean }]` | Activity `onResume` 为 false，`onPause` 为 true |
| `MizarWindowChanged` | `[{}]` | LynxView 实际布局、旋转/配置、系统 inset 变化 |
| `MizarDestroy` | `[{}]` | Activity `onDestroy` 中 LynxView 销毁前 best effort |

可见性来自真实 Activity 生命周期，并配合 SDK `onEnterForeground` / `onEnterBackground`。窗口事件只在 `getWindowInfo` 实际 snapshot 改变时发出（初始状态重发除外）；监听器只观察、不修改布局或消费安全区，不创建 layout 循环。前端收到窗口事件后重新读取 `getWindowInfo`。

`LynxViewClient.onRuntimeReady` / `onLoadSuccess` 后重发当前原生可见性与窗口状态，以覆盖首次监听可能晚于宿主事件的情况；这不是页面 ready 的信号。框架仍须用 root selector query 确认真实布局就绪，不能把 JS mounted 当成原生 ready。

销毁前清除布局/inset/client 监听及已排队的状态重发。`MizarDestroy` 的 JS 分发是异步的，不能保证在紧随其后的原生销毁前被消费；它只提供 best-effort 通知，前端本地清理必须保留 fallback。

## 验证边界与来源

JVM 测试不等于 Android 设备上的文件系统、JS bridge、输入和布局验收。请使用当前构建产物验证产品身份和内置资源。

可在本目录复核身份和共享 asset（`ANDROID_HOME` 按本机设置）：

```sh
"$ANDROID_HOME/build-tools/35.0.0/aapt" dump badging app/build/outputs/apk/app/debug/app-app-debug.apk
"$ANDROID_HOME/build-tools/35.0.0/aapt" dump badging app/build/outputs/apk/explorer/debug/app-explorer-debug.apk
shasum -a 256 app/src/main/assets/main.lynx.bundle
unzip -p app/build/outputs/apk/app/debug/app-app-debug.apk assets/main.lynx.bundle | shasum -a 256
unzip -p app/build/outputs/apk/explorer/debug/app-explorer-debug.apk assets/main.lynx.bundle | shasum -a 256
```

官方依据：[Android build variants](https://developer.android.com/build/build-variants)、[Android 集成](https://lynxjs.org/guide/start/integrate-with-existing-apps.html)、[Native Modules](https://lynxjs.org/guide/use-native-modules.html)。
