#import <Foundation/Foundation.h>
#import <time.h>
#import "../MizarURLSessionRequestEngine.h"

// Runs the actual production URLSession engine against an in-process
// NSURLProtocol transport. No commerce endpoint, account or device is touched.
// This is lifecycle/policy evidence, not TLS/HTTP3 or real-device acceptance.
@interface MizarURLSessionRequestEngine (TestInternals)
- (instancetype)initWithConfiguration:(NSURLSessionConfiguration *)configuration;
- (void)redirectTask:(NSURLSessionTask *)task request:(NSURLRequest *)request
         completion:(void (^)(NSURLRequest * _Nullable))completion;
@end

static void Check(BOOL condition, NSString *message) {
  if (!condition) { fprintf(stderr, "%s\n", message.UTF8String); exit(1); }
}
static NSString *WaitContext = @"initialization";
static void WaitUntil(BOOL (^ready)(void)) {
  NSDate *limit = [NSDate dateWithTimeIntervalSinceNow:4];
  while (!ready() && limit.timeIntervalSinceNow > 0) {
    [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.005]];
  }
  Check(ready(), [NSString stringWithFormat:@"Timed out waiting for Foundation test: %@.", WaitContext]);
}
static void Pump(NSTimeInterval seconds) {
  NSDate *end = [NSDate dateWithTimeIntervalSinceNow:seconds];
  while (end.timeIntervalSinceNow > 0) [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.005]];
}

@interface MizarFixtureProtocol : NSURLProtocol
@end
static NSUInteger StoppedTasks = 0;
static NSUInteger LostRequests = 0;
static __weak MizarFixtureProtocol *HeldResponse;
@implementation MizarFixtureProtocol
+ (BOOL)canInitWithRequest:(NSURLRequest *)request { return [request.URL.host isEqual:@"fixture.invalid"]; }
+ (NSURLRequest *)canonicalRequestForRequest:(NSURLRequest *)request { return request; }
- (void)startLoading {
  NSString *path = self.request.URL.path;
  if ([path isEqual:@"/lost"]) {
    @synchronized(MizarFixtureProtocol.class) { LostRequests++; }
    [self.client URLProtocol:self didFailWithError:[NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorCannotConnectToHost userInfo:nil]];
    return;
  }
  if ([path isEqual:@"/stall"]) return;
  NSDictionary *headers = @{@"X-Fixture":@"actual-session", @"Content-Type":@"text/plain; charset=utf-8"};
  NSInteger status = [path isEqual:@"/status"] ? 503 : ([path isEqual:@"/empty"] ? 204 : 200);
  if ([path isEqual:@"/advertised"] || [path isEqual:@"/head"]) headers = @{@"Content-Length":@"33554432"};
  if ([path isEqual:@"/cookie"]) headers = @{@"Set-Cookie":@"secret=hidden; HttpOnly; Secure; Path=/"};
  NSHTTPURLResponse *response = [[NSHTTPURLResponse alloc] initWithURL:self.request.URL statusCode:status HTTPVersion:@"HTTP/1.1" headerFields:headers];
  [self.client URLProtocol:self didReceiveResponse:response cacheStoragePolicy:NSURLCacheStorageNotAllowed];
  if ([path isEqual:@"/held"]) {
    @synchronized(MizarFixtureProtocol.class) { HeldResponse = self; }
    return;
  }
  if ([path isEqual:@"/slowbody"]) {
    [self.client URLProtocol:self didLoadData:[@"partial" dataUsingEncoding:NSUTF8StringEncoding]]; return;
  }
  if ([path isEqual:@"/overflow"]) {
    [self.client URLProtocol:self didLoadData:[NSMutableData dataWithLength:16 * 1024 * 1024]];
    [self.client URLProtocol:self didLoadData:[NSData dataWithBytes:"!" length:1]];
  } else if ([path isEqual:@"/binary"]) {
    NSData *body = self.request.HTTPBody;
    if (!body && self.request.HTTPBodyStream) { NSInputStream *stream = self.request.HTTPBodyStream; [stream open]; NSMutableData *input = [NSMutableData new]; uint8_t buffer[64]; NSInteger count; while ((count = [stream read:buffer maxLength:64]) > 0) [input appendBytes:buffer length:(NSUInteger)count]; [stream close]; body = input; }
    Check([body isEqual:[NSData dataWithBytes:"\x00\xff\x80" length:3]], @"Real URLSession body must preserve binary octets.");
    [self.client URLProtocol:self didLoadData:[NSData dataWithBytes:"\xfe\x00\x81" length:3]];
  } else if ([path isEqual:@"/echo-cookie"]) {
    NSString *cookie = [self.request valueForHTTPHeaderField:@"Cookie"] ?: @"";
    [self.client URLProtocol:self didLoadData:[cookie dataUsingEncoding:NSUTF8StringEncoding]];
  } else if (![path isEqual:@"/head"] && ![path isEqual:@"/empty"] && ![path isEqual:@"/advertised"]) {
    NSData *body = [path isEqual:@"/latin1"] ? [NSData dataWithBytes:"\xe9" length:1] : [@"{\"ok\":true}" dataUsingEncoding:NSUTF8StringEncoding];
    [self.client URLProtocol:self didLoadData:body];
  }
  [self.client URLProtocolDidFinishLoading:self];
}
- (void)stopLoading { @synchronized(MizarFixtureProtocol.class) { StoppedTasks++; } }
@end

