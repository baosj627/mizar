// Adapted from the original Mizar updater; generalized configuration and host ownership.
// Copyright 2026 Mizar. All rights reserved.

#import "MizarBundleUpdater.h"
#import "MizarPolicy.h"
#import "MizarHostConfig.h"
#import "MizarBundleHTTP.h"

#import <CommonCrypto/CommonDigest.h>
#include <math.h>

NSNotificationName const MizarBundleReadyNotification = @"MizarBundleReadyNotification";

static NSString *const kMizarBundleRootDirectory = @"mizar-bundles";
static NSString *const kMizarBundleFileName = @"main.lynx.bundle";
static NSString *const kMizarBundleManifestName = @"bundle-manifest.json";
static NSTimeInterval const kMizarBundleCheckInterval = 60;
static NSTimeInterval const kMizarBundleColdLaunchTimeout = 5;
static NSUInteger const kMizarBundleMaxBytes = 64 * 1024 * 1024;
static NSUInteger const kMizarBundleMaxBadEntries = 20;
/// 连续这么多次冷启动都没等到新包的启动确认（多半是闪退），下次启动直接回退。
static NSInteger const kMizarBundleMaxUnconfirmedBoots = 2;

static BOOL MizarIsSha256(id value) {
  if (![value isKindOfClass:NSString.class] || [value length] != 64) return NO;
  NSCharacterSet *invalid = [[NSCharacterSet characterSetWithCharactersInString:@"0123456789abcdef"] invertedSet];
  return [value rangeOfCharacterFromSet:invalid].location == NSNotFound;
}

static NSString *MizarValidSha(id value) { return MizarIsSha256(value) ? value : @""; }

// NSJSONSerialization 也会把 true/false 表示为 NSNumber；拒绝布尔、字符串及超出 JS 安全整数范围的值。
static long long MizarUnsignedInteger(id value) {
  if (![value isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)value) == CFBooleanGetTypeID()) return -1;
  double number = [value doubleValue];
  return isfinite(number) && number >= 0 && number <= 9007199254740991LL && number == floor(number) ? [value longLongValue] : -1;
}

static NSString *MizarShortSha(NSString *sha) {
  return sha.length >= 12 ? [sha substringToIndex:12] : (sha ?: @"");
}

static NSString *MizarHex(const unsigned char *bytes, NSUInteger length) {
  NSMutableString *hex = [NSMutableString stringWithCapacity:length * 2];
  for (NSUInteger index = 0; index < length; index += 1) [hex appendFormat:@"%02x", bytes[index]];
  return hex;
}

static NSString *MizarSha256OfData(NSData *data) {
  unsigned char digest[CC_SHA256_DIGEST_LENGTH];
  CC_SHA256(data.bytes, (CC_LONG)data.length, digest);
  return MizarHex(digest, CC_SHA256_DIGEST_LENGTH);
}

// 偏移基于完整二进制模板，不是 UTF-8 文本。索引是可选提示，不作为信任依据。
static NSUInteger MizarInlineBytes(id entries, NSUInteger limit) {
  if (![entries isKindOfClass:NSArray.class] || ![entries count] || [entries count] > 128) return 0;
#if MIZAR_RUST_POLICY
  int32_t ranges[256]; size_t words = 0;
  if (limit > INT32_MAX) return 0;
#else
  NSUInteger end = 0, sum = 0;
#endif
  for (NSDictionary *entry in entries) {
    if (![entry isKindOfClass:NSDictionary.class] || !MizarIsSha256(entry[@"sha256"])) return 0;
    long long offset = MizarUnsignedInteger(entry[@"offset"]), size = MizarUnsignedInteger(entry[@"size"]);
#if MIZAR_RUST_POLICY
    if (offset < 0 || size < 0 || offset > INT32_MAX || size > INT32_MAX) return 0;
    ranges[words++] = (int32_t)offset;
    ranges[words++] = (int32_t)size;
#else
    if (offset < (long long)end || size < 16384 || offset > (long long)limit - size) return 0;
    end = (NSUInteger)(offset + size);
    sum += (NSUInteger)size;
#endif
  }
#if MIZAR_RUST_POLICY
  int32_t sum = mizar_policy_segments(ranges, words, (int32_t)limit);
  return sum > 0 ? (NSUInteger)sum : 0;
#else
  return sum;
#endif
}

static BOOL MizarValidInlineDelta(id delta, NSString *sha, NSUInteger size) {
  if (![delta isKindOfClass:NSDictionary.class] || !MizarIsSha256(delta[@"sha256"])) return NO;
  NSString *file = [NSString stringWithFormat:@"main.%@.lite.bundle", MizarShortSha(sha)];
  if (![file isEqual:delta[@"file"]]) return NO;
  NSUInteger removed = MizarInlineBytes(delta[@"segments"], size);
  return removed > 0 && removed < size && MizarUnsignedInteger(delta[@"size"]) == (long long)(size - removed);
}

static void MizarReuseInlineSegments(NSData *source, NSArray *index, NSDictionary *wanted, NSMutableDictionary *parts) {
  if (!MizarInlineBytes(index, source.length)) return;
  for (NSDictionary *entry in index) {
    NSString *sha = entry[@"sha256"];
    if (parts[sha] || ![entry[@"size"] isEqual:wanted[sha]]) continue;
    NSData *slice = [source subdataWithRange:NSMakeRange([entry[@"offset"] unsignedIntegerValue], [entry[@"size"] unsignedIntegerValue])];
    if ([MizarSha256OfData(slice) isEqual:sha]) parts[sha] = slice;
  }
}

static BOOL MizarValidHostVersion(id value) {
  return [value isKindOfClass:NSString.class] && [value length] > 0 && [value length] <= 64 &&
         [value rangeOfString:@"^[0-9]+(?:\\.[0-9]+){0,3}$" options:NSRegularExpressionSearch].location != NSNotFound;
}

