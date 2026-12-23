// Copyright 2026 Mizar. All rights reserved.
// Scheduler adapted from Mizar/MizarCoroutineModule.m:
// serial pending/active state, concurrent GCD workers, owner disposal and main
// callbacks. Running cancellation now retains its slot through worker finally.
// SQLite is NEW on iOS: the original db task explicitly returned unsupported.
#import "MizarNativeTasks.h"
#import "../../../../hosts/ios/MizarModules.h"
#import <CommonCrypto/CommonDigest.h>
#if MIZAR_MODULE_DATABASE
#import <sqlite3.h>
#endif
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <math.h>
#include <ctype.h>
#include <string.h>
#include <limits.h>

#if MIZAR_MODULE_DATABASE
static const NSUInteger MTInputLimit = 1024 * 1024, MTResultLimit = 1024 * 1024;
static const sqlite3_int64 MTSafeInteger = 9007199254740991LL;
#endif
static NSDictionary *MTFailure(NSString *code) {
  return @{@"data":NSNull.null, @"error":@{@"code":code, @"message":@"Native task could not complete."}};
}
static void MTReply(void (^reply)(NSDictionary *), NSDictionary *result) {
  dispatch_async(dispatch_get_main_queue(), ^{ @try { if (reply) reply(result); } @catch (__unused NSException *exception) {} });
}
static BOOL MTKeys(NSDictionary *args, NSArray *allowed) {
  if (![args isKindOfClass:NSDictionary.class]) return NO;
  for (id key in args) if (![allowed containsObject:key]) return NO; return YES;
}
static BOOL MTInteger(id value, double low, double high) {
  return [value isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)value) != CFBooleanGetTypeID() && isfinite([value doubleValue]) && [value doubleValue] >= low && [value doubleValue] <= high && floor([value doubleValue]) == [value doubleValue];
}
static BOOL MTText(id value, NSUInteger maximum) {
  if (![value isKindOfClass:NSString.class]) return NO;
  NSData *utf8 = [value dataUsingEncoding:NSUTF8StringEncoding]; return utf8 && utf8.length <= maximum;
}
static BOOL MTIdentifier(id value) {
  if (!MTText(value, 160) || ![value length]) return NO;
  return [value rangeOfString:@"[\\x00-\\x1f\\x7f-\\x9f]" options:NSRegularExpressionSearch].location == NSNotFound;
}
#if MIZAR_MODULE_DATABASE
static BOOL MTNamespace(id value) {
  if (!MTText(value, 1024) || ![value length]) return NO;
  for (NSUInteger i = 0; i < [value length]; i++) { unichar c = [value characterAtIndex:i]; if (c < 32 || c > 126) return NO; } return YES;
}
#endif
static NSData *MTBase64(id value, NSUInteger maximum) {
  if (![value isKindOfClass:NSString.class] || [value length] > 4 * ((maximum + 2) / 3) || [value length] % 4) return nil;
  NSData *bytes = [[NSData alloc] initWithBase64EncodedString:value options:0];
  return bytes && bytes.length <= maximum && [[bytes base64EncodedStringWithOptions:0] isEqual:value] ? bytes : nil;
}
/** Classify a canonical oversized payload without allocating decoded bytes.
 * Malformed base64 stays INVALID_ARGUMENT rather than becoming a quota error. */
#if MIZAR_MODULE_NATIVE_TASKS
static BOOL MTBase64OverQuota(id value, NSUInteger maximum) {
  if (![value isKindOfClass:NSString.class] || [value length] % 4 || ![value length]) return NO;
  NSString *text = value; NSUInteger length = text.length;
  NSUInteger padding = [text hasSuffix:@"=="] ? 2 : [text hasSuffix:@"="] ? 1 : 0;
  NSInteger last = -1;
  for (NSUInteger index = 0; index < length - padding; index++) {
    unichar c = [text characterAtIndex:index];
    NSInteger digit = c >= 'A' && c <= 'Z' ? c - 'A' : c >= 'a' && c <= 'z' ? c - 'a' + 26 : c >= '0' && c <= '9' ? c - '0' + 52 : c == '+' ? 62 : c == '/' ? 63 : -1;
    if (digit < 0) return NO; last = digit;
  }
  if ((padding == 2 && (last & 15)) || (padding == 1 && (last & 3))) return NO;
  return length > 4 * ((maximum + 2) / 3) || length / 4 * 3 - padding > maximum;
}
#endif
#if MIZAR_MODULE_DATABASE
static BOOL MTValue(id value) {
  if (value == NSNull.null) return YES;
  if ([value isKindOfClass:NSString.class]) return MTText(value, MTInputLimit);
  if ([value isKindOfClass:NSNumber.class]) {
    double number = [value doubleValue];
    return CFGetTypeID((__bridge CFTypeRef)value) != CFBooleanGetTypeID() && isfinite(number) && (floor(number) != number || fabs(number) <= MTSafeInteger);
  }
  return MTKeys(value, @[@"type", @"data"]) && [value[@"type"] isEqual:@"blob"] && MTBase64(value[@"data"], MTInputLimit) != nil;
}
#endif
static NSString *MTHash(NSData *bytes) {
  unsigned char hash[CC_SHA256_DIGEST_LENGTH]; CC_SHA256(bytes.bytes, (CC_LONG)bytes.length, hash);
  NSMutableString *text = [NSMutableString new]; for (NSUInteger i = 0; i < sizeof(hash); i++) [text appendFormat:@"%02x", hash[i]]; return text;
}
#if MIZAR_MODULE_DATABASE
static NSString *MTHashText(NSString *text) { return MTHash([text dataUsingEncoding:NSUTF8StringEncoding]); }
#endif