static MizarURLSessionRequestEngine *Engine(void) {
  NSURLSessionConfiguration *config = NSURLSessionConfiguration.ephemeralSessionConfiguration;
  config.protocolClasses = @[MizarFixtureProtocol.class];
  return [[MizarURLSessionRequestEngine alloc] initWithConfiguration:config];
}
static NSDictionary *Args(NSString *identifier, NSString *path, NSString *method, NSInteger timeout) {
  return @{@"requestId":identifier, @"url":[@"https://fixture.invalid" stringByAppendingString:path],
    @"method":method, @"headers":@{}, @"body":NSNull.null, @"timeout":@(timeout)};
}
static NSDictionary *Call(MizarURLSessionRequestEngine *engine, NSString *action, NSDictionary *args) {
  WaitContext = [NSString stringWithFormat:@"%@ / %@", action, args[@"requestId"]];
  __block NSDictionary *result = nil; __block NSUInteger replies = 0;
  [engine invoke:action args:args reply:^(NSDictionary *value) {
    Check(NSThread.isMainThread, @"Callbacks must be dispatched to the main thread.");
    replies++; result = value;
  }];
  WaitUntil(^BOOL { return result != nil; });
  Check(replies == 1, @"Operation must settle once."); return result;
}
static NSUInteger ActiveCount(MizarURLSessionRequestEngine *engine) {
  __block NSUInteger count = 0;
  dispatch_queue_t queue = [engine valueForKey:@"stateQueue"];
  dispatch_sync(queue, ^{ count = [[engine valueForKey:@"requests"] count]; }); return count;
}
static NSURLSessionTask *TaskFor(MizarURLSessionRequestEngine *engine, NSString *identifier) {
  __block NSURLSessionTask *task = nil;
  dispatch_queue_t queue = [engine valueForKey:@"stateQueue"];
  dispatch_sync(queue, ^{ task = [[[engine valueForKey:@"requests"] objectForKey:identifier] valueForKey:@"task"]; }); return task;
}
static NSUInteger StopCount(void) { @synchronized(MizarFixtureProtocol.class) { return StoppedTasks; } }

static NSMutableDictionary *Read(NSString *identifier, NSString *path, NSString *method, NSInteger timeout) {
  NSMutableDictionary *args = [Args(identifier, path, method, timeout) mutableCopy];
  args[@"replaySafe"] = @YES;
  return args;
}

static void TestIdleSessionRenewal(void) {
  MizarURLSessionRequestEngine *owner = Engine();
  dispatch_queue_t queue = [owner valueForKey:@"stateQueue"];
  NSURLSession *first = [owner valueForKeyPath:@"regularPool.session"];
  Check(Call(owner, @"request", Args(@"open", @"/ok", @"GET", 10000))[@"data"] != nil, @"Initial ordinary read.");
  Check(Call(owner, @"request", Args(@"near", @"/ok", @"POST", 10000))[@"data"] != nil &&
        [owner valueForKeyPath:@"regularPool.session"] == first, @"Consecutive requests reuse their session.");
  __block NSUInteger cancelled = 0;
  void (^checkCancel)(NSDictionary *) = ^(NSDictionary *result) {
    Check([result[@"error"][@"code"] isEqual:@"CANCELLED"], @"Pending task cancelled once by the owner.");
    cancelled++;
  };
  [owner invoke:@"request" args:Args(@"regular", @"/stall", @"POST", 0) reply:checkCancel];
  [owner invoke:@"request" args:Read(@"short", @"/stall", @"GET", 10000) reply:checkCancel];
  WaitUntil(^BOOL { return ActiveCount(owner) == 2; });
  NSURLSessionTask *held = TaskFor(owner, @"regular"), *other = TaskFor(owner, @"short");
  void (^age)(void) = ^{
    dispatch_sync(queue, ^{
      [owner setValue:@(clock_gettime_nsec_np(CLOCK_MONOTONIC) - 21 * NSEC_PER_SEC) forKeyPath:@"regularPool.idleSince"];
    });
  };
  age();
  Check(Call(owner, @"request", Args(@"during", @"/ok", @"GET", 10000))[@"data"] != nil &&
        [owner valueForKeyPath:@"regularPool.session"] == first && TaskFor(owner, @"regular") == held, @"Never retire a busy session.");
  Call(owner, @"cancelRequest", @{@"requestId":@"regular"});
  WaitUntil(^BOOL { return cancelled == 1; });
  age();
  Check(Call(owner, @"request", Args(@"next", @"/ok", @"POST", 10000))[@"data"] != nil &&
        [owner valueForKeyPath:@"regularPool.session"] != first, @"Retire an idle connection before dispatching the next operation.");
  Check(TaskFor(owner, @"short") == other, @"Ordinary session renewal must leave short reads intact.");
  [owner dispose]; WaitUntil(^BOOL { return cancelled == 2; });
}