static NSString *MizarVersionSegment(NSArray<NSString *> *parts, NSUInteger index) {
  NSString *value = index < parts.count ? parts[index] : @"0";
  NSUInteger offset = 0;
  while (offset + 1 < value.length && [value characterAtIndex:offset] == '0') offset++;
  return [value substringFromIndex:offset];
}

static NSInteger MizarCompareVersions(NSString *left, NSString *right) {
#if MIZAR_RUST_POLICY
  int32_t order = mizar_policy_compare(left.UTF8String, [left lengthOfBytesUsingEncoding:NSUTF8StringEncoding],
                                       right.UTF8String, [right lengthOfBytesUsingEncoding:NSUTF8StringEncoding]);
  if (order >= -1 && order <= 1) return order;
#endif
  NSArray<NSString *> *a = [left componentsSeparatedByString:@"."];
  NSArray<NSString *> *b = [right componentsSeparatedByString:@"."];
  NSUInteger count = MAX(a.count, b.count);
  for (NSUInteger index = 0; index < count; index += 1) {
    NSString *x = MizarVersionSegment(a, index), *y = MizarVersionSegment(b, index);
    if (x.length != y.length) return x.length < y.length ? -1 : 1;
    NSComparisonResult order = [x compare:y options:NSLiteralSearch];
    if (order != NSOrderedSame) return order == NSOrderedAscending ? -1 : 1;
  }
  return 0;
}

@interface MizarBundleUpdater ()
@property(nonatomic, copy) NSString *rootPath;
@property(nonatomic, strong) dispatch_queue_t workQueue;
@property(nonatomic, copy) NSString *current;
@property(nonatomic, copy) NSString *previous;
@property(nonatomic, copy) NSString *pending;
@property(nonatomic, copy) NSString *staging;
@property(nonatomic, copy) NSString *etag;
@property(nonatomic, copy) NSString *hostStamp;
@property(nonatomic, copy) NSString *builtinSha;
@property(nonatomic, copy) NSString *builtinPath;
@property(nonatomic, copy) NSArray *builtinSegments;
@property(nonatomic) long long builtinRevision;
@property(nonatomic) long long acceptedRevision;
@property(nonatomic) BOOL firstSession;
@property(nonatomic) BOOL firstScreenReleased;
@property(nonatomic, copy) NSString *trustedBaseURL;
@property(nonatomic, copy) NSString *hostVersion;
@property(nonatomic, copy) NSString *hostBuild;
@property(nonatomic, copy) NSString *hostIdentifier;
@property(nonatomic) BOOL persistenceFailed;
@property(nonatomic, strong) MizarBundleHTTP *activeHTTP;
@property(nonatomic, assign) BOOL stateAwaitingBoot;
@property(nonatomic, assign) NSInteger unconfirmedBoots;
@property(nonatomic, strong) NSMutableOrderedSet<NSString *> *bad;
@property(nonatomic, assign) BOOL startupResolved;
@property(nonatomic, assign) BOOL startupReadCounted;
@property(nonatomic, assign) BOOL coldLaunchStarted;
@property(nonatomic, assign) BOOL coldLaunchWaiting;
@property(nonatomic, assign) NSTimeInterval coldLaunchDeadline;
@property(nonatomic, strong) NSMutableArray<dispatch_block_t> *coldLaunchCompletions;
@property(nonatomic, strong) NSMutableArray<dispatch_block_t> *checkCompletions;
@property(nonatomic, assign) BOOL deferredLaunchPending;
@property(nonatomic, assign) BOOL checking;
@property(nonatomic, assign) CFAbsoluteTime lastCheckAt;
@property(nonatomic) NSUInteger missingManifests;
@property(nonatomic) NSTimeInterval nextManifestPoll;
- (BOOL)saveStateLocked;
- (BOOL)promotePendingLockedAfterNavigation:(BOOL)afterNavigation;
- (BOOL)rollbackLocked;
- (BOOL)cleanupLocked;
- (BOOL)removeUnusedBundleDirectory:(NSString *)directory;
- (BOOL)writeBundleData:(NSData *)data toPath:(NSString *)path;
- (void)failPersistenceLocked;
- (NSData *)readBoundedBundle:(NSString *)path;
- (NSData *)rebuildInlineDelta:(NSDictionary *)delta base:(NSString *)base size:(NSUInteger)size sha:(NSString *)sha;
- (instancetype)initWithDirectory:(NSString *)directory builtinPath:(NSString *)builtinPath baseURL:(NSString *)baseURL hostVersion:(NSString *)version build:(NSString *)build identifier:(NSString *)identifier configuration:(NSDictionary *)config;
@end

@implementation MizarBundleUpdater

+ (MizarBundleUpdater *)shared {
  static MizarBundleUpdater *instance;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    instance = [[MizarBundleUpdater alloc] initPrivate];
  });
  return instance;
}

