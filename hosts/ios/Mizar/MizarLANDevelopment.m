#import "MizarLANDevelopment.h"
#if DEBUG
#import "MizarBundleHTTP.h"
#import "MizarDevelopmentBundle.h"
#import <CommonCrypto/CommonDigest.h>
#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <sys/stat.h>
#include <unistd.h>
static const NSUInteger LANBundleMaximum = 64 * 1024 * 1024;
static const char *LANStateName = ".mizar-development-state.json";
static const uint64_t LANStateLifetime = 10 * 60 * 1000;
static BOOL LANString(id value, NSUInteger maximum) {
  return [value isKindOfClass:NSString.class] && [value length] > 0 && [value length] <= maximum && [value rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location == NSNotFound;
}
static BOOL LANHex(id value) { return LANString(value, 64) && [value length] == 64 && [value rangeOfString:@"^[a-f0-9]{64}$" options:NSRegularExpressionSearch].location != NSNotFound; }
static BOOL LANInteger(id value, uint64_t maximum) {
  if (![value isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)value) == CFBooleanGetTypeID()) return NO;
  double number = [value doubleValue]; return isfinite(number) && number >= 1 && number <= maximum && floor(number) == number;
}
static BOOL LANNonnegativeInteger(id value) {
  if (![value isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)value) == CFBooleanGetTypeID()) return NO;
  double number = [value doubleValue]; return isfinite(number) && number >= 0 && number <= 9007199254740991ULL && floor(number) == number;
}
static uint64_t LANMilliseconds(NSDate *date) { return (uint64_t)floor(date.timeIntervalSince1970 * 1000); }
static BOOL LANSession(id value) {
  return LANString(value, 36) && [value length] == 36
    && [[[[NSUUID alloc] initWithUUIDString:value] UUIDString].lowercaseString isEqual:value];
}
static NSDictionary *LANState(id value, NSString *bundleIdentifier, NSDate *now) {
  if (![value isKindOfClass:NSDictionary.class]) return nil;
  NSDictionary *state = value;
  NSSet *keys = [NSSet setWithArray:@[@"schema", @"bundleId", @"session", @"phase", @"revision", @"updatedAt", @"expiresAt"]];
  if (![[NSSet setWithArray:state.allKeys] isEqual:keys] || !LANInteger(state[@"schema"], 1)
      || ![state[@"bundleId"] isEqual:bundleIdentifier] || !LANSession(state[@"session"]) || !LANString(state[@"phase"], 32)
      || ![@[@"connecting", @"loading", @"ready", @"disconnected", @"unavailable", @"mismatch", @"load-failed"] containsObject:state[@"phase"]]
      || !LANNonnegativeInteger(state[@"revision"]) || !LANInteger(state[@"updatedAt"], 9007199254740991ULL)
      || !LANInteger(state[@"expiresAt"], 9007199254740991ULL)) return nil;
  uint64_t current = LANMilliseconds(now), updated = [state[@"updatedAt"] unsignedLongLongValue], expires = [state[@"expiresAt"] unsignedLongLongValue];
  if (updated > current || expires <= current || expires <= updated || expires - updated > LANStateLifetime || expires - current > LANStateLifetime) return nil;
  return state;
}
static NSError *LANError(NSInteger code, NSString *message) { return [NSError errorWithDomain:@"org.mizar.development.lan" code:code userInfo:@{NSLocalizedDescriptionKey:message}]; }
static BOOL LANIdentity(NSDictionary *identity) {
  NSSet *keys = [NSSet setWithArray:@[@"schema",@"platform",@"appId",@"environment",@"moduleFingerprint",@"nativeFingerprint"]];
  return [identity isKindOfClass:NSDictionary.class] && [[NSSet setWithArray:identity.allKeys] isEqual:keys]
    && LANInteger(identity[@"schema"], 1) && [identity[@"platform"] isEqual:@"ios"]
    && LANString(identity[@"appId"], 256) && LANString(identity[@"environment"], 64)
    && LANHex(identity[@"moduleFingerprint"]) && LANHex(identity[@"nativeFingerprint"]);
}
NSURL *MizarLANConnectionURL(id value) {
  if (!LANString(value, 512)) return nil;
  NSString *input = value;
  NSRegularExpression *expression = [NSRegularExpression regularExpressionWithPattern:@"^http://(localhost|[0-9]+(?:\\.[0-9]+){3}):([1-9][0-9]{0,4})/mizar-dev/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})/([a-f0-9]{64})$" options:0 error:nil];
  NSTextCheckingResult *match = [expression firstMatchInString:input options:0 range:NSMakeRange(0, input.length)];
  if (!match || !NSEqualRanges(match.range, NSMakeRange(0, input.length))) return nil;
  NSString *host = [input substringWithRange:[match rangeAtIndex:1]];
  NSInteger port = [[input substringWithRange:[match rangeAtIndex:2]] integerValue];
  if (port < 1 || port > 65535) return nil;
  if (![host isEqual:@"localhost"]) {
    NSArray<NSString *> *parts = [host componentsSeparatedByString:@"."]; NSUInteger octets[4];
    if (parts.count != 4) return nil;
    for (NSUInteger index = 0; index < 4; index++) {
      NSString *part = parts[index];
      if (part.length > 3 || (part.length > 1 && [part hasPrefix:@"0"]) || part.integerValue > 255) return nil;
      octets[index] = part.integerValue;
    }
    BOOL private = octets[0] == 10 || (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31)
      || (octets[0] == 192 && octets[1] == 168) || [host isEqual:@"127.0.0.1"];
    if (!private) return nil;
  }
  return [NSURL URLWithString:input];
}
static NSString *LANHash(NSData *data);
static BOOL LANTicketFileMatches(int parent, const char *name, const struct stat *before) {
  struct stat current;
  return fstatat(parent, name, &current, AT_SYMLINK_NOFOLLOW) == 0 && S_ISREG(current.st_mode)
    && current.st_dev == before->st_dev && current.st_ino == before->st_ino && current.st_size == before->st_size
    && current.st_nlink == 1 && current.st_mtimespec.tv_sec == before->st_mtimespec.tv_sec
    && current.st_mtimespec.tv_nsec == before->st_mtimespec.tv_nsec;
}
static NSData *LANReadTicketFile(int parent, const char *name, NSUInteger maximum, struct stat *identity) {
  int file = openat(parent, name, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
  if (file < 0) return nil;
  struct stat before = {0}, after = {0};
  BOOL ordinary = maximum <= 4096 && fstat(file, &before) == 0 && S_ISREG(before.st_mode)
    && before.st_nlink == 1 && before.st_size > 0 && (NSUInteger)before.st_size <= maximum;
  uint8_t bytes[4097]; ssize_t length = 0;
  if (ordinary) {
    ssize_t count;
    do { count = read(file, bytes, sizeof(bytes)); } while (count < 0 && errno == EINTR);
    length = count;
  }
  BOOL stable = ordinary && length == before.st_size && fstat(file, &after) == 0
    && after.st_dev == before.st_dev && after.st_ino == before.st_ino && after.st_size == before.st_size
    && after.st_nlink == 1 && after.st_mtimespec.tv_sec == before.st_mtimespec.tv_sec
    && after.st_mtimespec.tv_nsec == before.st_mtimespec.tv_nsec
    && LANTicketFileMatches(parent, name, &before);
  close(file);
  if (!stable) return nil;
  *identity = before;
  return [NSData dataWithBytes:bytes length:(NSUInteger)length];
}
static NSData *LANReadUSBBundle(int parent, NSUInteger expected) {
  if (!expected || expected > LANBundleMaximum) return nil;
  const char *name = ".mizar-development.bundle";
  int file = openat(parent, name, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
  if (file < 0) return nil;
  struct stat before = {0}, after = {0};
  BOOL ordinary = fstat(file, &before) == 0 && S_ISREG(before.st_mode) && before.st_nlink == 1
    && before.st_uid == getuid() && before.st_size > 0 && (NSUInteger)before.st_size == expected;
  NSMutableData *data = ordinary ? [NSMutableData dataWithLength:expected] : nil;
  NSUInteger offset = 0;
  while (ordinary && offset < expected) {
    ssize_t count = read(file, (uint8_t *)data.mutableBytes + offset, expected - offset);
    if (count < 0 && errno == EINTR) continue;
    if (count <= 0) break;
    offset += (NSUInteger)count;
  }
  BOOL stable = ordinary && offset == expected && fstat(file, &after) == 0
    && after.st_dev == before.st_dev && after.st_ino == before.st_ino && after.st_size == before.st_size
    && after.st_nlink == 1 && after.st_mtimespec.tv_sec == before.st_mtimespec.tv_sec
    && after.st_mtimespec.tv_nsec == before.st_mtimespec.tv_nsec && LANTicketFileMatches(parent, name, &before);
  close(file);
  return stable ? data : nil;
}
static BOOL LANStateDestination(int parent) {
  struct stat value;
  if (fstatat(parent, LANStateName, &value, AT_SYMLINK_NOFOLLOW) != 0) return errno == ENOENT;
  return S_ISREG(value.st_mode) && value.st_nlink == 1 && value.st_uid == getuid();
}
static BOOL LANWriteState(int parent, NSDictionary *state) {
  if (parent < 0 || !LANStateDestination(parent)) return NO;
  NSData *data = [NSJSONSerialization dataWithJSONObject:state options:0 error:nil];
  if (!data.length || data.length > 4096) return NO;
  NSString *temporary = [@".mizar-development-state-" stringByAppendingString:NSUUID.UUID.UUIDString.lowercaseString];
  const char *name = temporary.UTF8String;
  int file = openat(parent, name, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, S_IRUSR | S_IWUSR);
  if (file < 0) return NO;
  const uint8_t *bytes = data.bytes; NSUInteger offset = 0;
  while (offset < data.length) {
    ssize_t count = write(file, bytes + offset, data.length - offset);
    if (count < 0 && errno == EINTR) continue;
    if (count <= 0) break;
    offset += (NSUInteger)count;
  }
  BOOL success = offset == data.length && fsync(file) == 0;
  if (close(file) != 0) success = NO;
  // renameat cannot follow the destination; reject any observed symlink/hardlink as well.
  success = success && LANStateDestination(parent) && renameat(parent, name, parent, LANStateName) == 0;
  if (!success) unlinkat(parent, name, 0);
  return success;
}
static NSDictionary *LANConsumeConnectionRecord(NSURL *directory, NSString *bundleIdentifier, NSDate *now) {
  if (!directory.isFileURL || !LANString(bundleIdentifier, 256) || ![now isKindOfClass:NSDate.class]) return nil;
  int parent = open(directory.fileSystemRepresentation, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
  if (parent < 0) return nil;
  const char *name = ".mizar-development.json", *readyName = ".mizar-development.ready";
  struct stat ticketIdentity, readyIdentity;
  // AFC push has no atomic rename in every client. The sender closes JSON first, then uploads
  // exactly 64 lowercase hash characters. Partial markers or unmatched bytes remain untouched.
  NSData *ready = LANReadTicketFile(parent, readyName, 64, &readyIdentity);
  NSString *digest = ready.length == 64 ? [[NSString alloc] initWithData:ready encoding:NSASCIIStringEncoding] : nil;
  if (!LANHex(digest)) { close(parent); return nil; }
  NSData *data = LANReadTicketFile(parent, name, 4096, &ticketIdentity);
  BOOL matching = data && [LANHash(data) isEqual:digest]
    && LANTicketFileMatches(parent, readyName, &readyIdentity) && LANTicketFileMatches(parent, name, &ticketIdentity);
  // Consume the publication marker before the ticket. A fully transferred but invalid/expired
  // ticket is removed as well; no URL is returned until both removals have succeeded.
  BOOL consumed = matching && unlinkat(parent, readyName, 0) == 0
    && LANTicketFileMatches(parent, name, &ticketIdentity) && unlinkat(parent, name, 0) == 0;
  if (!consumed) { close(parent); return nil; }
  id value = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
  if (![value isKindOfClass:NSDictionary.class]) { close(parent); return nil; }
  NSDictionary *ticket = value;
  if (![ticket[@"bundleId"] isEqual:bundleIdentifier] || !LANInteger(ticket[@"expiresAt"], 9007199254740991ULL)) { close(parent); return nil; }
  double remaining = [ticket[@"expiresAt"] doubleValue] - now.timeIntervalSince1970 * 1000;
  if (remaining <= 0 || remaining > 10 * 60 * 1000) { close(parent); return nil; }
  if (LANInteger(ticket[@"schema"], 1)) {
    NSSet *keys = [NSSet setWithArray:@[@"schema", @"bundleId", @"url", @"expiresAt"]];
    BOOL valid = [[NSSet setWithArray:ticket.allKeys] isEqual:keys] && MizarLANConnectionURL(ticket[@"url"]) != nil;
    close(parent); return valid ? ticket : nil;
  }
  NSSet *keys = [NSSet setWithArray:@[@"schema", @"bundleId", @"session", @"profile", @"identity", @"revision", @"sha256", @"size", @"expiresAt"]];
  BOOL valid = [[NSSet setWithArray:ticket.allKeys] isEqual:keys] && LANInteger(ticket[@"schema"], 2) && [ticket[@"schema"] unsignedIntegerValue] == 2
    && LANSession(ticket[@"session"]) && [@[@"app", @"explorer"] containsObject:ticket[@"profile"]] && LANIdentity(ticket[@"identity"])
    && LANInteger(ticket[@"revision"], 9007199254740991ULL) && LANHex(ticket[@"sha256"]) && LANInteger(ticket[@"size"], LANBundleMaximum);
  if (!valid) { close(parent); return nil; }
  NSData *bundle = LANReadUSBBundle(parent, [ticket[@"size"] unsignedIntegerValue]);
  close(parent);
  NSMutableDictionary *record = [ticket mutableCopy];
  if (bundle && [LANHash(bundle) isEqual:ticket[@"sha256"]]) record[@"payload"] = bundle;
  return record;
}
NSString *MizarLANConsumeConnectionTicket(NSURL *directory, NSString *bundleIdentifier, NSDate *now) {
  NSDictionary *record = LANConsumeConnectionRecord(directory, bundleIdentifier, now);
  return [record[@"schema"] isEqual:@1] ? [record[@"url"] copy] : nil;
}
NSDictionary *MizarLANManifest(id value, NSDictionary *identity, NSString *profile, NSString *session) {
  if (![value isKindOfClass:NSDictionary.class] || !LANIdentity(identity) || ![@[@"app",@"explorer"] containsObject:profile]) return nil;
  NSDictionary *manifest = value;
  NSSet *keys = [NSSet setWithArray:@[@"schema",@"platform",@"appId",@"profile",@"environment",@"moduleFingerprint",@"nativeFingerprint",@"session",@"revision",@"sha256",@"size"]];
  if (![[NSSet setWithArray:manifest.allKeys] isEqual:keys] || !LANInteger(manifest[@"schema"], 1)
      || ![manifest[@"platform"] isEqual:@"ios"] || ![manifest[@"appId"] isEqual:identity[@"appId"]]
      || ![manifest[@"environment"] isEqual:identity[@"environment"]] || ![manifest[@"profile"] isEqual:profile]
      || ![manifest[@"moduleFingerprint"] isEqual:identity[@"moduleFingerprint"]] || ![manifest[@"nativeFingerprint"] isEqual:identity[@"nativeFingerprint"]]
      || ![manifest[@"session"] isEqual:session] || !LANInteger(manifest[@"revision"], 9007199254740991ULL)
      || !LANInteger(manifest[@"size"], LANBundleMaximum) || !LANHex(manifest[@"sha256"])) return nil;
  return [manifest copy];
}
static NSString *LANHash(NSData *data) {
  unsigned char bytes[CC_SHA256_DIGEST_LENGTH]; CC_SHA256(data.bytes, (CC_LONG)data.length, bytes);
  NSMutableString *result = [NSMutableString new]; for (NSUInteger index = 0; index < sizeof(bytes); index++) [result appendFormat:@"%02x", bytes[index]]; return result;
}
@interface MizarLANDevelopment ()
@property(nonatomic, copy) NSDictionary *identity;
@property(nonatomic, copy) NSString *profile, *session, *instance;
@property(nonatomic, strong) NSURL *prefix;
@property(nonatomic, strong) NSURLSessionConfiguration *configuration;
@property(nonatomic, strong) MizarBundleHTTP *http;
@property(nonatomic, strong) NSTimer *timer;
@property(nonatomic, strong) NSTimer *ticketTimer;
@property(nonatomic, strong) NSURL *ticketDirectory;
@property(nonatomic, copy) NSString *ticketBundleIdentifier;
@property(nonatomic) int stateDirectoryDescriptor;
@property(nonatomic, copy) NSString *statePhase, *blockedSession;
@property(nonatomic) uint64_t stateRevision, lastStateWrite, blockedUntil;
@property(nonatomic, copy) NSData *confirmedData, *pendingData;
@property(nonatomic, copy) NSString *confirmedURL, *pendingURL;
@property(nonatomic, copy) NSString *cacheDirectory;
@property(nonatomic, copy) NSString *expectedTemplateURL;
@property(nonatomic) uint64_t offeredRevision, pendingRevision, failedRevision, confirmedRevision;
@property(nonatomic) NSUInteger generation;
@property(nonatomic) BOOL foreground, disposed, usbMode;
@end
@implementation MizarLANDevelopment
- (instancetype)init {
  NSURL *file = [NSBundle.mainBundle URLForResource:@"mizar-ios-dev-base" withExtension:@"json" subdirectory:@"MizarResources"];
  NSData *data = file ? [NSData dataWithContentsOfURL:file] : nil;
  id identity = data.length > 0 && data.length <= 8192 ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
  NSURL *support = [NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask].firstObject;
  NSURL *cache = [support URLByAppendingPathComponent:@"MizarDevelopment" isDirectory:YES];
  BOOL created = cache && [NSFileManager.defaultManager createDirectoryAtURL:cache withIntermediateDirectories:YES attributes:@{NSFilePosixPermissions:@0700} error:nil];
  if (created) [cache setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:nil];
  return [self initWithIdentity:identity profile:[NSBundle.mainBundle objectForInfoDictionaryKey:@"MizarProductProfile"] configuration:nil cacheDirectory:created ? cache.path : nil];
}
- (instancetype)initWithIdentity:(NSDictionary *)identity profile:(NSString *)profile configuration:(NSURLSessionConfiguration *)configuration {
  return [self initWithIdentity:identity profile:profile configuration:configuration cacheDirectory:nil];
}
- (instancetype)initWithIdentity:(NSDictionary *)identity profile:(NSString *)profile configuration:(NSURLSessionConfiguration *)configuration cacheDirectory:(NSString *)directory {
  if ((self = [super init])) {
    self.identity = LANIdentity(identity) ? [identity copy] : nil;
    self.profile = [@[@"app",@"explorer"] containsObject:profile] ? [profile copy] : nil;
    self.configuration = [configuration copy]; self.instance = NSUUID.UUID.UUIDString.lowercaseString;
    self.stateDirectoryDescriptor = -1;
    self.cacheDirectory = [directory copy];
    self.confirmedData = MizarReadConfirmedDevelopmentBundle(directory, self.identity, self.profile);
    if (self.confirmedData) self.confirmedURL = [NSString stringWithFormat:@"mizar-lan:%@:cached:%@", self.instance, LANHash(self.confirmedData)];
  } return self;
}
- (BOOL)connected { return (self.prefix != nil || self.usbMode) && !self.disposed; }
- (NSString *)templateURL { return self.pendingURL ?: self.confirmedURL; }
- (void)status:(NSString *)value { if (!self.disposed && self.statusChanged) self.statusChanged(value); }
- (void)writeStatePhase:(NSString *)phase revision:(uint64_t)revision {
  self.statePhase = phase; self.stateRevision = revision;
  if (self.stateDirectoryDescriptor < 0 || !self.session || !self.ticketBundleIdentifier) return;
  uint64_t now = LANMilliseconds(NSDate.date);
  NSDictionary *state = @{@"schema":@1, @"bundleId":self.ticketBundleIdentifier, @"session":self.session,
    @"phase":phase, @"revision":@(revision), @"updatedAt":@(now), @"expiresAt":@(now + LANStateLifetime)};
  if (LANWriteState(self.stateDirectoryDescriptor, state)) self.lastStateWrite = now;
}
- (void)heartbeatState {
  if (!self.connected || !self.foreground || !self.statePhase || [self.statePhase isEqual:@"disconnected"]) return;
  uint64_t now = LANMilliseconds(NSDate.date);
  if (now >= self.lastStateWrite && now - self.lastStateWrite >= 5000) [self writeStatePhase:self.statePhase revision:self.stateRevision];
}
- (void)stopTransport {
  self.generation++; [self.timer invalidate]; self.timer = nil; [self.http cancel]; self.http = nil;
}
- (BOOL)connectURL:(NSString *)url error:(NSError **)error {
  NSAssert(NSThread.isMainThread, @"LAN development is main-thread owned");
  NSURL *prefix = MizarLANConnectionURL(url);
  NSError *failure = nil;
  if (self.disposed || !self.identity || !self.profile) failure = LANError(1, @"当前基座缺少开发身份，请重新打一次 Debug 基座。");
  else if (!prefix) failure = LANError(2, @"请输入开发命令显示的完整局域网连接地址。");
  else if (self.pendingURL) failure = LANError(3, @"页面正在加载，请稍后重新连接。");
  if (failure) { if (error) *error = failure; return NO; }
  [self stopTransport]; self.prefix = prefix; self.usbMode = NO;
  self.session = [prefix.path componentsSeparatedByString:@"/"][2];
  // This method is also the explicit manual connection entrypoint. Only automatic
  // ticket admission below honors the persisted user-disconnect tombstone.
  if ([self.blockedSession isEqual:self.session]) { self.blockedSession = nil; self.blockedUntil = 0; }
  self.offeredRevision = 0; self.failedRevision = 0;
  [self writeStatePhase:@"connecting" revision:0];
  [self status:@"正在连接开发服务…"]; if (self.foreground) [self poll]; return YES;
}
- (void)setForeground:(BOOL)foreground {
  NSAssert(NSThread.isMainThread, @"LAN development is main-thread owned");
  if (self.disposed || self.foreground == foreground) return;
  _foreground = foreground;
  if (!foreground) { [self stopTransport]; [self.ticketTimer invalidate]; self.ticketTimer = nil; }
  else { [self startTicketReceiver]; if (self.connected && !self.pendingURL) [self poll]; }
}
- (void)receiveConnectionTicketsInDirectory:(NSURL *)directory bundleIdentifier:(NSString *)bundleIdentifier {
  NSAssert(NSThread.isMainThread, @"LAN development is main-thread owned");
  if (self.disposed || !directory.isFileURL || !LANString(bundleIdentifier, 256)) return;
  [self.ticketTimer invalidate]; self.ticketTimer = nil;
  if (self.stateDirectoryDescriptor >= 0) close(self.stateDirectoryDescriptor);
  self.stateDirectoryDescriptor = -1;
  int parent = open(directory.fileSystemRepresentation, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
  struct stat information;
  if (parent < 0 || fstat(parent, &information) != 0 || !S_ISDIR(information.st_mode) || information.st_uid != getuid()) {
    if (parent >= 0) close(parent);
    self.ticketDirectory = nil; self.ticketBundleIdentifier = nil; return;
  }
  self.ticketDirectory = directory; self.ticketBundleIdentifier = [bundleIdentifier copy];
  self.stateDirectoryDescriptor = parent;
  struct stat stateIdentity;
  NSData *stateData = LANReadTicketFile(parent, LANStateName, 4096, &stateIdentity);
  NSDictionary *state = stateData ? LANState([NSJSONSerialization JSONObjectWithData:stateData options:0 error:nil], bundleIdentifier, NSDate.date) : nil;
  if ([state[@"phase"] isEqual:@"disconnected"]) {
    self.blockedSession = state[@"session"]; self.blockedUntil = [state[@"expiresAt"] unsignedLongLongValue];
  }
  if (self.connected && self.statePhase) [self writeStatePhase:self.statePhase revision:self.stateRevision];
  [self startTicketReceiver];
}
- (void)consumeConnectionTicket {
  if (self.disposed || !self.foreground || !self.ticketDirectory) return;
  [self heartbeatState];
  if (self.pendingURL) return;
  NSDictionary *record = LANConsumeConnectionRecord(self.ticketDirectory, self.ticketBundleIdentifier, NSDate.date);
  NSString *url = record[@"url"];
  NSString *session = url ? [MizarLANConnectionURL(url).path componentsSeparatedByString:@"/"][2] : record[@"session"];
  BOOL blocked = session && [session isEqual:self.blockedSession] && LANMilliseconds(NSDate.date) < self.blockedUntil;
  if (record && [record[@"schema"] isEqual:@2] && !blocked) {
    BOOL sameSession = self.usbMode && [session isEqual:self.session];
    uint64_t revision = [record[@"revision"] unsignedLongLongValue];
    if (sameSession && (revision <= self.offeredRevision || revision == self.failedRevision)) return;
    [self stopTransport]; self.prefix = nil; self.usbMode = YES; self.session = session;
    if (!sameSession) { self.offeredRevision = 0; self.failedRevision = 0; }
    if (![record[@"identity"] isEqual:self.identity] || ![record[@"profile"] isEqual:self.profile]) {
      [self writeStatePhase:@"mismatch" revision:revision]; [self status:@"开发页面与当前基座不匹配，保留当前页面"]; return;
    }
    NSData *payload = record[@"payload"];
    if (!payload) { [self writeStatePhase:@"load-failed" revision:revision]; [self status:@"页面校验失败，保留当前页面"]; return; }
    self.pendingData = payload; self.pendingRevision = revision;
    self.pendingURL = [NSString stringWithFormat:@"mizar-lan:%@:%llu:%@", self.instance, revision, record[@"sha256"]];
    self.offeredRevision = revision;
    [self writeStatePhase:@"loading" revision:revision]; [self status:@"已连接，正在加载页面…"];
    if (self.bundleChanged) self.bundleChanged();
    return;
  }
  if (url && !blocked && ![url isEqual:self.prefix.absoluteString]) [self connectURL:url error:nil];
}
- (void)startTicketReceiver {
  if (self.disposed || !self.foreground || !self.ticketDirectory || self.ticketTimer) return;
  [self consumeConnectionTicket];
  __weak typeof(self) weak = self;
  self.ticketTimer = [NSTimer timerWithTimeInterval:1 repeats:YES block:^(__unused NSTimer *timer) { [weak consumeConnectionTicket]; }];
  self.ticketTimer.tolerance = .2;
  [NSRunLoop.mainRunLoop addTimer:self.ticketTimer forMode:NSRunLoopCommonModes];
}
- (void)schedulePoll {
  if (self.usbMode || !self.connected || !self.foreground || self.pendingURL || self.http || self.timer) return;
  NSUInteger generation = self.generation; __weak typeof(self) weak = self;
  self.timer = [NSTimer timerWithTimeInterval:1 repeats:NO block:^(NSTimer *timer) {
    MizarLANDevelopment *owner = weak; if (!owner || owner.generation != generation || !owner.foreground || !owner.connected) return;
    owner.timer = nil; [owner poll];
  }];
  [NSRunLoop.mainRunLoop addTimer:self.timer forMode:NSRunLoopCommonModes];
}
- (BOOL)current:(NSUInteger)generation { return !self.disposed && self.connected && self.foreground && self.generation == generation; }
- (void)request:(NSURL *)url maximum:(NSUInteger)maximum expected:(NSInteger)expected generation:(NSUInteger)generation completion:(void (^)(NSData *))completion {
  NSURLRequest *request = [NSURLRequest requestWithURL:url cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:30];
  __weak typeof(self) weak = self;
  void (^finished)(NSData *,NSHTTPURLResponse *,NSError *) = ^(NSData *data, NSHTTPURLResponse *response, NSError *error) {
    dispatch_async(dispatch_get_main_queue(), ^{
      MizarLANDevelopment *owner = weak; if (![owner current:generation]) return;
      owner.http = nil;
      if (error || response.statusCode != 200 || ![response.URL.absoluteString isEqual:url.absoluteString]) {
        [owner writeStatePhase:@"unavailable" revision:owner.offeredRevision];
        [owner status:@"开发服务暂不可用，保留当前页面"]; [owner schedulePoll]; return;
      }
      completion(data);
    });
  };
  self.http = self.configuration
    ? [MizarBundleHTTP fetch:request configuration:self.configuration maximum:maximum expected:expected allow304:NO timeout:30 completion:finished]
    : [MizarBundleHTTP fetch:request maximum:maximum expected:expected allow304:NO timeout:30 completion:finished];
}
- (void)poll {
  if (self.usbMode || !self.connected || !self.foreground || self.http || self.pendingURL) return;
  NSUInteger generation = self.generation; __weak typeof(self) weak = self;
  NSURL *url = [NSURL URLWithString:[self.prefix.absoluteString stringByAppendingString:@"/manifest.json"]];
  [self request:url maximum:32768 expected:-1 generation:generation completion:^(NSData *data) {
    MizarLANDevelopment *owner = weak; if (![owner current:generation]) return;
    id parsed = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    NSDictionary *manifest = MizarLANManifest(parsed, owner.identity, owner.profile, owner.session);
    if (!manifest) { [owner writeStatePhase:@"mismatch" revision:owner.offeredRevision]; [owner status:@"开发服务与当前基座不匹配，保留当前页面"]; [owner schedulePoll]; return; }
    uint64_t revision = [manifest[@"revision"] unsignedLongLongValue];
    if (revision <= owner.offeredRevision || revision == owner.failedRevision) {
      if (revision == owner.confirmedRevision && revision != owner.failedRevision && owner.confirmedURL && ![owner.statePhase isEqual:@"ready"])
        [owner writeStatePhase:@"ready" revision:revision];
      [owner schedulePoll]; return;
    }
    NSString *path = [NSString stringWithFormat:@"/bundle/%llu/%@.lynx.bundle", revision, manifest[@"sha256"]];
    NSURL *bundle = [NSURL URLWithString:[owner.prefix.absoluteString stringByAppendingString:path]];
    [owner request:bundle maximum:LANBundleMaximum expected:[manifest[@"size"] integerValue] generation:generation completion:^(NSData *bytes) {
      MizarLANDevelopment *active = weak; if (![active current:generation]) return;
      if (bytes.length != [manifest[@"size"] unsignedIntegerValue] || ![LANHash(bytes) isEqual:manifest[@"sha256"]]) {
        [active writeStatePhase:@"load-failed" revision:revision];
        [active status:@"页面校验失败，保留当前页面"]; [active schedulePoll]; return;
      }
      active.pendingData = [bytes copy]; active.pendingRevision = revision;
      active.pendingURL = [NSString stringWithFormat:@"mizar-lan:%@:%llu:%@", active.instance, revision, manifest[@"sha256"]];
      active.offeredRevision = revision;
      [active writeStatePhase:@"loading" revision:revision];
      [active status:@"已连接，正在加载页面…"]; if (active.bundleChanged) active.bundleChanged();
    }];
  }];
}
- (NSData *)dataForTemplateURL:(NSString *)url {
  if (self.disposed || ![url isKindOfClass:NSString.class]) return nil;
  if ([url isEqual:self.pendingURL]) return self.pendingData;
  if ([url isEqual:self.confirmedURL]) return self.confirmedData;
  return nil;
}
- (void)expectTemplateURL:(NSString *)url { self.expectedTemplateURL = [url copy]; }
- (void)offerTemplateData:(NSData *)data forURL:(NSString *)url {
  NSAssert(NSThread.isMainThread, @"Development template is main-thread owned");
  if (self.disposed || !data.length || data.length > LANBundleMaximum || !url.length) return;
  if (self.expectedTemplateURL && ![self.expectedTemplateURL isEqual:url]) return;
  self.pendingData = data; self.pendingURL = url; self.pendingRevision = 0;
}
- (void)confirmTemplateURL:(NSString *)url {
  if (self.disposed || ![url isEqual:self.pendingURL]) return;
  self.confirmedData = self.pendingData; self.confirmedURL = self.pendingURL;
  uint64_t revision = self.pendingRevision;
  self.confirmedRevision = revision;
  self.pendingData = nil; self.pendingURL = nil; self.pendingRevision = 0;
  BOOL saved = MizarWriteConfirmedDevelopmentBundle(self.cacheDirectory, self.identity, self.profile, self.confirmedData);
  [self writeStatePhase:@"ready" revision:revision];
  [self status:saved ? @"已连接，页面已保存到本地" : @"已连接，保存页面后自动刷新"]; [self schedulePoll];
}
- (BOOL)rejectTemplateURL:(NSString *)url {
  if (self.disposed) return NO;
  if ([url isEqual:self.confirmedURL] && !self.pendingURL) {
    MizarDiscardConfirmedDevelopmentBundle(self.cacheDirectory, self.identity, self.profile, self.confirmedData);
    self.confirmedData = nil; self.confirmedURL = nil; self.confirmedRevision = 0;
    [self status:@"本地开发页面不可用，使用内置页面"]; return YES;
  }
  if (![url isEqual:self.pendingURL]) return NO;
  self.failedRevision = self.pendingRevision; self.pendingData = nil; self.pendingURL = nil; self.pendingRevision = 0;
  [self writeStatePhase:@"load-failed" revision:self.failedRevision];
  [self status:@"新页面加载失败，已保留上一版本"]; [self schedulePoll]; return YES;
}
- (void)disconnect {
  NSAssert(NSThread.isMainThread, @"LAN development is main-thread owned");
  if (self.disposed) return;
  BOOL connected = self.connected;
  if (self.session) {
    self.blockedSession = self.session; self.blockedUntil = LANMilliseconds(NSDate.date) + LANStateLifetime;
    [self writeStatePhase:@"disconnected" revision:self.offeredRevision];
  }
  [self stopTransport]; self.prefix = nil; self.session = nil; self.usbMode = NO;
  self.pendingData = nil; self.pendingURL = nil;
  self.expectedTemplateURL = self.confirmedURL ?: @"mizar-lan-builtin";
  self.offeredRevision = 0; self.pendingRevision = 0; self.failedRevision = 0; self.confirmedRevision = 0;
  [self status:self.confirmedURL ? @"已断开，保留本地页面" : @"已断开，使用内置页面"]; if (connected && self.bundleChanged) self.bundleChanged();
}
- (void)dispose {
  if (self.disposed) return; self.disposed = YES; [self stopTransport]; self.prefix = nil; self.session = nil; self.usbMode = NO;
  [self.ticketTimer invalidate]; self.ticketTimer = nil; self.ticketDirectory = nil; self.ticketBundleIdentifier = nil;
  if (self.stateDirectoryDescriptor >= 0) close(self.stateDirectoryDescriptor);
  self.stateDirectoryDescriptor = -1;
  self.confirmedData = nil; self.pendingData = nil; self.confirmedURL = nil; self.pendingURL = nil;
  self.expectedTemplateURL = nil;
  self.bundleChanged = nil; self.statusChanged = nil;
}
- (void)dealloc { [self.timer invalidate]; [self.ticketTimer invalidate]; [self.http cancel]; if (self.stateDirectoryDescriptor >= 0) close(self.stateDirectoryDescriptor); }
@end
#endif
