#import "MizarImageSourceCache.h"
#import "MizarPolicy.h"
#import <CommonCrypto/CommonDigest.h>
#import <ImageIO/ImageIO.h>
#import <SDWebImage/SDImageCodersManager.h>
#import <SDWebImage/NSData+ImageContentType.h>
#import "MizarRecentSDSource.h"
#include <math.h>
#include <float.h>
#include <sys/clonefile.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <errno.h>
#include <unistd.h>

static const NSUInteger MISCByteLimit = 16 * 1024 * 1024;
// 仅修改尚未提交的候选索引；冷打开和实际命中仍检查文件。
static BOOL MISCPlanInsertion(NSMutableDictionary *entries, double now, double age, NSUInteger maximum) {
#if MIZAR_RUST_POLICY
  if (!entries.count || entries.count > 1001) return NO;
  NSArray *keys = entries.allKeys;
  double rows[2002];
  for (NSUInteger i = 0; i < keys.count; i++) {
    NSDictionary *item = entries[keys[i]];
    rows[i * 2] = now - [item[@"lastUsedAt"] doubleValue];
    rows[i * 2 + 1] = [item[@"order"] doubleValue];
  }
  int32_t removed = mizar_policy_cache(rows, keys.count * 2, age, 60000, (int32_t)maximum);
  if (removed < 0) return NO;
  if (removed) for (NSUInteger i = 0; i < keys.count; i++) {
    if (rows[i * 2] == 1) [entries removeObjectForKey:keys[i]];
  }
  return YES;
#else
  return NO;
#endif
}
static const double MISCMaximumAge = 30.0 * 24 * 60 * 60 * 1000;
static NSDictionary *MISCFailure(NSString *code, NSString *message) {
  return @{@"data":NSNull.null, @"error":@{@"code":code, @"message":message}};
}
static NSString *MISCHash(NSString *value) {
  NSData *data = [value dataUsingEncoding:NSUTF8StringEncoding]; unsigned char digest[CC_SHA256_DIGEST_LENGTH];
  CC_SHA256(data.bytes, (CC_LONG)data.length, digest);
  NSMutableString *hex = [NSMutableString stringWithCapacity:64];
  for (NSUInteger index=0; index<CC_SHA256_DIGEST_LENGTH; index++) [hex appendFormat:@"%02x", digest[index]];
  return hex;
}
static double MISCNow(void) { return NSDate.date.timeIntervalSince1970 * 1000; }
static BOOL MISCNumber(id value, double minimum, double maximum) {
  if (![value isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)value)==CFBooleanGetTypeID()) return NO;
  double number=[value doubleValue]; return isfinite(number) && number==floor(number) && number>=minimum && number<=maximum;
}
static BOOL MISCURL(id value) {
  if (![value isKindOfClass:NSString.class] || ![value length] || [value length]>16384) return NO;
  NSURL *url=[NSURL URLWithString:value]; NSString *scheme=url.scheme.lowercaseString;
  return url.host.length && !url.user.length && !url.password.length && ([scheme isEqual:@"http"] || [scheme isEqual:@"https"]);
}
static BOOL MISCImage(NSURL *file) {
  if (!file) return NO;
  // ImageIO verifies actual raster metadata rather than trusting server MIME.
  CGImageSourceRef image=CGImageSourceCreateWithURL((__bridge CFURLRef)file, (__bridge CFDictionaryRef)@{(id)kCGImageSourceShouldCache:@NO});
  BOOL valid=image && CGImageSourceGetCount(image)>0;
  if (valid) { CFDictionaryRef info=CGImageSourceCopyPropertiesAtIndex(image,0,NULL); valid=info!=NULL; if(info) CFRelease(info); }
  if(image) CFRelease(image);
  if(valid) return YES;
  // The renderer may have registered codecs (notably WebP) beyond ImageIO.
  // SDImageIOCoder itself answers YES for arbitrary input, so guard the shared
  // manager with its content-signature detector before probing codec support.
  NSData *bytes=[NSData dataWithContentsOfURL:file options:NSDataReadingMappedAlways error:NULL];
  if (!bytes.length) return NO;
  if ([NSData sd_imageFormatForImageData:bytes]==SDImageFormatUndefined) return NO;
  return [SDImageCodersManager.sharedManager canDecodeFromData:bytes];
}
static BOOL MISCFile(NSString *hash, id value) {
  if (![value isKindOfClass:NSString.class]) return NO;
  NSString *pattern=[NSString stringWithFormat:@"^%@-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\\.img$",hash];
  return [value rangeOfString:pattern options:NSRegularExpressionSearch].location!=NSNotFound;
}
@interface MISCEpoch : NSObject
@property(nonatomic,assign) BOOL invalidated;
@end
@implementation MISCEpoch @end