- (instancetype)initPrivate {
  NSString *support = NSSearchPathForDirectoriesInDomains(NSApplicationSupportDirectory, NSUserDomainMask, YES).firstObject;
  NSBundle *bundle = NSBundle.mainBundle;
  NSDictionary *owner = [MizarHostConfig runtimeOwner];
  NSString *identity = [NSString stringWithFormat:@"%@|%@|%@", bundle.bundleIdentifier ?: @"", owner[@"appId"] ?: @"", owner[@"environment"] ?: @""];
  return [self initWithDirectory:[support stringByAppendingPathComponent:kMizarBundleRootDirectory] builtinPath:[bundle pathForResource:@"main.lynx" ofType:@"bundle" inDirectory:@"MizarResources"] ?: @"" baseURL:[MizarHostConfig bundleBaseURL] hostVersion:[bundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"" build:[bundle objectForInfoDictionaryKey:@"CFBundleVersion"] ?: @"" identifier:identity configuration:[MizarHostConfig configuration]];
}
- (instancetype)initWithDirectory:(NSString *)directory builtinPath:(NSString *)builtinPath baseURL:(NSString *)baseURL hostVersion:(NSString *)version build:(NSString *)build identifier:(NSString *)identifier configuration:(NSDictionary *)config {
  if (self = [super init]) {
    _rootPath = directory; _builtinPath = builtinPath; _trustedBaseURL = MizarValidatedBundleBaseURL(baseURL, YES); _hostVersion = version; _hostBuild = build; _hostIdentifier = identifier;
    _workQueue = dispatch_queue_create("org.mizar.bundle-updater", DISPATCH_QUEUE_SERIAL);
    _current = @"";
    _previous = @"";
    _pending = @"";
    _etag = @"";
    _hostStamp = @"";
    _builtinSha = @"";
    _bad = [NSMutableOrderedSet orderedSet];
    _coldLaunchCompletions = [NSMutableArray array];
    _checkCompletions = [NSMutableArray array];
    _builtinRevision = MizarUnsignedInteger(config[@"bundleRevision"]);
    _builtinSegments = [config[@"inlineSegments"] isKindOfClass:NSArray.class] ? [config[@"inlineSegments"] copy] : @[];
    if (_builtinRevision <= 0) {
      _trustedBaseURL = @"";
      _firstSession = YES;
    } else {
      [self loadState];
      [self syncHostStamp:MizarValidSha(config[@"builtinSha"])];
    }
  }
  return self;
}

- (void)checkAfterFirstScreen {
  @synchronized(self) {
    if (!self.firstSession || self.firstScreenReleased || !self.enabled) return;
    self.firstScreenReleased = YES;
  }
  // 不在主线程首帧回调中清理缓存或创建网络会话；重建页面也不重复派发。
  dispatch_async(self.workQueue, ^{ [self checkForUpdateWithReason:@"first-screen"]; });
}

- (void)returnedToForeground {
  BOOL notify = NO;
  @synchronized(self) {
    if (self.coldLaunchWaiting || !self.enabled) return;
    self.firstSession = NO;
    self.deferredLaunchPending = NO;
    notify = self.pending.length > 0;
  }
  if (notify) [[NSNotificationCenter defaultCenter] postNotificationName:MizarBundleReadyNotification object:self];
  [self checkForUpdateWithReason:@"foreground"];
}

#pragma mark - 启动与换包

- (NSTimeInterval)coldLaunchTimeout { return kMizarBundleColdLaunchTimeout; }

- (void)prepareForColdLaunchWithCompletion:(dispatch_block_t)completion {
  if (!NSThread.isMainThread) {
    dispatch_async(dispatch_get_main_queue(), ^{ [self prepareForColdLaunchWithCompletion:completion]; });
    return;
  }
  @synchronized(self) {
    if (self.firstSession) {
      // 首屏不请求清单。显示完成后预取，安全导航或真实后台返回后才允许切换。
      self.coldLaunchStarted = YES;
      self.startupResolved = YES;
      completion();
      return;
    }
    if (self.coldLaunchStarted && !self.coldLaunchWaiting) {
      completion();
      return;
    }
    [self.coldLaunchCompletions addObject:[completion copy]];
    if (self.coldLaunchStarted) return;
    self.coldLaunchStarted = YES;
    self.coldLaunchWaiting = YES;
    self.coldLaunchDeadline = NSProcessInfo.processInfo.systemUptime + [self coldLaunchTimeout];
    // 先确定离线兜底（包括上次已缓存的 pending/坏包回退），之后迟到下载不能改变它。
    [self resolveStartupLocked];
  }
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)([self coldLaunchTimeout] * NSEC_PER_SEC)),
                 dispatch_get_main_queue(), ^{ [self finishColdLaunchAllowingUpdate:NO]; });
  [self checkForUpdateWithReason:@"cold-launch" completion:^{
    [self finishColdLaunchAllowingUpdate:YES];
  }];
}

- (void)finishColdLaunchAllowingUpdate:(BOOL)allowUpdate {
  NSArray<dispatch_block_t> *completions;
  @synchronized(self) {
    if (!self.coldLaunchWaiting) return;
    // 即使主线程延迟派发了定时器，超过总预算也绝不提升新包。
    if (allowUpdate && NSProcessInfo.processInfo.systemUptime < self.coldLaunchDeadline) {
      if (self.pending.length > 0) [self promotePendingLockedAfterNavigation:NO];
    } else {
      self.deferredLaunchPending = YES;
    }
    self.coldLaunchWaiting = NO;
    completions = [self.coldLaunchCompletions copy];
    [self.coldLaunchCompletions removeAllObjects];
    NSLog(@"[MizarBundleUpdater] cold launch ready: %@ (%@)", self.currentLabel,
          self.deferredLaunchPending ? @"5s fallback" : @"check finished");
  }
  for (dispatch_block_t completion in completions) completion();
}

- (void)resolveStartupLocked {
  if (self.startupResolved) return;
  self.startupResolved = YES;
  if (self.stateAwaitingBoot && self.unconfirmedBoots >= kMizarBundleMaxUnconfirmedBoots) {
    NSLog(@"[MizarBundleUpdater] new bundle never confirmed boot, rolling back: %@", MizarShortSha(self.current));
    [self rollbackLocked];
  } else if (self.pending.length > 0) {
    [self promotePendingLockedAfterNavigation:NO];
  }
}

- (NSData *)dataForBuiltinBundleRequest {
  @synchronized(self) {
    [self resolveStartupLocked];
    BOOL countBoot = !self.startupReadCounted;
    self.startupReadCounted = YES;
    return [self readCurrentLockedCountingBoot:countBoot];
  }
}

- (NSData *)promotePendingForApply {
  return [self promotePendingForApplyAfterNavigation:NO];
}

- (NSData *)promotePendingForApplyAfterNavigation:(BOOL)afterNavigation {
  @synchronized(self) {
    if (self.pending.length == 0 || self.coldLaunchWaiting || self.deferredLaunchPending) return nil;
    if (![self promotePendingLockedAfterNavigation:afterNavigation]) return nil;
    NSData *data = [self readCurrentLockedCountingBoot:YES];
    if (data.length) self.firstSession = NO;
    return data;
  }
}

