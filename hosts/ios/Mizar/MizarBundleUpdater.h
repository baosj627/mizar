// Adapted from the original Mizar updater; generalized configuration and host ownership.
// Copyright 2026 Mizar. All rights reserved.

#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// 新包下载校验完、等待换上时发出（主线程）。LynxViewShellViewController 收到后给页面发 mizarBundleReady。
FOUNDATION_EXPORT NSNotificationName const MizarBundleReadyNotification;

/**
 * 业务包热更新（内置兜底 + 远程包），设计见 docs/app-update.md。
 *
 * Application Support/mizar-bundles/：state.json 记录 current / previous / pending（sha256，空串表示
 * 安装包内置的 Resource/mizar/main.lynx.bundle）、坏包名单、清单 ETag 和启动确认状态；每个校验通过的包放在
 * <sha>/main.lynx.bundle。仅接收 bundleRevision 高于本机已接受水位的新包，SHA-256 校验实际内容。
 */
@interface MizarBundleUpdater : NSObject

@property(class, readonly) MizarBundleUpdater *shared;

/// 新安装的宿主首次启动直接使用内置包，首屏不热切换。后续冷启动检测、下载、校验共享 5 秒等待预算。
/// 预算内就绪的新包首次直接加载；超时使用启动时已有的本地包，迟到新包留到下次前台/冷启动。
- (void)prepareForColdLaunchWithCompletion:(dispatch_block_t)completion;

/// 内置包的请求（local://mizar/main.lynx.bundle）实际要加载的字节：进程内第一次调用时让 pending 转正、
/// 处理连续起不来的回退；之后返回当前包。nil 表示用安装包内置的包。
- (nullable NSData *)dataForBuiltinBundleRequest;
/// 前端 applyPendingBundle：pending 转正并返回新包字节；没有可用的 pending 时 nil。
- (nullable NSData *)promotePendingForApply;
/// 首屏保护期内只允许调度器在安全导航后发起切换。不能解锁冷启动超时的迟到包。
- (nullable NSData *)promotePendingForApplyAfterNavigation:(BOOL)afterNavigation;
/// 当前包字节（回退重建用）；nil 表示内置包。
- (nullable NSData *)currentBundleData;

@property(nonatomic, readonly) BOOL hasPending;
@property(nonatomic, readonly) BOOL hasNavigationPending;
@property(nonatomic, readonly) BOOL awaitingBoot;
@property(nonatomic, readonly) BOOL enabled;
/// Process-local hint for the foreground JS poll only. Explicit checks never consult it.
@property(nonatomic, readonly) BOOL deferManifestPoll;
/// sha256 前 12 位，内置包为 builtin。
@property(nonatomic, readonly) NSString *currentLabel;

/// 前端报告新包首屏已挂载。
- (BOOL)reportBooted;
/// 仅由宿主在启动遮罩移除且下一帧实际显示后调用，首次进入异步预取一次。
- (void)checkAfterFirstScreen;
/// 新包起不来：拉黑并回到上一版或内置包。返回 YES 表示确实换了包，需要重建页面。
- (BOOL)rollbackUnbootedBundleWithReason:(NSString *)reason;

/// 仅由已确认首屏的宿主在当前 Scene 真实后台返回时调用，释放暂存包并合并并发检查。
- (void)returnedToForeground;

/// 手动与轮询检查保持 60 秒节流，下载在后台串行队列。
- (void)checkForUpdateWithReason:(NSString *)reason;

@end

NS_ASSUME_NONNULL_END