@interface MISCWaiter : NSObject
@property(nonatomic,copy) NSString *pool;
@property(nonatomic,assign) NSUInteger maximum;
@property(nonatomic,assign) double age;
@property(nonatomic,assign) BOOL invalidated;
@property(nonatomic,copy) NSString *epochKey;
@property(nonatomic,strong) MISCEpoch *epoch;
@property(nonatomic,copy) void (^reply)(NSDictionary *);
@end
@implementation MISCWaiter @end

@interface MISCDownload : NSObject
@property(nonatomic,copy) NSString *url;
@property(nonatomic,strong) NSMutableArray<MISCWaiter *> *waiters;
@property(nonatomic,strong) NSURL *stage;
@property(nonatomic,assign) int writer;
@property(nonatomic,assign) NSUInteger received;
@property(nonatomic,strong) NSURLSessionDataTask *task;
@property(nonatomic,strong) NSDictionary *failure;
@property(nonatomic,assign) BOOL accepted;
// 网络回调在缓存串行队列分块写文件；未完成的响应不占整张图大小的堆内存。
- (BOOL)begin:(NSURL *)directory;
- (BOOL)append:(NSData *)data;
- (BOOL)finish;
- (void)discard;
@end
@implementation MISCDownload
- (instancetype)init { if ((self=[super init])) _writer=-1; return self; }
- (BOOL)begin:(NSURL *)directory {
  if(!directory || _stage) return NO;
  NSURL *stage=[directory URLByAppendingPathComponent:[NSString stringWithFormat:@".mz-incoming-%@.part",NSUUID.UUID.UUIDString.lowercaseString]];
  _writer=open(stage.fileSystemRepresentation,O_CREAT|O_EXCL|O_WRONLY|O_CLOEXEC|O_NOFOLLOW,0600);
  if(_writer<0) return NO;
  _stage=stage; return YES;
}
- (BOOL)append:(NSData *)data {
  if(_writer<0 || data.length>MISCByteLimit-_received) return NO;
  const uint8_t *bytes=data.bytes; NSUInteger remaining=data.length;
  while(remaining) {
    ssize_t written=write(_writer,bytes,remaining);
    if(written<0 && errno==EINTR) continue;
    if(written<=0) return NO;
    bytes+=written; remaining-=written; _received+=written;
  }
  return YES;
}
- (BOOL)finish { if(_writer<0) return NO; int fd=_writer; _writer=-1; return close(fd)==0; }
- (void)discard { if(_writer>=0) [self finish]; if(_stage) { unlink(_stage.fileSystemRepresentation); _stage=nil; } }
- (void)dealloc { if(_writer>=0) close(_writer); if(_stage) unlink(_stage.fileSystemRepresentation); }
@end

// 新 UUID 只在索引提交后可见。优先用同卷写时复制，跨策略文件保持独立；
// 非克隆卷先拷入临时文件，再原子发布，任何失败都不改原索引。
static BOOL MISCPublishImage(NSURL *stage, NSURL *dest) {
  if(clonefile(stage.fileSystemRepresentation,dest.fileSystemRepresentation,CLONE_NOFOLLOW)==0) return YES;
  if(errno==EEXIST) return NO;
  NSURL *tmp=[dest.URLByDeletingLastPathComponent URLByAppendingPathComponent:[NSString stringWithFormat:@".mz-incoming-%@.part",NSUUID.UUID.UUIDString.lowercaseString]];
  NSError *error=nil;
  if(![NSFileManager.defaultManager copyItemAtURL:stage toURL:tmp error:&error]) {
    if(![error.domain isEqual:NSCocoaErrorDomain] || error.code!=NSFileWriteFileExistsError) unlink(tmp.fileSystemRepresentation);
    return NO;
  }
  BOOL ok=link(tmp.fileSystemRepresentation,dest.fileSystemRepresentation)==0;
  unlink(tmp.fileSystemRepresentation); return ok;
}

