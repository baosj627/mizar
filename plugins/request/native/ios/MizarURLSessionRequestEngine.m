// Copyright 2026 Mizar. All rights reserved.
// Adapted from Mizar QuicRequestModule.m for Mizar.
// Retained: URLSession transport, HTTP/3 preference, response headers and actual
// task metrics. Removed: commerce environment, business allowlists and URL logs.
// Added: owned task cancellation, bounded streaming, full-body deadlines and a
// runtime-private callback contract. No Lynx dependency in this engine.

#import "MizarURLSessionRequestEngine.h"
#import <limits.h>
#import <math.h>
#import <time.h>
#if MIZAR_RUST_POLICY
#include "../../../runtime-policy/rust/include/mizar_policy.h"
#endif

static int32_t MizarReadPlan(BOOL conservative, int32_t timeoutMs) {
#if MIZAR_RUST_POLICY
  return mizar_policy_network(conservative ? 3 : 1, timeoutMs);
#else
  return -1;
#endif
}

static const NSUInteger MizarRequestMaximumActive = 32;
static const NSUInteger MizarRequestMaximumResponseBytes = 16 * 1024 * 1024;
// 仅复用同一轮集中读取；旧连接空闲约 4–8 秒后已有无响应记录。
static const uint64_t MizarShortReadIdleLimit = 3 * NSEC_PER_SEC;
// 普通会话空闲约 21 秒后实测复用旧连接无响应，给连续操作保留更长的复用窗口。
static const uint64_t MizarRegularIdleLimit = 15 * NSEC_PER_SEC;

static NSDictionary *MizarRequestError(NSString *code, NSString *message) {
  return @{@"error":@{@"code":code, @"message":message}};
}

static void MizarRequestDeliver(void (^reply)(NSDictionary *), NSDictionary *result) {
  if (!reply) return;
  dispatch_async(dispatch_get_main_queue(), ^{
    @try { reply(result); }
    @catch (__unused NSException *exception) {
      // A destroyed JS callback must not escape through NSURLSession delegates.
      NSLog(@"Mizar request callback consumer is unavailable.");
    }
  });
}

static BOOL MizarRequestMatches(NSString *value, NSString *pattern) {
  return [value rangeOfString:pattern options:NSRegularExpressionSearch].location != NSNotFound;
}

static BOOL MizarRequestIdentifier(id value) {
  return [value isKindOfClass:NSString.class] && [value length] > 0 &&
         [value length] <= 160 && !MizarRequestMatches(value, @"[\\x00-\\x20\\x7f-\\x9f]");
}

static NSURL *MizarRequestURL(id value) {
  if (![value isKindOfClass:NSString.class] || ![value length] || [value length] > 8192 ||
      MizarRequestMatches(value, @"[\\s\\p{Z}\\x00-\\x1f\\x7f-\\x9f\\\\]")) return nil;
  NSURLComponents *components = [NSURLComponents componentsWithString:value];
  NSString *scheme = components.scheme.lowercaseString;
  if (!components || ![@[@"http", @"https"] containsObject:scheme] ||
      !components.host.length || components.user != nil || components.password != nil ||
      (components.port && (components.port.integerValue < 1 || components.port.integerValue > 65535))) return nil;
  // URI fragments never participate in HTTP; keep them out of transport state.
  components.fragment = nil;
  NSURL *url = components.URL;
  return url.host.length ? url : nil;
}

static NSInteger MizarRequestPort(NSURL *url) {
  return url.port ? url.port.integerValue : ([url.scheme.lowercaseString isEqual:@"https"] ? 443 : 80);
}

static BOOL MizarRequestSameOrigin(NSURL *first, NSURL *next) {
  return first && next && !next.user && !next.password &&
         [first.scheme.lowercaseString isEqual:next.scheme.lowercaseString] &&
         [first.host.lowercaseString isEqual:next.host.lowercaseString] &&
         MizarRequestPort(first) == MizarRequestPort(next);
}