- (NSData *)currentBundleData {
  @synchronized(self) {
    return [self readCurrentLockedCountingBoot:NO];
  }
}

- (BOOL)hasPending {
  @synchronized(self) {
    return self.pending.length > 0 && !self.firstSession && !self.coldLaunchWaiting && !self.deferredLaunchPending;
  }
}

- (BOOL)hasNavigationPending {
  @synchronized(self) {
    return self.firstSession && self.firstScreenReleased && self.pending.length > 0 &&
      !self.coldLaunchWaiting && !self.deferredLaunchPending && self.enabled;
  }
}

- (BOOL)awaitingBoot {
  @synchronized(self) {
    return self.stateAwaitingBoot;
  }
}

- (NSString *)currentLabel {
  @synchronized(self) {
    return self.current.length == 0 ? @"builtin" : MizarShortSha(self.current);
  }
}

- (BOOL)enabled { @synchronized(self) { return self.trustedBaseURL.length > 0 && !self.persistenceFailed; } }
- (BOOL)reportBooted {
  @synchronized(self) {
    if (!self.stateAwaitingBoot && self.unconfirmedBoots == 0) return YES;
    if (self.persistenceFailed) return NO;
    NSLog(@"[MizarBundleUpdater] bundle boot confirmed: %@", MizarShortSha(self.current));
    self.stateAwaitingBoot = NO;
    self.unconfirmedBoots = 0;
    if (![self saveStateLocked]) { [self failPersistenceLocked]; return NO; }
    return YES;
  }
}

- (BOOL)rollbackUnbootedBundleWithReason:(NSString *)reason {
  @synchronized(self) {
    if (!self.stateAwaitingBoot || self.current.length == 0) return NO;
    NSLog(@"[MizarBundleUpdater] rolling back unconfirmed bundle %@", MizarShortSha(self.current));
    return [self rollbackLocked];
  }
}

- (BOOL)promotePendingLockedAfterNavigation:(BOOL)afterNavigation {
  if (self.persistenceFailed || (self.firstSession && !(afterNavigation && self.hasNavigationPending))) return NO;
  NSString *next = self.pending;
  NSData *candidate = MizarIsSha256(next) ? [self readBoundedBundle:[self bundlePathForSha:next]] : nil;
  self.pending = @"";
  if (!candidate.length || ![MizarSha256OfData(candidate) isEqual:next] || [self.bad containsObject:next] || [next isEqualToString:self.current]) {
    if (![self saveStateLocked]) [self failPersistenceLocked];
    return NO;
  }
  self.previous = self.current;
  self.current = next;
  self.stateAwaitingBoot = YES;
  self.unconfirmedBoots = 0;
  NSLog(@"[MizarBundleUpdater] promoted bundle %@", MizarShortSha(next));
  if (![self saveStateLocked]) { [self failPersistenceLocked]; return NO; }
  [self cleanupLocked];
  return YES;
}

- (BOOL)rollbackLocked {
  NSString *oldCurrent = self.current;
  if (self.current.length > 0) [self addBadLocked:self.current];
  NSString *fallback = @"";
  if (self.previous.length > 0 && ![self.bad containsObject:self.previous] &&
      [self readBoundedBundle:[self bundlePathForSha:self.previous]]) {
    fallback = self.previous;
  }
  self.current = fallback;
  self.previous = @"";
  if ([self.bad containsObject:self.pending]) self.pending = @"";
  self.stateAwaitingBoot = NO;
  self.unconfirmedBoots = 0;
  if (![self saveStateLocked]) { [self failPersistenceLocked]; return oldCurrent.length > 0; }
  [self cleanupLocked];
  return ![self.current isEqual:oldCurrent];
}

- (NSData *)readCurrentLockedCountingBoot:(BOOL)countBoot {
  if (self.persistenceFailed || self.current.length == 0) return nil;
  NSData *data = [self readBoundedBundle:[self bundlePathForSha:self.current]];
  if (data.length == 0 || data.length > kMizarBundleMaxBytes || ![MizarSha256OfData(data) isEqualToString:self.current]) {
    NSLog(@"[MizarBundleUpdater] current bundle unreadable, using builtin");
    [self rollbackLocked];
    return [self readCurrentLockedCountingBoot:NO];
  }
  if (countBoot && self.stateAwaitingBoot) {
    self.unconfirmedBoots += 1;
    if (![self saveStateLocked]) { [self failPersistenceLocked]; return nil; }
  }
  return data;
}

#pragma mark - 检测与下载

- (NSURLSessionConfiguration *)HTTPConfiguration { return NSURLSessionConfiguration.ephemeralSessionConfiguration; }

- (NSTimeInterval)checkUptime { return NSProcessInfo.processInfo.systemUptime; }

- (BOOL)deferManifestPoll {
  @synchronized(self) { return [self checkUptime] < self.nextManifestPoll; }
}

- (void)checkForUpdateWithReason:(NSString *)reason {
  [self checkForUpdateWithReason:reason completion:nil];
}

- (void)finishUpdateCheck {
  NSArray<dispatch_block_t> *completions;
  @synchronized(self) {
    self.checking = NO;
    self.activeHTTP = nil;
    completions = [self.checkCompletions copy];
    [self.checkCompletions removeAllObjects];
  }
  dispatch_async(dispatch_get_main_queue(), ^{
    for (dispatch_block_t completion in completions) completion();
  });
}

