#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
/** Manual foreground raw UTF-8 HTML; no parser, observer or file resource. */
@interface MizarClipboardHTML : NSObject
+ (BOOL)handles:(NSString *)action;
- (instancetype)initWithForeground:(BOOL(^)(void))foreground;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