/** Native, runtime-private RFC6265 subset. No shared HTTPCookieStorage access. */
@interface MizarRequestCookieStore : NSObject
@property(nonatomic, strong) NSMutableSet<NSString *> *origins;
@property(nonatomic, strong) NSMutableSet<NSString *> *hosts;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSDictionary *> *entries;
@property(nonatomic) NSUInteger generation;
- (id)invoke:(NSString *)action args:(NSDictionary *)args code:(NSString **)code;
- (NSString *)header:(NSURL *)url code:(NSString **)code;
- (void)accept:(NSString *)header url:(NSURL *)url generation:(NSUInteger)generation;
@end
static BOOL MizarCookieHandles(NSString *action) { return [@[@"configureRequestCookies", @"getRequestCookies", @"setRequestCookie", @"removeRequestCookies"] containsObject:action]; }
static NSString *MizarCookieOrigin(NSURL *url) { NSString *host = url.host.lowercaseString; if ([host containsString:@":"] && ![host hasPrefix:@"["]) host = [NSString stringWithFormat:@"[%@]", host]; NSInteger standard = [url.scheme.lowercaseString isEqual:@"https"] ? 443 : 80; return [NSString stringWithFormat:@"%@://%@%@", url.scheme.lowercaseString, host, url.port && url.port.integerValue != standard ? [@":" stringByAppendingString:url.port.stringValue] : @""]; }
static BOOL MizarCookieKeys(NSDictionary *value, NSArray *allowed) { if (![value isKindOfClass:NSDictionary.class]) return NO; for (NSString *key in value) if (![allowed containsObject:key]) return NO; return YES; }
@implementation MizarRequestCookieStore
- (instancetype)init { if ((self = [super init])) { _origins = [NSMutableSet new]; _hosts = [NSMutableSet new]; _entries = [NSMutableDictionary new]; } return self; }
- (NSURL *)scope:(NSString *)input code:(NSString **)code { if (!self.origins.count) { *code = @"NOT_INITIALIZED"; return nil; } NSURL *url = MizarRequestURL(input); if (!url || ![self.origins containsObject:MizarCookieOrigin(url)]) { *code = @"INVALID_ARGUMENT"; return nil; } return url; }
- (void)purge { double now = NSDate.date.timeIntervalSince1970 * 1000; for (NSString *key in self.entries.allKeys) { id expiry = self.entries[key][@"expiresAt"]; if (expiry != NSNull.null && [expiry doubleValue] <= now) [self.entries removeObjectForKey:key]; } }
- (BOOL)matches:(NSDictionary *)entry url:(NSURL *)url { NSString *host = url.host.lowercaseString, *domain = entry[@"domain"], *encoded = [NSURLComponents componentsWithURL:url resolvingAgainstBaseURL:NO].percentEncodedPath, *path = encoded.length ? encoded : @"/", *scope = entry[@"path"]; BOOL domainMatch = [host isEqual:domain] || ![entry[@"hostOnly"] boolValue] && [host hasSuffix:[@"." stringByAppendingString:domain]]; BOOL pathMatch = [path isEqual:scope] || [path hasPrefix:scope] && ([scope hasSuffix:@"/"] || path.length > scope.length && [path characterAtIndex:scope.length] == '/'); return domainMatch && pathMatch && (![entry[@"secure"] boolValue] || [url.scheme.lowercaseString isEqual:@"https"]); }
- (BOOL)put:(NSDictionary *)entry url:(NSURL *)url code:(NSString **)code {
  NSString *name = entry[@"name"], *value = entry[@"value"], *domain = entry[@"domain"], *path = entry[@"path"], *sameSite = entry[@"sameSite"];
  BOOL hostOnly = [entry[@"hostOnly"] boolValue], secure = [entry[@"secure"] boolValue]; NSString *host = url.host.lowercaseString;
  if (![name isKindOfClass:NSString.class] || !MizarRequestMatches(name, @"\\A[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}\\z") || ![value isKindOfClass:NSString.class] || value.length > 4096 || !MizarRequestMatches(value, @"\\A[\\x21\\x23-\\x2b\\x2d-\\x3a\\x3c-\\x5b\\x5d-\\x7e]*\\z") || ![self.hosts containsObject:domain] || !([host isEqual:domain] || !hostOnly && [host hasSuffix:[@"." stringByAppendingString:domain]]) || ![path isKindOfClass:NSString.class] || ![path hasPrefix:@"/"] || path.length > 1024 || MizarRequestMatches(path, @"[\\x00-\\x20\\x7f;\\\\]") || secure && ![url.scheme.lowercaseString isEqual:@"https"] || sameSite != (id)NSNull.null && ![@[@"strict", @"lax", @"none"] containsObject:sameSite] || [sameSite isEqual:@"none"] && !secure || [name hasPrefix:@"__Secure-"] && !secure || [name hasPrefix:@"__Host-"] && (!secure || !hostOnly || ![path isEqual:@"/"])) { *code = @"INVALID_ARGUMENT"; return NO; }
  [self purge]; NSString *key = [NSString stringWithFormat:@"%@\n%@\n%@", name, domain, path]; id expires = entry[@"expiresAt"];
  if (expires != NSNull.null && [expires doubleValue] <= NSDate.date.timeIntervalSince1970 * 1000) { [self.entries removeObjectForKey:key]; return YES; }
  if (!self.entries[key] && self.entries.count >= 128) { *code = @"RESOURCE_EXHAUSTED"; return NO; } NSUInteger bytes = name.length + value.length; for (NSString *current in self.entries) if (![current isEqual:key]) bytes += [self.entries[current][@"name"] length] + [self.entries[current][@"value"] length]; if (bytes > 32768) { *code = @"RESOURCE_EXHAUSTED"; return NO; } self.entries[key] = [entry copy]; return YES;
}
- (id)invoke:(NSString *)action args:(NSDictionary *)args code:(NSString **)code {
  if ([action isEqual:@"configureRequestCookies"]) {
    NSArray *input = args[@"origins"]; if (!MizarCookieKeys(args, @[@"origins", @"allowInsecureLocalhost"]) || ![input isKindOfClass:NSArray.class] || input.count < 1 || input.count > 16) { *code = @"INVALID_ARGUMENT"; return nil; }
    id insecure = args[@"allowInsecureLocalhost"]; if (insecure && (![insecure isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)insecure) != CFBooleanGetTypeID())) { *code = @"INVALID_ARGUMENT"; return nil; }
    NSMutableSet *origins = [NSMutableSet new], *hosts = [NSMutableSet new];
    for (NSString *value in input) { NSURL *url = MizarRequestURL(value); NSURLComponents *components = url ? [NSURLComponents componentsWithURL:url resolvingAgainstBaseURL:NO] : nil; if (!url || components.query != nil || components.fragment != nil || ![@[@"", @"/"] containsObject:components.path ?: @""] || ![url.scheme.lowercaseString isEqual:@"https"] && !([args[@"allowInsecureLocalhost"] isEqual:@YES] && [@[@"localhost", @"127.0.0.1", @"::1", @"[::1]"] containsObject:url.host.lowercaseString])) { *code = @"INVALID_ARGUMENT"; return nil; } NSString *origin = MizarCookieOrigin(url); if ([origins containsObject:origin]) { *code = @"INVALID_ARGUMENT"; return nil; } [origins addObject:origin]; [hosts addObject:url.host.lowercaseString]; }
    self.origins = origins; self.hosts = hosts; [self.entries removeAllObjects]; self.generation++; return NSNull.null;
  }
  NSURL *url = [self scope:args[@"url"] code:code]; if (!url) return nil;
  if ([action isEqual:@"getRequestCookies"]) { if (!MizarCookieKeys(args, @[@"url"])) { *code = @"INVALID_ARGUMENT"; return nil; } [self purge]; NSMutableArray *result = [NSMutableArray new]; for (NSDictionary *entry in self.entries.allValues) if (![entry[@"httpOnly"] boolValue] && [self matches:entry url:url]) [result addObject:entry]; return result; }
  if ([action isEqual:@"removeRequestCookies"]) { NSString *name = args[@"name"]; if (!MizarCookieKeys(args, @[@"url", @"name"]) || name && (![name isKindOfClass:NSString.class] || !MizarRequestMatches(name, @"\\A[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}\\z"))) { *code = @"INVALID_ARGUMENT"; return nil; } for (NSString *key in self.entries.allKeys) { NSDictionary *entry = self.entries[key]; if ([self matches:entry url:url] && (!name || [name isEqual:entry[@"name"]])) [self.entries removeObjectForKey:key]; } self.generation++; return NSNull.null; }
  if (![action isEqual:@"setRequestCookie"] || !MizarCookieKeys(args, @[@"url", @"name", @"value", @"domain", @"path", @"secure", @"httpOnly", @"expiresAt", @"sameSite"])) { *code = @"INVALID_ARGUMENT"; return nil; }
  for (NSString *field in @[@"secure", @"httpOnly"]) if (args[field] && (![args[field] isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)args[field]) != CFBooleanGetTypeID())) { *code = @"INVALID_ARGUMENT"; return nil; }
  id expiry = args[@"expiresAt"] ?: NSNull.null; if (expiry != NSNull.null && (![expiry isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)expiry) == CFBooleanGetTypeID() || !isfinite([expiry doubleValue]) || floor([expiry doubleValue]) != [expiry doubleValue] || [expiry doubleValue] < 0 || [expiry doubleValue] > 8640000000000000)) { *code = @"INVALID_ARGUMENT"; return nil; }
  NSString *domain = args[@"domain"] ?: url.host; if (![domain isKindOfClass:NSString.class]) { *code = @"INVALID_ARGUMENT"; return nil; } if ([domain hasPrefix:@"."]) domain = [domain substringFromIndex:1];
  NSDictionary *entry = @{ @"name": args[@"name"] ?: NSNull.null, @"value": args[@"value"] ?: NSNull.null, @"domain": domain.lowercaseString, @"path": args[@"path"] ?: @"/", @"secure": args[@"secure"] ?: @NO, @"httpOnly": args[@"httpOnly"] ?: @NO, @"hostOnly": @(args[@"domain"] == nil), @"expiresAt": expiry, @"sameSite": args[@"sameSite"] ?: NSNull.null };
  if (![self put:entry url:url code:code]) return nil; self.generation++; return NSNull.null;
}
- (NSString *)header:(NSURL *)url code:(NSString **)code { if (![self scope:url.absoluteString code:code]) return nil; [self purge]; NSMutableArray *entries = [NSMutableArray new]; for (NSDictionary *entry in self.entries.allValues) if ([self matches:entry url:url]) [entries addObject:entry]; [entries sortUsingComparator:^NSComparisonResult(NSDictionary *a, NSDictionary *b) { return [a[@"path"] length] > [b[@"path"] length] ? NSOrderedAscending : [a[@"path"] length] < [b[@"path"] length] ? NSOrderedDescending : NSOrderedSame; }]; NSMutableArray *parts = [NSMutableArray new]; for (NSDictionary *entry in entries) [parts addObject:[NSString stringWithFormat:@"%@=%@", entry[@"name"], entry[@"value"]]]; NSString *result = [parts componentsJoinedByString:@"; "]; if (result.length > 8192) { *code = @"RESOURCE_EXHAUSTED"; return nil; } return result; }
- (void)accept:(NSString *)header url:(NSURL *)url generation:(NSUInteger)generation {
  if (generation != self.generation || header.length > 8192) return; NSString *code; if (![self scope:url.absoluteString code:&code]) return;
  for (NSHTTPCookie *cookie in [NSHTTPCookie cookiesWithResponseHeaderFields:@{@"Set-Cookie": header} forURL:url]) {
    NSString *domain = cookie.domain.lowercaseString; if ([domain hasPrefix:@"."]) domain = [domain substringFromIndex:1]; BOOL hostOnly = !MizarRequestMatches(header, @"(?i);\\s*domain\\s*="); NSString *sameSite = nil;
    for (NSString *attribute in [header componentsSeparatedByString:@";"]) { NSString *part = [attribute stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet].lowercaseString; if ([part hasPrefix:@"samesite="]) sameSite = [part substringFromIndex:9]; }
    double expiry = cookie.expiresDate.timeIntervalSince1970 * 1000; id expires = cookie.expiresDate ? @(floor(MIN(expiry, NSDate.date.timeIntervalSince1970 * 1000 + 34560000000.0))) : NSNull.null;
    NSString *maximumAge = cookie.properties[NSHTTPCookieMaximumAge]; if ([maximumAge isKindOfClass:NSString.class] && MizarRequestMatches(maximumAge, @"\\A-?[0-9]+\\z")) expires = @(floor(NSDate.date.timeIntervalSince1970 * 1000) + MIN(MAX(maximumAge.doubleValue, 0), 34560000) * 1000);
    NSDictionary *entry = @{ @"name": cookie.name, @"value": cookie.value, @"domain": domain, @"path": cookie.path, @"secure": @(cookie.secure), @"httpOnly": @(cookie.HTTPOnly), @"hostOnly": @(hostOnly), @"expiresAt": expires, @"sameSite": sameSite ?: (id)NSNull.null }; [self put:entry url:url code:&code];
  }
}
@end