- (void)checkForUpdateWithReason:(NSString *)reason completion:(nullable dispatch_block_t)completion {
  @synchronized(self) {
    if (!self.enabled || (self.firstSession && !self.firstScreenReleased) ||
        (!self.firstSession && [reason isEqualToString:@"first-screen"])) {
      if (completion) dispatch_async(dispatch_get_main_queue(), completion);
      return;
    }
    CFAbsoluteTime now = [self checkUptime];
    if (self.checking) {
      if (completion) [self.checkCompletions addObject:[completion copy]];
      return;
    }
    BOOL lifecycle = [reason isEqualToString:@"cold-launch"] || [reason isEqualToString:@"foreground"];
    if (!lifecycle && self.lastCheckAt > 0 && now - self.lastCheckAt < kMizarBundleCheckInterval) {
      if (completion) dispatch_async(dispatch_get_main_queue(), completion);
      return;
    }
    // An actual failed unlink must not permit one more 64 MiB artifact on every
    // check. Retry our stale cache here, without discarding last-good pointers.
    if (![self cleanupLocked]) { if (completion) dispatch_async(dispatch_get_main_queue(), completion); return; }
    if (completion) [self.checkCompletions addObject:[completion copy]];
    self.checking = YES;
    self.lastCheckAt = now;
  }
  NSString *base = [self manifestBaseURL];
  if (base.length == 0) {
    [self finishUpdateCheck];
    return;
  }
  NSURL *manifestURL = [NSURL URLWithString:[base stringByAppendingString:kMizarBundleManifestName]];
  NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:manifestURL
                                                         cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                                     timeoutInterval:15];
  NSString *etag;
  @synchronized(self) {
    etag = self.etag;
  }
  if (etag.length > 0) [request setValue:etag forHTTPHeaderField:@"If-None-Match"];
  MizarBundleHTTP *task = [MizarBundleHTTP fetch:request configuration:[self HTTPConfiguration] maximum:256 * 1024 expected:-1 allow304:YES timeout:15 completion:^(NSData *data, NSHTTPURLResponse *response, NSError *error) {
          dispatch_async(self.workQueue, ^{
            @try {
              [self handleManifestData:data response:response error:error base:base reason:reason];
            } @catch (NSException *exception) {
              NSLog(@"[MizarBundleUpdater] update check failed safely");
            }
            [self finishUpdateCheck];
          });
        }];
  @synchronized(self) { self.activeHTTP = task; }
}

