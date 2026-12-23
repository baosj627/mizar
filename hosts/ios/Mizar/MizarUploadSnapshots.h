#import <Foundation/Foundation.h>
#import "MizarImagePixels.h"
NS_ASSUME_NONNULL_BEGIN
/** Fixed private port, original media ledger, no network stack or public path. */
@interface MizarUploadSnapshots:NSObject
- (instancetype)initWithFiles:(id<MizarPixelFiles>)files;
+ (NSArray<NSString *> *)operations;
+ (BOOL)handles:(NSString *)action;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