// 仅在 stateQueue 上操作。旧会话退役时不取消仍在运行的其他任务。
@interface MizarRequestPool : NSObject
@property(nonatomic, strong) NSURLSession *session;
@property(nonatomic, assign) NSUInteger active;
@property(nonatomic, assign) uint64_t idleSince;
@property(nonatomic, assign) BOOL failed;
@end
@implementation MizarRequestPool
@end

@interface MizarURLSessionPendingRequest : NSObject
@property(nonatomic, copy) NSString *identifier;
@property(nonatomic, strong) NSURL *originalURL;
@property(nonatomic, copy) NSString *method;
@property(nonatomic, strong) NSURLSessionDataTask *task;
@property(nonatomic, strong) NSHTTPURLResponse *response;
@property(nonatomic, strong) NSMutableData *bytes;
@property(nonatomic, strong) dispatch_source_t deadline;
@property(nonatomic, copy) void (^reply)(NSDictionary *result);
@property(nonatomic, copy) NSString *protocolName;
@property(nonatomic, strong) NSNumber *connectMs;
@property(nonatomic, strong) MizarRequestPool *pool;
@property(nonatomic, strong) NSURLSession *ownerSession;
@property(nonatomic, assign) NSUInteger redirects;
@property(nonatomic, assign) BOOL replaySafe;
@property(nonatomic, assign) BOOL streaming;
@property(nonatomic, assign) BOOL conservative;
@property(nonatomic, assign) BOOL ordinaryRead;
@property(nonatomic, assign) BOOL deadlineExceeded;
@property(nonatomic, assign) BOOL binary, managedCookies;
@property(nonatomic, assign) NSUInteger cookieGeneration;
@property(nonatomic, assign) NSUInteger maximum, received, sequence;
@property(nonatomic, copy) void (^streamEvent)(NSDictionary *event);
@end
@implementation MizarURLSessionPendingRequest
@end

