#import "MizarSocketOwner.h"
#import <CoreFoundation/CoreFoundation.h>

static const NSUInteger SocketMessageBytes = 1024 * 1024;
static const NSUInteger SocketPendingBytes = 4 * 1024 * 1024;
static const NSTimeInterval SocketTerminalWait = 1;
static NSDictionary *SocketFailure(NSString *code, NSString *message) { return @{ @"error":@{@"code":code,@"message":message} }; }
static NSDictionary *SocketOK(void) { return @{ @"data":NSNull.null }; }
static BOOL SocketKeys(NSDictionary *args, NSArray *keys) {
  if (![args isKindOfClass:NSDictionary.class] || args.count != keys.count) return NO;
  for (id key in args) if (![key isKindOfClass:NSString.class] || ![keys containsObject:key]) return NO;
  return YES;
}
static BOOL SocketText(id value, NSUInteger limit) {
  if (![value isKindOfClass:NSString.class] || [value length] > limit) return NO;
  NSString *text = value;
  for (NSUInteger index = 0; index < text.length; index++) {
    unichar c = [text characterAtIndex:index];
    if (CFStringIsSurrogateHighCharacter(c)) { if (++index >= text.length || !CFStringIsSurrogateLowCharacter([text characterAtIndex:index])) return NO; }
    else if (CFStringIsSurrogateLowCharacter(c)) return NO;
  }
  return [text lengthOfBytesUsingEncoding:NSUTF8StringEncoding] <= limit;
}
static BOOL SocketMatches(NSString *value, NSString *pattern) { return [value rangeOfString:pattern options:NSRegularExpressionSearch].location != NSNotFound; }
static BOOL SocketID(id value) { return SocketText(value, 128) && [value length] && SocketMatches(value, @"\\A[A-Za-z0-9._:-]+\\z"); }
static BOOL SocketToken(id value) { return SocketText(value, 128) && [value length] && SocketMatches(value, @"\\A[!#$%&'*+.^_`|~0-9A-Za-z-]+\\z"); }
static BOOL SocketInteger(id value, NSInteger minimum, NSInteger maximum) {
  return [value isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)value) != CFBooleanGetTypeID() && [value doubleValue] == [value integerValue] && [value integerValue] >= minimum && [value integerValue] <= maximum;
}
static NSURL *SocketURL(id value) {
  if (!SocketText(value, 8192) || ![value length] || [value rangeOfCharacterFromSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].location != NSNotFound || [value rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location != NSNotFound || [value containsString:@"\\"]) return nil;
  // NSURLComponents may accept malformed percent escapes by re-encoding them.
  NSString *text = value;
  for (NSUInteger index = 0; index < text.length; index++) if ([text characterAtIndex:index] == '%') {
    if (index + 2 >= text.length || !SocketMatches([text substringWithRange:NSMakeRange(index + 1, 2)], @"\\A[0-9A-Fa-f]{2}\\z")) return nil;
    index += 2;
  }
  NSURLComponents *parts = [NSURLComponents componentsWithString:text];
  if (!parts.host.length || parts.user != nil || parts.password != nil || parts.fragment != nil || (parts.port && !SocketInteger(parts.port, 1, 65535))) return nil;
  NSString *scheme = parts.scheme.lowercaseString;
  if (![scheme isEqual:@"wss"]) {
#if DEBUG
    if (![scheme isEqual:@"ws"] || ![@[@"localhost",@"127.0.0.1",@"[::1]",@"::1"] containsObject:parts.host.lowercaseString]) return nil;
#else
    return nil;
#endif
  }
  return parts.URL;
}
static BOOL SocketProtocols(id value) {
  if (![value isKindOfClass:NSArray.class] || [value count] > 8) return NO;
  NSMutableSet *seen = [NSMutableSet new];
  for (id protocol in value) { if (!SocketToken(protocol) || [seen containsObject:protocol]) return NO; [seen addObject:protocol]; }
  return YES;
}
static BOOL SocketHeaders(id value) {
  if (![value isKindOfClass:NSDictionary.class] || [value count] > 32) return NO;
  NSUInteger bytes = 0; NSMutableSet *seen = [NSMutableSet new];
  for (id key in value) {
    id item = value[key];
    if (!SocketToken(key) || !SocketText(item, 16384)) return NO;
    for (NSUInteger index = 0; index < [item length]; index++) { unichar c = [item characterAtIndex:index]; if (c != '\t' && (c < 0x20 || c > 0x7e)) return NO; }
    NSString *lower = [key lowercaseString];
    if ([seen containsObject:lower] || [@[@"host",@"connection",@"upgrade",@"content-length"] containsObject:lower] || [lower hasPrefix:@"sec-websocket-"]) return NO;
    [seen addObject:lower]; bytes += [key lengthOfBytesUsingEncoding:NSUTF8StringEncoding] + [item lengthOfBytesUsingEncoding:NSUTF8StringEncoding];
    if (bytes > 16384) return NO;
  }
  return YES;
}
static NSData *SocketPayload(NSDictionary *args) {
  if ([args[@"dataType"] isEqual:@"text"]) return SocketText(args[@"data"], SocketMessageBytes) ? [args[@"data"] dataUsingEncoding:NSUTF8StringEncoding] : nil;
  if (![args[@"dataType"] isEqual:@"base64"] || !SocketText(args[@"data"], ((SocketMessageBytes + 2) / 3) * 4)) return nil;
  NSData *bytes = [[NSData alloc] initWithBase64EncodedString:args[@"data"] options:0];
  return bytes && bytes.length <= SocketMessageBytes && [[bytes base64EncodedStringWithOptions:0] isEqual:args[@"data"]] ? bytes : nil;
}
static NSString *SocketNetworkCode(NSError *error) {
  if ([error.domain isEqual:NSURLErrorDomain]) {
    if (error.code == NSURLErrorTimedOut) return @"TIMEOUT";
    if (error.code == NSURLErrorDataLengthExceedsMaximum) return @"RESOURCE_EXHAUSTED";
  }
  return @"NETWORK_ERROR";
}

@class MizarSocketEntry;
@interface MizarSocketOwner ()
@property(nonatomic, copy) BOOL (^active)(void);
@property(nonatomic, copy) void (^emit)(NSDictionary *);
@property(nonatomic, strong) NSMutableDictionary<NSString *, MizarSocketEntry *> *entries;
@property(nonatomic, assign) BOOL disposed;
- (BOOL)owns:(MizarSocketEntry *)entry;
- (void)opened:(MizarSocketEntry *)entry protocol:(NSString *)protocol;
- (void)failed:(MizarSocketEntry *)entry code:(NSString *)code;
- (void)awaitTerminalFor:(MizarSocketEntry *)entry code:(NSString *)code;
- (void)closed:(MizarSocketEntry *)entry code:(NSInteger)code reason:(NSData *)reason clean:(BOOL)clean;
@end

@interface MizarSocketDelegate : NSObject <NSURLSessionWebSocketDelegate>
@property(nonatomic, weak) MizarSocketOwner *owner;
@property(nonatomic, weak) MizarSocketEntry *entry;
@end

@interface MizarSocketEntry : NSObject
@property(nonatomic, copy) NSString *identifier;
@property(nonatomic, copy) NSArray<NSString *> *protocols;
@property(nonatomic, strong) NSURLSession *session;
@property(nonatomic, strong) NSURLSessionWebSocketTask *task;
@property(nonatomic, strong) MizarSocketDelegate *delegate;
@property(nonatomic, strong) NSTimer *timer;
@property(nonatomic, strong) NSTimer *terminalTimer;
@property(nonatomic, strong) NSMutableDictionary<NSString *, void (^)(NSDictionary *)> *pending;
@property(nonatomic, assign) NSUInteger pendingBytes;
@property(nonatomic, assign) BOOL open;
@property(nonatomic, assign) BOOL closing;
@property(nonatomic, assign) BOOL terminal;
@end
@implementation MizarSocketEntry
- (instancetype)init { if ((self = [super init])) self.pending = [NSMutableDictionary new]; return self; }
@end

@implementation MizarSocketDelegate
- (void)URLSession:(NSURLSession *)session webSocketTask:(NSURLSessionWebSocketTask *)task didOpenWithProtocol:(NSString *)protocol {
  (void)session; (void)task; [self.owner opened:self.entry protocol:protocol ?: @""];
}
- (void)URLSession:(NSURLSession *)session webSocketTask:(NSURLSessionWebSocketTask *)task didCloseWithCode:(NSURLSessionWebSocketCloseCode)code reason:(NSData *)reason {
  (void)session; (void)task; [self.owner closed:self.entry code:code reason:reason clean:YES];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
  (void)session; (void)task;
  MizarSocketOwner *owner = self.owner; MizarSocketEntry *entry = self.entry;
  if (!entry || ![owner owns:entry]) return;
  if (entry.task.closeCode != NSURLSessionWebSocketCloseCodeInvalid && !error) [owner closed:entry code:entry.task.closeCode reason:entry.task.closeReason clean:YES];
  else [owner awaitTerminalFor:entry code:SocketNetworkCode(error)];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))completionHandler {
  (void)session; (void)task; (void)response; (void)request;
  // No transparent redirect, credential forwarding, or wss -> ws downgrade.
  completionHandler(nil); [self.owner failed:self.entry code:@"NETWORK_ERROR"];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didReceiveChallenge:(NSURLAuthenticationChallenge *)challenge completionHandler:(void (^)(NSURLSessionAuthChallengeDisposition, NSURLCredential *))completionHandler {
  (void)session; (void)task; (void)challenge;
  // Foundation's default TLS/trust evaluation is never bypassed.
  completionHandler(NSURLSessionAuthChallengePerformDefaultHandling, nil);
}
@end

@implementation MizarSocketOwner
+ (NSArray<NSString *> *)operations { return @[@"socketConnect",@"socketSend",@"socketClose",@"socketDispose"]; }
- (instancetype)initWithActive:(BOOL (^)(void))active emit:(void (^)(NSDictionary *))emit {
  if ((self = [super init])) { self.active = active; self.emit = emit; self.entries = [NSMutableDictionary new]; } return self;
}
- (BOOL)owns:(MizarSocketEntry *)entry { return entry && !self.disposed && !entry.terminal && self.entries[entry.identifier] == entry; }
- (void)deliver:(NSDictionary *)event { if (!self.disposed && self.active && self.active() && self.emit) { @try { self.emit(event); } @catch (NSException *exception) { (void)exception; } } }
- (void)retire:(MizarSocketEntry *)entry code:(NSString *)code {
  if (!entry || entry.terminal || self.entries[entry.identifier] != entry) return;
  entry.terminal = YES; [entry.timer invalidate]; entry.timer = nil;
  [entry.terminalTimer invalidate]; entry.terminalTimer = nil;
  [self.entries removeObjectForKey:entry.identifier];
  NSArray *callbacks = entry.pending.allValues; [entry.pending removeAllObjects]; entry.pendingBytes = 0;
  entry.delegate.owner = nil; entry.delegate.entry = nil;
  [entry.task cancel]; [entry.session invalidateAndCancel]; entry.task = nil; entry.session = nil; entry.delegate = nil;
  for (void (^reply)(NSDictionary *) in callbacks) reply(SocketFailure(code, @"WebSocket operation did not complete."));
}
- (void)closed:(MizarSocketEntry *)entry code:(NSInteger)code reason:(NSData *)reason clean:(BOOL)clean {
  if (![self owns:entry]) return;
  NSString *identifier = entry.identifier;
  NSString *text = reason.length <= 123 ? [[NSString alloc] initWithData:reason encoding:NSUTF8StringEncoding] : nil;
  [self retire:entry code:@"CANCELLED"];
  [self deliver:@{@"socketId":identifier,@"type":@"close",@"code":@(code),@"reason":text ?: @"",@"wasClean":@(clean)}];
}
- (void)failed:(MizarSocketEntry *)entry code:(NSString *)code {
  if (![self owns:entry]) return;
  NSString *identifier = entry.identifier;
  // Remove ownership before delivering; callbacks cannot re-enter the old entry.
  [self retire:entry code:code];
  [self deliver:@{@"socketId":identifier,@"type":@"error",@"errorCode":code}];
  [self deliver:@{@"socketId":identifier,@"type":@"close",@"code":@1006,@"reason":@"",@"wasClean":@NO}];
}
- (void)awaitTerminalFor:(MizarSocketEntry *)entry code:(NSString *)code {
  if (![self owns:entry]) return;
  // Failed handshakes and real resource/timeouts remain immediate errors.
  if (!entry.open || ![code isEqual:@"NETWORK_ERROR"]) { [self failed:entry code:code]; return; }
  if (entry.terminalTimer) return;
  // Receive/task completions can precede the close delegate by more than one
  // main-queue turn. Only the real delegate (or successful task completion)
  // may claim a clean close. Stop new work while waiting, without extending
  // either the original handshake timeout or the caller's close timeout.
  entry.closing = YES;
  __weak typeof(self) weakSelf = self; __weak MizarSocketEntry *weakEntry = entry;
  entry.terminalTimer = [NSTimer scheduledTimerWithTimeInterval:SocketTerminalWait repeats:NO block:^(NSTimer *timer) {
    (void)timer; [weakSelf failed:weakEntry code:code];
  }];
}
- (void)receive:(MizarSocketEntry *)entry {
  if (![self owns:entry] || !entry.open || entry.closing) return;
  __weak typeof(self) weakSelf = self; __weak MizarSocketEntry *weakEntry = entry;
  [entry.task receiveMessageWithCompletionHandler:^(NSURLSessionWebSocketMessage *message, NSError *error) {
    dispatch_async(dispatch_get_main_queue(), ^{
      MizarSocketOwner *owner = weakSelf; MizarSocketEntry *live = weakEntry;
      if (![owner owns:live] || live.closing) return;
      if (error || !message) {
        [owner awaitTerminalFor:live code:SocketNetworkCode(error)]; return;
      }
      NSString *type; NSString *data;
      if (message.type == NSURLSessionWebSocketMessageTypeString && SocketText(message.string, SocketMessageBytes)) { type = @"text"; data = message.string; }
      else if (message.type == NSURLSessionWebSocketMessageTypeData && message.data.length <= SocketMessageBytes) { type = @"base64"; data = [message.data base64EncodedStringWithOptions:0]; }
      else { [owner failed:live code:@"RESOURCE_EXHAUSTED"]; return; }
      [owner deliver:@{@"socketId":live.identifier,@"type":@"message",@"dataType":type,@"data":data}];
      [owner receive:live];
    });
  }];
}
- (void)opened:(MizarSocketEntry *)entry protocol:(NSString *)protocol {
  if (![self owns:entry] || entry.open || entry.closing) return;
  if ((protocol.length && (![entry.protocols containsObject:protocol] || !SocketToken(protocol))) || !self.active || !self.active()) { [self failed:entry code:@"NETWORK_ERROR"]; return; }
  entry.open = YES; [entry.timer invalidate]; entry.timer = nil;
  [self deliver:@{@"socketId":entry.identifier,@"type":@"open",@"protocol":protocol}]; [self receive:entry];
}
- (void)connect:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  NSURL *url = SocketURL(args[@"url"]);
  if (!SocketKeys(args,@[@"socketId",@"url",@"protocols",@"headers",@"timeout"]) || !SocketID(args[@"socketId"]) || !url || !SocketProtocols(args[@"protocols"]) || !SocketHeaders(args[@"headers"]) || !SocketInteger(args[@"timeout"],1,120000)) { reply(SocketFailure(@"INVALID_ARGUMENT",@"Invalid WebSocket connection arguments.")); return; }
  if (!self.active || !self.active()) { reply(SocketFailure(@"CANCELLED",@"WebSocket host is unavailable.")); return; }
  if (self.entries.count >= 4 || self.entries[args[@"socketId"]]) { reply(SocketFailure(@"RESOURCE_EXHAUSTED",@"WebSocket owner limit or identifier conflict.")); return; }
  MizarSocketEntry *entry = [MizarSocketEntry new]; entry.identifier = args[@"socketId"]; entry.protocols = [args[@"protocols"] copy];
  MizarSocketDelegate *delegate = [MizarSocketDelegate new]; delegate.owner = self; delegate.entry = entry; entry.delegate = delegate;
  NSURLSessionConfiguration *config = NSURLSessionConfiguration.ephemeralSessionConfiguration;
  config.HTTPCookieStorage = nil; config.HTTPShouldSetCookies = NO; config.URLCredentialStorage = nil; config.URLCache = nil; config.requestCachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
  config.timeoutIntervalForRequest = [args[@"timeout"] doubleValue] / 1000;
  // The bounded timer is handshake-only; do not turn the connect timeout into
  // an established socket's resource/inactivity lifetime.
  entry.session = [NSURLSession sessionWithConfiguration:config delegate:delegate delegateQueue:NSOperationQueue.mainQueue];
  NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url]; request.HTTPShouldHandleCookies = NO;
  for (NSString *header in args[@"headers"]) [request setValue:args[@"headers"][header] forHTTPHeaderField:header];
  // webSocketTaskWithURL:protocols: cannot also accept explicit request headers.
  // The reserved protocol handshake header is generated only from validated tokens.
  if (entry.protocols.count) [request setValue:[entry.protocols componentsJoinedByString:@", "] forHTTPHeaderField:@"Sec-WebSocket-Protocol"];
  entry.task = [entry.session webSocketTaskWithRequest:request]; entry.task.maximumMessageSize = SocketMessageBytes;
  self.entries[entry.identifier] = entry;
  __weak typeof(self) weakSelf = self; __weak MizarSocketEntry *weakEntry = entry;
  entry.timer = [NSTimer scheduledTimerWithTimeInterval:[args[@"timeout"] doubleValue] / 1000 repeats:NO block:^(NSTimer *timer) { (void)timer; [weakSelf failed:weakEntry code:@"TIMEOUT"]; }];
  [entry.task resume]; reply(SocketOK());
}
- (void)send:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  NSData *bytes = SocketPayload(args);
  if (!SocketKeys(args,@[@"socketId",@"dataType",@"data"]) || !SocketID(args[@"socketId"]) || !bytes) { reply(SocketFailure(@"INVALID_ARGUMENT",@"Invalid WebSocket message arguments.")); return; }
  MizarSocketEntry *entry = self.entries[args[@"socketId"]];
  if (![self owns:entry] || !entry.open || entry.closing || !self.active || !self.active()) { reply(SocketFailure(@"CANCELLED",@"WebSocket is not open.")); return; }
  if (entry.pending.count >= 16 || bytes.length > SocketPendingBytes - entry.pendingBytes) { reply(SocketFailure(@"RESOURCE_EXHAUSTED",@"WebSocket send queue is full.")); return; }
  NSString *token = NSUUID.UUID.UUIDString; entry.pending[token] = [reply copy]; entry.pendingBytes += bytes.length;
  NSURLSessionWebSocketMessage *message = [args[@"dataType"] isEqual:@"text"] ? [[NSURLSessionWebSocketMessage alloc] initWithString:args[@"data"]] : [[NSURLSessionWebSocketMessage alloc] initWithData:bytes];
  NSUInteger size = bytes.length; __weak typeof(self) weakSelf = self; __weak MizarSocketEntry *weakEntry = entry;
  [entry.task sendMessage:message completionHandler:^(NSError *error) {
    dispatch_async(dispatch_get_main_queue(), ^{
      MizarSocketOwner *owner = weakSelf; MizarSocketEntry *live = weakEntry;
      if (![owner owns:live]) return; void (^completion)(NSDictionary *) = live.pending[token]; if (!completion) return;
      [live.pending removeObjectForKey:token]; live.pendingBytes -= size;
      completion(error ? SocketFailure(@"NETWORK_ERROR",@"WebSocket send failed.") : SocketOK());
      if (error) [owner awaitTerminalFor:live code:@"NETWORK_ERROR"];
    });
  }];
}
- (void)close:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  NSNumber *code = args[@"code"]; NSString *reason = args[@"reason"];
  if (!SocketKeys(args,@[@"socketId",@"code",@"reason"]) || !SocketID(args[@"socketId"]) || !SocketInteger(code,1000,4999) || (code.integerValue != 1000 && code.integerValue < 3000) || !SocketText(reason,123)) { reply(SocketFailure(@"INVALID_ARGUMENT",@"Invalid WebSocket close arguments.")); return; }
  MizarSocketEntry *entry = self.entries[args[@"socketId"]];
  if (![self owns:entry] || entry.closing) { reply(SocketFailure(@"CANCELLED",@"WebSocket is already closed or closing.")); return; }
  entry.closing = YES; [entry.timer invalidate]; entry.timer = nil;
  if (!entry.open) { [self closed:entry code:1006 reason:nil clean:NO]; reply(SocketOK()); return; }
  [entry.task cancelWithCloseCode:(NSURLSessionWebSocketCloseCode)code.integerValue reason:[reason dataUsingEncoding:NSUTF8StringEncoding]];
  __weak typeof(self) weakSelf = self; __weak MizarSocketEntry *weakEntry = entry;
  entry.timer = [NSTimer scheduledTimerWithTimeInterval:5 repeats:NO block:^(NSTimer *timer) { (void)timer; [weakSelf failed:weakEntry code:@"TIMEOUT"]; }];
  reply(SocketOK());
}
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  __block BOOL delivered = NO;
  void (^once)(NSDictionary *) = ^(NSDictionary *result) { if (delivered) return; delivered = YES; reply(result); };
  if (self.disposed) { once(SocketFailure(@"CANCELLED",@"WebSocket runtime is disposed.")); return; }
  if (![args isKindOfClass:NSDictionary.class]) { once(SocketFailure(@"INVALID_ARGUMENT",@"WebSocket arguments must be an object.")); return; }
  if ([action isEqual:@"socketConnect"]) [self connect:args reply:once];
  else if ([action isEqual:@"socketSend"]) [self send:args reply:once];
  else if ([action isEqual:@"socketClose"]) [self close:args reply:once];
  else if ([action isEqual:@"socketDispose"]) {
    if (!SocketKeys(args,@[@"socketId"]) || !SocketID(args[@"socketId"])) { once(SocketFailure(@"INVALID_ARGUMENT",@"Invalid WebSocket disposal arguments.")); return; }
    [self retire:self.entries[args[@"socketId"]] code:@"CANCELLED"]; once(SocketOK());
  } else once(SocketFailure(@"UNSUPPORTED",@"WebSocket operation is unavailable."));
}
- (void)dispose {
  if (self.disposed) return;
  self.disposed = YES;
  for (MizarSocketEntry *entry in self.entries.allValues) [self retire:entry code:@"CANCELLED"];
  self.active = nil; self.emit = nil;
}
- (void)dealloc {
  for (MizarSocketEntry *entry in _entries.allValues) { [entry.timer invalidate]; [entry.terminalTimer invalidate]; entry.delegate.owner = nil; entry.delegate.entry = nil; [entry.task cancel]; [entry.session invalidateAndCancel]; }
}
@end
