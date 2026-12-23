#import "MizarSandboxFiles.h"
#import <CommonCrypto/CommonDigest.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

// Adapted from Mizar/LynxExplorer/modules/MizarCoroutineModule.m:
// performFileJob's NSData atomic replacement and scoped file-handle cleanup,
// plus startDownloadJob's same-filesystem rename without deleting old data.
// Absolute-path/recursive-delete/HTTP/DB interfaces are not exposed. Append is
// normalized to the same scoped record/atomic replacement under this serial lock.
static const NSUInteger SandboxFileLimit = 2 * 1024 * 1024, SandboxRecordLimit = 3 * 1024 * 1024;
static NSError *SandboxError(NSString *code) { return [NSError errorWithDomain:code code:1 userInfo:@{NSLocalizedDescriptionKey:@"Sandbox file operation failed."}]; }
static BOOL SandboxFail(NSError **error, NSString *code) { *error = SandboxError(code); return NO; }
static BOOL SandboxKeys(NSDictionary *args, NSArray *allowed) { if (![args isKindOfClass:NSDictionary.class]) return NO; for (id key in args) if (![allowed containsObject:key]) return NO; return YES; }
static BOOL SandboxInteger(id value, double maximum) { return [value isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)value) != CFBooleanGetTypeID() && [value doubleValue] >= 0 && [value doubleValue] <= maximum && floor([value doubleValue]) == [value doubleValue]; }
static BOOL SandboxSpace(unichar c) { return c == 32 || c == 160 || c == 0x1680 || (c >= 0x2000 && c <= 0x200A) || c == 0x2028 || c == 0x2029 || c == 0x202F || c == 0x205F || c == 0x3000 || c == 0xFEFF; }
static BOOL SandboxPath(id raw) {
  if (![raw isKindOfClass:NSString.class]) return NO; NSString *path = raw;
  if (!path.length || [path containsString:@"\\"] || [path rangeOfString:@"\\A[A-Za-z][A-Za-z0-9+.-]*:" options:NSRegularExpressionSearch].location != NSNotFound) return NO;
  for (NSUInteger index = 0; index < path.length; index++) {
    unichar c = [path characterAtIndex:index]; if (c <= 31 || (c >= 127 && c <= 159)) return NO;
    if (CFStringIsSurrogateHighCharacter(c)) { if (++index >= path.length || !CFStringIsSurrogateLowCharacter([path characterAtIndex:index])) return NO; }
    else if (CFStringIsSurrogateLowCharacter(c)) return NO;
  }
  NSData *bytes = [path dataUsingEncoding:NSUTF8StringEncoding]; if (!bytes || bytes.length > 240) return NO;
  for (NSString *part in [path componentsSeparatedByString:@"/"]) if (!part.length || [part isEqual:@"."] || [part isEqual:@".."] || SandboxSpace([part characterAtIndex:0]) || SandboxSpace([part characterAtIndex:part.length - 1]) || [part lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > 80) return NO;
  return YES;
}
static NSInteger SandboxBase64(id raw, NSError **error) {
  if (![raw isKindOfClass:NSString.class]) { SandboxFail(error, @"INVALID_ARGUMENT"); return -1; }
  NSString *data = raw; NSUInteger length = data.length;
  if (length > 4 * ((SandboxFileLimit + 2) / 3)) { SandboxFail(error, @"RESOURCE_EXHAUSTED"); return -1; }
  if (length % 4) { SandboxFail(error, @"INVALID_ARGUMENT"); return -1; } if (!length) return 0;
  NSUInteger padding = [data hasSuffix:@"=="] ? 2 : [data hasSuffix:@"="] ? 1 : 0; NSInteger last = -1;
  // Bounded linear scan, not a recursive regex over a multi-megabyte string.
  for (NSUInteger index = 0; index < length - padding; index++) {
    unichar c = [data characterAtIndex:index]; NSInteger value = c >= 'A' && c <= 'Z' ? c - 'A' : c >= 'a' && c <= 'z' ? c - 'a' + 26 : c >= '0' && c <= '9' ? c - '0' + 52 : c == '+' ? 62 : c == '/' ? 63 : -1;
    if (value < 0) { SandboxFail(error, @"INVALID_ARGUMENT"); return -1; } last = value;
  }
  if ((padding == 2 && (last & 15)) || (padding == 1 && (last & 3))) { SandboxFail(error, @"INVALID_ARGUMENT"); return -1; }
  NSUInteger size = length / 4 * 3 - padding;
  if (size > SandboxFileLimit) { SandboxFail(error, @"RESOURCE_EXHAUSTED"); return -1; } return size;
}
static NSString *SandboxHash(NSString *value) {
  NSData *data = [value dataUsingEncoding:NSUTF8StringEncoding]; unsigned char hash[CC_SHA256_DIGEST_LENGTH]; CC_SHA256(data.bytes, (CC_LONG)data.length, hash);
  NSMutableString *result = [NSMutableString stringWithCapacity:64]; for (NSUInteger index = 0; index < sizeof(hash); index++) [result appendFormat:@"%02x", hash[index]]; return result;
}
static NSComparisonResult SandboxCompare(NSString *left,NSString *right) {
  NSUInteger count=MIN(left.length,right.length);for(NSUInteger index=0;index<count;index++){unichar a=[left characterAtIndex:index],b=[right characterAtIndex:index];if(a!=b)return a<b?NSOrderedAscending:NSOrderedDescending;}
  return left.length==right.length?NSOrderedSame:left.length<right.length?NSOrderedAscending:NSOrderedDescending;
}
static BOOL SandboxDirectory(NSString *path, NSError **error) {
  struct stat status;
  if (lstat(path.fileSystemRepresentation, &status) != 0) {
    if (errno != ENOENT || mkdir(path.fileSystemRepresentation, 0700) != 0 || lstat(path.fileSystemRepresentation, &status) != 0) return SandboxFail(error, @"STORAGE_ERROR");
  }
  return S_ISDIR(status.st_mode) || SandboxFail(error, @"STORAGE_ERROR");
}
static BOOL SandboxRegular(NSString *path, struct stat *status, NSError **error) {
  if (lstat(path.fileSystemRepresentation, status) != 0 || !S_ISREG(status->st_mode) || status->st_nlink != 1 || status->st_size < 0 || (NSUInteger)status->st_size > SandboxRecordLimit) return SandboxFail(error, @"STORAGE_ERROR"); return YES;
}
static BOOL SandboxCleanupStage(NSString *path, NSError **error) {
  struct stat status;
  if (lstat(path.fileSystemRepresentation, &status) != 0) return errno == ENOENT || SandboxFail(error, @"STORAGE_ERROR");
  if (!S_ISDIR(status.st_mode)) return SandboxFail(error, @"STORAGE_ERROR");
  NSArray *entries = [NSFileManager.defaultManager contentsOfDirectoryAtPath:path error:error]; if (!entries) return SandboxFail(error, @"STORAGE_ERROR");
  // Foundation atomic-write temporaries are confined to this exclusively owned
  // stage. Do not recurse into, or follow, an anomalous child directory/link.
  for (NSString *name in entries) {
    NSString *child = [path stringByAppendingPathComponent:name];
    if (!SandboxRegular(child, &status, error) || unlink(child.fileSystemRepresentation) != 0) return SandboxFail(error, @"STORAGE_ERROR");
  }
  return rmdir(path.fileSystemRepresentation) == 0 || SandboxFail(error, @"STORAGE_ERROR");
}
static NSDictionary *SandboxInfo(NSDictionary *record) { return @{@"path":record[@"path"], @"size":record[@"size"], @"lastModified":record[@"lastModified"]}; }
static NSDictionary *SandboxRecord(NSString *path, NSError **error) {
  struct stat expected, actual; if (!SandboxRegular(path, &expected, error)) return nil;
  int fd = open(path.fileSystemRepresentation, O_RDONLY | O_NOFOLLOW); if (fd < 0) { SandboxFail(error, @"STORAGE_ERROR"); return nil; }
  NSMutableData *bytes = nil;
  @try {
    if (fstat(fd, &actual) != 0 || !S_ISREG(actual.st_mode) || actual.st_ino != expected.st_ino || actual.st_dev != expected.st_dev || actual.st_size != expected.st_size) { SandboxFail(error, @"STORAGE_ERROR"); return nil; }
    bytes = [NSMutableData dataWithLength:(NSUInteger)actual.st_size]; size_t offset = 0;
    while (offset < bytes.length) { ssize_t count = read(fd, (uint8_t *)bytes.mutableBytes + offset, bytes.length - offset); if (count <= 0) { SandboxFail(error, @"STORAGE_ERROR"); return nil; } offset += count; }
    uint8_t tail; if (read(fd, &tail, 1) != 0) { SandboxFail(error, @"STORAGE_ERROR"); return nil; }
  } @finally { close(fd); }
  NSString *utf8 = [[NSString alloc] initWithData:bytes encoding:NSUTF8StringEncoding];
  id record = utf8 ? [NSJSONSerialization JSONObjectWithData:bytes options:0 error:NULL] : nil;
  if (!SandboxKeys(record, @[@"path", @"size", @"lastModified", @"data"]) || !SandboxPath(record[@"path"]) || !SandboxInteger(record[@"size"], SandboxFileLimit) || !SandboxInteger(record[@"lastModified"], 9007199254740991.0)) { SandboxFail(error, @"STORAGE_ERROR"); return nil; }
  NSError *decodeError = nil; NSInteger size = SandboxBase64(record[@"data"], &decodeError);
  BOOL directory = [path hasSuffix:@".mzdir"];
  if (size < 0 || size != [record[@"size"] integerValue] || ![path.lastPathComponent isEqual:[SandboxHash(record[@"path"]) stringByAppendingString:directory ? @".mzdir" : @".mzfile"]] || (directory && (size != 0 || [record[@"data"] length]))) { SandboxFail(error, @"STORAGE_ERROR"); return nil; }
  return record;
}
static BOOL SandboxAtomicMarker(NSString *directory, NSString *target, NSDictionary *record, NSError **error) {
  NSData *bytes = [NSJSONSerialization dataWithJSONObject:record options:NSJSONWritingWithoutEscapingSlashes error:error];
  if (!bytes || bytes.length > SandboxRecordLimit || !SandboxDirectory(directory, error)) return SandboxFail(error,@"STORAGE_ERROR");
  char *template = strdup([[directory stringByAppendingPathComponent:@".stage-XXXXXX"] fileSystemRepresentation]);
  char *created = template ? mkdtemp(template) : NULL;
  NSString *stage = created ? [NSFileManager.defaultManager stringWithFileSystemRepresentation:created length:strlen(created)] : nil; free(template);
  if (!stage) return SandboxFail(error,@"STORAGE_ERROR");
  NSString *partial = [stage stringByAppendingPathComponent:@"record.part"]; BOOL committed = NO;
  @try {
    struct stat status;
    if (![bytes writeToFile:partial options:NSDataWritingAtomic error:error] || !SandboxRegular(partial,&status,error) || !SandboxDirectory(directory,error)) return SandboxFail(error,@"STORAGE_ERROR");
    if (rename(partial.fileSystemRepresentation,target.fileSystemRepresentation) != 0) return SandboxFail(error,@"STORAGE_ERROR");
    committed=YES; return YES;
  } @finally {NSError *cleanup=nil;if(!SandboxCleanupStage(stage,&cleanup)&&!committed&&!*error)*error=cleanup;}
}
static void SandboxAddDirectoryEntries(NSMutableDictionary *result, NSDictionary *records, NSString *prefix, NSString *kind) {
  for(NSDictionary *record in records.allValues) {
    NSString *path=record[@"path"];if(prefix.length&&![path hasPrefix:prefix])continue;
    NSString *suffix=[path substringFromIndex:prefix.length];if(!suffix.length)continue;
    NSArray *parts=[suffix componentsSeparatedByString:@"/"];BOOL nested=parts.count>1;
    NSString *entryPath=[prefix stringByAppendingString:parts[0]],*entryKind=nested?@"directory":kind,*key=[NSString stringWithFormat:@"%@:%@",entryKind,entryPath];
    if(result[key]&&nested)continue;
    result[key]=@{@"path":entryPath,@"kind":entryKind,@"size":[entryKind isEqual:@"file"]?record[@"size"]:NSNull.null,@"lastModified":nested?NSNull.null:record[@"lastModified"],@"explicit":nested?@NO:@YES};
  }
}

@implementation MizarSandboxFiles
+ (BOOL)validNamespace:(id)value {
  if (![value isKindOfClass:NSString.class] || ![value length] || [value length] > 1024) return NO;
  NSString *space=value;
  for (NSUInteger index=0;index<space.length;index++) { unichar c=[space characterAtIndex:index]; if(c<32||c>126)return NO; }
  return YES;
}
+ (NSURL *)supportURL {
  return [NSFileManager.defaultManager URLForDirectory:NSApplicationSupportDirectory inDomain:NSUserDomainMask appropriateForURL:nil create:YES error:NULL];
}
+ (NSArray<NSString *> *)operations { return @[@"writeFile", @"appendFile", @"readFile", @"getFileInfo", @"listFiles", @"removeFile", @"createDirectory", @"listDirectory", @"removeDirectory", @"fileExists", @"copyFile", @"renameFile"]; }
+ (BOOL)handles:(NSString *)action { return [[self operations] containsObject:action]; }
+ (void)invoke:(NSString *)action args:(NSDictionary *)args disposed:(BOOL (^)(void))disposed reply:(void (^)(NSDictionary *))reply {
  static dispatch_queue_t queue; static dispatch_once_t once;
  dispatch_once(&once, ^{ queue = dispatch_queue_create("org.mizar.sandbox.files", DISPATCH_QUEUE_SERIAL); });
  dispatch_async(queue, ^{
    @autoreleasepool {
      NSError *error = nil; id result = nil;
      @try { if (disposed()) error = SandboxError(@"CANCELLED"); else result = [self run:action args:args error:&error]; }
      @catch (NSException *exception) { error = SandboxError(@"STORAGE_ERROR"); }
      // Disposal cancels the tracked caller, not an already committed filesystem effect.
      reply(error ? @{@"data":NSNull.null, @"error":@{@"code":error.domain, @"message":error.localizedDescription}} : @{@"data":result ?: NSNull.null});
    }
  });
}
+ (id)run:(NSString *)action args:(NSDictionary *)args error:(NSError **)error {
  BOOL append = [action isEqual:@"appendFile"], write = [action isEqual:@"writeFile"] || append, read = [action isEqual:@"readFile"], list = [action isEqual:@"listFiles"];
  BOOL directoryList=[action isEqual:@"listDirectory"];
  BOOL transfer=[action isEqual:@"copyFile"]||[action isEqual:@"renameFile"];
  NSArray *keys = transfer ? @[@"namespace", @"sourcePath", @"destinationPath", @"overwrite"] : write ? @[@"namespace", @"path", @"encoding", @"data"] : read ? @[@"namespace", @"path", @"encoding"] : list ? @[@"namespace"] : @[@"namespace", @"path"];
  NSString *space = args[@"namespace"], *path = transfer ? args[@"destinationPath"] : args[@"path"], *sourcePath=args[@"sourcePath"];
  if(transfer&&(!SandboxPath(sourcePath)||[sourcePath isEqual:path]||(args[@"overwrite"]&&(CFGetTypeID((__bridge CFTypeRef)args[@"overwrite"])!=CFBooleanGetTypeID())))){SandboxFail(error,@"INVALID_ARGUMENT");return nil;}
  if (!SandboxKeys(args, keys) || ![self validNamespace:space] || (!list && !(directoryList&&!path) && !SandboxPath(path)) || ((write || read) && ![args[@"encoding"] isEqual:@"base64"])) { SandboxFail(error, @"INVALID_ARGUMENT"); return nil; }
  NSInteger size = write ? SandboxBase64(args[@"data"], error) : 0; if (size < 0) return nil;
  NSURL *support = [self supportURL]; if (!support) { SandboxFail(error, @"STORAGE_ERROR"); return nil; }
  NSString *root = [support.path stringByAppendingPathComponent:@"mizar-sandbox-v1"], *directory = [root stringByAppendingPathComponent:SandboxHash(space)];
  if (!SandboxDirectory(root, error) || !SandboxDirectory(directory, error)) return nil;
  NSArray *entries = [NSFileManager.defaultManager contentsOfDirectoryAtPath:directory error:error]; if (!entries) { SandboxFail(error, @"STORAGE_ERROR"); return nil; }
  NSMutableDictionary *infos = [NSMutableDictionary new],*directories=[NSMutableDictionary new]; unsigned long long total = 0;
  // Keep errors strongly owned across the per-record pool. Writing the caller's
  // __autoreleasing out-parameter inside that pool leaves a dangling NSError.
  NSError *scanError = nil;
  for (NSString *name in entries) {
    @autoreleasepool {
      if ([name rangeOfString:@"\\A\\.stage-[A-Za-z0-9]{6}\\z" options:NSRegularExpressionSearch].location != NSNotFound) {
        if (!SandboxCleanupStage([directory stringByAppendingPathComponent:name], &scanError)) break; continue;
      }
      if ([name rangeOfString:@"\\A[0-9a-f]{64}\\.(?:mzfile|mzdir)\\z" options:NSRegularExpressionSearch].location == NSNotFound) { SandboxFail(&scanError, @"STORAGE_ERROR"); break; }
      NSDictionary *record = SandboxRecord([directory stringByAppendingPathComponent:name], &scanError); if (!record) break;
      if([name hasSuffix:@".mzdir"]){if(directories[record[@"path"]]||directories.count>=128){SandboxFail(&scanError,@"STORAGE_ERROR");break;}directories[record[@"path"]]=SandboxInfo(record);continue;}
      total += [record[@"size"] unsignedLongLongValue];
      if (infos[record[@"path"]] || infos.count >= 128 || total > 32ULL * 1024 * 1024) { SandboxFail(&scanError, @"STORAGE_ERROR"); break; }
      infos[record[@"path"]] = SandboxInfo(record);
    }
  }
  if (scanError) { *error = scanError; return nil; }
  if([action isEqual:@"fileExists"]){
    NSString *kind=infos[path]?@"file":directories[path]?@"directory":nil,*prefix=[path stringByAppendingString:@"/"];
    if(!kind){for(NSString *name in infos)if([name hasPrefix:prefix])kind=@"directory";for(NSString *name in directories)if([name hasPrefix:prefix])kind=@"directory";}
    return @{@"exists":kind?@YES:@NO,@"type":kind?:NSNull.null};
  }
  if(transfer){
    NSDictionary *sourceInfo=infos[sourcePath],*destinationInfo=infos[path];
    if(!sourceInfo||(destinationInfo&&![args[@"overwrite"] boolValue])){SandboxFail(error,@"STORAGE_ERROR");return nil;}
    unsigned long long copiedSize=[sourceInfo[@"size"] unsignedLongLongValue];
    if((!destinationInfo&&infos.count>=128)||total-[destinationInfo[@"size"] unsignedLongLongValue]+copiedSize>32ULL*1024*1024){SandboxFail(error,@"RESOURCE_EXHAUSTED");return nil;}
    NSString *sourceFile=[directory stringByAppendingPathComponent:[SandboxHash(sourcePath) stringByAppendingString:@".mzfile"]],*destinationFile=[directory stringByAppendingPathComponent:[SandboxHash(path) stringByAppendingString:@".mzfile"]];
    NSMutableDictionary *copied=[SandboxRecord(sourceFile,error) mutableCopy];if(!copied)return nil;
    copied[@"path"]=path;copied[@"lastModified"]=@(MAX(0,floor(NSDate.date.timeIntervalSince1970*1000)));
    struct stat status;if(destinationInfo&&!SandboxRegular(destinationFile,&status,error))return nil;
    if(!SandboxAtomicMarker(directory,destinationFile,copied,error))return nil;
    // Destination is atomic; retiring a second record cannot be crash-atomic.
    if([action isEqual:@"renameFile"]&&(!SandboxRegular(sourceFile,&status,error)||unlink(sourceFile.fileSystemRepresentation)!=0)){
      *error=[NSError errorWithDomain:@"STORAGE_ERROR" code:1 userInfo:@{NSLocalizedDescriptionKey:@"Sandbox destination committed; source retained. Inspect both paths before retrying."}];return nil;
    }
    return SandboxInfo(copied);
  }
  if(directoryList){
    NSString *prefix=path?[path stringByAppendingString:@"/"]:@"";NSMutableDictionary *found=[NSMutableDictionary new];
    SandboxAddDirectoryEntries(found,infos,prefix,@"file");SandboxAddDirectoryEntries(found,directories,prefix,@"directory");
    if(path&&!directories[path]&&!found.count){SandboxFail(error,@"STORAGE_ERROR");return nil;}
    NSArray *values=[found.allValues sortedArrayUsingComparator:^NSComparisonResult(NSDictionary *left,NSDictionary *right){NSComparisonResult result=SandboxCompare(left[@"path"],right[@"path"]);return result==NSOrderedSame?SandboxCompare(left[@"kind"],right[@"kind"]):result;}];return @{@"entries":values};
  }
  if([action isEqual:@"createDirectory"]||[action isEqual:@"removeDirectory"]){
    NSString *target=[directory stringByAppendingPathComponent:[SandboxHash(path) stringByAppendingString:@".mzdir"]];
    if([action isEqual:@"removeDirectory"]){NSString *prefix=[path stringByAppendingString:@"/"];for(NSString *name in infos)if([name hasPrefix:prefix]){SandboxFail(error,@"STORAGE_ERROR");return nil;}for(NSString *name in directories)if([name hasPrefix:prefix]){SandboxFail(error,@"STORAGE_ERROR");return nil;}struct stat status;if(directories[path]&&(!SandboxRegular(target,&status,error)||unlink(target.fileSystemRepresentation)!=0)){SandboxFail(error,@"STORAGE_ERROR");return nil;}return @{@"removed":directories[path]?@YES:@NO};}
    BOOL created=directories[path]==nil;
    if(created){if(directories.count>=128){SandboxFail(error,@"RESOURCE_EXHAUSTED");return nil;}NSDictionary *marker=@{@"path":path,@"size":@0,@"lastModified":@(MAX(0,floor(NSDate.date.timeIntervalSince1970*1000))),@"data":@""};if(!SandboxAtomicMarker(directory,target,marker,error))return nil;}
    return @{@"path":path,@"created":@(created)};
  }
  if (list) {
    NSMutableArray *files = [NSMutableArray new]; for (NSString *key in [[infos allKeys] sortedArrayUsingComparator:^NSComparisonResult(NSString *left,NSString *right){return SandboxCompare(left,right);}]) [files addObject:infos[key]];
    return @{@"files":files};
  }
  NSDictionary *old = infos[path]; NSString *target = [directory stringByAppendingPathComponent:[SandboxHash(path) stringByAppendingString:@".mzfile"]];
  NSString *encodedData = args[@"data"];
  if (append && old) {
    if ([old[@"size"] unsignedLongLongValue] + (unsigned long long)size > SandboxFileLimit) { SandboxFail(error, @"RESOURCE_EXHAUSTED"); return nil; }
    NSDictionary *previous = SandboxRecord(target, error); if (!previous) return nil;
    NSMutableData *merged = [[[NSData alloc] initWithBase64EncodedString:previous[@"data"] options:0] mutableCopy];
    NSData *fragment = [[NSData alloc] initWithBase64EncodedString:encodedData options:0];
    if (!merged || !fragment) { SandboxFail(error, @"STORAGE_ERROR"); return nil; }
    [merged appendData:fragment]; size = (NSInteger)merged.length; encodedData = [merged base64EncodedStringWithOptions:0];
  }
  if ([action isEqual:@"removeFile"]) {
    struct stat status; if (old && (!SandboxRegular(target, &status, error) || unlink(target.fileSystemRepresentation) != 0)) { SandboxFail(error, @"STORAGE_ERROR"); return nil; }
    return @{@"removed":old?@YES:@NO};
  }
  if (!write) {
    if (!old) { SandboxFail(error, @"STORAGE_ERROR"); return nil; } if (!read) return old;
    NSDictionary *record = SandboxRecord(target, error); if (!record) return nil;
    NSMutableDictionary *result = [old mutableCopy]; result[@"data"] = record[@"data"]; result[@"encoding"] = @"base64"; return result;
  }
  if ((!old && infos.count >= 128) || total - [old[@"size"] unsignedLongLongValue] + size > 32ULL * 1024 * 1024) { SandboxFail(error, @"RESOURCE_EXHAUSTED"); return nil; }
  NSDictionary *record = @{@"path":path, @"size":@(size), @"lastModified":@(MAX(0, floor(NSDate.date.timeIntervalSince1970 * 1000))), @"data":encodedData};
  NSData *bytes = [NSJSONSerialization dataWithJSONObject:record options:NSJSONWritingWithoutEscapingSlashes error:error];
  struct stat status;
  if (!bytes || bytes.length > SandboxRecordLimit || !SandboxDirectory(directory, error) || (old && !SandboxRegular(target, &status, error))) { SandboxFail(error, @"STORAGE_ERROR"); return nil; }
  char *template = strdup([[directory stringByAppendingPathComponent:@".stage-XXXXXX"] fileSystemRepresentation]);
  char *created = template ? mkdtemp(template) : NULL;
  NSString *stage = created ? [NSFileManager.defaultManager stringWithFileSystemRepresentation:created length:strlen(created)] : nil; free(template);
  if (!stage) { SandboxFail(error, @"STORAGE_ERROR"); return nil; }
  NSString *partial = [stage stringByAppendingPathComponent:@"record.part"]; BOOL committed = NO;
  @try {
    // performFileJob's atomic NSData write is retained, but hidden Foundation
    // staging now stays inside our recognizable/recoverable private directory.
    if (![bytes writeToFile:partial options:NSDataWritingAtomic error:error] || !SandboxRegular(partial, &status, error) || !SandboxDirectory(directory, error) || (old && !SandboxRegular(target, &status, error))) { SandboxFail(error, @"STORAGE_ERROR"); return nil; }
    // Reused startDownloadJob commit: rename preserves old data on failure.
    if (rename(partial.fileSystemRepresentation, target.fileSystemRepresentation) != 0) { SandboxFail(error, @"STORAGE_ERROR"); return nil; }
    committed = YES;
  } @finally {
    NSError *cleanup = nil; if (!SandboxCleanupStage(stage, &cleanup) && !committed && !*error) *error = cleanup;
  }
  return SandboxInfo(record);
}
@end
