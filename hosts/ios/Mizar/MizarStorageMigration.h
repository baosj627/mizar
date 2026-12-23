#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN
@protocol MizarStoragePort <NSObject>
- (BOOL)contains:(NSString *)key;
- (nullable NSString *)read:(NSString *)key;
- (BOOL)write:(NSString *)value key:(NSString *)key;
- (void)remove:(NSString *)key;
- (void)flush;
@end

// Internal migration policy, not a second public storage facade.
@interface MizarStorageMigration : NSObject
+ (BOOL)validJSON:(nullable NSString *)value;
+ (BOOL)validKey:(NSString *)key;
+ (void)migrate:(NSDictionary *(^)(void))source target:(id<MizarStoragePort>)target metadata:(id<MizarStoragePort>)metadata;
@end
NS_ASSUME_NONNULL_END
