#import "MizarBundleHTTP.h"
#include <math.h>

static NSError *BundleHTTPError(NSInteger code) { return [NSError errorWithDomain:@"org.mizar.bundle.http" code:code userInfo:@{NSLocalizedDescriptionKey:@"Bundle transport did not complete safely."}]; }
@interface MizarBundleHTTP ()
@property(nonatomic, strong) NSLock *lock;
@property(nonatomic, strong) NSURLSession *session;
@property(nonatomic, strong) NSURLSessionDataTask *task;
@property(nonatomic, strong) NSMutableData *body;
@property(nonatomic, strong) NSHTTPURLResponse *response;
@property(nonatomic, strong) NSError *failure;
@property(nonatomic, copy) void (^completion)(NSData *, NSHTTPURLResponse *, NSError *);
@property(nonatomic) NSUInteger maximum;
@property(nonatomic) NSInteger expected;
@property(nonatomic) BOOL allow304, completed;
@end
@implementation MizarBundleHTTP
+ (instancetype)fetch:(NSURLRequest *)request maximum:(NSUInteger)maximum expected:(NSInteger)expected allow304:(BOOL)allow304 timeout:(NSTimeInterval)timeout completion:(void (^)(NSData *, NSHTTPURLResponse *, NSError *))completion {
  return [self fetch:request configuration:NSURLSessionConfiguration.ephemeralSessionConfiguration maximum:maximum expected:expected allow304:allow304 timeout:timeout completion:completion];
}
+ (instancetype)fetch:(NSURLRequest *)request configuration:(NSURLSessionConfiguration *)configuration maximum:(NSUInteger)maximum expected:(NSInteger)expected allow304:(BOOL)allow304 timeout:(NSTimeInterval)timeout completion:(void (^)(NSData *, NSHTTPURLResponse *, NSError *))completion {
  MizarBundleHTTP *owner = [self new]; owner.lock = [NSLock new]; owner.body = [NSMutableData new]; owner.maximum = maximum; owner.expected = expected; owner.allow304 = allow304; owner.completion = completion;
  NSURLComponents *parts = [NSURLComponents componentsWithURL:request.URL resolvingAgainstBaseURL:NO];
  if (![@[@"https", @"http"] containsObject:parts.scheme.lowercaseString] || !parts.host.length || parts.user || parts.password || maximum < 1 || maximum > 64ULL * 1024 * 1024 || expected < -1 || expected > (NSInteger)maximum || !isfinite(timeout) || timeout <= 0 || timeout > 120) {
    owner.completed = YES; owner.completion = nil; completion(nil, nil, BundleHTTPError(1)); return owner;
  }
  NSURLSessionConfiguration *config = [configuration copy];
  config.URLCache = nil; config.HTTPCookieStorage = nil; config.URLCredentialStorage = nil; config.HTTPShouldSetCookies = NO; config.HTTPAdditionalHeaders = nil;
  config.requestCachePolicy = NSURLRequestReloadIgnoringLocalCacheData; config.timeoutIntervalForRequest = timeout; config.timeoutIntervalForResource = timeout;
  NSOperationQueue *queue = [NSOperationQueue new]; queue.maxConcurrentOperationCount = 1; queue.name = @"org.mizar.bundle.http";
  owner.session = [NSURLSession sessionWithConfiguration:config delegate:owner delegateQueue:queue];
  owner.task = [owner.session dataTaskWithRequest:request]; [owner.task resume];
  __weak MizarBundleHTTP *weakOwner = owner;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(timeout * NSEC_PER_SEC)), dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{ [weakOwner abort:4]; });
  return owner;
}
- (void)abort:(NSInteger)code {
  [self.lock lock]; if (self.completed) { [self.lock unlock]; return; }
  if (!self.failure) self.failure = BundleHTTPError(code); NSURLSessionDataTask *task = self.task; [self.lock unlock]; [task cancel];
  // No early completion: the session/delegate/task remain alive until the SDK's
  // didCompleteWithError, including progressive overflow, redirect and timeout.
}
- (void)cancel { [self abort:2]; }
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveResponse:(NSURLResponse *)response completionHandler:(void (^)(NSURLSessionResponseDisposition))completionHandler {
  [self.lock lock];
  NSHTTPURLResponse *http = [response isKindOfClass:NSHTTPURLResponse.class] ? (id)response : nil;
  NSInteger status = http.statusCode; long long size = response.expectedContentLength;
  // NSURLSession 透明解压；声明长度可能是线上压缩大小。解压后的每个分片仍受上限约束，
  // 并在 didCompleteWithError 校验完整长度，模板在落盘前还须通过 SHA-256。
  NSString *encoding = [http valueForHTTPHeaderField:@"Content-Encoding"].lowercaseString;
  BOOL compressed = [encoding isEqual:@"gzip"] || [encoding isEqual:@"br"];
  BOOL valid = !self.completed && !self.failure && http && (status == 200 || (status == 304 && self.allow304)) && (size < 0 || (uint64_t)size <= self.maximum) && (compressed || status == 304 || self.expected < 0 || size < 0 || size == self.expected);
  if (valid) self.response = http;
  else if (!self.failure) {
    // Keep only the manifest status for polling policy. Never accept a 404 body.
    if (self.allow304 && status == 404) self.response = http;
    self.failure = BundleHTTPError(size >= 0 && (uint64_t)size > self.maximum ? 3 : 1);
  }
  [self.lock unlock]; completionHandler(valid ? NSURLSessionResponseAllow : NSURLSessionResponseCancel);
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
  [self.lock lock];
  NSUInteger limit = self.expected >= 0 ? (NSUInteger)self.expected : self.maximum;
  BOOL overflow = self.response.statusCode == 304 ? data.length > 0 : data.length > limit - MIN(limit, self.body.length);
  BOOL valid = !self.completed && !self.failure && self.response && !overflow;
  if (valid) [self.body appendData:data]; else if (!self.failure) self.failure = BundleHTTPError(3);
  [self.lock unlock]; if (!valid) [task cancel];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *_Nullable))completionHandler {
  // Neither same-origin nor cross-origin redirects are followed. Trusted base
  // is compile-owned; a CDN redirect must be fixed in that approved deployment.
  [self.lock lock]; if (!self.failure) self.failure = BundleHTTPError(5); [self.lock unlock]; completionHandler(nil); [task cancel];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didReceiveChallenge:(NSURLAuthenticationChallenge *)challenge completionHandler:(void (^)(NSURLSessionAuthChallengeDisposition, NSURLCredential *_Nullable))completionHandler {
  if ([challenge.protectionSpace.authenticationMethod isEqual:NSURLAuthenticationMethodServerTrust]) completionHandler(NSURLSessionAuthChallengePerformDefaultHandling, nil);
  else { completionHandler(NSURLSessionAuthChallengeCancelAuthenticationChallenge, nil); [self abort:1]; }
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
  [self.lock lock]; if (self.completed) { [self.lock unlock]; return; } self.completed = YES;
  NSError *failure = self.failure ?: (error ? BundleHTTPError(error.code == NSURLErrorTimedOut ? 4 : 1) : nil);
  if (!failure && (!self.response || (self.response.statusCode == 200 && (self.body.length == 0 || (self.expected >= 0 && self.body.length != (NSUInteger)self.expected))))) failure = BundleHTTPError(1);
  NSData *body = failure ? nil : self.body; NSHTTPURLResponse *response = self.response;
  void (^complete)(NSData *, NSHTTPURLResponse *, NSError *) = self.completion; self.completion = nil; self.body = nil; self.response = nil; self.task = nil; self.session = nil;
  [self.lock unlock]; [session finishTasksAndInvalidate]; if (complete) { @try { complete(body, response, failure); } @catch (NSException *exception) { /* Native completion failure must not retain the session or disclose paths. */ } }
}
@end