// NSURLSession retains its delegate until invalidation. A weak proxy prevents
// that relationship from retaining an abandoned runtime engine indefinitely.
@class MizarURLSessionRequestEngine;
@interface MizarURLSessionRequestDelegate : NSObject <NSURLSessionDataDelegate>
@property(nonatomic, weak) MizarURLSessionRequestEngine *engine;
@end

@interface MizarURLSessionRequestEngine ()
@property(nonatomic, strong) dispatch_queue_t stateQueue;
@property(nonatomic, strong) NSURLSessionConfiguration *configuration;
@property(nonatomic, strong) NSOperationQueue *delegateQueue;
@property(nonatomic, strong) MizarRequestPool *regularPool, *shortPool, *conservativePool;
@property(nonatomic, strong) MizarURLSessionRequestDelegate *delegate;
@property(nonatomic, strong) NSMutableDictionary<NSString *, MizarURLSessionPendingRequest *> *requests;
@property(nonatomic, strong) NSMapTable<NSURLSessionTask *, MizarURLSessionPendingRequest *> *tasks;
@property(nonatomic, assign) BOOL disposed;
@property(nonatomic, strong) MizarRequestCookieStore *cookies;
- (instancetype)initWithConfiguration:(NSURLSessionConfiguration *)configuration;
- (void)receiveResponse:(NSURLResponse *)response task:(NSURLSessionDataTask *)task
             completion:(void (^)(NSURLSessionResponseDisposition disposition))completion;
- (void)receiveData:(NSData *)data task:(NSURLSessionDataTask *)task;
- (void)completeTask:(NSURLSessionTask *)task error:(NSError *)error;
- (void)receiveMetrics:(NSURLSessionTaskMetrics *)metrics task:(NSURLSessionTask *)task;
- (void)redirectTask:(NSURLSessionTask *)task request:(NSURLRequest *)request
         completion:(void (^)(NSURLRequest *request))completion;
@end

