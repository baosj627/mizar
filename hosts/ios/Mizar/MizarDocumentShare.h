#import <UIKit/UIKit.h>
#import "MizarImageProcessor.h"
NS_ASSUME_NONNULL_BEGIN
@interface MizarDocumentShare : NSObject
+ (BOOL)handles:(NSString *)action;
- (instancetype)initWithFiles:(id<MizarImageFiles>)files presenter:(UIViewController * _Nullable(^)(void))presenter active:(BOOL(^)(void))active foreground:(BOOL(^)(void))foreground;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