@interface MTJob : NSObject
@property(nonatomic, copy) NSString *identifier;
@property(nonatomic, copy) NSString *action;
@property(nonatomic, copy) NSDictionary *args;
@property(nonatomic, copy) void (^reply)(NSDictionary *);
@property(nonatomic) dispatch_source_t timer;
@property(nonatomic, copy) NSString *stopCode;
#if MIZAR_MODULE_DATABASE
@property(nonatomic, assign) sqlite3 *database;
@property(nonatomic, assign) BOOL internalSQL;
@property(nonatomic, assign) BOOL querying;
#endif
@property(nonatomic, assign) BOOL committed;
@property(nonatomic, assign) NSTimeInterval deadline;
@end
@implementation MTJob
@end

static NSString *MTStop(MTJob *job) {
  @synchronized(job) {
    if (!job.stopCode && !job.committed && job.deadline > 0 && NSProcessInfo.processInfo.systemUptime >= job.deadline) job.stopCode = @"TIMEOUT";
    return job.stopCode;
  }
}
#if MIZAR_MODULE_DATABASE
static int MTProgress(void *context) { return MTStop((__bridge MTJob *)context) != nil; }
static int MTBusy(void *context, int count) {
  if (MTStop((__bridge MTJob *)context) || count >= 500) return 0;
  usleep(10000); return MTStop((__bridge MTJob *)context) == nil;
}
static int MTAuthorize(void *context, int action, __unused const char *one, const char *two, const char *database, const char *trigger) {
  MTJob *job = (__bridge MTJob *)context;
  if (job.internalSQL) return SQLITE_OK;
  // SQLite uses the source name for nested SELECT/CTE contexts as well as
  // triggers. Read-only SELECT permits those contexts; mutation does not.
  if ((trigger && !job.querying) || (database && strcmp(database, "main") != 0)) return SQLITE_DENY;
  if (action == SQLITE_FUNCTION) {
    NSString *function = two ? [[NSString stringWithUTF8String:two] lowercaseString] : @"";
    if ([function hasPrefix:@"pragma_"] || [@[@"load_extension", @"readfile", @"writefile", @"eval", @"fts3_tokenizer"] containsObject:function]) return SQLITE_DENY;
    return SQLITE_OK;
  }
  if (job.querying) return action == SQLITE_SELECT || action == SQLITE_READ || action == SQLITE_RECURSIVE ? SQLITE_OK : SQLITE_DENY;
  switch (action) {
    case SQLITE_CREATE_INDEX: case SQLITE_CREATE_TABLE: case SQLITE_DROP_INDEX: case SQLITE_DROP_TABLE:
    case SQLITE_INSERT: case SQLITE_UPDATE: case SQLITE_DELETE: case SQLITE_READ: case SQLITE_SELECT:
    case SQLITE_ALTER_TABLE: case SQLITE_REINDEX: case SQLITE_RECURSIVE: return SQLITE_OK;
    default: return SQLITE_DENY;
  }
}
/** Tokenize enough SQL to enforce the public leading grammar. Actual SQLite
 * prepare/authorizer validates syntax, compound statements and engine effects. */
