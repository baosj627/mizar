#import <Foundation/Foundation.h>
#if DEBUG
NS_ASSUME_NONNULL_BEGIN
FOUNDATION_EXPORT NSURL *_Nullable MizarLANConnectionURL(id value);
FOUNDATION_EXPORT NSDictionary *_Nullable MizarLANManifest(id value, NSDictionary *identity, NSString *profile, NSString *session);
/** Consume a legacy schema 1 URL handoff only after its matching SHA-256 .ready marker exists. */
FOUNDATION_EXPORT NSString *_Nullable MizarLANConsumeConnectionTicket(NSURL *directory, NSString *bundleIdentifier, NSDate *now);
/** Debug-only per-window session. Only confirmed page bytes are persisted;
 * connection URLs and capability tokens remain in memory. */
@interface MizarLANDevelopment : NSObject
@property(nonatomic, readonly) BOOL connected;
@property(nonatomic, readonly, nullable) NSString *templateURL;
@property(nonatomic, copy, nullable) void (^bundleChanged)(void);
@property(nonatomic, copy, nullable) void (^statusChanged)(NSString *status);
- (instancetype)init;
/** Same client/transport with compile-owned identity and an NSURLProtocol fixture. */
- (instancetype)initWithIdentity:(NSDictionary *)identity profile:(NSString *)profile configuration:(nullable NSURLSessionConfiguration *)configuration;
/** Explicit owned cache directory for the host and filesystem fixtures. */
- (instancetype)initWithIdentity:(NSDictionary *)identity profile:(NSString *)profile configuration:(nullable NSURLSessionConfiguration *)configuration cacheDirectory:(nullable NSString *)directory;
/** Admit bytes from the explicit legacy CLI URL/file path, without marking them ready. */
- (void)expectTemplateURL:(NSString *)url;
- (void)offerTemplateData:(NSData *)data forURL:(NSString *)url;
- (BOOL)connectURL:(NSString *)url error:(NSError *_Nullable *_Nullable)error;
/** The host supplies only its own Documents directory; receipt pauses while the window is hidden.
 * Writes a bounded, credential-free .mizar-development-state.json receipt there. Explicitly
 * disconnected sessions are not automatically reconnected by repeated USB tickets.
 * Schema 2 USB page handoffs read .mizar-development.bundle directly without Wi-Fi. */
- (void)receiveConnectionTicketsInDirectory:(NSURL *)directory bundleIdentifier:(NSString *)bundleIdentifier;
- (void)setForeground:(BOOL)foreground;
- (nullable NSData *)dataForTemplateURL:(NSString *)url;
- (void)confirmTemplateURL:(nullable NSString *)url;
/** YES only when this exact pending candidate was rejected and rolled back. */
- (BOOL)rejectTemplateURL:(nullable NSString *)url;
- (void)disconnect;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
#endif