static void TestReadSessions(void) {
  MizarURLSessionRequestEngine *owner = Engine();
  dispatch_queue_t queue = [owner valueForKey:@"stateQueue"];
  NSURLSession *(^pool)(void) = ^{
    __block NSURLSession *session;
    dispatch_sync(queue, ^{ session = [owner valueForKeyPath:@"shortPool.session"]; });
    return session;
  };
  __block NSUInteger cancelled = 0;
  void (^checkCancel)(NSDictionary *) = ^(NSDictionary *result) {
    Check([result[@"error"][@"code"] isEqual:@"CANCELLED"], @"Cancellation reaches only its request.");
    cancelled++;
  };
  WaitContext = @"concurrent ordinary and short read tasks";
  [owner invoke:@"request" args:Args(@"normal", @"/stall", @"GET", 6000) reply:checkCancel];
  WaitUntil(^BOOL { return ActiveCount(owner) == 1; });
  Check(pool() == nil, @"An undeclared GET cannot create a short-read pool.");
  NSURLSessionTask *normal = TaskFor(owner, @"normal");
  [owner invoke:@"request" args:Read(@"short", @"/stall", @"GET", 6000) reply:checkCancel];
  WaitUntil(^BOOL { return ActiveCount(owner) == 2; });
  NSURLSession *first = pool();
  Check(first && first != [owner valueForKeyPath:@"regularPool.session"], @"Explicit short reads must have their own session.");
  Check(TaskFor(owner, @"short") != normal, @"Tasks in distinct sessions must have independent identities.");
  if (@available(iOS 14.5, macOS 11.3, *)) {
    Check(normal.originalRequest.assumesHTTP3Capable && TaskFor(owner, @"short").originalRequest.assumesHTTP3Capable,
          @"Healthy HTTPS reads also permit URLSession's QUIC race.");
  }
  Call(owner, @"cancelRequest", @{@"requestId":@"short"});
  WaitUntil(^BOOL { return cancelled == 1; });
  Check(TaskFor(owner, @"normal") == normal && pool() == first, @"Page cancellation must preserve other requests and a healthy pool.");
  Check([Call(owner, @"request", Read(@"head", @"/head", @"HEAD", 10000))[@"data"][@"statusCode"] isEqual:@200] &&
        pool() == first, @"A fast HEAD can reuse a recent session.");
  dispatch_sync(queue, ^{
    [owner setValue:@(clock_gettime_nsec_np(CLOCK_MONOTONIC) - 4 * NSEC_PER_SEC) forKeyPath:@"shortPool.idleSince"];
  });
  for (NSDictionary *args in @[Read(@"long", @"/ok", @"GET", 10001), Read(@"zero", @"/ok", @"GET", 0), Read(@"post", @"/ok", @"POST", 6000)]) {
    Check(Call(owner, @"request", args)[@"data"] != nil && pool() == first, @"Non-short reads and writes must not touch the idle pool.");
  }
  Check(Call(owner, @"request", Read(@"fresh", @"/ok", @"GET", 6000))[@"data"] != nil && pool() != first,
        @"The first read after a long idle must renew the session.");
  NSURLSession *second = pool();
  __block NSUInteger completed = 0;
  [owner invoke:@"request" args:Read(@"held", @"/held", @"GET", 6000) reply:^(NSDictionary *result) {
    Check([result[@"data"][@"statusCode"] isEqual:@200], @"A peer timeout must not cancel a healthy request.");
    completed++;
  }];
  WaitContext = @"concurrent short read response";
  WaitUntil(^BOOL { @synchronized(MizarFixtureProtocol.class) { return HeldResponse != nil; } });
  Check([Call(owner, @"request", Read(@"expire", @"/stall", @"GET", 50))[@"error"][@"code"] isEqual:@"TIMEOUT"],
        @"Each short read retains its own deadline.");
  Check(pool() == second && ActiveCount(owner) == 2, @"Do not invalidate a busy pool.");
  MizarFixtureProtocol *held;
  @synchronized(MizarFixtureProtocol.class) { held = HeldResponse; }
  [held.client URLProtocolDidFinishLoading:held];
  WaitUntil(^BOOL { return completed == 1; });
  Check(pool() == nil && TaskFor(owner, @"normal") == normal, @"A prior timeout must retire the pool once idle.");
  Check(Call(owner, @"request", Read(@"retry", @"/ok", @"GET", 6000))[@"data"] != nil && pool() != second,
        @"A subsequent manual retry must start with a fresh session.");
  [owner invoke:@"request" args:Read(@"js-deadline", @"/stall", @"GET", 6000) reply:checkCancel];
  WaitUntil(^BOOL { return ActiveCount(owner) == 2; });
  Call(owner, @"cancelRequest", @{@"requestId":@"js-deadline", @"deadlineExceeded":@YES});
  WaitUntil(^BOOL { return cancelled == 2; });
  Check(pool() == nil, @"The core deadline can cancel before the native timer and must also retire the short session.");
  [owner dispose];
  WaitUntil(^BOOL { return cancelled == 3; });
  Pump(0.06);
  Check(ActiveCount(owner) == 0 && pool() == nil && completed == 1 && cancelled == 3, @"No late callbacks or pools after disposal.");
}