@implementation MizarURLSessionRequestDelegate
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task
didReceiveResponse:(NSURLResponse *)response
 completionHandler:(void (^)(NSURLSessionResponseDisposition))completion {
  MizarURLSessionRequestEngine *engine = self.engine;
  if (engine) [engine receiveResponse:response task:task completion:completion];
  else completion(NSURLSessionResponseCancel);
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
  [self.engine receiveData:data task:task];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
  [self.engine completeTask:task error:error];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
didFinishCollectingMetrics:(NSURLSessionTaskMetrics *)metrics {
  [self.engine receiveMetrics:metrics task:task];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request
 completionHandler:(void (^)(NSURLRequest * _Nullable))completion {
  MizarURLSessionRequestEngine *engine = self.engine;
  if (engine) [engine redirectTask:task request:request completion:completion];
  else completion(nil);
}
@end

@implementation MizarURLSessionRequestEngine
+ (BOOL)handles:(NSString *)action {
  return [action isEqual:@"request"] || [action isEqual:@"requestStream"] || [action isEqual:@"requestBinary"] || [action isEqual:@"cancelRequest"] || MizarCookieHandles(action);
}

- (instancetype)init {
  return [self initWithConfiguration:NSURLSessionConfiguration.ephemeralSessionConfiguration];
}

// Internal configuration seam used by Foundation contract tests. It is not a
// framework facade: native hosts construct the default isolated configuration.
- (instancetype)initWithConfiguration:(NSURLSessionConfiguration *)configuration {
  if ((self = [super init])) {
    _stateQueue = dispatch_queue_create("org.mizar.request.state", DISPATCH_QUEUE_SERIAL);
    _requests = [NSMutableDictionary new];
    // taskIdentifier 只在各自 session 内唯一，退役池的迟到回调不能命中新任务。
    _tasks = [NSMapTable mapTableWithKeyOptions:NSPointerFunctionsObjectPointerPersonality
                                  valueOptions:NSPointerFunctionsStrongMemory];
    _cookies = [MizarRequestCookieStore new];
    _delegate = [MizarURLSessionRequestDelegate new]; _delegate.engine = self;
    NSOperationQueue *delegateQueue = [NSOperationQueue new];
    delegateQueue.name = @"org.mizar.request.delegate";
    delegateQueue.maxConcurrentOperationCount = 1;
    delegateQueue.qualityOfService = NSQualityOfServiceUtility;
    // Runtime-private credentials/cookies and cache. Headers explicitly supplied
    // by the caller are retained, but no unrelated app identity is injected.
    configuration = [configuration copy];
    configuration.HTTPCookieStorage = nil; configuration.HTTPShouldSetCookies = NO;
    configuration.URLCredentialStorage = nil;
    configuration.timeoutIntervalForRequest = 60.0;
    configuration.timeoutIntervalForResource = 120.0;
    configuration.HTTPMaximumConnectionsPerHost = 6;
    _configuration = configuration;
    _delegateQueue = delegateQueue;
    _regularPool = [MizarRequestPool new];
    _shortPool = [MizarRequestPool new];
    _conservativePool = [MizarRequestPool new];
    _regularPool.session = [NSURLSession sessionWithConfiguration:configuration delegate:_delegate delegateQueue:delegateQueue];
  }
  return self;
}

// 同一轮集中读取可复用；故障池即便尚有在途任务也不再接收新请求。
- (NSURLSession *)sessionForPool:(MizarRequestPool *)pool {
  uint64_t limit = pool == self.regularPool ? MizarRegularIdleLimit : MizarShortReadIdleLimit;
  if (!pool.session || pool.failed || (!pool.active && pool.idleSince &&
      clock_gettime_nsec_np(CLOCK_MONOTONIC) - pool.idleSince >= limit)) {
    [pool.session finishTasksAndInvalidate];
    pool.session = [NSURLSession sessionWithConfiguration:self.configuration delegate:self.delegate delegateQueue:self.delegateQueue];
    pool.active = 0;
    pool.failed = NO;
    pool.idleSince = 0;
  }
  return pool.session;
}

- (void)finish:(MizarURLSessionPendingRequest *)pending result:(NSDictionary *)result cancel:(BOOL)cancel {
  if (!pending || self.requests[pending.identifier] != pending) return;
  [self.requests removeObjectForKey:pending.identifier];
  [self.tasks removeObjectForKey:pending.task];
  MizarRequestPool *pool = pending.pool;
  // 旧任务完成时不影响已经轮换的新会话；离页取消不代表网络故障。
  if (pool.session == pending.ownerSession) {
    NSString *code = result[@"error"][@"code"];
    if (pending.ordinaryRead && (pending.deadlineExceeded || [code isEqual:@"TIMEOUT"] || [code isEqual:@"NETWORK_ERROR"])) pool.failed = YES;
    if (--pool.active == 0) {
      pool.idleSince = clock_gettime_nsec_np(CLOCK_MONOTONIC);
      if (pool.failed) {
        [pool.session finishTasksAndInvalidate];
        pool.session = nil;
      }
    }
  }
  if (pending.deadline) { dispatch_source_cancel(pending.deadline); pending.deadline = nil; }
  if (cancel) [pending.task cancel];
  void (^reply)(NSDictionary *) = pending.reply; pending.reply = nil;
  pending.bytes = nil; pending.task = nil;
  MizarRequestDeliver(reply, result);
}

- (void)fail:(MizarURLSessionPendingRequest *)pending code:(NSString *)code message:(NSString *)message {
  [self finish:pending result:MizarRequestError(code, message) cancel:YES];
}

- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  // Snapshot the parsed arguments before scheduling; consumers may reuse their
  // mutable dictionaries. Native host JSON decoding already owns nested values.
  NSDictionary *snapshot = [args copy];
  dispatch_async(self.stateQueue, ^{
    if (MizarCookieHandles(action)) { if (self.disposed) { MizarRequestDeliver(reply, MizarRequestError(@"CANCELLED", @"Request runtime disposed.")); return; } NSString *code = nil; id result = [self.cookies invoke:action args:snapshot code:&code]; MizarRequestDeliver(reply, code ? MizarRequestError(code, @"Application Cookie scope rejected.") : @{@"data": result ?: NSNull.null}); return; }
    NSString *identifier = snapshot[@"requestId"];
    if (!MizarRequestIdentifier(identifier)) {
      MizarRequestDeliver(reply, MizarRequestError(@"INVALID_ARGUMENT", @"Invalid request id.")); return;
    }
    if ([action isEqual:@"cancelRequest"]) {
      MizarURLSessionPendingRequest *pending = self.requests[identifier];
      pending.deadlineExceeded = snapshot[@"deadlineExceeded"] == (__bridge id)kCFBooleanTrue;
      [self fail:pending code:@"CANCELLED" message:@"Request cancelled."];
      MizarRequestDeliver(reply, @{@"data":NSNull.null}); return;
    }
    BOOL streaming = [action isEqual:@"requestStream"];
    BOOL binary = [action isEqual:@"requestBinary"];
    if (![action isEqual:@"request"] && !streaming && !binary) {
      MizarRequestDeliver(reply, MizarRequestError(@"UNSUPPORTED", @"Unknown request transport operation.")); return;
    }
    if (self.disposed) { MizarRequestDeliver(reply, MizarRequestError(@"CANCELLED", @"Request runtime disposed.")); return; }
    if (streaming && !self.streamEvent) { MizarRequestDeliver(reply, MizarRequestError(@"UNSUPPORTED", @"Stream event owner is unavailable.")); return; }
    if (self.requests[identifier]) { MizarRequestDeliver(reply, MizarRequestError(@"INVALID_ARGUMENT", @"Request id is already active.")); return; }
    if (self.requests.count >= MizarRequestMaximumActive) {
      MizarRequestDeliver(reply, MizarRequestError(@"RESOURCE_EXHAUSTED", @"Request concurrency limit reached.")); return;
    }
    NSURL *url = MizarRequestURL(snapshot[@"url"]);
    id method = snapshot[@"method"], headers = snapshot[@"headers"], body = snapshot[@"body"], timeout = snapshot[@"timeout"];
    id replaySafeValue = snapshot[@"replaySafe"];
    id conservative = snapshot[@"conservativeTransport"];
    NSNumber *maximum = streaming || binary ? snapshot[@"maxBytes"] : @(MizarRequestMaximumResponseBytes);
    if (![maximum isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)maximum) == CFBooleanGetTypeID() || !isfinite(maximum.doubleValue) || floor(maximum.doubleValue) != maximum.doubleValue || maximum.doubleValue < 1 || maximum.doubleValue > MizarRequestMaximumResponseBytes) { MizarRequestDeliver(reply, MizarRequestError(@"INVALID_ARGUMENT", @"Invalid stream byte quota.")); return; }
    BOOL replaySafe = [replaySafeValue isKindOfClass:NSNumber.class] &&
                      CFGetTypeID((__bridge CFTypeRef)replaySafeValue) == CFBooleanGetTypeID() && [replaySafeValue boolValue];
    NSString *cookieMode = snapshot[@"cookies"]; if (cookieMode && ![@[@"include", @"omit"] containsObject:cookieMode] || binary && ![snapshot[@"bodyEncoding"] isEqual:@"base64"] || !binary && snapshot[@"bodyEncoding"]) { MizarRequestDeliver(reply, MizarRequestError(@"INVALID_ARGUMENT", @"Invalid request byte or Cookie mode.")); return; }
    BOOL managedCookies = [cookieMode isEqual:@"include"];
    if (!url || ![method isKindOfClass:NSString.class] ||
        ![@[@"GET", @"HEAD", @"POST", @"PUT", @"PATCH", @"DELETE", @"OPTIONS"] containsObject:method] ||
        ![headers isKindOfClass:NSDictionary.class] ||
        !(body == NSNull.null || [body isKindOfClass:NSString.class]) ||
        ![timeout isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)timeout) == CFBooleanGetTypeID() ||
        !isfinite([timeout doubleValue]) || [timeout doubleValue] < 0 || [timeout doubleValue] > INT_MAX ||
        floor([timeout doubleValue]) != [timeout doubleValue] ||
        (replaySafeValue && (![replaySafeValue isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)replaySafeValue) != CFBooleanGetTypeID())) ||
        (conservative && conservative != (__bridge id)kCFBooleanTrue && conservative != (__bridge id)kCFBooleanFalse) ||
        (([method isEqual:@"GET"] || [method isEqual:@"HEAD"]) && body != NSNull.null)) {
      MizarRequestDeliver(reply, MizarRequestError(@"INVALID_ARGUMENT", @"Invalid HTTP request arguments.")); return;
    }
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url cachePolicy:NSURLRequestUseProtocolCachePolicy
                                                     timeoutInterval:[timeout doubleValue] > 0 ? [timeout doubleValue] / 1000.0 : 60.0];
    request.HTTPMethod = method; request.HTTPShouldHandleCookies = NO;
    for (id key in headers) {
      id value = headers[key];
      if (![key isKindOfClass:NSString.class] || !MizarRequestMatches(key, @"\\A[!#$%&'*+.^_`|~0-9A-Za-z-]+\\z") ||
          ![value isKindOfClass:NSString.class] || MizarRequestMatches(value, @"[\\x00-\\x1f\\x7f]") ||
          [@[@"host", @"content-length", @"transfer-encoding", @"connection"] containsObject:[key lowercaseString]]) {
        MizarRequestDeliver(reply, MizarRequestError(@"INVALID_ARGUMENT", @"Invalid HTTP headers.")); return;
      }
      [request setValue:value forHTTPHeaderField:key];
    }
    if (body != NSNull.null) {
      if (binary && [body length] > 2796204) { MizarRequestDeliver(reply, MizarRequestError(@"INVALID_ARGUMENT", @"Binary request body exceeds 2 MiB.")); return; }
      NSData *bytes = binary ? [[NSData alloc] initWithBase64EncodedString:body options:0] : [body dataUsingEncoding:NSUTF8StringEncoding];
      if (binary && ([body length] > 2796204 || bytes.length > 2 * 1024 * 1024 || ![[bytes base64EncodedStringWithOptions:0] isEqual:body])) { MizarRequestDeliver(reply, MizarRequestError(@"INVALID_ARGUMENT", @"Invalid bounded binary request body.")); return; }
      if (!bytes) { MizarRequestDeliver(reply, MizarRequestError(@"INVALID_ARGUMENT", @"Request body cannot be encoded.")); return; }
      request.HTTPBody = bytes;
    }
    if (managedCookies) { if ([request valueForHTTPHeaderField:@"Cookie"] != nil) { MizarRequestDeliver(reply, MizarRequestError(@"INVALID_ARGUMENT", @"Cookie header conflicts with private jar.")); return; } NSString *code = nil, *header = [self.cookies header:url code:&code]; if (code) { MizarRequestDeliver(reply, MizarRequestError(code, @"Application Cookie scope rejected.")); return; } if (header.length) [request setValue:header forHTTPHeaderField:@"Cookie"]; }
    MizarURLSessionPendingRequest *pending = [MizarURLSessionPendingRequest new];
    pending.identifier = identifier; pending.originalURL = url; pending.method = method;
    pending.replaySafe = replaySafe;
    pending.binary = binary; pending.managedCookies = managedCookies; pending.cookieGeneration = self.cookies.generation;
    pending.streaming = streaming; pending.maximum = maximum.unsignedIntegerValue; pending.streamEvent = streaming ? self.streamEvent : nil;
    pending.reply = reply; pending.bytes = [NSMutableData new];
    @try {
      pending.ordinaryRead = replaySafe && !streaming && !binary && !managedCookies &&
                             ([method isEqual:@"GET"] || [method isEqual:@"HEAD"]);
      BOOL secure = [url.scheme.lowercaseString isEqual:@"https"];
      BOOL eligible = pending.ordinaryRead && secure;
      // 仅已明确只读的 HTTPS 查询参与 Rust 调度；保留原有 HTTP 短读池语义。
      int32_t plan = eligible ? MizarReadPlan([conservative boolValue], [timeout intValue]) : -1;
      int32_t pool = plan < 0 ? 0 : (plan & 3);
      BOOL shortRead = pool ? pool == 2 :
                       pending.ordinaryRead && [timeout integerValue] > 0 && [timeout integerValue] <= 10000;
      pending.conservative = pool ? pool == 3 : eligible && [conservative boolValue];
      pending.pool = pending.conservative ? self.conservativePool : (shortRead ? self.shortPool : self.regularPool);
      // 正常 HTTPS 包括短读均允许系统竞速；保守期撤销 H3 假定，不禁止系统自行协商。
      if (@available(iOS 14.5, macOS 11.3, *)) {
        if (secure && !pending.conservative) request.assumesHTTP3Capable = YES;
        else request.assumesHTTP3Capable = NO;
      }
      pending.ownerSession = [self sessionForPool:pending.pool];
      pending.task = [pending.ownerSession dataTaskWithRequest:request];
      if (!pending.task) { MizarRequestDeliver(reply, MizarRequestError(@"NETWORK_ERROR", @"Unable to create request task.")); return; }
      pending.pool.active++;
      pending.pool.idleSince = 0;
      self.requests[identifier] = pending; [self.tasks setObject:pending forKey:pending.task];
      if ([timeout doubleValue] > 0) {
        dispatch_source_t deadline = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, self.stateQueue);
        pending.deadline = deadline;
        dispatch_source_set_timer(deadline, dispatch_time(DISPATCH_TIME_NOW, (int64_t)([timeout doubleValue] * NSEC_PER_MSEC)), DISPATCH_TIME_FOREVER, NSEC_PER_MSEC);
        __weak typeof(self) weakSelf = self; __weak MizarURLSessionPendingRequest *weakPending = pending;
        dispatch_source_set_event_handler(deadline, ^{ [weakSelf fail:weakPending code:@"TIMEOUT" message:@"Request deadline exceeded."]; });
        dispatch_resume(deadline);
      }
      [pending.task resume];
    } @catch (__unused NSException *exception) {
      if (self.requests[identifier] == pending) [self fail:pending code:@"NETWORK_ERROR" message:@"Unable to start request task."];
      else MizarRequestDeliver(reply, MizarRequestError(@"NETWORK_ERROR", @"Unable to start request task."));
    }
  });
}