static NSArray<NSString *> *MTLeadingTokens(NSString *sql) {
  const char *cursor = sql.UTF8String; NSMutableArray *tokens = [NSMutableArray new];
  while (*cursor && tokens.count < 3) {
    if (isspace((unsigned char)*cursor)) { cursor++; continue; }
    if (cursor[0] == '-' && cursor[1] == '-') { cursor += 2; while (*cursor && *cursor != '\n') cursor++; continue; }
    if (cursor[0] == '/' && cursor[1] == '*') { const char *end = strstr(cursor + 2, "*/"); if (!end) return nil; cursor = end + 2; continue; }
    if (!isalpha((unsigned char)*cursor) && *cursor != '_') break;
    const char *start = cursor++; while (isalnum((unsigned char)*cursor) || *cursor == '_') cursor++;
    NSString *token = [[NSString alloc] initWithBytes:start length:(NSUInteger)(cursor - start) encoding:NSUTF8StringEncoding]; if (!token) return nil; [tokens addObject:token.uppercaseString];
  }
  return tokens;
}
static BOOL MTTailEmpty(const char *tail) {
  while (tail && *tail) {
    if (isspace((unsigned char)*tail)) { tail++; continue; }
    if (tail[0] == '-' && tail[1] == '-') { tail += 2; while (*tail && *tail != '\n') tail++; continue; }
    if (tail[0] == '/' && tail[1] == '*') { const char *end = strstr(tail + 2, "*/"); if (!end) return NO; tail = end + 2; continue; }
    return NO;
  } return YES;
}
static BOOL MTForbiddenWord(NSString *word) {
  return [word hasPrefix:@"PRAGMA_"] || [@[@"ATTACH", @"DETACH", @"PRAGMA", @"BEGIN", @"COMMIT", @"ROLLBACK", @"SAVEPOINT", @"RELEASE", @"VACUUM", @"LOAD_EXTENSION", @"READFILE", @"WRITEFILE", @"EVAL", @"FTS3_TOKENIZER"] containsObject:word];
}
static BOOL MTSQLPolicyViolation(NSString *sql) {
  const char *cursor = sql.UTF8String; BOOL previousWithout = NO;
  while (*cursor) {
    if (isspace((unsigned char)*cursor)) { cursor++; continue; }
    if (cursor[0] == '-' && cursor[1] == '-') { cursor += 2; while (*cursor && *cursor != '\n') cursor++; continue; }
    if (cursor[0] == '/' && cursor[1] == '*') { const char *end = strstr(cursor + 2, "*/"); if (!end) return YES; cursor = end + 2; continue; }
    if (*cursor == '\'' || *cursor == '"' || *cursor == '`' || *cursor == '[') {
      char quote = *cursor++, close = quote == '[' ? ']' : quote; const char *start = cursor; BOOL closed = NO;
      while (*cursor) { if (*cursor++ != close) continue; if (quote != '[' && *cursor == close) { cursor++; continue; } closed = YES; break; }
      if (!closed) return YES;
      NSString *word = [[[NSString alloc] initWithBytes:start length:(NSUInteger)(cursor - start - 1) encoding:NSUTF8StringEncoding] uppercaseString];
      if (quote != '\'') {
        if (MTForbiddenWord(word) || (previousWithout && [word isEqual:@"ROWID"])) return YES;
        previousWithout = [word isEqual:@"WITHOUT"];
      } else previousWithout = NO;
      continue;
    }
    if (isalpha((unsigned char)*cursor) || *cursor == '_') {
      const char *start = cursor++; while (isalnum((unsigned char)*cursor) || *cursor == '_') cursor++;
      NSString *token = [[[NSString alloc] initWithBytes:start length:(NSUInteger)(cursor - start) encoding:NSUTF8StringEncoding] uppercaseString];
      if (MTForbiddenWord(token) || (previousWithout && [token isEqual:@"ROWID"])) return YES;
      previousWithout = [token isEqual:@"WITHOUT"]; continue;
    }
    previousWithout = NO; cursor++;
  } return NO;
}
static BOOL MTSQLKind(NSDictionary *statement) {
  // WITHOUT ROWID does not set last_insert_rowid. Until the facade supports an
  // explicit no-rowid table model, reject the actual keywords (not literals).
  if (MTSQLPolicyViolation(statement[@"sql"])) return NO;
  NSArray *tokens = MTLeadingTokens(statement[@"sql"]); if (!tokens.count) return NO;
  NSString *first = tokens[0], *second = tokens.count > 1 ? tokens[1] : @"", *third = tokens.count > 2 ? tokens[2] : @"";
  if ([statement[@"kind"] isEqual:@"query"]) return [first isEqual:@"SELECT"];
  if ([@[@"INSERT", @"UPDATE", @"DELETE", @"REPLACE"] containsObject:first]) return YES;
  if ([first isEqual:@"ALTER"]) return [second isEqual:@"TABLE"];
  if ([first isEqual:@"DROP"]) return [@[@"TABLE", @"INDEX"] containsObject:second];
  return [first isEqual:@"CREATE"] && ([@[@"TABLE", @"INDEX"] containsObject:second] || ([second isEqual:@"UNIQUE"] && [third isEqual:@"INDEX"]));
}
static BOOL MTDirectory(NSString *path) {
  struct stat value; if (lstat(path.fileSystemRepresentation, &value) != 0) {
    if (errno != ENOENT || mkdir(path.fileSystemRepresentation, 0700) != 0 || lstat(path.fileSystemRepresentation, &value) != 0) return NO;
  } return S_ISDIR(value.st_mode);
}
static BOOL MTRegularOrAbsent(NSString *path, BOOL *exists) {
  struct stat value;
  if (lstat(path.fileSystemRepresentation, &value) != 0) { if (exists) *exists = NO; return errno == ENOENT; }
  if (exists) *exists = YES;
  return S_ISREG(value.st_mode) && value.st_nlink == 1 && value.st_size >= 0 && value.st_size <= 16 * 1024 * 1024;
}
#endif

@interface MizarNativeTasks ()
@property(nonatomic) dispatch_queue_t stateQueue;
@property(nonatomic) dispatch_queue_t workQueue;
@property(nonatomic, strong) NSMutableArray<MTJob *> *pending;
@property(nonatomic, strong) NSMutableDictionary<NSString *, MTJob *> *active;
@property(nonatomic, strong) NSURL *rootURL;
@property(nonatomic, assign) BOOL disposed;
@property(nonatomic, assign) NSUInteger succeeded;
@property(nonatomic, assign) NSUInteger failed;
@property(nonatomic, assign) NSUInteger cancelled;
@end

