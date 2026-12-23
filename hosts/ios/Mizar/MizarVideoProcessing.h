#import <Foundation/Foundation.h>
#import "MizarImagePixels.h"
NS_ASSUME_NONNULL_BEGIN
@interface MizarVideoProcessing : NSObject
- (instancetype)initWithFiles:(id<MizarPixelFiles>)files;
+ (BOOL)handles:(NSString *)action;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