- (void)receiveResponse:(NSURLResponse *)response task:(NSURLSessionDataTask *)task
             completion:(void (^)(NSURLSessionResponseDisposition))completion {
  dispatch_async(self.stateQueue, ^{
    MizarURLSessionPendingRequest *pending = [self.tasks objectForKey:task];
    if (!pending) { completion(NSURLSessionResponseCancel); return; }
    if (![response isKindOfClass:NSHTTPURLResponse.class]) {
      [self fail:pending code:@"NETWORK_ERROR" message:@"Server did not return an HTTP response."];
      completion(NSURLSessionResponseCancel); return;
    }
    // A HEAD response may advertise a large resource without returning a body.
    if (![pending.method isEqual:@"HEAD"] && response.expectedContentLength > (long long)pending.maximum) {
      [self fail:pending code:@"RESOURCE_EXHAUSTED" message:@"Response exceeds its byte limit."];
      completion(NSURLSessionResponseCancel); return;
    }
    pending.response = (NSHTTPURLResponse *)response;
    if (pending.managedCookies) for (id key in pending.response.allHeaderFields) if ([[key description].lowercaseString isEqual:@"set-cookie"]) [self.cookies accept:[pending.response.allHeaderFields[key] description] url:pending.response.URL generation:pending.cookieGeneration];
    if (pending.streaming) {
      NSMutableDictionary *event = [[self streamMetadata:pending] mutableCopy]; event[@"requestId"] = pending.identifier; event[@"kind"] = @"headers";
      [self publishStream:pending event:event];
    }
    completion(NSURLSessionResponseAllow);
  });
}