/** One coordinator serializes all owners' manifests and bounds active HTTP work. */
@interface MISCStore : NSObject <NSURLSessionDataDelegate>
@property(nonatomic,strong) dispatch_queue_t queue;
@property(nonatomic,strong) NSURLSession *session;
@property(nonatomic,strong) NSMutableDictionary<NSString *,MISCDownload *> *downloads;
@property(nonatomic,strong) NSMutableArray<MISCDownload *> *waiting;
@property(nonatomic,strong) NSMutableDictionary<NSNumber *,MISCDownload *> *tasks;
@property(nonatomic,strong) NSMutableDictionary<NSString *,MISCEpoch *> *epochs;
@property(nonatomic,strong) NSURL *root;
@property(nonatomic,strong) NSMutableDictionary<NSString *,NSMutableDictionary *> *manifests;
@property(nonatomic,strong) NSMutableArray<NSString *> *poolOrder;
@property(nonatomic,strong) NSMutableSet<NSString *> *dirtyPools;
@property(nonatomic,copy) dispatch_block_t touchFlush;
@property(nonatomic,assign) NSUInteger flushEpoch;
+ (instancetype)shared;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply;
- (void)flush;
@end

@implementation MISCStore

// 描述符固定被读文件。只接受近期（亦不超本次策略 TTL）、有界、可识别的图片；不解码位图、不改变 SDK 的缓存和逐出策略。
- (NSURL *)cloneRenderedSource:(MISCDownload *)download {
  NSURL *source=MizarRecentSDSourcePath(download.url);
  if(!source) return nil;
  int fd=open(source.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW|O_NONBLOCK|O_CLOEXEC);
  if(fd<0) return nil;
  struct stat st;
  double allowedMs=30000;
  for(MISCWaiter *waiter in download.waiters) allowedMs=fmin(allowedMs,waiter.age);
  NSURL *stage=nil;
  if(fstat(fd,&st)==0 && S_ISREG(st.st_mode) && st.st_size>0 && (uint64_t)st.st_size<=MISCByteLimit) {
    double ageMs=(NSDate.date.timeIntervalSince1970-st.st_mtimespec.tv_sec-st.st_mtimespec.tv_nsec/1e9)*1000;
    if(ageMs>=0 && ageMs<allowedMs) {
      NSURL *dir=[self directory:download.waiters.firstObject.pool];
      NSURL *candidate=[dir URLByAppendingPathComponent:[NSString stringWithFormat:@".mz-incoming-%@.part",NSUUID.UUID.UUIDString.lowercaseString]];
      if(candidate && fclonefileat(fd,AT_FDCWD,candidate.fileSystemRepresentation,0)==0) {
        if([self ordinary:candidate maximum:MISCByteLimit] && MISCImage(candidate)) stage=candidate;
        else unlink(candidate.fileSystemRepresentation);
      }
    }
  }
  close(fd);
  return stage;
}

