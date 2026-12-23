#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
typedef struct { uint64_t bytes; NSUInteger count; BOOL blocked; } MizarMediaUsage;
@class MizarMediaRecovery;
typedef NSDictionary * _Nullable (^MizarCheckpointAuthentication)(NSString *namespaceHash,NSString *checkpointId);
/** Internal process-owned media ledger. Never accepts a public OS path. */
@interface MizarMediaOwner : NSObject
@property(nonatomic, readonly) NSURL *directory;
@property(nonatomic, readonly) NSString *ownerId;
- (BOOL)reserve:(NSString *)identifier bytes:(uint64_t)bytes;
/** 仅原生普通下载与视频相册副本使用：按实际磁盘文件记账，不占图片/检查点字节配额。 */
- (BOOL)reserveStreaming:(NSString *)identifier bytes:(uint64_t)bytes;
- (BOOL)isStreaming:(NSString *)identifier;
- (BOOL)commit:(NSString *)identifier url:(NSURL *)url;
- (BOOL)release:(NSString *)identifier url:(nullable NSURL *)url;
- (void)cancelReservation:(NSString *)identifier;
- (BOOL)closeCheckpointLease;
@end
@interface MizarMediaRecovery : NSObject
+ (BOOL)isValidCheckpointRecord:(NSDictionary *)record namespaceHash:(NSString *)namespaceHash checkpointId:(NSString *)checkpointId;
+ (instancetype)shared;
/** Fixture port uses the production filesystem, journal and OS lock. */
- (instancetype)initWithRoot:(NSURL *)root legacyDirectories:(NSArray<NSURL *> *)legacy;
- (MizarMediaOwner *)newOwner;
- (nullable MizarMediaOwner *)createCheckpointOwner:(NSString *)namespaceHash;
- (nullable MizarMediaOwner *)adoptCheckpoint:(NSString *)namespaceHash checkpointId:(NSString *)checkpointId readProtected:(MizarCheckpointAuthentication)readProtected;
- (nullable MizarMediaOwner *)adoptRetiringCheckpoint:(NSString *)namespaceHash checkpointId:(NSString *)checkpointId readProtected:(MizarCheckpointAuthentication)readProtected;
- (NSString *)processEpoch;
- (nullable NSArray<NSString *> *)checkpointNamespaceHashes;
- (BOOL)isOwnerFullyRetired:(NSString *)identity;
- (MizarMediaUsage)usage;
- (void)retryRecovered;
@end
NS_ASSUME_NONNULL_END