- (void)receiveData:(NSData *)data task:(NSURLSessionDataTask *)task {
  dispatch_async(self.stateQueue, ^{
    MizarURLSessionPendingRequest *pending = [self.tasks objectForKey:task];
    if (!pending) return;
    if (data.length > pending.maximum - pending.received) {
      [self fail:pending code:@"RESOURCE_EXHAUSTED" message:@"Response exceeds its byte limit."]; return;
    }
    if (!pending.streaming) { pending.received += data.length; [pending.bytes appendData:data]; }
    else for (NSUInteger offset = 0; offset < data.length; offset += 32768) {
      NSUInteger length = MIN((NSUInteger)32768, data.length - offset); pending.received += length;
      NSDictionary *event = @{@"requestId":pending.identifier, @"kind":@"chunk", @"sequence":@(++pending.sequence), @"receivedBytes":@(pending.received), @"base64":[[data subdataWithRange:NSMakeRange(offset, length)] base64EncodedStringWithOptions:0]};
      [self publishStream:pending event:event];
    }
  });
}

- (void)receiveMetrics:(NSURLSessionTaskMetrics *)metrics task:(NSURLSessionTask *)task {
  dispatch_async(self.stateQueue, ^{
    MizarURLSessionPendingRequest *pending = [self.tasks objectForKey:task];
    for (NSURLSessionTaskTransactionMetrics *transaction in metrics.transactionMetrics.reverseObjectEnumerator) {
      if (!transaction.networkProtocolName.length) continue;
      pending.protocolName = transaction.networkProtocolName;
      if (!transaction.isReusedConnection && transaction.connectStartDate && transaction.connectEndDate) {
        double ms = [transaction.connectEndDate timeIntervalSinceDate:transaction.connectStartDate] * 1000;
        if (isfinite(ms) && ms >= 0 && ms <= INT_MAX) pending.connectMs = @(llround(ms));
      }
      break;
    }
  });
}

