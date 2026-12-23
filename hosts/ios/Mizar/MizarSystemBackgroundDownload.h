#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
/** The exact current claimant, not a caller supplied OS path or file grant. */
@protocol MizarSystemBackgroundDownloadFiles <NSObject>
- (BOOL)systemDownloadActive;
- (NSURL *)systemDownloadDirectory;
- (BOOL)systemDownloadReserve:(NSString *)identifier bytes:(uint64_t)bytes;
- (BOOL)systemDownloadCommit:(NSString *)identifier url:(NSURL *)url;
- (BOOL)systemDownloadDiscard:(NSString *)identifier url:(NSURL *)url;
@end
@interface MizarSystemBackgroundDownload:NSObject
+ (NSArray<NSString *> *)operations;
+ (BOOL)handles:(NSString *)action;
+ (BOOL)available;
+ (instancetype)shared;
/** Retains UIKit's exact-session completion until its actual delegate event barrier. */
+ (BOOL)handleEventsForIdentifier:(NSString *)identifier completion:(void(^)(void))completion;
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args files:(id<MizarSystemBackgroundDownloadFiles>)files reply:(void(^)(NSDictionary *))reply;
@end
NS_ASSUME_NONNULL_END
