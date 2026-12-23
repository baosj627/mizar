#import <UIKit/UIKit.h>
#import "MizarImageProcessor.h"
NS_ASSUME_NONNULL_BEGIN
@interface MizarDocumentAccess:NSObject
+ (BOOL)handles:(NSString *)action;
- (instancetype)initWithFiles:(id<MizarImageFiles>)files root:(NSURL *)root presenter:(UIViewController * _Nullable(^)(void))presenter commit:(BOOL(^)(NSString *,NSURL *))commit active:(BOOL(^)(void))active foreground:(BOOL(^)(void))foreground;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)background;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
