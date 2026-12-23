#import <UIKit/UIKit.h>
#import "../MizarModules.h"

NS_ASSUME_NONNULL_BEGIN
/** Foreground, request-owned camera UI. No account, decoder SDK or QR actions. */
@interface MizarCaptureService : NSObject
@property(nonatomic, readonly) NSString *requestId;
/** 仅显式的单录像选择可使用扩大后的字节预算。 */
@property(nonatomic, assign) uint64_t videoByteBudget;
@property(nonatomic, strong, nullable) NSURL *ownedMediaDirectory;
@property(nonatomic, copy, nullable) NSString *ownedResourceIdentifier;
/** The scan UI hides its system image picker when onlyFromCamera is explicit. */
@property(nonatomic, assign) BOOL scanAllowsAlbum;
+ (BOOL)acquirePicker:(id)owner;
+ (void)releasePicker:(id)owner;
#if MIZAR_MODULE_CAMERA || MIZAR_MODULE_SCAN
- (void)startFrom:(UIViewController *)presenter requestId:(NSString *)requestId scan:(BOOL)scan
       scanTypes:(NSArray<NSString *> *)scanTypes timeout:(NSTimeInterval)timeout
      completion:(void (^)(NSData * _Nullable photo, NSDictionary * _Nullable result, NSString * _Nullable code, NSString * _Nullable message))completion;
/** Internal movie branch. UIKit URLs are adopted privately before dismissal. */
- (void)startFrom:(UIViewController *)presenter requestId:(NSString *)requestId scan:(BOOL)scan
       scanTypes:(NSArray<NSString *> *)scanTypes video:(BOOL)video maxDuration:(NSTimeInterval)duration timeout:(NSTimeInterval)timeout
      completion:(void (^)(NSData * _Nullable photo, NSDictionary * _Nullable result, NSString * _Nullable code, NSString * _Nullable message))completion;
#endif
- (void)cancel;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