static void TestWeakNetworkRecovery(void) {
  MizarURLSessionRequestEngine *owner = Engine();
  dispatch_queue_t queue = [owner valueForKey:@"stateQueue"];
  NSURLSession *(^pool)(NSString *) = ^(NSString *name) {
    __block NSURLSession *session;
    dispatch_sync(queue, ^{ session = [[owner valueForKey:name] valueForKey:@"session"]; });
    return session;
  };
  NSURLSession *regular = pool(@"regularPool");
  __block NSUInteger completed = 0;
  [owner invoke:@"request" args:Read(@"peer", @"/stall", @"GET", 6000) reply:^(NSDictionary *result) {
    Check([result[@"error"][@"code"] isEqual:@"CANCELLED"], @"The peer remains live until explicitly cancelled.");
    completed++;
  }];
  WaitContext = @"weak network / healthy pool";
  WaitUntil(^BOOL { return TaskFor(owner, @"peer") != nil; });
  NSURLSession *previous = pool(@"shortPool");
  Check([Call(owner, @"request", Read(@"lost", @"/lost", @"GET", 6000))[@"error"][@"code"] isEqual:@"NETWORK_ERROR"],
        @"A connection failure does not trigger a second native request.");
  NSMutableDictionary *safe = Read(@"fallback", @"/stall", @"GET", 6000);
  safe[@"conservativeTransport"] = @YES;
  [owner invoke:@"request" args:safe reply:^(NSDictionary *result) {
    Check([result[@"error"][@"code"] isEqual:@"CANCELLED"], @"The conservative task has an independent lifetime.");
    completed++;
  }];
  WaitContext = @"weak network / isolated session";
  WaitUntil(^BOOL { return TaskFor(owner, @"fallback") != nil; });
  NSURLSession *conservative = pool(@"conservativePool");
  Check(conservative && conservative != regular && conservative != previous, @"Conservative reads never reuse an old session.");
  if (@available(iOS 14.5, macOS 11.3, *)) {
    Check(!TaskFor(owner, @"fallback").originalRequest.assumesHTTP3Capable &&
          TaskFor(owner, @"peer").originalRequest.assumesHTTP3Capable, @"Only the fallback withdraws speculative H3.");
  }
  NSMutableDictionary *head = Read(@"head", @"/head", @"HEAD", 15000);
  head[@"conservativeTransport"] = @YES;
  NSDictionary *meta = Call(owner, @"request", head)[@"data"][@"transport"];
  Check([meta[@"conservative"] isEqual:@YES] && pool(@"conservativePool") == conservative, @"HEAD and long reads share the fallback pool.");
  Check(meta[@"connectMs"] == nil, @"In-process fixtures cannot invent connection metrics.");
  NSMutableDictionary *expire = Read(@"expire", @"/slowbody", @"GET", 80);
  expire[@"conservativeTransport"] = @YES;
  Check([Call(owner, @"request", expire)[@"error"][@"code"] isEqual:@"TIMEOUT"], @"A partial body cannot escape its deadline.");
  Check(Call(owner, @"request", head)[@"data"] && pool(@"conservativePool") != conservative, @"Do not reuse a failed conservative session.");
  Check(Call(owner, @"request", Read(@"probe", @"/ok", @"GET", 6000))[@"data"][@"transport"][@"conservative"] == nil &&
        pool(@"shortPool") && pool(@"shortPool") != previous, @"Recovery uses a fresh normal pool even while its old peer remains live.");
  Check(ActiveCount(owner) == 2 && completed == 0, @"Pool renewal must not cancel concurrent requests.");
  NSURLSession *recovered = pool(@"shortPool");
  Call(owner, @"cancelRequest", @{@"requestId":@"peer"});
  Call(owner, @"cancelRequest", @{@"requestId":@"fallback"});
  WaitUntil(^BOOL { return completed == 2; });
  Check(pool(@"shortPool") == recovered && pool(@"regularPool") == regular, @"Retired tasks cannot disturb new pools.");
  for (NSString *method in @[@"GET", @"POST"]) {
    NSMutableDictionary *write = [Args(@"write", @"/lost", method, 500) mutableCopy];
    write[@"conservativeTransport"] = @YES;
    if ([method isEqual:@"POST"]) write[@"replaySafe"] = @YES;
    Check([Call(owner, @"request", write)[@"error"][@"code"] isEqual:@"NETWORK_ERROR"], @"Writes surface failure without retrying.");
    write[@"url"] = @"https://fixture.invalid/ok";
    Check(Call(owner, @"request", write)[@"data"][@"transport"][@"conservative"] == nil, @"A hint cannot opt an unsafe request into fallback.");
  }
  @synchronized(MizarFixtureProtocol.class) { Check(LostRequests == 3, @"Each failing request was dispatched exactly once."); }
  head[@"conservativeTransport"] = @1;
  Check([Call(owner, @"request", head)[@"error"][@"code"] isEqual:@"INVALID_ARGUMENT"], @"Only a boolean selects the conservative transport.");
  [owner dispose];
  WaitUntil(^BOOL { return pool(@"conservativePool") == nil && pool(@"regularPool") == nil && pool(@"shortPool") == nil; });
}