- (void)handleManifestData:(NSData *)data
                  response:(NSURLResponse *)response
                     error:(NSError *)error
                      base:(NSString *)base
                    reason:(NSString *)reason {
  NSHTTPURLResponse *http = [response isKindOfClass:NSHTTPURLResponse.class] ? (NSHTTPURLResponse *)response : nil;
  @synchronized(self) {
    // 5-minute polling: one miss changes nothing, then skip 1, 3 or at most 5 ticks.
    // Anchor to dispatch, not completion; allow small bridge jitter around the due tick.
    self.missingManifests = http.statusCode == 404 ? MIN(self.missingManifests + 1, 4) : 0;
    self.nextManifestPoll = self.missingManifests < 2 ? 0 : self.lastCheckAt + (self.missingManifests - 1) * 600 - 1;
  }
  if (error != nil || http == nil) {
    NSLog(@"[MizarBundleUpdater] manifest request failed safely");
    return;
  }
  if (http.statusCode == 304) return;
  if (http.statusCode != 200 || data.length == 0 || data.length > 256 * 1024) {
    NSLog(@"[MizarBundleUpdater] manifest unavailable (%@): HTTP %ld", reason, (long)http.statusCode);
    return;
  }
  NSString *newEtag = [http valueForHTTPHeaderField:@"ETag"] ?: @"";
  if (![newEtag isKindOfClass:NSString.class] || newEtag.length > 1024 || [newEtag rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location != NSNotFound) newEtag = @"";
  id manifest = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
  if (![manifest isKindOfClass:NSDictionary.class]) return;
  id schema = manifest[@"schema"]; NSDictionary *bundle = manifest[@"bundle"];
  long long revision = MizarUnsignedInteger(manifest[@"bundleRevision"]);
  if (self.builtinRevision <= 0 || revision <= self.builtinRevision) return;
  @synchronized(self) {
    if (self.persistenceFailed || revision <= self.acceptedRevision) return;
  }
  if (![schema isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)schema) == CFBooleanGetTypeID() || ![schema isEqual:@1] || ![bundle isKindOfClass:NSDictionary.class]) {
    NSLog(@"[MizarBundleUpdater] unsupported manifest");
    return;
  }
  NSString *file = [bundle[@"file"] isKindOfClass:NSString.class] ? bundle[@"file"] : @"";
  NSString *sha = [bundle[@"sha256"] isKindOfClass:NSString.class] ? [bundle[@"sha256"] lowercaseString] : @"";
  id rawSize = bundle[@"size"];
  long long size = [rawSize isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)rawSize) != CFBooleanGetTypeID() && [rawSize doubleValue] == floor([rawSize doubleValue]) ? [rawSize longLongValue] : -1;
  NSRegularExpression *namePattern = [NSRegularExpression regularExpressionWithPattern:@"^main\\.([0-9a-f]{12})\\.lynx\\.bundle$"
                                                                               options:0
                                                                                 error:nil];
  NSTextCheckingResult *match = [namePattern firstMatchInString:file options:0 range:NSMakeRange(0, file.length)];
  if (!MizarIsSha256(sha) || match == nil || ![sha hasPrefix:[file substringWithRange:[match rangeAtIndex:1]]] ||
      size <= 0 || (uint64_t)size > kMizarBundleMaxBytes) {
    NSLog(@"[MizarBundleUpdater] invalid manifest bundle entry");
    return;
  }
  NSString *minHost = [manifest[@"minHostVersion"] isKindOfClass:NSString.class] ? manifest[@"minHostVersion"] : @"";
  NSString *hostVersion = self.hostVersion;
  if (manifest[@"minHostVersion"] && ![manifest[@"minHostVersion"] isKindOfClass:NSString.class]) return;
  if (minHost.length && (!MizarValidHostVersion(minHost) || !MizarValidHostVersion(hostVersion))) return;
  if (minHost.length > 0 && MizarCompareVersions(hostVersion, minHost) < 0) {
    NSLog(@"[MizarBundleUpdater] remote bundle needs host %@, current host %@", minHost, hostVersion);
    @synchronized(self) {
      self.etag = newEtag;
      if (![self saveStateLocked]) [self failPersistenceLocked];
    }
    return;
  }
  NSString *builtinSha = [self resolveBuiltinSha];
  @synchronized(self) {
    if (self.persistenceFailed || revision <= self.acceptedRevision || [self.bad containsObject:sha]) return;
    BOOL sameActive = [sha isEqualToString:self.current.length ? self.current : builtinSha];
    if (sameActive || [sha isEqualToString:self.pending]) {
      self.acceptedRevision = revision;
      if (sameActive) self.pending = @"";
      self.etag = newEtag;
      if (![self saveStateLocked]) [self failPersistenceLocked];
      else if (sameActive) [self cleanupLocked];
      return;
    }
    if (![self cleanupLocked]) return;
  }

  // The serial downloader and main-thread warm apply share the same cache.
  // Protect the actually staging artifact before I/O, until pending commit;
  // promotion's GC must not unlink bytes between write and state publication.
  @synchronized(self) { if (self.persistenceFailed) return; self.staging = sha; }
  @try {
  NSString *target = [self bundlePathForSha:sha];
  NSData *existing = [self readBoundedBundle:target];
  NSDictionary *delta = MizarValidInlineDelta(manifest[@"inlineDelta"], sha, (NSUInteger)size) ? manifest[@"inlineDelta"] : nil;
  if (existing.length != (NSUInteger)size || ![MizarSha256OfData(existing) isEqualToString:sha]) {
    NSURL *bundleURL = [NSURL URLWithString:[base stringByAppendingString:file]];
    NSData *downloaded = delta ? [self rebuildInlineDelta:delta base:base size:(NSUInteger)size sha:sha] : nil;
    if (!downloaded) downloaded = [self synchronousDownload:bundleURL maxBytes:(NSUInteger)size];
    if (downloaded.length != (NSUInteger)size || ![MizarSha256OfData(downloaded) isEqualToString:sha]) {
      NSLog(@"[MizarBundleUpdater] bundle checksum mismatch for %@ (%lu bytes)", MizarShortSha(sha), (unsigned long)downloaded.length);
      return;
    }
    NSString *directory = [target stringByDeletingLastPathComponent];
    [NSFileManager.defaultManager createDirectoryAtPath:directory withIntermediateDirectories:YES attributes:nil error:nil];
    NSDictionary *parent = [NSFileManager.defaultManager attributesOfItemAtPath:directory error:nil];
    NSString *root = [self.rootPath stringByResolvingSymlinksInPath];
    if (![parent[NSFileType] isEqual:NSFileTypeDirectory] || ![[directory stringByResolvingSymlinksInPath] hasPrefix:[root stringByAppendingString:@"/"]]) return;
    if (![self writeBundleData:downloaded toPath:target]) {
      NSLog(@"[MizarBundleUpdater] cannot write bundle %@", MizarShortSha(sha));
      return;
    }
    [[NSURL fileURLWithPath:self.rootPath] setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:nil];
  }
  if (delta) {
    NSData *index = [NSJSONSerialization dataWithJSONObject:delta[@"segments"] options:0 error:nil];
    if (index.length && index.length <= 32 * 1024) {
      NSString *path = [target.stringByDeletingLastPathComponent stringByAppendingPathComponent:@"inline-index.json"];
      [index writeToFile:path options:NSDataWritingAtomic error:nil];
    }
  }
  BOOL notify = NO;
  @synchronized(self) {
    if (self.persistenceFailed || revision <= self.acceptedRevision || [self.bad containsObject:sha]) return;
    self.acceptedRevision = revision;
    self.pending = [sha isEqualToString:self.current.length ? self.current : builtinSha] ? @"" : sha;
    self.etag = newEtag;
    if (![self saveStateLocked]) { [self failPersistenceLocked]; return; }
    [self cleanupLocked];
    // 冷启动自己负责首次选包；超时的迟到包不能通知页面或被启动时的状态查询换上。
    notify = self.hasPending || self.hasNavigationPending;
    NSLog(@"[MizarBundleUpdater] bundle ready: %@ (%@)", MizarShortSha(sha), reason);
  }
  if (notify) {
    dispatch_async(dispatch_get_main_queue(), ^{
      [[NSNotificationCenter defaultCenter] postNotificationName:MizarBundleReadyNotification object:self];
    });
  }
  } @finally {
    @synchronized(self) { self.staging = @""; if (!self.persistenceFailed) [self cleanupLocked]; }
  }
}

- (BOOL)writeBundleData:(NSData *)data toPath:(NSString *)path { return [data writeToFile:path options:NSDataWritingAtomic error:nil]; }