- (void)deliverDownload:(MISCDownload *)download stage:(NSURL *)stage failure:(NSDictionary *)failure {
  for (MISCWaiter *waiter in download.waiters) {
    NSDictionary *result=(waiter.invalidated || waiter.epoch.invalidated)?MISCFailure(@"CANCELLED",@"Image cache entry was removed during download."):(failure?:[self resolveFile:stage url:download.url waiter:waiter]);
    waiter.reply(result);
    if(self.epochs[waiter.epochKey]==waiter.epoch) [self.epochs removeObjectForKey:waiter.epochKey];
  }
  [self.downloads removeObjectForKey:download.url];
}
+ (instancetype)shared { static MISCStore *store; static dispatch_once_t once; dispatch_once(&once,^{store=[MISCStore new];}); return store; }
- (instancetype)init {
  if ((self=[super init])) {
    self.queue=dispatch_queue_create("org.mizar.component-image-cache",DISPATCH_QUEUE_SERIAL);
    self.downloads=[NSMutableDictionary new]; self.waiting=[NSMutableArray new]; self.tasks=[NSMutableDictionary new]; self.epochs=[NSMutableDictionary new];
    self.manifests=[NSMutableDictionary new]; self.poolOrder=[NSMutableArray new]; self.dirtyPools=[NSMutableSet new];
    NSURL *support=[NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask].firstObject;
    self.root=[support URLByAppendingPathComponent:@"MizarComponentImageCache/v1" isDirectory:YES];
    NSURLSessionConfiguration *config=NSURLSessionConfiguration.ephemeralSessionConfiguration;
    config.URLCache=nil; config.requestCachePolicy=NSURLRequestReloadIgnoringLocalCacheData;
    config.timeoutIntervalForRequest=15; config.timeoutIntervalForResource=15; config.HTTPMaximumConnectionsPerHost=4;
    NSOperationQueue *delegateQueue=[NSOperationQueue new]; delegateQueue.maxConcurrentOperationCount=1; delegateQueue.underlyingQueue=self.queue;
    self.session=[NSURLSession sessionWithConfiguration:config delegate:self delegateQueue:delegateQueue];
  } return self;
}
- (NSURL *)directory:(NSString *)pool { return [self.root URLByAppendingPathComponent:pool isDirectory:YES]; }
- (NSURL *)image:(NSString *)filename directory:(NSURL *)directory { return [directory URLByAppendingPathComponent:filename]; }
- (BOOL)ordinary:(NSURL *)url maximum:(NSUInteger)maximum {
  NSDictionary *attributes=[NSFileManager.defaultManager attributesOfItemAtPath:url.path error:NULL];
  return [attributes[NSFileType] isEqual:NSFileTypeRegular] && [attributes[NSFileSize] unsignedLongLongValue]>0 && [attributes[NSFileSize] unsignedLongLongValue]<=maximum;
}
- (BOOL)save:(NSDictionary *)manifest directory:(NSURL *)directory {
  NSData *data=[NSJSONSerialization dataWithJSONObject:manifest options:0 error:NULL];
  return data && [data writeToURL:[directory URLByAppendingPathComponent:@"index.json"] options:NSDataWritingAtomic error:NULL];
}
- (BOOL)persist:(NSMutableDictionary *)manifest pool:(NSString *)pool {
  [self.dirtyPools addObject:pool];
  if (![self save:manifest directory:[self directory:pool]]) return NO;
  [self.dirtyPools removeObject:pool]; return YES;
}
- (NSMutableDictionary *)copyManifest:(NSDictionary *)manifest {
  NSMutableDictionary *copy=[manifest mutableCopy], *entries=[NSMutableDictionary new];
  for(NSString *key in manifest[@"entries"]) entries[key]=[manifest[@"entries"][key] mutableCopy];
  copy[@"entries"]=entries; return copy;
}
- (BOOL)replace:(NSMutableDictionary *)manifest pool:(NSString *)pool {
  // 先提交候选索引，再发布内存和删除旧文件，失败仍保留已知有效的缓存。
  if(![self save:manifest directory:[self directory:pool]]) return NO;
  self.manifests[pool]=manifest; [self.dirtyPools removeObject:pool]; return YES;
}
- (void)cleanRemoved:(NSDictionary *)previous current:(NSDictionary *)current directory:(NSURL *)directory {
  for(NSString *key in previous[@"entries"]) {
    NSDictionary *old=previous[@"entries"][key], *new=current[@"entries"][key];
    if(![old[@"file"] isEqual:new[@"file"]]) [NSFileManager.defaultManager removeItemAtURL:[self image:old[@"file"] directory:directory] error:NULL];
  }
}
- (void)flushTouches {
  self.flushEpoch++;
  if(self.touchFlush) dispatch_block_cancel(self.touchFlush);
  self.touchFlush=nil;
  for (NSString *pool in self.dirtyPools.allObjects) {
    NSMutableDictionary *manifest=self.manifests[pool];
    // 失败保留 dirty，后续命中、插入或退出时重试，不能谎报已持久化。
    if (manifest) [self persist:manifest pool:pool];
  }
}
- (void)flush { dispatch_async(self.queue,^{[self flushTouches];}); }
- (void)touch:(NSString *)pool {
  [self.dirtyPools addObject:pool];
  if(self.touchFlush) return;
  NSUInteger epoch=++self.flushEpoch;
  __weak typeof(self) weakSelf=self;
  self.touchFlush=dispatch_block_create(0,^{
    MISCStore *owner=weakSelf;
    if(owner && owner.flushEpoch==epoch) [owner flushTouches];
  });
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW,50*NSEC_PER_MSEC),self.queue,self.touchFlush);
}
- (NSMutableDictionary *)load:(NSString *)pool maximum:(NSUInteger)maximum age:(double)age {
  NSURL *directory=[self directory:pool]; NSFileManager *files=NSFileManager.defaultManager;
  NSMutableDictionary *cached=self.manifests[pool];
  if(cached) {
    if(![[files attributesOfItemAtPath:directory.path error:NULL][NSFileType] isEqual:NSFileTypeDirectory]) return nil;
    [self.poolOrder removeObject:pool]; [self.poolOrder addObject:pool]; return cached;
  }
  if (!directory || ![files createDirectoryAtURL:directory withIntermediateDirectories:YES attributes:@{NSFileProtectionKey:NSFileProtectionCompleteUntilFirstUserAuthentication} error:NULL]) return nil;
  [directory setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:NULL];
  NSDictionary *directoryInfo=[files attributesOfItemAtPath:directory.path error:NULL];
  if (![directoryInfo[NSFileType] isEqual:NSFileTypeDirectory]) return nil;
  // 只驻留最近四种策略的索引；热命中不再反复读整个 JSON、扫描目录和同步写索引。
  if(self.manifests.count>=4) {
    NSString *oldest=self.poolOrder.firstObject;
    if([self.dirtyPools containsObject:oldest] && ![self persist:self.manifests[oldest] pool:oldest]) return nil;
    [self.manifests removeObjectForKey:oldest]; [self.poolOrder removeObjectAtIndex:0];
  }
  NSURL *index=[directory URLByAppendingPathComponent:@"index.json"];
  NSDictionary *raw=nil;
  if ([self ordinary:index maximum:32*1024*1024]) { NSData *bytes=[NSData dataWithContentsOfURL:index]; id decoded=bytes?[NSJSONSerialization JSONObjectWithData:bytes options:0 error:NULL]:nil; if([decoded isKindOfClass:NSDictionary.class]) raw=decoded; }
  NSMutableDictionary *entries=[NSMutableDictionary new]; double now=MISCNow(); unsigned long long order=0;
  id original=raw[@"entries"];
  if ([raw[@"version"] isEqual:@1] && [original isKindOfClass:NSDictionary.class] && [original count]<=1000) {
    for (id key in original) {
      id item=original[key]; NSString *url=[item isKindOfClass:NSDictionary.class]?item[@"url"]:nil;
      if (![key isKindOfClass:NSString.class] || !MISCURL(url) || ![key isEqual:MISCHash(url)]) continue;
      if (!MISCFile(key,item[@"file"])) continue;
      if (!MISCNumber(item[@"createdAt"],1,DBL_MAX) || !MISCNumber(item[@"lastUsedAt"],1,DBL_MAX) || !MISCNumber(item[@"order"],1,9007199254740991.0)) continue;
      if ([item[@"lastUsedAt"] doubleValue]>now+60000 || now-[item[@"lastUsedAt"] doubleValue]>=age) continue;
      if (![self ordinary:[self image:item[@"file"] directory:directory] maximum:MISCByteLimit]) continue;
      entries[key]=[item mutableCopy]; order=MAX(order,[item[@"order"] unsignedLongLongValue]);
    }
  }
  // 旧索引 order 是首次插入顺序，按 lastUsedAt 恢复为最近使用顺序。
  NSArray *recency=[entries.allKeys sortedArrayUsingComparator:^NSComparisonResult(NSString *first,NSString *second){
    NSComparisonResult result=[entries[first][@"lastUsedAt"] compare:entries[second][@"lastUsedAt"]];
    return result==NSOrderedSame?[entries[first][@"order"] compare:entries[second][@"order"]]:result;
  }];
  order=0; for(NSString *key in recency) entries[key][@"order"]=@(++order);
  NSMutableDictionary *manifest=[@{@"version":@1,@"entries":entries,@"nextOrder":@(order+1)} mutableCopy];
  if (![self prune:manifest directory:directory maximum:maximum]) return nil;
  if(![self save:manifest directory:directory]) return nil;
  // Only this dedicated pool's hash-named image files are eligible for cleanup.
  NSRegularExpression *owned=[NSRegularExpression regularExpressionWithPattern:@"^[a-f0-9]{64}-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\\.img$" options:0 error:NULL];
  NSMutableSet *retained=[NSMutableSet new]; for (NSDictionary *entry in entries.allValues) [retained addObject:entry[@"file"]];
  for (NSURL *file in [files contentsOfDirectoryAtURL:directory includingPropertiesForKeys:nil options:0 error:NULL]) {
    NSString *name=file.lastPathComponent;
    if ([name rangeOfString:@"^\\.mz-incoming-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}\\.part$" options:NSRegularExpressionSearch].location!=NSNotFound) {
      // 策略池可能在另一个下载期间被逐出并重新打开，不能清理仍归它所有的临时文件。
      BOOL active=NO; for(MISCDownload *task in self.tasks.allValues) if([task.stage.path isEqual:file.path]) { active=YES; break; }
      if(!active) unlink(file.fileSystemRepresentation);
      continue;
    }
    if ([owned firstMatchInString:name options:0 range:NSMakeRange(0,name.length)] && ![retained containsObject:name] && ![files removeItemAtURL:file error:NULL]) return nil;
  }
  self.manifests[pool]=manifest; [self.poolOrder addObject:pool]; return manifest;
}
- (BOOL)prune:(NSMutableDictionary *)manifest directory:(NSURL *)directory maximum:(NSUInteger)maximum {
  NSMutableDictionary *entries=manifest[@"entries"];
  NSArray *ordered=[entries.allKeys sortedArrayUsingComparator:^NSComparisonResult(NSString *first,NSString *second){
    NSComparisonResult order=[entries[first][@"order"] compare:entries[second][@"order"]];
    return order==NSOrderedSame?[first compare:second]:order;
  }];
  NSUInteger excess=entries.count>maximum?entries.count-maximum:0;
  for (NSUInteger i=0;i<excess;i++) [entries removeObjectForKey:ordered[i]];
  return YES;
}
- (NSDictionary *)resolveFile:(NSURL *)stage url:(NSString *)url waiter:(MISCWaiter *)waiter {
  NSMutableDictionary *manifest=[self load:waiter.pool maximum:waiter.maximum age:waiter.age];
  if (!manifest) return MISCFailure(@"SYSTEM_ERROR",@"Image cache storage is unavailable.");
  NSURL *directory=[self directory:waiter.pool]; NSString *hash=MISCHash(url);
  NSMutableDictionary *entries=manifest[@"entries"]; NSMutableDictionary *entry=entries[hash];
  double now=floor(MISCNow());
  if(entry && ([entry[@"lastUsedAt"] doubleValue]>now+60000 || now-[entry[@"lastUsedAt"] doubleValue]>=waiter.age || ![self ordinary:[self image:entry[@"file"] directory:directory] maximum:MISCByteLimit])) {
    NSMutableDictionary *candidate=[self copyManifest:manifest]; [candidate[@"entries"] removeObjectForKey:hash];
    if(![self replace:candidate pool:waiter.pool]) return MISCFailure(@"SYSTEM_ERROR",@"Image cache index write failed.");
    [self cleanRemoved:manifest current:candidate directory:directory]; manifest=candidate; entries=manifest[@"entries"]; entry=nil;
  }
  if (!entry && !stage) return nil;
  BOOL inserted=entry==nil;
  NSString *filename=inserted?[NSString stringWithFormat:@"%@-%@.img",hash,NSUUID.UUID.UUIDString.lowercaseString]:entry[@"file"];
  NSURL *image=[self image:filename directory:directory];
  NSDictionary *previous=manifest;
  if (inserted) {
    if (!MISCPublishImage(stage,image)) return MISCFailure(@"SYSTEM_ERROR",@"Image cache write failed.");
    [image setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:NULL];
    manifest=[self copyManifest:manifest]; entries=manifest[@"entries"];
    entry=[@{@"url":url,@"file":filename,@"createdAt":@(now),@"lastUsedAt":@(now),@"order":manifest[@"nextOrder"]} mutableCopy];
    manifest[@"nextOrder"]=@([manifest[@"nextOrder"] unsignedLongLongValue]+1); entries[hash]=entry;
  } else {
    // 命中同时续期和提升 LRU，合并触碰写入，不阻塞本次本地文件回执。
    entry[@"lastUsedAt"]=@(now);
    entry[@"order"]=manifest[@"nextOrder"];
    manifest[@"nextOrder"]=@([manifest[@"nextOrder"] unsignedLongLongValue]+1);
    [self touch:waiter.pool];
    return @{@"data":@{@"src":image.absoluteString,@"token":NSNull.null}};
  }
  // 插入才检查整池过期项，避免过期但刚好排名较新的项挤掉仍有效的缓存。
  if (!MISCPlanInsertion(entries, now, waiter.age, waiter.maximum)) {
    for(NSString *key in entries.allKeys) {
      if([key isEqual:hash]) continue;
      NSDictionary *item=entries[key];
      if([item[@"lastUsedAt"] doubleValue]>now+60000 || now-[item[@"lastUsedAt"] doubleValue]>=waiter.age) {
        [entries removeObjectForKey:key];
      }
    }
    if (![self prune:manifest directory:directory maximum:waiter.maximum]) { if(inserted) [NSFileManager.defaultManager removeItemAtURL:image error:NULL]; return MISCFailure(@"SYSTEM_ERROR",@"Image cache could not enforce its capacity limit."); }
  }
  if (![self replace:manifest pool:waiter.pool]) { if(inserted) [NSFileManager.defaultManager removeItemAtURL:image error:NULL]; return MISCFailure(@"SYSTEM_ERROR",@"Image cache index write failed."); }
  [self cleanRemoved:previous current:manifest directory:directory];
  return @{@"data":@{@"src":image.absoluteString,@"token":NSNull.null}};
}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  dispatch_async(self.queue,^{
    NSString *url=args[@"url"]; NSUInteger maximum=[args[@"maxCount"] unsignedIntegerValue]; double age=[args[@"maxAge"] doubleValue];
    NSString *pool=[NSString stringWithFormat:@"%lu-%.0f",(unsigned long)maximum,age];
    MISCWaiter *waiter=[MISCWaiter new]; waiter.pool=pool; waiter.maximum=maximum; waiter.age=age; waiter.reply=reply;
    waiter.epochKey=[NSString stringWithFormat:@"%@|%@",pool,url];
    if ([action isEqual:@"removeImageSourceCache"]) {
      // Retire the exact URL/policy epoch, never another pool's requests.
      self.epochs[waiter.epochKey].invalidated=YES; [self.epochs removeObjectForKey:waiter.epochKey];
      for (MISCWaiter *pending in self.downloads[url].waiters) if ([pending.pool isEqual:pool]) pending.invalidated=YES;
      NSMutableDictionary *manifest=[self load:pool maximum:maximum age:age];
      if (!manifest) { reply(MISCFailure(@"SYSTEM_ERROR",@"Image cache storage is unavailable.")); return; }
      NSString *hash=MISCHash(url); NSMutableDictionary *candidate=[self copyManifest:manifest], *entries=candidate[@"entries"]; BOOL exists=entries[hash]!=nil;
      [entries removeObjectForKey:hash];
      if (![self replace:candidate pool:pool]) { reply(MISCFailure(@"SYSTEM_ERROR",@"Image cache removal failed.")); return; }
      [self cleanRemoved:manifest current:candidate directory:[self directory:pool]];
      reply(@{@"data":@{@"removed":@(exists)}}); return;
    }
    NSDictionary *hit=[self resolveFile:nil url:url waiter:waiter]; if(hit) { reply(hit); return; }
    if([action isEqual:@"lookupImageSourceCache"]) { reply(@{@"data":@{@"src":NSNull.null,@"token":NSNull.null}}); return; }
    MISCDownload *download=self.downloads[url];
    for (MISCWaiter *old in download.waiters) if([old.pool isEqual:pool] && (old.invalidated || old.epoch.invalidated)) { reply(MISCFailure(@"CANCELLED",@"Image cache generation changed; use the remote source.")); return; }
    if ((!download && self.downloads.count>=512) || download.waiters.count>=1024) { reply(MISCFailure(@"RESOURCE_EXHAUSTED",@"Image cache request queue is full.")); return; }
    waiter.epoch=self.epochs[waiter.epochKey]; if(!waiter.epoch) { waiter.epoch=[MISCEpoch new]; self.epochs[waiter.epochKey]=waiter.epoch; }
    if (download) { [download.waiters addObject:waiter]; return; }
    download=[MISCDownload new]; download.url=url; download.waiters=[NSMutableArray arrayWithObject:waiter];
    self.downloads[url]=download; [self.waiting addObject:download]; [self pump];
  });
}
- (void)pump {
  while (self.tasks.count<4 && self.waiting.count) {
    MISCDownload *download=self.waiting.firstObject; [self.waiting removeObjectAtIndex:0];
    NSURL *rendered=[self cloneRenderedSource:download];
    if(rendered) {
      [self deliverDownload:download stage:rendered failure:nil];
      unlink(rendered.fileSystemRepresentation);
      continue;
    }
    NSMutableURLRequest *request=[NSMutableURLRequest requestWithURL:[NSURL URLWithString:download.url] cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:15];
    [request setValue:@"image/*" forHTTPHeaderField:@"Accept"];
    download.task=[self.session dataTaskWithRequest:request]; self.tasks[@(download.task.taskIdentifier)]=download; [download.task resume];
  }
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveResponse:(NSURLResponse *)response completionHandler:(void (^)(NSURLSessionResponseDisposition))completionHandler {
  // Delegate callbacks execute on the same serial queue as disk/index work.
  // Do not enqueue body chunks onto an unbounded second queue before checking
  // the 16 MiB limit: that could retain a large response while disk I/O runs.
    MISCDownload *download=self.tasks[@(task.taskIdentifier)];
    NSHTTPURLResponse *http=[response isKindOfClass:NSHTTPURLResponse.class]?(id)response:nil;
    if (!download) { completionHandler(NSURLSessionResponseCancel); return; }
    if (!http || http.statusCode!=200) download.failure=MISCFailure(@"NETWORK_ERROR",@"Image cache requires a successful HTTP image response.");
    else if (response.expectedContentLength>=0 && (unsigned long long)response.expectedContentLength>MISCByteLimit) download.failure=MISCFailure(@"RESOURCE_EXHAUSTED",@"Image exceeds the 16 MiB cache limit.");
    else if (![download begin:[self directory:download.waiters.firstObject.pool]]) download.failure=MISCFailure(@"SYSTEM_ERROR",@"Image cache staging failed.");
    download.accepted=download.failure==nil; completionHandler(download.accepted?NSURLSessionResponseAllow:NSURLSessionResponseCancel);
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
    MISCDownload *download=self.tasks[@(task.taskIdentifier)]; if(!download || download.failure || !download.accepted) return;
    if(data.length>MISCByteLimit-download.received) { download.failure=MISCFailure(@"RESOURCE_EXHAUSTED",@"Image exceeds the 16 MiB cache limit."); [task cancel]; return; }
    if(![download append:data]) { download.failure=MISCFailure(@"SYSTEM_ERROR",@"Image cache write failed."); [task cancel]; }
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
    MISCDownload *download=self.tasks[@(task.taskIdentifier)]; if(!download) return;
    NSDictionary *failure=download.failure;
    BOOL closed=[download finish];
    if(!failure && error) failure=MISCFailure(error.code==NSURLErrorTimedOut?@"TIMEOUT":@"NETWORK_ERROR",@"Image cache download did not complete.");
    if(!failure && download.accepted && !closed) failure=MISCFailure(@"SYSTEM_ERROR",@"Image cache write failed.");
    if(!failure && (!download.accepted || !download.received || !MISCImage(download.stage))) failure=MISCFailure(@"MEDIA_ERROR",@"Response is not a supported image.");
    [self deliverDownload:download stage:download.stage failure:failure];
    [download discard]; [self.tasks removeObjectForKey:@(task.taskIdentifier)]; [self pump];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))completionHandler {
  MISCDownload *download=self.tasks[@(task.taskIdentifier)];
  if (!MISCURL(request.URL.absoluteString)) { download.failure=MISCFailure(@"NETWORK_ERROR",@"Image cache redirects must remain HTTP(S)."); completionHandler(nil); return; }
  completionHandler(request);
}
@end

