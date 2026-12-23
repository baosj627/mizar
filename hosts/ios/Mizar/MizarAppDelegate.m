#import "MizarAppDelegate.h"
#if DEBUG
#import "MizarLynxDiagnostics.h"
@interface MizarAppDelegate ()
@property(nonatomic, strong) MizarDebugLynxMemory *mizarDebugLynxMemory;
@end
#endif
#import "MizarSceneDelegate.h"
#import "MizarViewController.h"
#import "MizarMmkvStorage.h"
#import "MizarImageCache.h"
#import "MizarSystemBackgroundDownload.h"
#import <Lynx/LynxEnv.h>
#import <LynxServiceAPI/LynxServiceTrailProtocol.h>
#import <LynxServiceAPI/ServiceAPI.h>

// Lynx 4.3.0：重建时释放列表回调。主包只消费一次，若预建尚未完成，
// SDK 会再同步创建一个上下文，前一个随模板一直闲置。默认按需创建，
// 模板显式指定的策略仍由 SDK 优先采用。升级时复核这两个键。
@interface MizarListCleanupTrail : NSObject <LynxServiceTrailProtocol>
@end

@implementation MizarListCleanupTrail
- (NSDictionary *)getAllValues {
  return @{@"fix_list_callback_leak": @"true", @"enable_use_context_pool": @"false"};
}
- (NSString *)stringValueForTrailKey:(NSString *)key { return [self getAllValues][key]; }
- (id)objectValueForTrailKey:(NSString *)key { return [self stringValueForTrailKey:key]; }
@end

@implementation MizarAppDelegate
- (void)applicationDidReceiveMemoryWarning:(UIApplication *)application {
  // UIKit 请求回收内存时，通知引擎释放可重建的缓存；不在切页或进入后台时清理。
  [MizarViewController trimInitializedLynxForSystemMemoryWarning];
}
- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)options {
  static dispatch_once_t once;
  // 外部宿主已有实验服务时不替换。首次读取后 LynxEnv 会缓存结果。
  if (![LynxServices getInstanceWithProtocol:@protocol(LynxServiceTrailProtocol)]) {
    [LynxServices registerServiceWithProtocol:MizarListCleanupTrail.class protocol:@protocol(LynxServiceTrailProtocol)];
  }
  dispatch_once(&once, ^{
    [MizarMmkvStorage initializeOnMainThread];
    [MizarImageCache configureRendererMemoryBudget];
    [LynxEnv sharedInstance];
  });
#if DEBUG
  self.mizarDebugLynxMemory = [MizarDebugLynxMemory new];
#endif
  return YES;
}
- (UISceneConfiguration *)application:(UIApplication *)application configurationForConnectingSceneSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
  UISceneConfiguration *configuration = [[UISceneConfiguration alloc] initWithName:@"Mizar Main" sessionRole:session.role];
  configuration.delegateClass = MizarSceneDelegate.class;
  return configuration;
}
- (void)application:(UIApplication *)application handleEventsForBackgroundURLSession:(NSString *)identifier completionHandler:(void(^)(void))completionHandler {
  if (![MizarSystemBackgroundDownload handleEventsForIdentifier:identifier completion:completionHandler]) completionHandler();
}
@end