- (void)redirectTask:(NSURLSessionTask *)task request:(NSURLRequest *)request
         completion:(void (^)(NSURLRequest * _Nullable))completion {
  dispatch_async(self.stateQueue, ^{
    MizarURLSessionPendingRequest *pending = [self.tasks objectForKey:task];
    if (!pending) { completion(nil); return; }
    // A GET can trigger a business write. Following Location requires an
    // explicit read-only effect from the facade, never a method-name guess.
    // Reject cross-origin authentication/header forwarding and body replay.
    if (pending.streaming || pending.managedCookies || !pending.replaySafe || ![@[@"GET", @"HEAD"] containsObject:pending.method] ||
        !MizarRequestSameOrigin(pending.originalURL, request.URL) || ++pending.redirects > 5) {
      [self fail:pending code:@"NETWORK_ERROR" message:@"Request redirect rejected by transport policy."];
      completion(nil); return;
    }
    completion(request);
  });
}

- (void)completeTask:(NSURLSessionTask *)task error:(NSError *)error {
  dispatch_async(self.stateQueue, ^{
    MizarURLSessionPendingRequest *pending = [self.tasks objectForKey:task];
    if (!pending) return;
    if (error || !pending.response) {
      NSString *code = error.code == NSURLErrorTimedOut ? @"TIMEOUT" : (error.code == NSURLErrorCancelled ? @"CANCELLED" : @"NETWORK_ERROR");
      [self fail:pending code:code message:@"HTTP transport failed."]; return;
    }
    if (pending.streaming) {
      NSMutableDictionary *data = [[self streamMetadata:pending] mutableCopy]; data[@"receivedBytes"] = @(pending.received);
      [self finish:pending result:@{@"data":data} cancel:NO]; return;
    }
    NSMutableDictionary<NSString *, NSString *> *headers = [NSMutableDictionary new];
    [pending.response.allHeaderFields enumerateKeysAndObjectsUsingBlock:^(id key, id value, BOOL *stop) {
      NSString *name = [key description].lowercaseString;
      if (pending.managedCookies && [name isEqual:@"set-cookie"]) return;
      if (name.length) headers[name] = [value description];
    }];
    NSString *body = pending.binary ? [pending.bytes base64EncodedStringWithOptions:0] : [[NSString alloc] initWithData:pending.bytes encoding:NSUTF8StringEncoding];
    if (!body) body = [[NSString alloc] initWithData:pending.bytes encoding:NSISOLatin1StringEncoding];
    NSMutableDictionary *transport = [@{@"backend":@"urlsession", @"protocol":pending.protocolName ?: (id)NSNull.null} mutableCopy];
    if (pending.conservative) transport[@"conservative"] = @YES;
    if (pending.connectMs) transport[@"connectMs"] = pending.connectMs;
    NSMutableDictionary *data = [@{ @"statusCode":@(pending.response.statusCode), @"body":body ?: @"", @"headers":headers, @"transport":transport } mutableCopy];
    if (pending.binary) data[@"receivedBytes"] = @(pending.received); NSDictionary *result = @{@"data": data};
    [self finish:pending result:result cancel:NO];
  });
}

- (NSDictionary *)streamMetadata:(MizarURLSessionPendingRequest *)pending {
  NSMutableDictionary *headers = [NSMutableDictionary new];
  for (id key in pending.response.allHeaderFields) { NSString *name = [key description].lowercaseString; if (pending.managedCookies && [name isEqual:@"set-cookie"]) continue; headers[name] = [pending.response.allHeaderFields[key] description]; }
  return @{@"statusCode":@(pending.response.statusCode), @"headers":headers, @"transport":@{@"backend":@"urlsession", @"protocol":pending.protocolName ?: (id)NSNull.null}};
}
- (void)publishStream:(MizarURLSessionPendingRequest *)pending event:(NSDictionary *)event {
  void (^emit)(NSDictionary *) = pending.streamEvent;
  if (emit) dispatch_async(dispatch_get_main_queue(), ^{ @try { emit(event); } @catch (__unused NSException *error) {} });
}

- (void)dispose {
  dispatch_async(self.stateQueue, ^{
    if (self.disposed) return;
    self.disposed = YES;
    for (MizarURLSessionPendingRequest *pending in self.requests.allValues) {
      [self fail:pending code:@"CANCELLED" message:@"Request runtime disposed."];
    }
    for (MizarRequestPool *pool in @[self.regularPool, self.shortPool, self.conservativePool]) {
      [pool.session invalidateAndCancel]; pool.session = nil;
    }
    self.delegate.engine = nil;
    [self.cookies.entries removeAllObjects]; [self.cookies.origins removeAllObjects]; [self.cookies.hosts removeAllObjects]; self.cookies.generation++;
  });
}

- (void)dealloc {
  // Host disposal also settles owned callbacks. This last-resort invalidation
  // stops transport even when an embedding application omits runtime teardown.
  // Retired sessions can still own tasks and are no longer in the active pools.
  for (MizarURLSessionPendingRequest *pending in _requests.allValues) [pending.task cancel];
  [_regularPool.session invalidateAndCancel];
  [_shortPool.session invalidateAndCancel];
  [_conservativePool.session invalidateAndCancel];
}
@end