int main(void) {
  @autoreleasepool {
    TestWeakNetworkRecovery();
    TestReadSessions();
    TestIdleSessionRenewal();
    MizarURLSessionRequestEngine *engine = Engine();
    NSDictionary *ok = Call(engine, @"request", Args(@"ok", @"/ok", @"GET", 500));
    Check([ok[@"data"][@"statusCode"] isEqual:@200], @"Successful HTTP status must be preserved.");
    Check([ok[@"data"][@"body"] isEqual:@"{\"ok\":true}"], @"Text response must be retained.");
    Check([ok[@"data"][@"headers"][@"x-fixture"] isEqual:@"actual-session"], @"Response header names must be normalized.");
    Check([ok[@"data"][@"transport"][@"backend"] isEqual:@"urlsession"], @"Backend must describe the actual engine.");
    Check(ok[@"data"][@"transport"][@"protocol"] == NSNull.null, @"A protocol without metrics must be unknown, not guessed HTTP3.");
    NSMutableDictionary *binary = [Args(@"binary", @"/binary", @"POST", 500) mutableCopy]; binary[@"body"] = @"AP+A"; binary[@"bodyEncoding"] = @"base64"; binary[@"maxBytes"] = @8;
    NSDictionary *binaryResult = Call(engine, @"requestBinary", binary); Check([binaryResult[@"data"][@"body"] isEqual:@"/gCB"] && [binaryResult[@"data"][@"receivedBytes"] isEqual:@3], @"Binary response must preserve non-UTF8 octets and measured bytes.");
    Check([Call(engine, @"getRequestCookies", @{@"url":@"https://fixture.invalid/"})[@"error"][@"code"] isEqual:@"NOT_INITIALIZED"], @"Cookie jar requires explicit application origins.");
    Check(Call(engine, @"configureRequestCookies", @{@"origins":@[@"https://fixture.invalid"]})[@"data"] == NSNull.null, @"Cookie origin configuration must succeed.");
    Check(Call(engine, @"setRequestCookie", @{@"url":@"https://fixture.invalid/", @"name":@"public", @"value":@"a", @"path":@"/", @"secure":@YES})[@"data"] == NSNull.null, @"Manual application Cookie must be stored.");
    NSMutableDictionary *cookie = [Args(@"cookie", @"/cookie", @"GET", 500) mutableCopy]; cookie[@"cookies"] = @"include";
    Check(Call(engine, @"request", cookie)[@"data"][@"headers"][@"set-cookie"] == nil, @"Private Set-Cookie must not expose protected session values to JS.");
    NSArray *visible = Call(engine, @"getRequestCookies", @{@"url":@"https://fixture.invalid/"})[@"data"]; Check(visible.count == 1 && [visible[0][@"name"] isEqual:@"public"], @"HttpOnly server cookie must remain invisible.");
    NSURLSession *oldCookieSession = [engine valueForKeyPath:@"regularPool.session"];
    dispatch_sync((dispatch_queue_t)[engine valueForKey:@"stateQueue"], ^{
      [engine setValue:@(clock_gettime_nsec_np(CLOCK_MONOTONIC) - 16 * NSEC_PER_SEC) forKeyPath:@"regularPool.idleSince"];
    });
    cookie[@"requestId"] = @"echo-cookie"; cookie[@"url"] = @"https://fixture.invalid/echo-cookie"; NSString *sent = Call(engine, @"request", cookie)[@"data"][@"body"]; Check([sent containsString:@"public=a"] && [sent containsString:@"secret=hidden"], @"Actual URLSession request must carry scoped HttpOnly cookies without JS extraction.");
    Check([Call(engine, @"setRequestCookie", @{@"url":@"https://fixture.invalid/", @"name":@"escape", @"value":@"x", @"domain":@"invalid"})[@"error"][@"code"] isEqual:@"INVALID_ARGUMENT"], @"Cookie cannot enlarge application domain authority.");
    Check([engine valueForKeyPath:@"regularPool.session"] != oldCookieSession, @"Private cookies survive actual idle-session renewal.");
    Check(Call(engine, @"removeRequestCookies", @{@"url":@"https://fixture.invalid/"})[@"data"] == NSNull.null, @"Cookie removal must acknowledge actual jar mutation."); Check([Call(engine, @"getRequestCookies", @{@"url":@"https://fixture.invalid/"})[@"data"] count] == 0, @"Cleared private jar remains empty.");
    Check([Call(engine, @"request", Args(@"status", @"/status", @"GET", 500))[@"data"][@"statusCode"] isEqual:@503], @"Non-2xx remains a response.");
    Check([Call(engine, @"request", Args(@"empty", @"/empty", @"GET", 500))[@"data"][@"body"] isEqual:@""], @"Empty body remains empty.");
    Check([Call(engine, @"request", Args(@"latin", @"/latin1", @"GET", 500))[@"data"][@"body"] isEqual:@"é"], @"Non-UTF8 bytes must not silently become an empty body.");
    Check([Call(engine, @"request", Args(@"head", @"/head", @"HEAD", 500))[@"data"][@"statusCode"] isEqual:@200], @"HEAD does not reject a large advertised resource size.");
    for (NSString *method in @[@"GET", @"HEAD", @"POST", @"PUT", @"PATCH", @"DELETE", @"OPTIONS"]) {
      Check(Call(engine, @"request", Args(method, @"/ok", method, 0))[@"data"] != nil, @"All seven HTTP methods and timeout=0 must work.");
    }
    NSMutableArray<NSDictionary *> *streamEvents = [NSMutableArray new];
    engine.streamEvent = ^(NSDictionary *event) { [streamEvents addObject:event]; };
    NSMutableDictionary *streamArgs = [Args(@"real-stream", @"/ok", @"GET", 500) mutableCopy]; streamArgs[@"maxBytes"] = @100;
    NSDictionary *streamed = Call(engine, @"requestStream", streamArgs);
    Check([streamed[@"data"][@"receivedBytes"] isEqual:@11] && streamed[@"data"][@"body"] == nil, @"Stream completion must contain measured bytes, not a reconstructed body.");
    Check(streamEvents.count == 2 && [streamEvents[0][@"kind"] isEqual:@"headers"] && [streamEvents[1][@"sequence"] isEqual:@1], @"Actual URLSession response and data callbacks must publish ordered headers and bytes before completion.");
    Check([[NSData alloc] initWithBase64EncodedString:streamEvents[1][@"base64"] options:0].length == 11, @"Bridge chunk must be the actual binary data.");
    [streamEvents removeAllObjects]; streamArgs[@"requestId"] = @"stream-overflow"; streamArgs[@"maxBytes"] = @1;
    Check([Call(engine, @"requestStream", streamArgs)[@"error"][@"code"] isEqual:@"RESOURCE_EXHAUSTED"], @"A streamed chunk crossing the bound must fail without truncated success.");
    Check(streamEvents.count == 1, @"An over-limit chunk must never be published.");
    engine.streamEvent = nil; streamArgs[@"requestId"] = @"no-event-owner";
    Check([Call(engine, @"requestStream", streamArgs)[@"error"][@"code"] isEqual:@"UNSUPPORTED"], @"Absent event ownership is not streaming support.");
    for (NSString *path in @[@"/advertised", @"/overflow"]) {
      Check([Call(engine, @"request", Args(path, path, @"GET", 500))[@"error"][@"code"] isEqual:@"RESOURCE_EXHAUSTED"], @"Both declared and streamed response size must be bounded.");
    }

    NSMutableDictionary *invalid = [Args(@"invalid", @"/ok?private=test-only-secret", @"GET", 500) mutableCopy];
    invalid[@"headers"] = @{@"Authorization":@"test-only-secret\r\ninjected:value"};
    NSDictionary *badHeaders = Call(engine, @"request", invalid);
    Check([badHeaders[@"error"][@"code"] isEqual:@"INVALID_ARGUMENT"], @"Header injection must be rejected.");
    Check(![[badHeaders description] containsString:@"test-only-secret"], @"Failures must not expose URL, header or body values.");
    invalid[@"headers"] = @{@"Host":@"fixture.invalid"};
    Check([Call(engine, @"request", invalid)[@"error"][@"code"] isEqual:@"INVALID_ARGUMENT"], @"Transport framing headers are not caller controlled.");
    invalid[@"headers"] = @{}; invalid[@"timeout"] = @YES;
    Check([Call(engine, @"request", invalid)[@"error"][@"code"] isEqual:@"INVALID_ARGUMENT"], @"Boolean timeout must not be treated as numeric one.");
    invalid[@"timeout"] = @1.5;
    Check([Call(engine, @"request", invalid)[@"error"][@"code"] isEqual:@"INVALID_ARGUMENT"], @"Fractional timeout must be rejected.");
    invalid[@"timeout"] = @500; invalid[@"body"] = @"unwanted";
    Check([Call(engine, @"request", invalid)[@"error"][@"code"] isEqual:@"INVALID_ARGUMENT"], @"GET bodies must not be silently lost.");
    invalid[@"body"] = NSNull.null; invalid[@"url"] = @"https://identity:private@fixture.invalid/ok";
    Check([Call(engine, @"request", invalid)[@"error"][@"code"] isEqual:@"INVALID_ARGUMENT"], @"URL credentials must be rejected.");
    invalid[@"url"] = @"https://fixture.invalid/ok"; invalid[@"replaySafe"] = @1;
    Check([Call(engine, @"request", invalid)[@"error"][@"code"] isEqual:@"INVALID_ARGUMENT"], @"Numeric one must not masquerade as a boolean replay policy.");

    NSUInteger stopped = StopCount();
    for (NSString *path in @[@"/stall", @"/slowbody"]) {
      Check([Call(engine, @"request", Args(path, path, @"GET", 50))[@"error"][@"code"] isEqual:@"TIMEOUT"], @"A deadline covers connection and full response body.");
    }
    WaitContext = @"timeout / underlying task cancellation";
    WaitUntil(^BOOL { return StopCount() >= stopped + 2; });
    __block NSUInteger cancelledReplies = 0; __block NSDictionary *cancelled = nil;
    [engine invoke:@"request" args:Args(@"cancel", @"/stall", @"GET", 0) reply:^(NSDictionary *result) { cancelledReplies++; cancelled = result; }];
    WaitContext = @"cancel / initial task registration";
    WaitUntil(^BOOL { return ActiveCount(engine) == 1; });
    Check([Call(engine, @"request", Args(@"cancel", @"/ok", @"GET", 500))[@"error"][@"code"] isEqual:@"INVALID_ARGUMENT"], @"Duplicate active IDs must be rejected.");
    Check(Call(engine, @"cancelRequest", @{@"requestId":@"cancel"})[@"data"] == NSNull.null, @"Cancellation acknowledgement is null.");
    WaitContext = @"cancel / original caller settlement";
    WaitUntil(^BOOL { return cancelled != nil; });
    Check([cancelled[@"error"][@"code"] isEqual:@"CANCELLED"], @"Cancellation must reach the original caller.");
    Check(Call(engine, @"cancelRequest", @{@"requestId":@"cancel"})[@"data"] == NSNull.null, @"Cancellation is idempotent.");
    Pump(0.08); Check(cancelledReplies == 1, @"Late delegate completion must not settle the cancelled request again.");

    // Feed the production redirect delegate with a genuine owned task. Apple
    // NSURLProtocol's redirect behavior differs by OS, so this test deliberately
    // exercises policy without claiming network redirect negotiation evidence.
    for (NSString *scenario in @[@"same", @"cross", @"write", @"loop", @"default-get", @"unsafe-get"]) {
      __block NSDictionary *terminal = nil; __block NSUInteger accepted = 0;
      NSMutableDictionary *args = [Args(scenario, @"/stall", [scenario isEqual:@"write"] ? @"POST" : @"GET", 0) mutableCopy];
      // C's ! operator has type int, so @(!condition) boxes NSNumber rather
      // than CFBoolean. Match the actual JSON boolean supplied by JS instead.
      if (![scenario isEqual:@"default-get"]) args[@"replaySafe"] = [scenario isEqual:@"unsafe-get"] ? @NO : @YES;
      [engine invoke:@"request" args:args reply:^(NSDictionary *result) { terminal = result; }];
      WaitContext = [NSString stringWithFormat:@"redirect / %@ / task registration", scenario];
      WaitUntil(^BOOL { return TaskFor(engine, scenario) != nil || terminal != nil; });
      Check(terminal == nil, [NSString stringWithFormat:@"Redirect fixture %@ was rejected before task creation: %@", scenario, terminal]);
      NSURLSessionTask *task = TaskFor(engine, scenario);
      NSUInteger redirects = [scenario isEqual:@"loop"] ? 6 : 1;
      for (NSUInteger i = 0; i < redirects; i++) {
        __block BOOL redirected = NO;
        NSString *url = [scenario isEqual:@"cross"] ? @"https://elsewhere.invalid/path" : @"https://fixture.invalid/next";
        [engine redirectTask:task request:[NSURLRequest requestWithURL:[NSURL URLWithString:url]] completion:^(NSURLRequest *next) {
          dispatch_async(dispatch_get_main_queue(), ^{ if (next) accepted++; redirected = YES; });
        }];
        WaitContext = [NSString stringWithFormat:@"redirect / %@ / callback %lu", scenario, (unsigned long)i];
        WaitUntil(^BOOL { return redirected; });
      }
      if ([scenario isEqual:@"same"]) {
        Check(accepted == 1 && terminal == nil, @"An explicitly replay-safe same-origin read redirect is allowed.");
        Call(engine, @"cancelRequest", @{@"requestId":scenario});
      } else {
        WaitContext = [NSString stringWithFormat:@"redirect / %@ / terminal settlement", scenario];
        WaitUntil(^BOOL { return terminal != nil; });
        Check([terminal[@"error"][@"code"] isEqual:@"NETWORK_ERROR"], @"Unsafe, unspecified, write-effect or excessive redirects fail with transport error.");
        Check(accepted == ([scenario isEqual:@"loop"] ? 5 : 0), @"At most five same-origin read redirects are accepted.");
      }
      WaitContext = [NSString stringWithFormat:@"redirect / %@ / owner cleanup", scenario];
      WaitUntil(^BOOL { return ActiveCount(engine) == 0; });
    }

    __block NSUInteger disposedReplies = 0;
    for (NSUInteger i = 0; i < 32; i++) {
      [engine invoke:@"request" args:Args([NSString stringWithFormat:@"owned-%lu", (unsigned long)i], @"/stall", @"GET", 0) reply:^(NSDictionary *result) {
        Check([result[@"error"][@"code"] isEqual:@"CANCELLED"], @"Disposed runtime cancels every owned task."); disposedReplies++;
      }];
    }
    WaitContext = @"owner budget / task registration";
    WaitUntil(^BOOL { return ActiveCount(engine) == 32; });
    Check([Call(engine, @"request", Args(@"overflow-owner", @"/ok", @"GET", 500))[@"error"][@"code"] isEqual:@"RESOURCE_EXHAUSTED"], @"In-flight tasks are limited to 32.");
    [engine dispose]; [engine dispose];
    WaitContext = @"dispose / all owner settlements";
    WaitUntil(^BOOL { return disposedReplies == 32; });
    Check(ActiveCount(engine) == 0, @"Dispose removes every owned request and deadline.");
    Check([Call(engine, @"request", Args(@"after-dispose", @"/ok", @"GET", 500))[@"error"][@"code"] isEqual:@"CANCELLED"], @"Closed engines cannot start new work.");
    Pump(0.08); Check(disposedReplies == 32, @"Dispose and late SDK callbacks settle each task once.");
    puts("Mizar URLSession request contract passed (Foundation, in-process transport).");
  }
  return 0;
}