@interface MizarImageSourceCache ()
@property(nonatomic,copy) BOOL (^active)(void);
@property(atomic,assign) BOOL disposed;
@end
@implementation MizarImageSourceCache
+ (NSArray<NSString *> *)operations { return @[@"lookupImageSourceCache",@"resolveImageSourceCache",@"removeImageSourceCache"]; }
- (instancetype)initWithActive:(BOOL (^)(void))active { if((self=[super init])) self.active=active; return self; }
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  if(!NSThread.isMainThread) { dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];}); return; }
  if(self.disposed || !self.active || !self.active()) { reply(MISCFailure(@"CANCELLED",@"Image cache owner retired.")); return; }
  if(![MizarImageSourceCache.operations containsObject:action]) { reply(MISCFailure(@"UNSUPPORTED",@"Unknown image source cache operation.")); return; }
  if(![args isKindOfClass:NSDictionary.class] || args.count!=3 || !MISCURL(args[@"url"]) || !MISCNumber(args[@"maxCount"],1,1000) || !MISCNumber(args[@"maxAge"],1,MISCMaximumAge)) { reply(MISCFailure(@"INVALID_ARGUMENT",@"Image cache requires an HTTP(S) URL, maxCount 1–1000, and maxAge 1 ms–30 days.")); return; }
  for(id key in args) if(![@[@"url",@"maxCount",@"maxAge"] containsObject:key]) { reply(MISCFailure(@"INVALID_ARGUMENT",@"Unknown image cache option.")); return; }
  __weak typeof(self) weakSelf=self;
  [MISCStore.shared invoke:action args:[args copy] reply:^(NSDictionary *result){
    dispatch_async(dispatch_get_main_queue(),^{
      MizarImageSourceCache *owner=weakSelf;
      NSDictionary *value=(!owner || owner.disposed || !owner.active || !owner.active())?MISCFailure(@"CANCELLED",@"Image cache owner retired."):result;
      @try { if(reply) reply(value); } @catch(__unused NSException *ignored) {}
    });
  }];
}
- (void)dispose { self.disposed=YES; [MISCStore.shared flush]; }
@end
