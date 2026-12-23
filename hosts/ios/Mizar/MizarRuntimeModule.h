#import <UIKit/UIKit.h>
#import <Lynx/LynxModule.h>
@class MizarCameraPorts;

@interface MizarRuntimeModule : NSObject <LynxModule>
- (instancetype)initWithParam:(id)param;
+ (void)performanceVisibilityForPorts:(MizarCameraPorts *)ports hidden:(BOOL)hidden;
// Native-only optional SDK ports; intentionally absent from methodLookup.
+ (NSString *)nativeReadStorageDocument:(NSString *)key;
+ (NSDictionary *)nativeAcquireFileForPorts:(MizarCameraPorts *)ports identifier:(NSString *)identifier;
+ (NSURL *)nativeLookupFileForPorts:(MizarCameraPorts *)ports identifier:(NSString *)identifier;
@end
