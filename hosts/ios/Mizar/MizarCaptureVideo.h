#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN
FOUNDATION_EXPORT BOOL MizarCaptureCanFinalize(BOOL terminal, BOOL completed, BOOL authorizationPending, BOOL workPending, BOOL presentationPending, BOOL uiClosed);
@protocol MizarCaptureCleanupFilesystem <NSObject>
- (BOOL)removeItemAtURL:(NSURL *)url error:(NSError *_Nullable *_Nullable)error;
@end
FOUNDATION_EXPORT BOOL MizarRemoveOwnedFile(NSURL *url, id<MizarCaptureCleanupFilesystem> filesystem);
typedef struct { NSUInteger count; uint64_t bytes; } MizarCaptureCleanupUsage;
/** Actual native owners retain their existing files/reservations/deferredRelease ledger. */
@protocol MizarCaptureCleanupOwner <NSObject>
- (MizarCaptureCleanupUsage)captureCleanupUsage;
- (void)retryCaptureCleanup;
@end
@interface MizarCaptureCleanup : NSObject
+ (void)updateOwner:(id<MizarCaptureCleanupOwner>)owner;
+ (void)retryOwnersExcept:(nullable id<MizarCaptureCleanupOwner>)owner;
+ (MizarCaptureCleanupUsage)usageExcept:(nullable id<MizarCaptureCleanupOwner>)owner;
+ (BOOL)canReserveBytes:(uint64_t)bytes ownedCount:(NSUInteger)count ownedBytes:(uint64_t)owned exceptOwner:(nullable id<MizarCaptureCleanupOwner>)owner;
@end
/** Internal, bounded adoption of UIKit's temporary camera movie. No public OS paths. */
@interface MizarCaptureVideo : NSObject
+ (nullable NSDictionary *)inspectOwnedContainer:(NSURL *)url;
+ (NSDictionary *)copySource:(NSURL *)source intoDirectory:(NSURL *)directory cancelled:(BOOL (^)(void))cancelled;
+ (NSDictionary *)copySource:(NSURL *)source intoDirectory:(NSURL *)directory identifier:(NSString *)identifier cancelled:(BOOL (^)(void))cancelled;
+ (NSDictionary *)copySource:(NSURL *)source intoDirectory:(NSURL *)directory identifier:(NSString *)identifier maximum:(uint64_t)maximum cancelled:(BOOL (^)(void))cancelled cleanupFilesystem:(id<MizarCaptureCleanupFilesystem>)filesystem;
+ (NSDictionary *)copySource:(NSURL *)source intoDirectory:(NSURL *)directory cancelled:(BOOL (^)(void))cancelled cleanupFilesystem:(id<MizarCaptureCleanupFilesystem>)filesystem;
+ (NSArray<NSURL *> *)cleanupFiles:(NSArray<NSURL *> *)urls filesystem:(id<MizarCaptureCleanupFilesystem>)filesystem;
+ (NSDictionary *)metadataDuration:(double)duration width:(double)width height:(double)height maximum:(double)maximum hasVideo:(BOOL)video hasAudio:(BOOL)audio;
@end
NS_ASSUME_NONNULL_END
