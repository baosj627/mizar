#import <Foundation/Foundation.h>
#import "MizarMediaRecovery.h"
NS_ASSUME_NONNULL_BEGIN
/** Private native purpose. None of these paths, protected records or request
 * snapshots is a JS API or an authorization shortcut around the OS Vault. */
@interface MizarDownloadCheckpointHandle : NSObject
@property(nonatomic,strong) MizarMediaOwner *owner;
@property(nonatomic,strong) NSMutableDictionary *record;
@property(nonatomic,copy) NSString *namespaceValue;
@property(nonatomic,copy,nullable) NSString *token;
@property(nonatomic,strong,nullable) NSURL *part;
@property(nonatomic) BOOL leaseClosed;
@property(nonatomic) BOOL fresh;
@property(nonatomic) BOOL hashed,retiredOwner;
@property(nonatomic) BOOL payloadRetired;
@property(nonatomic,copy) NSString *namespaceHash;
@end
@interface MizarDownloadCheckpointWork : NSObject
@property(nonatomic,copy) NSString *identifier,*namespaceValue;
@property(nonatomic) uint64_t deadline;
@property(atomic) BOOL cancelled,unknown;
@property(nonatomic) BOOL cleanup;
@property(nonatomic,strong,nullable) MizarDownloadCheckpointHandle *handle;
@property(nonatomic,copy,nullable) NSString *lockedKey;
@property(nonatomic,strong) NSMutableArray<NSNumber *> *unknownDescriptors;
@property(nonatomic,strong,nullable) id retainer;
@property(nonatomic,copy,nullable) void (^completion)(NSDictionary *);
@property(nonatomic,strong,nullable) NSURL *createdOutput;
@property(nonatomic) uint64_t outputInode,outputDevice;
@end
@interface MizarDownloadCheckpoints : NSObject
- (instancetype)initWithRecovery:(MizarMediaRecovery *)recovery product:(NSString *)product vault:(NSDictionary *(^)(NSString *,NSDictionary *))vault;
- (nullable MizarDownloadCheckpointWork *)begin:(NSDictionary *)arguments;
- (nullable MizarDownloadCheckpointWork *)beginCleanup:(NSDictionary *)arguments;
- (BOOL)cancel:(NSString *)identifier namespace:(NSString *)namespaceValue;
- (BOOL)finish:(MizarDownloadCheckpointWork *)work;
- (NSUInteger)activeCount;
- (void)check:(MizarDownloadCheckpointWork *)work;
- (NSDictionary *)capabilities:(MizarDownloadCheckpointWork *)work;
- (MizarDownloadCheckpointHandle *)prepareSave:(MizarDownloadCheckpointWork *)work binding:(NSString *)binding ttl:(uint64_t)ttl request:(NSURLRequest *)request maximum:(uint64_t)maximum received:(uint64_t)received total:(uint64_t)total etag:(NSString *)etag part:(NSURL *)part;
- (NSDictionary *)commitSave:(MizarDownloadCheckpointWork *)work;
- (nullable MizarDownloadCheckpointHandle *)read:(MizarDownloadCheckpointWork *)work token:(NSString *)token;
- (void)verifyRestore:(MizarDownloadCheckpointWork *)work handle:(MizarDownloadCheckpointHandle *)handle binding:(NSString *)binding request:(NSURLRequest *)request maximum:(uint64_t)maximum refreshCredentials:(BOOL)refresh;
- (void)copy:(MizarDownloadCheckpointWork *)work from:(NSURL *)source to:(NSURL *)target bytes:(uint64_t)bytes inode:(uint64_t)inode device:(uint64_t)device expectedHash:(nullable NSString *)expected;
- (void)claim:(MizarDownloadCheckpointWork *)work handle:(MizarDownloadCheckpointHandle *)handle owner:(NSString *)owner resource:(NSString *)resource;
- (void)restoreClaim:(MizarDownloadCheckpointWork *)work handle:(MizarDownloadCheckpointHandle *)handle;
- (void)release:(MizarDownloadCheckpointWork *)work handle:(MizarDownloadCheckpointHandle *)handle;
- (void)closeLease:(MizarDownloadCheckpointWork *)work handle:(MizarDownloadCheckpointHandle *)handle;
- (void)abortFresh:(MizarDownloadCheckpointWork *)work;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