@implementation MizarNativeTasks
+ (NSArray<NSString *> *)operations {
  NSMutableArray *operations = [@[@"cancelNativeTask", @"getNativeTaskStats"] mutableCopy];
#if MIZAR_MODULE_DATABASE
  [operations addObjectsFromArray:@[@"executeDatabase", @"getDatabaseVersion", @"migrateDatabase"]];
#endif
#if MIZAR_MODULE_NATIVE_TASKS
  [operations addObject:@"runNativeTask"];
#endif
  return operations;
}
+ (BOOL)handles:(NSString *)action { return [self.operations containsObject:action]; }
- (instancetype)init {
#if MIZAR_MODULE_DATABASE
  NSURL *support = [NSFileManager.defaultManager URLForDirectory:NSApplicationSupportDirectory inDomain:NSUserDomainMask appropriateForURL:nil create:YES error:NULL];
  return [self initWithRootURL:[support URLByAppendingPathComponent:@"mizar-databases-v1" isDirectory:YES]];
#else
  return [self initWithRootURL:nil];
#endif
}
- (instancetype)initWithRootURL:(NSURL * _Nullable)root {
  if ((self = [super init])) {
#if MIZAR_MODULE_DATABASE
    self.rootURL = root;
#endif
    self.pending = [NSMutableArray new]; self.active = [NSMutableDictionary new];
    self.stateQueue = dispatch_queue_create("org.mizar.tasks.state", DISPATCH_QUEUE_SERIAL);
    self.workQueue = dispatch_queue_create("org.mizar.tasks.work", DISPATCH_QUEUE_CONCURRENT);
  } return self;
}
- (BOOL)valid:(NSString *)action args:(NSDictionary *)args {
  if (!MTIdentifier(args[@"taskId"]) || !MTInteger(args[@"timeout"], 0, INT_MAX)) return NO;
#if MIZAR_MODULE_NATIVE_TASKS
  if ([action isEqual:@"runNativeTask"]) return MTKeys(args, @[@"taskId", @"type", @"data", @"encoding", @"timeout"]) && [args[@"type"] isEqual:@"sha256"] && [args[@"encoding"] isEqual:@"base64"] && MTBase64(args[@"data"], 2 * 1024 * 1024) != nil;
#endif
#if MIZAR_MODULE_DATABASE
  BOOL migration = [action isEqual:@"migrateDatabase"], versionRead = [action isEqual:@"getDatabaseVersion"];
  NSArray *fields = migration ? @[@"taskId", @"namespace", @"database", @"readOnly", @"statements", @"timeout", @"fromVersion", @"toVersion"] : @[@"taskId", @"namespace", @"database", @"readOnly", @"statements", @"timeout"];
  if (!MTKeys(args, fields) || !MTNamespace(args[@"namespace"]) || ![args[@"database"] isKindOfClass:NSString.class] || [args[@"database"] rangeOfString:@"\\A[A-Za-z0-9_-]{1,64}\\z" options:NSRegularExpressionSearch].location == NSNotFound || ![args[@"readOnly"] isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)args[@"readOnly"]) != CFBooleanGetTypeID()) return NO;
  if (migration && ([args[@"readOnly"] boolValue] || !MTInteger(args[@"fromVersion"], 0, INT_MAX) || !MTInteger(args[@"toVersion"], 1, INT_MAX) || [args[@"toVersion"] integerValue] <= [args[@"fromVersion"] integerValue])) return NO;
  NSArray *statements = args[@"statements"]; if (![statements isKindOfClass:NSArray.class] || statements.count > 32 || (versionRead ? statements.count != 0 || ![args[@"readOnly"] boolValue] : !statements.count)) return NO;
  for (NSDictionary *statement in statements) {
    if (!MTKeys(statement, @[@"kind", @"sql", @"parameters"]) || ![@[@"query", @"exec"] containsObject:statement[@"kind"]] || !MTText(statement[@"sql"], 8192) || [statement[@"sql"] rangeOfString:@"\0"].location != NSNotFound || ![statement[@"parameters"] isKindOfClass:NSArray.class] || [statement[@"parameters"] count] > 128 || !MTSQLKind(statement) || ([args[@"readOnly"] boolValue] && ![statement[@"kind"] isEqual:@"query"])) return NO;
    for (id value in statement[@"parameters"]) if (!MTValue(value)) return NO;
  }
  NSData *encoded = [NSJSONSerialization dataWithJSONObject:args options:NSJSONWritingWithoutEscapingSlashes error:NULL]; return encoded && encoded.length <= MTInputLimit;
#else
  return NO;
#endif
}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  if ([action isEqual:@"cancelNativeTask"]) {
    if (!MTKeys(args, @[@"taskId"]) || !MTIdentifier(args[@"taskId"])) { MTReply(reply, MTFailure(@"INVALID_ARGUMENT")); return; }
    dispatch_async(self.stateQueue, ^{ MTJob *job = self.active[args[@"taskId"]]; if (!job) for (MTJob *candidate in self.pending) if ([candidate.identifier isEqual:args[@"taskId"]]) { job = candidate; break; }
      if (job) [self stop:job code:@"CANCELLED"]; MTReply(reply, @{@"data":NSNull.null}); }); return;
  }
  if ([action isEqual:@"getNativeTaskStats"]) {
    if (!MTKeys(args, @[])) { MTReply(reply, MTFailure(@"INVALID_ARGUMENT")); return; }
    dispatch_async(self.stateQueue, ^{ MTReply(reply, @{@"data":@{@"pending":@(self.pending.count), @"running":@(self.active.count), @"succeeded":@(self.succeeded), @"failed":@(self.failed), @"cancelled":@(self.cancelled), @"disposed":@(self.disposed), @"backend":@"ios-gcd"}}); }); return;
  }
  if (![MizarNativeTasks handles:action]) { MTReply(reply, MTFailure(@"UNSUPPORTED")); return; }
#if MIZAR_MODULE_DATABASE
  if ([@[@"executeDatabase", @"getDatabaseVersion", @"migrateDatabase"] containsObject:action] && [NSJSONSerialization isValidJSONObject:args]) {
    NSData *wire = [NSJSONSerialization dataWithJSONObject:args options:NSJSONWritingWithoutEscapingSlashes error:NULL];
    if (wire.length > MTInputLimit) { MTReply(reply, MTFailure(@"RESOURCE_EXHAUSTED")); return; }
  }
