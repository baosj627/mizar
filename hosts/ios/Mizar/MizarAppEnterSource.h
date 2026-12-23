#import <Foundation/Foundation.h>

@class MizarAppEnterOwner;
/** Scene-owned entry journal; not a deep-link router or a global application singleton. */
@interface MizarAppEnterSource : NSObject
@property(nonatomic, readonly) BOOL ready;
+ (NSArray<NSString *> *)operations;
- (instancetype)initWithClock:(NSNumber *(^)(void))clock;
- (void)captureLaunch:(BOOL)launch fields:(NSDictionary *)fields;
- (void)resume;
- (NSDictionary *)snapshotLaunch:(BOOL)launch;
- (MizarAppEnterOwner *)ownerWithEmit:(void (^)(NSDictionary *))emit;
- (void)retire;
@end

@interface MizarAppEnterOwner : NSObject
- (void)invoke:(NSString *)action arguments:(NSDictionary *)arguments reply:(void (^)(NSDictionary *))reply;
- (void)dispose;
@end