// 仅在下载串行队列运行。索引或分段不可用时回退一次普通整包，绝不执行半成品。
- (NSData *)rebuildInlineDelta:(NSDictionary *)delta base:(NSString *)base size:(NSUInteger)size sha:(NSString *)sha {
  NSArray *segments = delta[@"segments"];
  NSMutableDictionary<NSString *, NSNumber *> *wanted = [NSMutableDictionary dictionary];
  for (NSDictionary *entry in segments) {
    NSString *key = entry[@"sha256"];
    if (wanted[key] && ![wanted[key] isEqual:entry[@"size"]]) return nil;
    wanted[key] = entry[@"size"];
  }
  NSMutableDictionary<NSString *, NSData *> *parts = [NSMutableDictionary dictionary];
  NSString *current;
  @synchronized(self) { current = self.current; }
  if (current.length) {
    NSString *path = [self bundlePathForSha:current];
    NSString *sidecar = [path.stringByDeletingLastPathComponent stringByAppendingPathComponent:@"inline-index.json"];
    NSData *index = [self readBoundedFile:sidecar maximum:32 * 1024];
    if (index.length) {
      id entries = [NSJSONSerialization JSONObjectWithData:index options:0 error:nil];
      MizarReuseInlineSegments([self readBoundedBundle:path], entries, wanted, parts);
    }
  }
  if (parts.count < wanted.count && self.builtinSegments.count) {
    MizarReuseInlineSegments([self readBoundedBundle:self.builtinPath], self.builtinSegments, wanted, parts);
  }
  if (wanted.count - parts.count > 4 || (!parts.count && wanted.count == segments.count)) return nil;
  NSUInteger liteSize = [delta[@"size"] unsignedIntegerValue];
  NSData *lite = [self synchronousDownload:[NSURL URLWithString:[base stringByAppendingString:delta[@"file"]]] maxBytes:liteSize];
  if (lite.length != liteSize || ![MizarSha256OfData(lite) isEqual:delta[@"sha256"]]) return nil;
  for (NSString *key in wanted) {
    if (parts[key]) continue;
    NSUInteger length = wanted[key].unsignedIntegerValue;
    NSString *file = [NSString stringWithFormat:@"static/inline/%@.bundle", key];
    NSData *part = [self synchronousDownload:[NSURL URLWithString:[base stringByAppendingString:file]] maxBytes:length];
    if (part.length != length || ![MizarSha256OfData(part) isEqual:key]) return nil;
    parts[key] = part;
  }
  NSMutableData *result = [NSMutableData dataWithCapacity:size];
  NSUInteger cursor = 0;
  for (NSDictionary *entry in segments) {
    NSUInteger gap = [entry[@"offset"] unsignedIntegerValue] - result.length;
    if (gap > liteSize - cursor) return nil;
    [result appendBytes:(const uint8_t *)lite.bytes + cursor length:gap];
    cursor += gap;
    [result appendData:parts[entry[@"sha256"]]];
  }
  [result appendBytes:(const uint8_t *)lite.bytes + cursor length:liteSize - cursor];
  return result.length == size && [MizarSha256OfData(result) isEqual:sha] ? result : nil;
}

- (NSData *)synchronousDownload:(NSURL *)url maxBytes:(NSUInteger)maxBytes {
  dispatch_semaphore_t done = dispatch_semaphore_create(0);
  __block NSData *result = nil;
  NSURLRequest *request = [NSURLRequest requestWithURL:url
                                           cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                       timeoutInterval:60];
  MizarBundleHTTP *task = [MizarBundleHTTP fetch:request configuration:[self HTTPConfiguration] maximum:maxBytes expected:(NSInteger)maxBytes allow304:NO timeout:60 completion:^(NSData *data, NSHTTPURLResponse *http, NSError *error) {
          if (error == nil && http.statusCode == 200 && data.length == maxBytes) result = data;
          dispatch_semaphore_signal(done);
        }];
  @synchronized(self) { self.activeHTTP = task; }
  // HTTP owns its real deadline/cancel/finalization. A caller timeout must not
  // abandon a still-buffering task; only this private serial worker waits.
  dispatch_semaphore_wait(done, DISPATCH_TIME_FOREVER);
  return result;
}

/// Immutable compile-owned HTTPS trust directory; no user-default override.
- (NSString *)manifestBaseURL {
  return self.trustedBaseURL;
}

#pragma mark - 状态文件

- (NSString *)statePath {
  return [self.rootPath stringByAppendingPathComponent:@"state.json"];
}

- (NSString *)bundlePathForSha:(NSString *)sha {
  return [[self.rootPath stringByAppendingPathComponent:sha] stringByAppendingPathComponent:kMizarBundleFileName];
}

- (NSString *)builtinBundlePath {
  return self.builtinPath;
}

- (void)loadState {
  NSDictionary *attributes = [NSFileManager.defaultManager attributesOfItemAtPath:[self statePath] error:nil];
  if (![attributes[NSFileType] isEqual:NSFileTypeRegular] || [attributes fileSize] > 65536) return;
  NSData *data = [NSData dataWithContentsOfFile:[self statePath]];
  NSDictionary *state = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
  if (![state isKindOfClass:NSDictionary.class]) return;
  id schema = state[@"schema"], awaiting = state[@"awaitingBoot"], boots = state[@"unconfirmedBoots"];
  if (![schema isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)schema) == CFBooleanGetTypeID() || ![schema isEqual:@1] || ![awaiting isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)awaiting) != CFBooleanGetTypeID() || ![boots isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)boots) == CFBooleanGetTypeID() || !isfinite([boots doubleValue]) || [boots doubleValue] != floor([boots doubleValue]) || [boots doubleValue] < 0 || [boots doubleValue] > kMizarBundleMaxUnconfirmedBoots || ![state[@"bad"] isKindOfClass:NSArray.class] || [state[@"bad"] count] > kMizarBundleMaxBadEntries) return;
  for (NSString *key in @[@"current", @"previous", @"pending", @"builtinSha"]) if (![state[key] isKindOfClass:NSString.class] || ([state[key] length] && !MizarIsSha256(state[key]))) return;
  for (id sha in state[@"bad"]) if (!MizarIsSha256(sha)) return;
  long long accepted = MizarUnsignedInteger(state[@"acceptedRevision"]);
  if (accepted < self.builtinRevision || (accepted == self.builtinRevision && ([state[@"current"] length] || [state[@"pending"] length] || [state[@"previous"] length]))) return;
  self.acceptedRevision = accepted;
  self.current = MizarValidSha(state[@"current"]);
  self.previous = MizarValidSha(state[@"previous"]);
  self.pending = MizarValidSha(state[@"pending"]);
  self.etag = [state[@"etag"] isKindOfClass:NSString.class] && [state[@"etag"] length] <= 1024 && [state[@"etag"] rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location == NSNotFound ? state[@"etag"] : @"";
  self.hostStamp = [state[@"hostStamp"] isKindOfClass:NSString.class] ? state[@"hostStamp"] : @"";
  self.builtinSha = MizarValidSha(state[@"builtinSha"]);
  self.stateAwaitingBoot = [awaiting boolValue]; self.unconfirmedBoots = [boots integerValue];
  if ([state[@"bad"] isKindOfClass:NSArray.class]) {
    for (id sha in state[@"bad"]) {
      if (MizarIsSha256(sha)) [self.bad addObject:sha];
    }
  }
}