#endif
#if MIZAR_MODULE_NATIVE_TASKS
  if ([action isEqual:@"runNativeTask"] && MTBase64OverQuota(args[@"data"], 2 * 1024 * 1024)) { MTReply(reply, MTFailure(@"RESOURCE_EXHAUSTED")); return; }
#endif
  if (![self valid:action args:args]) { MTReply(reply, MTFailure(@"INVALID_ARGUMENT")); return; }
  // JSON round-trip snapshots nested caller-owned containers before scheduling.
  NSDictionary *snapshot = [NSJSONSerialization JSONObjectWithData:[NSJSONSerialization dataWithJSONObject:args options:NSJSONWritingWithoutEscapingSlashes error:NULL] options:0 error:NULL];
  MTJob *job = [MTJob new]; job.identifier = args[@"taskId"]; job.action = action; job.args = snapshot; job.reply = reply;
  NSInteger timeout = [args[@"timeout"] integerValue]; if (timeout) job.deadline = NSProcessInfo.processInfo.systemUptime + timeout / 1000.0;
  dispatch_async(self.stateQueue, ^{
    if (self.disposed) { MTReply(reply, MTFailure(@"CANCELLED")); return; }
    BOOL duplicate = self.active[job.identifier] != nil; for (MTJob *candidate in self.pending) if ([candidate.identifier isEqual:job.identifier]) duplicate = YES;
    if (duplicate) { MTReply(reply, MTFailure(@"INVALID_ARGUMENT")); return; }
    if (self.active.count >= 4 && self.pending.count >= 32) { MTReply(reply, MTFailure(@"RESOURCE_EXHAUSTED")); return; }
    [self.pending addObject:job];
    if (timeout) {
      job.timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, self.stateQueue);
      dispatch_source_set_timer(job.timer, dispatch_time(DISPATCH_TIME_NOW, (int64_t)timeout * NSEC_PER_MSEC), DISPATCH_TIME_FOREVER, NSEC_PER_MSEC);
      __weak typeof(self) weakSelf = self; __weak MTJob *weakJob = job;
      dispatch_source_set_event_handler(job.timer, ^{ MTJob *value = weakJob; if (value) [weakSelf stop:value code:@"TIMEOUT"]; }); dispatch_resume(job.timer);
    }
    [self schedule];
  });
}
- (void)stop:(MTJob *)job code:(NSString *)code {
  @synchronized(job) { if (!job.committed && !job.stopCode) { job.stopCode = code;
#if MIZAR_MODULE_DATABASE
    if (job.database) sqlite3_interrupt(job.database);
#endif
  } }
  if ([self.pending containsObject:job]) { [self.pending removeObjectIdenticalTo:job]; [self finish:job result:MTFailure(job.stopCode ?: code) running:NO]; [self schedule]; }
}
- (void)finish:(MTJob *)job result:(NSDictionary *)result running:(BOOL)running {
  if (running && self.active[job.identifier] != job) return;
  if (running) [self.active removeObjectForKey:job.identifier];
  if (job.timer) { dispatch_source_cancel(job.timer); job.timer = nil; }
  NSString *code = result[@"error"][@"code"];
  if ([code isEqual:@"CANCELLED"]) self.cancelled++; else if (code) self.failed++; else self.succeeded++;
  void (^reply)(NSDictionary *) = job.reply; job.reply = nil; MTReply(reply, result); [self schedule];
}
- (void)schedule {
  while (!self.disposed && self.pending.count && self.active.count < 4) {
    MTJob *job = self.pending.firstObject; [self.pending removeObjectAtIndex:0]; self.active[job.identifier] = job;
    dispatch_async(self.workQueue, ^{
      @autoreleasepool {
        NSDictionary *result = nil;
        @try {
          NSString *stop = MTStop(job);
          if (stop) result = MTFailure(stop);
#if MIZAR_MODULE_NATIVE_TASKS
          else if ([job.action isEqual:@"runNativeTask"]) result = [self hash:job];
#endif
#if MIZAR_MODULE_DATABASE
          else result = [self execute:job];
#else
          else result = MTFailure(@"UNSUPPORTED");
#endif
        }
        @catch (__unused NSException *exception) { result = MTFailure(MTStop(job) ?: @"STORAGE_ERROR"); }
        dispatch_async(self.stateQueue, ^{ [self finish:job result:result ?: MTFailure(@"STORAGE_ERROR") running:YES]; });
      }
    });
  }
}
#if MIZAR_MODULE_NATIVE_TASKS
- (NSDictionary *)hash:(MTJob *)job {
  NSData *bytes = MTBase64(job.args[@"data"], 2 * 1024 * 1024); NSString *hash = MTHash(bytes); NSString *stop = MTStop(job);
  return stop ? MTFailure(stop) : @{@"data":@{@"type":@"sha256", @"hash":hash, @"size":@(bytes.length), @"backend":@"ios-gcd"}};
}
#endif
#if MIZAR_MODULE_DATABASE
- (NSString *)path:(MTJob *)job code:(NSString **)code {
  @synchronized(MizarNativeTasks.class) {
    if (!self.rootURL || !MTDirectory(self.rootURL.path)) { *code = @"STORAGE_ERROR"; return nil; }
    NSString *directory = [self.rootURL.path stringByAppendingPathComponent:MTHashText(job.args[@"namespace"])];
    if (!MTDirectory(directory)) { *code = @"STORAGE_ERROR"; return nil; }
    // iOS's OS-owned /var ancestry may itself be a symlink. Resolve that
    // ancestry only after lstat has rejected links at our private root/space.
    // SQLite OPEN_NOFOLLOW then protects the actual database leaf as intended.
    char canonical[PATH_MAX]; if (!realpath(directory.fileSystemRepresentation, canonical)) { *code = @"STORAGE_ERROR"; return nil; }
    directory = [NSFileManager.defaultManager stringWithFileSystemRepresentation:canonical length:strlen(canonical)];
    NSString *target = [directory stringByAppendingPathComponent:[MTHashText(job.args[@"database"]) stringByAppendingString:@".sqlite3"]];
    BOOL exists = NO; if (!MTRegularOrAbsent(target, &exists) || ([job.args[@"readOnly"] boolValue] && !exists)) { *code = @"STORAGE_ERROR"; return nil; }
    NSUInteger count = 0; NSArray *names = [NSFileManager.defaultManager contentsOfDirectoryAtPath:directory error:NULL];
    if (!names) { *code = @"STORAGE_ERROR"; return nil; }
    for (NSString *name in names) {
      if ([name rangeOfString:@"\\A[0-9a-f]{64}\\.sqlite3\\z" options:NSRegularExpressionSearch].location != NSNotFound) count++;
      else if ([name rangeOfString:@"\\A[0-9a-f]{64}\\.sqlite3-(?:journal|wal|shm)\\z" options:NSRegularExpressionSearch].location == NSNotFound) { *code = @"STORAGE_ERROR"; return nil; }
      if (!MTRegularOrAbsent([directory stringByAppendingPathComponent:name], NULL)) { *code = @"STORAGE_ERROR"; return nil; }
    }
    if (!exists && count >= 8) { *code = @"RESOURCE_EXHAUSTED"; return nil; }
    // Reserve under the shared namespace lock, so concurrent jobs cannot exceed
    // eight logical databases before sqlite3_open creates their files.
    if (!exists) {
      int fd = open(target.fileSystemRepresentation, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0600);
      if (fd < 0) { *code = @"STORAGE_ERROR"; return nil; } close(fd);
    }
    return target;
  }
}
- (BOOL)bind:(NSArray *)values statement:(sqlite3_stmt *)statement {
  if (sqlite3_bind_parameter_count(statement) != (int)values.count) return NO;
  for (NSUInteger i = 0; i < values.count; i++) {
    id value = values[i]; int index = (int)i + 1, rc = SQLITE_ERROR;
    if (sqlite3_bind_parameter_name(statement, index) != NULL) return NO;
    if (value == NSNull.null) rc = sqlite3_bind_null(statement, index);
    else if ([value isKindOfClass:NSString.class]) { NSData *bytes = [value dataUsingEncoding:NSUTF8StringEncoding]; rc = sqlite3_bind_text(statement, index, bytes.length ? bytes.bytes : "", (int)bytes.length, SQLITE_TRANSIENT); }
    else if ([value isKindOfClass:NSNumber.class]) { double number = [value doubleValue]; rc = floor(number) == number ? sqlite3_bind_int64(statement, index, [value longLongValue]) : sqlite3_bind_double(statement, index, number); }
    else { NSData *bytes = MTBase64(value[@"data"], MTInputLimit); rc = bytes.length ? sqlite3_bind_blob(statement, index, bytes.bytes, (int)bytes.length, SQLITE_TRANSIENT) : sqlite3_bind_zeroblob(statement, index, 0); }
    if (rc != SQLITE_OK) return NO;
  } return YES;
}
- (id)value:(sqlite3_stmt *)statement column:(int)column code:(NSString **)code {
  switch (sqlite3_column_type(statement, column)) {
    case SQLITE_NULL: return NSNull.null;
    case SQLITE_INTEGER: { sqlite3_int64 value = sqlite3_column_int64(statement, column); if (value > MTSafeInteger || value < -MTSafeInteger) { *code = @"STORAGE_ERROR"; return nil; } return @(value); }
    case SQLITE_FLOAT: { double value = sqlite3_column_double(statement, column); if (!isfinite(value) || (floor(value) == value && fabs(value) > MTSafeInteger)) { *code = @"STORAGE_ERROR"; return nil; } return @(value); }
    case SQLITE_TEXT: { const void *bytes = sqlite3_column_text(statement, column); int length = sqlite3_column_bytes(statement, column); NSString *value = [[NSString alloc] initWithBytes:bytes length:(NSUInteger)length encoding:NSUTF8StringEncoding]; if (!value) *code = @"STORAGE_ERROR"; return value; }
    case SQLITE_BLOB: { const void *bytes = sqlite3_column_blob(statement, column); int length = sqlite3_column_bytes(statement, column); NSData *data = [NSData dataWithBytes:bytes length:(NSUInteger)length]; return @{@"type":@"blob", @"data":[data base64EncodedStringWithOptions:0]}; }
    default: *code = @"STORAGE_ERROR"; return nil;
  }
}
- (NSDictionary *)execute:(MTJob *)job {
  NSString *code = nil, *path = [self path:job code:&code]; if (!path) return MTFailure(code ?: @"STORAGE_ERROR");
  sqlite3 *database = NULL; int flags = ([job.args[@"readOnly"] boolValue] ? SQLITE_OPEN_READONLY : SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE) | SQLITE_OPEN_FULLMUTEX;
#ifdef SQLITE_OPEN_NOFOLLOW
  flags |= SQLITE_OPEN_NOFOLLOW;
#endif
  int opened = sqlite3_open_v2(path.fileSystemRepresentation, &database, flags, NULL);
  if (opened != SQLITE_OK) { if (database) sqlite3_close(database); return MTFailure(@"STORAGE_ERROR"); }
  @synchronized(job) { job.database = database; }
  NSMutableArray *results = [NSMutableArray new]; NSUInteger rows = 0; BOOL began = NO;
  @try {
    sqlite3_limit(database, SQLITE_LIMIT_LENGTH, (int)MTInputLimit); sqlite3_limit(database, SQLITE_LIMIT_SQL_LENGTH, 8192);
    sqlite3_limit(database, SQLITE_LIMIT_COLUMN, 128); sqlite3_limit(database, SQLITE_LIMIT_VARIABLE_NUMBER, 128);
    sqlite3_limit(database, SQLITE_LIMIT_ATTACHED, 0); sqlite3_limit(database, SQLITE_LIMIT_EXPR_DEPTH, 100);
    sqlite3_limit(database, SQLITE_LIMIT_COMPOUND_SELECT, 32); sqlite3_limit(database, SQLITE_LIMIT_LIKE_PATTERN_LENGTH, 8192);
    // Apple's system SQLite omits the load-extension API. The authorizer also
    // denies SQL load_extension explicitly instead of linking a nonexistent API.
#ifdef SQLITE_DBCONFIG_DEFENSIVE
    sqlite3_db_config(database, SQLITE_DBCONFIG_DEFENSIVE, 1, NULL);
#endif
#ifdef SQLITE_DBCONFIG_TRUSTED_SCHEMA
    sqlite3_db_config(database, SQLITE_DBCONFIG_TRUSTED_SCHEMA, 0, NULL);
#endif
    sqlite3_busy_handler(database, MTBusy, (__bridge void *)job); sqlite3_progress_handler(database, 1000, MTProgress, (__bridge void *)job);
    // Foreign keys are a shared logical SQL policy, not an engine default.
    // Install before BEGIN; switching inside a transaction is a SQLite no-op.
    if (sqlite3_exec(database, "PRAGMA foreign_keys=ON", NULL, NULL, NULL) != SQLITE_OK) return MTFailure(MTStop(job) ?: @"STORAGE_ERROR");
    if (![job.args[@"readOnly"] boolValue]) {
      sqlite3_stmt *page = NULL; int pageSize = 0;
      if (sqlite3_prepare_v2(database, "PRAGMA page_size", -1, &page, NULL) == SQLITE_OK && sqlite3_step(page) == SQLITE_ROW) pageSize = sqlite3_column_int(page, 0);
      sqlite3_finalize(page);
      if (pageSize <= 0 || sqlite3_exec(database, [[NSString stringWithFormat:@"PRAGMA max_page_count=%d", 16 * 1024 * 1024 / pageSize] UTF8String], NULL, NULL, NULL) != SQLITE_OK) { code = @"STORAGE_ERROR"; return MTFailure(MTStop(job) ?: code); }
    }
    sqlite3_set_authorizer(database, MTAuthorize, (__bridge void *)job);
    job.internalSQL = YES; int begun = sqlite3_exec(database, [job.args[@"readOnly"] boolValue] ? "BEGIN" : "BEGIN IMMEDIATE", NULL, NULL, NULL); job.internalSQL = NO;
    if (begun != SQLITE_OK) return MTFailure(MTStop(job) ?: @"STORAGE_ERROR"); began = YES;
    BOOL migration = [job.action isEqual:@"migrateDatabase"], versionRead = [job.action isEqual:@"getDatabaseVersion"];
    sqlite3_int64 currentVersion = 0;
    if (migration || versionRead) {
      job.internalSQL = YES; sqlite3_stmt *version = NULL;
      int prepared = sqlite3_prepare_v2(database, "PRAGMA user_version", -1, &version, NULL);
      int stepped = prepared == SQLITE_OK ? sqlite3_step(version) : prepared;
      if (stepped == SQLITE_ROW) currentVersion = sqlite3_column_int64(version, 0);
      sqlite3_finalize(version); job.internalSQL = NO;
      if (stepped != SQLITE_ROW || currentVersion < 0 || currentVersion > INT_MAX || (migration && currentVersion != [job.args[@"fromVersion"] longLongValue])) return MTFailure(MTStop(job) ?: @"STORAGE_ERROR");
    }
    for (NSDictionary *item in job.args[@"statements"]) {
      code = MTStop(job); if (code) break;
      job.querying = [item[@"kind"] isEqual:@"query"];
      sqlite3_stmt *statement = NULL; const char *tail = NULL; int prepared = sqlite3_prepare_v2(database, [item[@"sql"] UTF8String], -1, &statement, &tail);
      if (prepared != SQLITE_OK) {
        if (statement) sqlite3_finalize(statement);
        code = MTStop(job) ?: (prepared == SQLITE_AUTH ? @"INVALID_ARGUMENT" : prepared == SQLITE_TOOBIG || prepared == SQLITE_NOMEM ? @"RESOURCE_EXHAUSTED" : @"STORAGE_ERROR"); break;
      }
      if (!statement || !MTTailEmpty(tail) || ![self bind:item[@"parameters"] statement:statement] || (job.querying ? !sqlite3_stmt_readonly(statement) : sqlite3_column_count(statement) > 0)) {
        if (statement) sqlite3_finalize(statement); code = MTStop(job) ?: @"INVALID_ARGUMENT"; break;
      }
      NSMutableArray *columns = [NSMutableArray new], *values = [NSMutableArray new];
      if (job.querying) for (int i = 0; i < sqlite3_column_count(statement); i++) { const char *name = sqlite3_column_name(statement, i); NSString *column = name ? [NSString stringWithUTF8String:name] : nil; if (!column) { code = @"STORAGE_ERROR"; break; } [columns addObject:column]; }
      int stepped = SQLITE_DONE;
      @try {
        while (!code && (stepped = sqlite3_step(statement)) == SQLITE_ROW) {
          if (++rows > 1000) { code = @"RESOURCE_EXHAUSTED"; break; }
          NSMutableArray *row = [NSMutableArray new]; for (int i = 0; i < sqlite3_column_count(statement); i++) { id value = [self value:statement column:i code:&code]; if (!value) break; [row addObject:value]; }
          if (!code) [values addObject:row];
          NSData *bytes = [NSJSONSerialization dataWithJSONObject:@{@"results":results, @"rows":values, @"columns":columns} options:NSJSONWritingWithoutEscapingSlashes error:NULL]; if (!bytes || bytes.length > MTResultLimit) code = @"RESOURCE_EXHAUSTED";
        }
        if (!code && stepped != SQLITE_DONE) code = MTStop(job) ?: (stepped == SQLITE_AUTH ? @"INVALID_ARGUMENT" : stepped == SQLITE_FULL || stepped == SQLITE_TOOBIG || stepped == SQLITE_NOMEM ? @"RESOURCE_EXHAUSTED" : @"STORAGE_ERROR");
        if (!code) {
          NSString *first = MTLeadingTokens(item[@"sql"])[0]; BOOL inserted = !job.querying && ([@[@"INSERT", @"REPLACE"] containsObject:first]);
          BOOL changed = !job.querying && [@[@"INSERT", @"REPLACE", @"UPDATE", @"DELETE"] containsObject:first];
          int affected = changed ? sqlite3_changes(database) : 0;
          NSString *rowId = inserted && affected ? [NSString stringWithFormat:@"%lld", sqlite3_last_insert_rowid(database)] : nil;
          [results addObject:@{@"columns":columns, @"rows":values, @"rowsAffected":@(affected), @"lastInsertRowId":rowId ?: (id)NSNull.null}];
          NSData *bytes = [NSJSONSerialization dataWithJSONObject:@{@"results":results} options:NSJSONWritingWithoutEscapingSlashes error:NULL]; if (!bytes || bytes.length > MTResultLimit) code = @"RESOURCE_EXHAUSTED";
        }
      } @finally { sqlite3_finalize(statement); }
      if (code) break;
    }
    if (!code && migration) {
      job.internalSQL = YES;
      int updated = sqlite3_exec(database, [[NSString stringWithFormat:@"PRAGMA user_version=%lld", [job.args[@"toVersion"] longLongValue]] UTF8String], NULL, NULL, NULL);
      sqlite3_stmt *version = NULL; int prepared = updated == SQLITE_OK ? sqlite3_prepare_v2(database, "PRAGMA user_version", -1, &version, NULL) : updated;
      int stepped = prepared == SQLITE_OK ? sqlite3_step(version) : prepared;
      if (stepped != SQLITE_ROW || sqlite3_column_int64(version, 0) != [job.args[@"toVersion"] longLongValue]) code = MTStop(job) ?: @"STORAGE_ERROR";
      sqlite3_finalize(version); job.internalSQL = NO;
    }
    if (!code) {
      // Serialize cancellation only with the short COMMIT boundary. A committed
      // write remains committed; a late cancel never claims it was rolled back.
      @synchronized(job) {
        code = MTStop(job);
        if (!code) { job.internalSQL = YES; int committed = sqlite3_exec(database, "COMMIT", NULL, NULL, NULL); job.internalSQL = NO;
          if (committed == SQLITE_OK) { job.committed = YES; began = NO; } else code = MTStop(job) ?: @"STORAGE_ERROR"; }
      }
    }
    if (code) return MTFailure(code);
    if (versionRead) return @{@"data":@{@"version":@(currentVersion)}};
    if (migration) return @{@"data":@{@"results":results, @"fromVersion":job.args[@"fromVersion"], @"toVersion":job.args[@"toVersion"]}};
    return @{@"data":@{@"results":results}};
  } @finally {
    // Even interrupted/failed statements release every prepared statement before
    // rollback. No new user statement starts after cancellation is observed.
    if (began) { sqlite3_progress_handler(database, 0, NULL, NULL); job.internalSQL = YES; sqlite3_exec(database, "ROLLBACK", NULL, NULL, NULL); job.internalSQL = NO; }
    @synchronized(job) { job.database = NULL; sqlite3_close(database); }
  }
}
#endif
- (void)dispose {
  dispatch_async(self.stateQueue, ^{
    if (self.disposed) return; self.disposed = YES;
    for (MTJob *job in [self.pending copy]) [self stop:job code:@"CANCELLED"];
    for (MTJob *job in self.active.allValues) [self stop:job code:@"CANCELLED"];
  });
}
@end
