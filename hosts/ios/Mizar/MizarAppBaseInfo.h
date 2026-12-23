#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/** Internal Foundation port; the host supplies NSBundle.mainBundle, not JS. */
@protocol MizarAppBaseInfoBundle <NSObject>
- (nullable NSString *)bundleIdentifier;
- (nullable NSDictionary *)infoDictionary;
- (nullable NSDictionary *)localizedInfoDictionary;
@end

@interface MizarAppBaseInfo : NSObject
+ (NSDictionary *)readFromBundle:(nullable id<MizarAppBaseInfoBundle>)bundle arguments:(nullable id)arguments;
@end

NS_ASSUME_NONNULL_END
