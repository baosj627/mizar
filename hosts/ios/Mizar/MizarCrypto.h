#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
@interface MizarCrypto : NSObject
+ (NSArray<NSString *> *)operations;
+ (NSDictionary *)perform:(NSDictionary *)arguments;
/** Internal test boundary, never a business-facing custom entropy provider. */
+ (NSDictionary *)perform:(NSDictionary *)arguments fill:(int(^)(NSMutableData *bytes))fill;
@end
NS_ASSUME_NONNULL_END
