#import <UIKit/UIKit.h>
NS_ASSUME_NONNULL_BEGIN
@class MizarEditorAssets;
@interface MizarWebViewOwner:NSObject
+ (NSArray<NSString *> *)operations;
+ (BOOL)editorAvailable;
- (instancetype)initWithViewport:(UIView *)viewport emit:(void (^)(NSDictionary *event))emit;
- (void)setEditorAssets:(MizarEditorAssets *)assets;
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void (^)(NSDictionary *result))reply;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
