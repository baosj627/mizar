#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/** Internal port only. The shared native storage queue owns the snapshot. */
@protocol MizarStorageInspectionPort <NSObject>
- (NSArray *)allKeys;
- (nullable NSString *)read:(NSString *)key;
- (void)flush;
@optional
- (void)remove:(NSString *)key;
- (void)trim;
- (NSUInteger)totalSize;
- (NSUInteger)actualSize;
@end

@interface MizarStorageInspection : NSObject
+ (NSArray<NSString *> *)operations;
+ (BOOL)handles:(NSString *)action;
+ (BOOL)validArguments:(NSDictionary *)args action:(NSString *)action;
+ (NSDictionary *)perform:(NSString *)action arguments:(NSDictionary *)args port:(id<MizarStorageInspectionPort>)port;
@end

NS_ASSUME_NONNULL_END
