#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN
/** Internal per-host transaction state. It never owns or mutates a page stack. */
@interface MizarBackGestureState : NSObject
@property(nonatomic, readonly) BOOL enabled;
@property(nonatomic, readonly) NSUInteger revision;
@property(nonatomic, copy, readonly) NSString *pageKey;
@property(nonatomic, readonly) BOOL tracking;
/** UIKit points, not pixels: widen edge starts without intercepting the whole page. */
+ (BOOL)acceptsStartX:(double)x width:(double)width;
/** Use displacement first so a slow drag does not depend on an instantaneous velocity spike. */
+ (BOOL)shouldBeginWithTranslationX:(double)x y:(double)y velocityX:(double)velocityX y:(double)velocityY;
- (nullable NSDictionary *)configureEnabled:(BOOL)enabled pageKey:(NSString *)pageKey revision:(NSUInteger)revision;
- (nullable NSDictionary *)beginWithTranslation:(double)translation width:(double)width;
- (nullable NSDictionary *)progressWithTranslation:(double)translation;
- (nullable NSDictionary *)endWithTranslation:(double)translation velocity:(double)velocity;
- (nullable NSDictionary *)cancel;
/** Retire this runtime's configuration while preserving monotonically positive gesture IDs. */
- (nullable NSDictionary *)reset;
@end
NS_ASSUME_NONNULL_END