/// 安装包升级（或重装）后内置包变了：丢掉为旧安装包下载的包，回到新的内置包。
- (void)syncHostStamp:(NSString *)builtinHash {
  if (!builtinHash.length) {
    NSData *builtin = [self readBoundedBundle:[self builtinBundlePath]];
    if (!builtin.length) { @synchronized(self) { [self failPersistenceLocked]; } return; }
    builtinHash = MizarSha256OfData(builtin);
  }
  NSString *stamp = MizarBundleTrustIdentifier([NSString stringWithFormat:@"%@\n%@\n%@\n%@\n%@\n%lld", self.hostVersion, self.hostBuild, self.hostIdentifier, builtinHash, MizarBundleTrustIdentifier(self.trustedBaseURL), self.builtinRevision]);
  @synchronized(self) {
    if ([stamp isEqualToString:self.hostStamp] && [self.builtinSha isEqual:builtinHash]) return;
    self.firstSession = YES;
    self.acceptedRevision = self.builtinRevision;
    NSLog(@"[MizarBundleUpdater] host trust changed, resetting downloaded bundles");
    self.hostStamp = stamp;
    self.current = @"";
    self.previous = @"";
    self.pending = @"";
    self.etag = @"";
    self.builtinSha = builtinHash;
    self.stateAwaitingBoot = NO;
    self.unconfirmedBoots = 0;
    [self.bad removeAllObjects];
    if (![self saveStateLocked]) { [self failPersistenceLocked]; return; }
    [self cleanupLocked];
  }
}

- (BOOL)saveStateLocked {
  [NSFileManager.defaultManager createDirectoryAtPath:self.rootPath withIntermediateDirectories:YES attributes:nil error:nil];
  NSDictionary *state = @{
    @"schema" : @1,
    @"hostStamp" : self.hostStamp ?: @"",
    @"acceptedRevision" : @(self.acceptedRevision),
    @"current" : self.current ?: @"",
    @"previous" : self.previous ?: @"",
    @"pending" : self.pending ?: @"",
    @"etag" : self.etag ?: @"",
    @"builtinSha" : self.builtinSha ?: @"",
    @"awaitingBoot" : @(self.stateAwaitingBoot),
    @"unconfirmedBoots" : @(self.unconfirmedBoots),
    @"bad" : self.bad.array ?: @[],
  };
  NSData *data = [NSJSONSerialization dataWithJSONObject:state options:0 error:nil];
  if (![data writeToFile:[self statePath] options:NSDataWritingAtomic error:nil]) {
    NSLog(@"[MizarBundleUpdater] state not saved");
    return NO;
  }
  return YES;
}
- (void)failPersistenceLocked {
  self.persistenceFailed = YES; self.current = @""; self.previous = @""; self.pending = @""; self.etag = @""; self.stateAwaitingBoot = NO; self.unconfirmedBoots = 0;
  // Preserve on-disk last-good artifacts when state commit failed. They are
  // not selected/executed this process; a future boot must commit before use.
}
- (NSData *)readBoundedBundle:(NSString *)path {
  return [self readBoundedFile:path maximum:kMizarBundleMaxBytes];
}
- (NSData *)readBoundedFile:(NSString *)path maximum:(NSUInteger)maximum {
  if (!path.length) return nil;
  if (![path isEqual:self.builtinPath]) {
    NSDictionary *parent = [NSFileManager.defaultManager attributesOfItemAtPath:path.stringByDeletingLastPathComponent error:nil];
    NSString *root = [self.rootPath stringByResolvingSymlinksInPath];
    if (![parent[NSFileType] isEqual:NSFileTypeDirectory] || ![[path stringByResolvingSymlinksInPath] hasPrefix:[root stringByAppendingString:@"/"]]) return nil;
  }
  NSDictionary *attributes = [NSFileManager.defaultManager attributesOfItemAtPath:path error:nil];
  if (![attributes[NSFileType] isEqual:NSFileTypeRegular] || ![attributes fileSize] || [attributes fileSize] > maximum) return nil;
  NSData *data = [NSData dataWithContentsOfFile:path options:NSDataReadingMappedIfSafe error:nil];
  return data.length == [attributes fileSize] ? data : nil;
}

- (void)addBadLocked:(NSString *)sha {
  [self.bad addObject:sha];
  while (self.bad.count > kMizarBundleMaxBadEntries) [self.bad removeObjectAtIndex:0];
}

/// 只保留 current / previous / pending 三份包；真正删除失败阻止后续下载。
- (BOOL)removeUnusedBundleDirectory:(NSString *)directory {
  NSError *error; BOOL removed = [NSFileManager.defaultManager removeItemAtPath:directory error:&error];
  return removed || error.code == NSFileNoSuchFileError;
}
- (BOOL)cleanupLocked {
  NSArray<NSString *> *children = [NSFileManager.defaultManager contentsOfDirectoryAtPath:self.rootPath error:nil];
  if (!children) return NO;
  BOOL cleaned = YES;
  for (NSString *name in children) {
    if (!MizarIsSha256(name)) continue;
    if ([name isEqualToString:self.current] || [name isEqualToString:self.previous] || [name isEqualToString:self.pending] || [name isEqualToString:self.staging]) continue;
    if (![self removeUnusedBundleDirectory:[self.rootPath stringByAppendingPathComponent:name]]) cleaned = NO;
  }
  if (!cleaned) NSLog(@"[MizarBundleUpdater] stale cache cleanup incomplete; further download held");
  return cleaned;
}

- (NSString *)resolveBuiltinSha {
  @synchronized(self) {
    if (self.builtinSha.length > 0) return self.builtinSha;
  }
  NSData *data = [self readBoundedBundle:[self builtinBundlePath]];
  if (data.length == 0) return @"";
  NSString *sha = MizarSha256OfData(data);
  @synchronized(self) {
    self.builtinSha = sha;
    if (![self saveStateLocked]) [self failPersistenceLocked];
  }
  return sha;
}

- (void)dealloc { [NSNotificationCenter.defaultCenter removeObserver:self]; [self.activeHTTP cancel]; }

@end
