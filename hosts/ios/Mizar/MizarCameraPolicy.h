#import <Foundation/Foundation.h>
#import "MizarCaptureVideo.h"

NS_ASSUME_NONNULL_BEGIN
FOUNDATION_EXPORT BOOL MizarCameraArgumentsValid(NSString *action, id arguments);
FOUNDATION_EXPORT NSArray<NSString *> *MizarCameraActions(void);
/** Main-thread lifecycle gates used by the real AVCapture owner. */
@interface MizarCameraLifecycle : NSObject
@property(nonatomic, copy) NSString *sessionId;
@property(atomic, assign) BOOL closing;
@property(nonatomic, assign) BOOL authorizationPending;
@property(nonatomic, assign) BOOL sessionPending;
@property(nonatomic, assign) BOOL photoDelegatePending;
@property(nonatomic, assign) BOOL ioPending;
@property(nonatomic, assign) BOOL recordDelegatePending;
@property(nonatomic, assign) BOOL recordIOPending;
@property(nonatomic, assign) BOOL sessionStopped;
- (BOOL)canBeginStop;
- (BOOL)canFinishStop;
@end
/** Internal JPEG writer: private URL is registered by the runtime, never raw-returned. */
@interface MizarCameraPhotoFile : NSObject
+ (NSDictionary *)writeJPEG:(NSData *)data directory:(NSURL *)directory cancelled:(BOOL (^)(void))cancelled;
+ (NSDictionary *)writeJPEG:(NSData *)data directory:(NSURL *)directory identifier:(NSString *)identifier cancelled:(BOOL (^)(void))cancelled;
+ (NSDictionary *)writeJPEG:(NSData *)data directory:(NSURL *)directory cancelled:(BOOL (^)(void))cancelled filesystem:(id<MizarCaptureCleanupFilesystem>)filesystem;
@end
NS_ASSUME_NONNULL_END
