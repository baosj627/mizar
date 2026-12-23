#import "MizarResumableDownload.h"
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <math.h>
static const uint64_t MDMaximum=50ULL*1024*1024, MDJournal=16384;
static NSDictionary *MDOk(id value){return @{@"data":value ?: NSNull.null};}
static NSDictionary *MDError(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Owned conditional download did not complete."}};}
static BOOL MDNumber(id value,uint64_t lower,uint64_t upper){return [value isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)value)!=CFBooleanGetTypeID() && isfinite([value doubleValue]) && [value doubleValue]>=lower && [value doubleValue]<=upper && floor([value doubleValue])==[value doubleValue];}
static NSString *MDETag(NSString *value){if(![value isKindOfClass:NSString.class]||value.length<2||value.length>2048||![value hasPrefix:@"\""]||![value hasSuffix:@"\""])return nil;for(NSUInteger i=1;i+1<value.length;i++){unichar c=[value characterAtIndex:i];if(c<0x21||c==0x7f||c=='"')return nil;}return value;}
static BOOL MDIdentity(NSURL *url,dev_t device,ino_t inode,uint64_t *size){struct stat info;if(!inode||lstat(url.fileSystemRepresentation,&info)||!S_ISREG(info.st_mode)||info.st_nlink!=1||info.st_size<0||info.st_dev!=device||info.st_ino!=inode)return NO;if(size)*size=(uint64_t)info.st_size;return YES;}
static void MDReply(void (^reply)(NSDictionary *),NSDictionary *value){@try{if(reply)reply(value);}@catch(__unused NSException *exception){/* A consumer cannot suppress physical cleanup or another owned completion. */}}
static void MDMain(void (^work)(void)){if(NSThread.isMainThread)work();else dispatch_sync(dispatch_get_main_queue(),work);}
static BOOL MDDirectory(NSURL *url){struct stat info;return lstat(url.fileSystemRepresentation,&info)==0&&S_ISDIR(info.st_mode);}
static BOOL MDSyncDirectory(NSURL *url){int fd=open(url.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);struct stat info;BOOL result=fd>=0&&fstat(fd,&info)==0&&S_ISDIR(info.st_mode)&&fsync(fd)==0;if(fd>=0)close(fd);return result;}
static NSDictionary *MDHeaders(NSHTTPURLResponse *response){NSMutableDictionary *headers=[NSMutableDictionary new];for(id key in response.allHeaderFields)if(![[key description].lowercaseString isEqual:@"set-cookie"])headers[[key description].lowercaseString]=[response.allHeaderFields[key] description];return headers;}
static BOOL MDUnsigned(NSString *text,uint64_t *value){if(![text isKindOfClass:NSString.class]||!text.length||text.length>11)return NO;uint64_t result=0;for(NSUInteger i=0;i<text.length;i++){unichar c=[text characterAtIndex:i];if(c<'0'||c>'9')return NO;result=result*10+c-'0';}*value=result;return YES;}
static NSMutableURLRequest *MDCheckpointRequest(NSDictionary *args){
  if(![args isKindOfClass:NSDictionary.class]||args.count!=5||!MDNumber(args[@"maxBytes"],1,MDMaximum)||!MDNumber(args[@"timeout"],1,600000)||![args[@"allowInsecureLocalhost"]isKindOfClass:NSNumber.class]||CFGetTypeID((__bridge CFTypeRef)args[@"allowInsecureLocalhost"])!=CFBooleanGetTypeID())return nil;
  NSString *raw=args[@"url"];NSURLComponents *url=[raw isKindOfClass:NSString.class]&&raw.length<=8192?[NSURLComponents componentsWithString:raw]:nil;BOOL local=NO;
#if DEBUG
  local=[args[@"allowInsecureLocalhost"]isEqual:@YES]&&[url.scheme.lowercaseString isEqual:@"http"]&&[@[@"localhost",@"127.0.0.1",@"::1",@"[::1]"]containsObject:url.host.lowercaseString];
#endif
  NSDictionary *headers=args[@"headers"];if(!url.URL||!url.host.length||(!local&&![url.scheme.lowercaseString isEqual:@"https"])||url.user.length||url.password.length||url.fragment||![headers isKindOfClass:NSDictionary.class]||headers.count>64)return nil;
  NSMutableURLRequest *request=[NSMutableURLRequest requestWithURL:url.URL cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:[args[@"timeout"]doubleValue]/1000];request.HTTPMethod=@"GET";request.HTTPShouldHandleCookies=NO;
  NSMutableSet *names=[NSMutableSet new];NSUInteger bytes=0;NSRegularExpression *pattern=[NSRegularExpression regularExpressionWithPattern:@"\\A[!#$%&'*+.^_`|~0-9A-Za-z-]+\\z" options:0 error:NULL];
  for(NSString *name in headers){NSString *value=headers[name];if(![name isKindOfClass:NSString.class]||![value isKindOfClass:NSString.class]||![pattern firstMatchInString:name options:0 range:NSMakeRange(0,name.length)]||[names containsObject:name.lowercaseString]||[value rangeOfCharacterFromSet:[NSCharacterSet characterSetWithCharactersInString:@"\r\n\0"]].location!=NSNotFound||[@[@"range",@"if-range",@"accept-encoding",@"host",@"content-length",@"cookie",@"referer",@"origin",@"connection",@"transfer-encoding"]containsObject:name.lowercaseString])return nil;[names addObject:name.lowercaseString];bytes+=[name lengthOfBytesUsingEncoding:NSUTF8StringEncoding]+[value lengthOfBytesUsingEncoding:NSUTF8StringEncoding];if(bytes>16384)return nil;[request setValue:value forHTTPHeaderField:name];}
  [request setValue:@"identity" forHTTPHeaderField:@"Accept-Encoding"];return request;
}
@class MDTask;
@interface MizarResumableDownload ()
@property(nonatomic,strong) NSURL *directory;
@property(nonatomic,copy) BOOL (^reserve)(NSString *,uint64_t);
@property(nonatomic,copy) BOOL (^commit)(NSString *,NSURL *);
@property(nonatomic,copy) BOOL (^releaseRecord)(NSString *);
@property(nonatomic,copy) NSUInteger (^otherSlots)(void);
@property(nonatomic,copy) void (^emit)(NSDictionary *);
@property(nonatomic,strong) NSMutableDictionary<NSString *,MDTask *> *records;
@property(nonatomic) BOOL disposed;
@property(nonatomic,strong) MizarDownloadCheckpoints *checkpoints;
- (BOOL)discard:(MDTask *)task;
- (void)publish:(MDTask *)task;
- (void)start:(MDTask *)task resume:(BOOL)resume reply:(void (^)(NSDictionary *))reply;
- (void)retryDisposed;
- (void)finishCheckpointClaim:(MDTask *)task success:(BOOL)success completion:(void (^)(BOOL))completion;
@end
@interface MDTask : NSObject <NSURLSessionDataDelegate,NSURLSessionTaskDelegate>
@property(nonatomic,weak) MizarResumableDownload *owner;
@property(nonatomic,copy) NSString *identifier,*resource,*etag,*state,*failure;
@property(nonatomic,strong) NSURL *part,*journal,*stage,*destination;
@property(nonatomic,strong) NSMutableURLRequest *request;
@property(nonatomic,strong) NSHTTPURLResponse *response;
@property(nonatomic,strong) NSURLSession *session;
@property(nonatomic,strong) NSURLSessionDataTask *network;
@property(nonatomic,strong) NSTimer *timer;
@property(nonatomic) FILE *output;
@property(nonatomic) uint64_t maximum,loaded;
@property(nonatomic) int64_t total;
@property(nonatomic) NSTimeInterval timeout;
@property(nonatomic) BOOL running,stopping,pausing,closed,ranged,committed,reserved;
@property(nonatomic) BOOL controlPause;
@property(nonatomic) BOOL checkpointBusy;
@property(nonatomic) BOOL nativeIOUnknown;
@property(nonatomic,strong) NSMutableArray *unknownIO;
@property(nonatomic,strong) MizarDownloadCheckpointWork *checkpointWork;
@property(nonatomic,strong) MizarDownloadCheckpointHandle *checkpointClaim;
@property(nonatomic,strong) NSMutableArray *checkpointWaiters;
@property(nonatomic) dev_t partDevice,journalDevice,stageDevice;
@property(nonatomic) ino_t partInode,journalInode,stageInode;
@property(nonatomic,copy) void (^attempt)(NSDictionary *);
@property(nonatomic,copy) void (^control)(NSDictionary *);
@property(nonatomic,strong) NSMutableArray *releaseWaiters;
- (NSDictionary *)snapshot;
- (BOOL)canResume;
- (void)stop:(BOOL)pause reply:(nullable void (^)(NSDictionary *))reply;
- (BOOL)journalWrite;
- (BOOL)journalRead;
- (void)finishRelease:(BOOL)removed;
@end
static NSMutableSet<MizarResumableDownload *> *MDRetained(void){static NSMutableSet *value;static dispatch_once_t once;dispatch_once(&once,^{value=[NSMutableSet new];});return value;}
@implementation MizarResumableDownload
+ (NSArray<NSString *> *)operations{return @[@"runDownloadTask",@"resumeDownloadTask",@"pauseDownloadTask",@"cancelDownloadTask",@"releaseDownloadTask"];}
+ (NSArray<NSString *> *)checkpointOperations{return @[@"getDownloadCheckpointCapabilities",@"saveDownloadCheckpoint",@"restoreDownloadCheckpoint",@"releaseDownloadCheckpoint",@"cancelDownloadCheckpointOperation"];}
- (void)configureCheckpoints:(MizarMediaRecovery *)recovery product:(NSString *)product vault:(NSDictionary *(^)(NSString *,NSDictionary *))vault{if(self.checkpoints||self.disposed)return;self.checkpoints=[[MizarDownloadCheckpoints alloc]initWithRecovery:recovery product:product vault:vault];}
- (instancetype)initWithDirectory:(NSURL *)directory reserve:(BOOL (^)(NSString *,uint64_t))reserve commit:(BOOL (^)(NSString *,NSURL *))commit release:(BOOL (^)(NSString *))release otherSlots:(NSUInteger (^)(void))otherSlots emit:(void (^)(NSDictionary *))emit{
  for(MizarResumableDownload *old in MDRetained().allObjects)[old retryDisposed];
  if((self=[super init])){_directory=directory;_reserve=[reserve copy];_commit=[commit copy];_releaseRecord=[release copy];_otherSlots=[otherSlots copy];_emit=[emit copy];_records=[NSMutableDictionary new];}return self;
}
- (NSUInteger)activeCount{NSUInteger count=self.checkpoints.activeCount;for(MDTask *task in self.records.allValues)if(task.running)count++;return count;}
- (void)publish:(MDTask *)task{if(self.disposed||task.closed)return;NSMutableDictionary *event=[task.snapshot mutableCopy];event[@"taskId"]=task.identifier;@try{if(self.emit)self.emit(event);}@catch(__unused NSException *exception){}}
- (BOOL)discard:(MDTask *)task{
  if(task.nativeIOUnknown||task.checkpointBusy)return NO;
  BOOL removed=YES;NSArray<NSURL *> *paths=@[task.part,task.journal,task.stage,task.destination];ino_t inodes[]={task.partInode,task.journalInode,task.stageInode,task.partInode};dev_t devices[]={task.partDevice,task.journalDevice,task.stageDevice,task.partDevice};
  for(NSUInteger index=0;index<paths.count;index++){NSURL *url=paths[index];struct stat info;if(lstat(url.fileSystemRepresentation,&info)){if(errno!=ENOENT)removed=NO;continue;}if(!MDIdentity(url,devices[index],inodes[index],NULL)||unlink(url.fileSystemRepresentation))removed=NO;}
  if(!MDSyncDirectory(self.directory))removed=NO;if(!removed)return NO;if(!task.reserved)return YES;__block BOOL released=NO;MDMain(^{released=self.releaseRecord&&self.releaseRecord(task.resource);});if(!released)return NO;task.reserved=NO;return YES;
}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply{
  if(!NSThread.isMainThread){NSDictionary *copy=[args copy];dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:copy reply:reply];});return;}
  NSArray *fields=[action isEqual:@"runDownloadTask"]?@[@"taskId",@"url",@"headers",@"timeout",@"maxBytes",@"allowInsecureLocalhost"]:@[@"taskId"];if(![MizarResumableDownload.operations containsObject:action]){reply(MDError(@"UNSUPPORTED"));return;}if(![args isKindOfClass:NSDictionary.class]||[[args.allKeys filteredArrayUsingPredicate:[NSPredicate predicateWithBlock:^BOOL(id key,NSDictionary *bindings){return ![fields containsObject:key];}]] count]){reply(MDError(@"INVALID_ARGUMENT"));return;}
  NSString *identifier=args[@"taskId"];NSRegularExpression *taskPattern=[NSRegularExpression regularExpressionWithPattern:@"\\A[A-Za-z0-9._:-]{1,256}\\z" options:0 error:NULL];if(![identifier isKindOfClass:NSString.class]||![taskPattern firstMatchInString:identifier options:0 range:NSMakeRange(0,identifier.length)]){reply(MDError(@"INVALID_ARGUMENT"));return;}
  MDTask *task=self.records[identifier];
  if([action isEqual:@"releaseDownloadTask"]){if(!task){reply(MDOk(nil));return;}if(task.releaseWaiters.count>=32){reply(MDError(@"RESOURCE_EXHAUSTED"));return;}[task.releaseWaiters addObject:[reply copy]];task.closed=YES;[task stop:NO reply:nil];return;}
  if(self.disposed){reply(MDError(@"CANCELLED"));return;}
  if([action isEqual:@"runDownloadTask"]){
    if(task||self.records.count>=32){reply(MDError(task?@"INVALID_ARGUMENT":@"RESOURCE_EXHAUSTED"));return;}
    id raw=args[@"url"];NSURLComponents *url=[raw isKindOfClass:NSString.class]&&[raw length]<=8192?[NSURLComponents componentsWithString:raw]:nil;BOOL local=NO;
#if DEBUG
    local=[args[@"allowInsecureLocalhost"] isEqual:@YES]&&[url.scheme.lowercaseString isEqual:@"http"]&&[@[@"localhost",@"127.0.0.1",@"::1",@"[::1]"] containsObject:url.host.lowercaseString];
#endif
    NSNumber *maximum=args[@"maxBytes"] ?: @(MDMaximum),*timeout=args[@"timeout"] ?: @60000;NSDictionary *headers=args[@"headers"];
    id localOption=args[@"allowInsecureLocalhost"];if(!url.URL||!url.host.length||(!local&&![url.scheme.lowercaseString isEqual:@"https"])||url.user.length||url.password.length||url.fragment||!MDNumber(maximum,1,MDMaximum)||!MDNumber(timeout,1,600000)||![headers isKindOfClass:NSDictionary.class]||headers.count>64||(localOption&&(![localOption isKindOfClass:NSNumber.class]||CFGetTypeID((__bridge CFTypeRef)localOption)!=CFBooleanGetTypeID()))){reply(MDError(@"INVALID_ARGUMENT"));return;}
    NSMutableURLRequest *request=[NSMutableURLRequest requestWithURL:url.URL cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:timeout.doubleValue/1000];request.HTTPMethod=@"GET";request.HTTPShouldHandleCookies=NO;[request setValue:@"identity" forHTTPHeaderField:@"Accept-Encoding"];
    NSRegularExpression *regex=[NSRegularExpression regularExpressionWithPattern:@"\\A[!#$%&'*+.^_`|~0-9A-Za-z-]+\\z" options:0 error:NULL];NSUInteger headerBytes=0;NSMutableSet *headerNames=[NSMutableSet new];
    for(id key in headers){id value=headers[key];if(![key isKindOfClass:NSString.class]||![value isKindOfClass:NSString.class]||![regex firstMatchInString:key options:0 range:NSMakeRange(0,[key length])]||[headerNames containsObject:[key lowercaseString]]||[value rangeOfCharacterFromSet:[NSCharacterSet characterSetWithCharactersInString:@"\r\n\0"]].location!=NSNotFound||[@[@"range",@"if-range",@"accept-encoding",@"host",@"content-length",@"cookie",@"referer",@"origin",@"connection",@"transfer-encoding"] containsObject:[key lowercaseString]]){reply(MDError(@"INVALID_ARGUMENT"));return;}[headerNames addObject:[key lowercaseString]];headerBytes+=[key lengthOfBytesUsingEncoding:NSUTF8StringEncoding]+[value lengthOfBytesUsingEncoding:NSUTF8StringEncoding];if(headerBytes>16384){reply(MDError(@"INVALID_ARGUMENT"));return;}[request setValue:value forHTTPHeaderField:key];}
    task=[MDTask new];task.owner=self;task.identifier=identifier;task.resource=NSUUID.UUID.UUIDString;task.maximum=maximum.unsignedLongLongValue;task.timeout=timeout.doubleValue/1000;task.total=-1;task.state=@"idle";task.request=request;task.releaseWaiters=[NSMutableArray new];
    NSString *prefix=[@"mizar-transfer-" stringByAppendingString:task.resource];task.part=[self.directory URLByAppendingPathComponent:[prefix stringByAppendingString:@".part"]];task.journal=[self.directory URLByAppendingPathComponent:[prefix stringByAppendingString:@".resume"]];task.stage=[self.directory URLByAppendingPathComponent:[prefix stringByAppendingString:@".stage"]];task.destination=[self.directory URLByAppendingPathComponent:[prefix stringByAppendingString:@".bin"]];
    if(self.activeCount+(self.otherSlots?self.otherSlots():0)>=4||!self.reserve||!self.reserve(task.resource,task.maximum+MDJournal)){reply(MDError(@"RESOURCE_EXHAUSTED"));return;}task.reserved=YES;self.records[identifier]=task;
    if(!MDDirectory(self.directory)){task.state=@"failed";task.failure=@"MEDIA_ERROR";reply(MDError(@"MEDIA_ERROR"));return;}[self start:task resume:NO reply:reply];return;
  }
  if(!task){reply(MDError(@"INVALID_ARGUMENT"));return;}
  if(task.closed){reply(MDError(@"CANCELLED"));return;}
  if([action isEqual:@"resumeDownloadTask"]){if(![task.state isEqual:@"paused"]||!task.canResume){reply(MDError(@"INVALID_ARGUMENT"));return;}if(!task.journalRead){reply(MDError(@"MEDIA_ERROR"));return;}[self start:task resume:YES reply:reply];return;}
  if([action isEqual:@"pauseDownloadTask"]){if(!task.running||task.control||task.stopping||!task.canResume){reply(MDError(@"INVALID_ARGUMENT"));return;}[task stop:YES reply:reply];return;}
  if([action isEqual:@"cancelDownloadTask"]){if([task.state isEqual:@"succeeded"]||task.control){reply(MDError(@"INVALID_ARGUMENT"));return;}if([task.state isEqual:@"cancelled"]){reply(MDOk(task.snapshot));return;}[task stop:NO reply:reply];return;}
  reply(MDError(@"UNSUPPORTED"));
}
- (void)invokeCheckpoint:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  if(!NSThread.isMainThread){NSDictionary *copy=[args copy];dispatch_async(dispatch_get_main_queue(),^{[self invokeCheckpoint:action args:copy reply:reply];});return;}
  if(!self.checkpoints||![MizarResumableDownload.checkpointOperations containsObject:action]){MDReply(reply,MDError(@"UNSUPPORTED"));return;}
  NSArray *fields=[action isEqual:@"getDownloadCheckpointCapabilities"]?@[@"namespace",@"requestId",@"timeout"]:[action isEqual:@"saveDownloadCheckpoint"]?@[@"namespace",@"requestId",@"timeout",@"bindingId",@"ttlMs",@"taskId"]:[action isEqual:@"restoreDownloadCheckpoint"]?@[@"namespace",@"requestId",@"timeout",@"token",@"bindingId",@"request",@"refreshCredentials",@"taskId"]:[action isEqual:@"releaseDownloadCheckpoint"]?@[@"namespace",@"requestId",@"timeout",@"token"]:@[@"namespace",@"requestId"];
  if(![args isKindOfClass:NSDictionary.class]||args.count!=fields.count||[[args.allKeys filteredArrayUsingPredicate:[NSPredicate predicateWithBlock:^BOOL(id key,NSDictionary *bindings){return ![fields containsObject:key];}]]count]){MDReply(reply,MDError(@"INVALID_ARGUMENT"));return;}
  if([action isEqual:@"cancelDownloadCheckpointOperation"]){if(![args[@"requestId"]isKindOfClass:NSString.class]||![args[@"namespace"]isKindOfClass:NSString.class]){MDReply(reply,MDError(@"INVALID_ARGUMENT"));return;}MDReply(reply,MDOk(@{@"requested":@([self.checkpoints cancel:args[@"requestId"] namespace:args[@"namespace"]])}));return;}
  MDTask *source=nil,*restored=nil;MizarDownloadCheckpointWork *work=nil;
  @try {
    if(self.disposed&&![action isEqual:@"releaseDownloadCheckpoint"])@throw [NSException exceptionWithName:@"CANCELLED" reason:nil userInfo:nil];
    if([action isEqual:@"saveDownloadCheckpoint"]){source=self.records[args[@"taskId"]];if(!source||source.closed||source.checkpointBusy||source.checkpointClaim||source.nativeIOUnknown||source.running||source.output||![source.state isEqual:@"paused"]||!source.loaded||source.total<=(int64_t)source.loaded||!MDETag(source.etag)||!source.journalRead||!MDNumber(args[@"ttlMs"],1000,3600000))@throw [NSException exceptionWithName:@"INVALID_ARGUMENT" reason:nil userInfo:nil];}
    if([action isEqual:@"restoreDownloadCheckpoint"]){
      NSString *identifier=args[@"taskId"];if(![identifier isKindOfClass:NSString.class]||!identifier.length||identifier.length>256||self.records[identifier]||self.records.count>=32||![args[@"refreshCredentials"]isKindOfClass:NSNumber.class]||CFGetTypeID((__bridge CFTypeRef)args[@"refreshCredentials"])!=CFBooleanGetTypeID())@throw [NSException exceptionWithName:@"INVALID_ARGUMENT" reason:nil userInfo:nil];
      NSMutableURLRequest *request=MDCheckpointRequest(args[@"request"]);if(!request)@throw [NSException exceptionWithName:@"INVALID_ARGUMENT" reason:nil userInfo:nil];
      restored=[MDTask new];restored.owner=self;restored.identifier=identifier;restored.resource=NSUUID.UUID.UUIDString.lowercaseString;restored.request=request;restored.maximum=[args[@"request"][@"maxBytes"]unsignedLongLongValue];restored.timeout=[args[@"request"][@"timeout"]doubleValue]/1000;restored.state=@"idle";restored.releaseWaiters=[NSMutableArray new];
      NSString *prefix=[@"mizar-transfer-"stringByAppendingString:restored.resource];restored.part=[self.directory URLByAppendingPathComponent:[prefix stringByAppendingString:@".part"]];restored.journal=[self.directory URLByAppendingPathComponent:[prefix stringByAppendingString:@".resume"]];restored.stage=[self.directory URLByAppendingPathComponent:[prefix stringByAppendingString:@".stage"]];restored.destination=[self.directory URLByAppendingPathComponent:[prefix stringByAppendingString:@".bin"]];
    }
    work=self.disposed?[self.checkpoints beginCleanup:args]:[self.checkpoints begin:args];work.retainer=self;work.completion=reply;if(source){source.checkpointBusy=YES;source.checkpointWork=work;}
  } @catch(NSException *error){MDReply(reply,MDError([@[@"INVALID_ARGUMENT",@"RESOURCE_EXHAUSTED",@"CANCELLED",@"TIMEOUT",@"NOT_INITIALIZED"]containsObject:error.name]?error.name:@"STORAGE_ERROR"));return;}
  MizarDownloadCheckpoints *store=self.checkpoints;MDTask *paused=source,*fresh=restored;NSDictionary *snapshot=[args copy];
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0),^{
    NSDictionary *result=nil;BOOL oldRetired=NO;
    @try {
      [store check:work];
      if([action isEqual:@"getDownloadCheckpointCapabilities"])result=MDOk(@{@"requestId":work.identifier,@"capabilities":[store capabilities:work]});
      else if([action isEqual:@"saveDownloadCheckpoint"]){
        [store prepareSave:work binding:snapshot[@"bindingId"] ttl:[snapshot[@"ttlMs"]unsignedLongLongValue] request:paused.request maximum:paused.maximum received:paused.loaded total:(uint64_t)paused.total etag:paused.etag part:paused.part];
        dispatch_sync(dispatch_get_main_queue(),^{paused.checkpointBusy=NO;BOOL removed=[self discard:paused];paused.checkpointBusy=YES;if(!removed)work.unknown=YES;else{paused.closed=YES;[self.records removeObjectForKey:paused.identifier];}});
        if(work.unknown)@throw [NSException exceptionWithName:@"MEDIA_ERROR" reason:nil userInfo:nil];oldRetired=YES;
        result=MDOk(@{@"requestId":work.identifier,@"checkpoint":[store commitSave:work]});
      } else if([action isEqual:@"restoreDownloadCheckpoint"]){
        MizarDownloadCheckpointHandle *handle=[store read:work token:snapshot[@"token"]];if(!handle)@throw [NSException exceptionWithName:@"INVALID_ARGUMENT" reason:nil userInfo:nil];
        [store verifyRestore:work handle:handle binding:snapshot[@"bindingId"] request:fresh.request maximum:fresh.maximum refreshCredentials:[snapshot[@"refreshCredentials"]boolValue]];
        __block BOOL reserved=NO;MDMain(^{reserved=self.reserve&&self.reserve(fresh.resource,fresh.maximum+MDJournal);});if(!reserved)@throw [NSException exceptionWithName:@"RESOURCE_EXHAUSTED" reason:nil userInfo:nil];fresh.reserved=YES;fresh.loaded=[handle.record[@"receivedBytes"]unsignedLongLongValue];fresh.total=[handle.record[@"totalBytes"]longLongValue];fresh.etag=handle.record[@"strongETag"];
        [store copy:work from:handle.part to:fresh.part bytes:fresh.loaded inode:[handle.record[@"fileInode"]longLongValue] device:[handle.record[@"fileDevice"]longLongValue] expectedHash:handle.record[@"prefixHash"]];struct stat info;if(lstat(fresh.part.fileSystemRepresentation,&info)||!S_ISREG(info.st_mode)||info.st_nlink!=1)@throw [NSException exceptionWithName:@"MEDIA_ERROR" reason:nil userInfo:nil];fresh.partInode=info.st_ino;fresh.partDevice=info.st_dev;
        if(!fresh.journalWrite||fresh.nativeIOUnknown)@throw [NSException exceptionWithName:@"MEDIA_ERROR" reason:nil userInfo:nil];
        [store claim:work handle:handle owner:self.directory.lastPathComponent.lowercaseString resource:fresh.resource];fresh.checkpointClaim=handle;[store closeLease:work handle:handle];fresh.state=@"paused";
        __block BOOL installed=NO;dispatch_sync(dispatch_get_main_queue(),^{if(!self.disposed&&!self.records[fresh.identifier]){self.records[fresh.identifier]=fresh;installed=YES;}});if(!installed)@throw [NSException exceptionWithName:@"CANCELLED" reason:nil userInfo:nil];
        result=MDOk(@{@"requestId":work.identifier,@"taskId":fresh.identifier,@"snapshot":fresh.snapshot,@"source":@"ios-owned-checkpoint"});
      } else {
        MizarDownloadCheckpointHandle *handle=[store read:work token:snapshot[@"token"]];if(!handle)@throw [NSException exceptionWithName:@"INVALID_ARGUMENT" reason:nil userInfo:nil];if([handle.record[@"state"]isEqual:@"claimed"])@throw [NSException exceptionWithName:@"RESOURCE_EXHAUSTED" reason:nil userInfo:nil];[store release:work handle:handle];result=MDOk(nil);
      }
    } @catch(NSException *error){
      if([action isEqual:@"saveDownloadCheckpoint"]&&!oldRetired){@try{[store abortFresh:work];}@catch(__unused NSException *failed){work.unknown=YES;}}
      if(fresh&&fresh.reserved&&!work.unknown){if(fresh.nativeIOUnknown)work.unknown=YES;else {if([work.createdOutput.path isEqual:fresh.part.path]){fresh.partInode=(ino_t)work.outputInode;fresh.partDevice=(dev_t)work.outputDevice;}fresh.checkpointBusy=NO;if(![self discard:fresh])work.unknown=YES;else if(fresh.checkpointClaim){@try{[store restoreClaim:work handle:fresh.checkpointClaim];}@catch(__unused NSException *failed){work.unknown=YES;}}}}
      result=MDError([@[@"INVALID_ARGUMENT",@"RESOURCE_EXHAUSTED",@"CANCELLED",@"TIMEOUT",@"MEDIA_ERROR",@"STORAGE_ERROR"]containsObject:error.name]?error.name:@"STORAGE_ERROR");
    }
    if(![store finish:work])return;void (^callback)(NSDictionary *)=[work.completion copy];work.completion=nil;work.retainer=nil;
    dispatch_async(dispatch_get_main_queue(),^{if(paused){paused.checkpointBusy=NO;paused.checkpointWork=nil;if(paused.closed&&!oldRetired)[paused stop:NO reply:nil];}MDReply(callback,result);[self retryDisposed];});
  });
}
- (void)finishCheckpointClaim:(MDTask *)task success:(BOOL)success completion:(void (^)(BOOL))completion {
  if(!task.checkpointClaim){completion(YES);return;}
  if(!task.checkpointWaiters)task.checkpointWaiters=[NSMutableArray new];if(task.checkpointWaiters.count>=32){completion(NO);return;}[task.checkpointWaiters addObject:[completion copy]];if(task.checkpointBusy)return;task.checkpointBusy=YES;
  MizarDownloadCheckpointHandle *old=task.checkpointClaim;MizarDownloadCheckpointWork *work=nil;
  @try{work=[self.checkpoints beginCleanup:@{@"namespace":old.namespaceValue,@"requestId":[@"checkpoint-retire-"stringByAppendingString:NSUUID.UUID.UUIDString],@"timeout":@120000}];work.retainer=self;task.checkpointWork=work;}@catch(__unused NSException *error){task.checkpointBusy=NO;NSArray *waiters=task.checkpointWaiters.copy;[task.checkpointWaiters removeAllObjects];for(void (^waiting)(BOOL) in waiters)waiting(NO);return;}
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0),^{BOOL completed=NO;@try{MizarDownloadCheckpointHandle *handle=[self.checkpoints read:work token:old.token];if(!handle||![handle.record[@"state"]isEqual:@"claimed"]||![handle.record[@"claimOwnerId"]isEqual:self.directory.lastPathComponent.lowercaseString]||![handle.record[@"claimResourceId"]isEqual:task.resource])@throw [NSException exceptionWithName:@"STORAGE_ERROR" reason:nil userInfo:nil];if(success)[self.checkpoints release:work handle:handle];else [self.checkpoints restoreClaim:work handle:handle];completed=YES;}@catch(__unused NSException *error){work.unknown=YES;}if(![self.checkpoints finish:work])return;work.retainer=nil;dispatch_async(dispatch_get_main_queue(),^{task.checkpointBusy=NO;task.checkpointWork=nil;if(completed)task.checkpointClaim=nil;NSArray *waiters=task.checkpointWaiters.copy;[task.checkpointWaiters removeAllObjects];for(void (^waiting)(BOOL) in waiters)waiting(completed);});});
}
- (void)start:(MDTask *)task resume:(BOOL)resume reply:(void (^)(NSDictionary *))reply{
  if(task.checkpointBusy||task.nativeIOUnknown){reply(MDError(@"RESOURCE_EXHAUSTED"));return;}
  if(self.activeCount+(self.otherSlots?self.otherSlots():0)>=4){reply(MDError(@"RESOURCE_EXHAUSTED"));return;}
  int fd=open(task.part.fileSystemRepresentation,O_WRONLY|O_NOFOLLOW|(resume?O_APPEND:O_CREAT|O_EXCL),0600);struct stat info;
  if(fd<0||fstat(fd,&info)||!S_ISREG(info.st_mode)||info.st_nlink!=1||info.st_size!=(int64_t)task.loaded||(resume&&(info.st_dev!=task.partDevice||info.st_ino!=task.partInode))){if(fd>=0)close(fd);reply(MDError(@"MEDIA_ERROR"));return;}if(!resume){task.partDevice=info.st_dev;task.partInode=info.st_ino;}
  task.output=fdopen(fd,"ab");if(!task.output){close(fd);reply(MDError(@"MEDIA_ERROR"));return;}
  task.ranged=resume&&task.loaded>0;NSMutableURLRequest *request=[task.request mutableCopy];if(task.ranged){[request setValue:[NSString stringWithFormat:@"bytes=%llu-",task.loaded] forHTTPHeaderField:@"Range"];[request setValue:task.etag forHTTPHeaderField:@"If-Range"];}task.attempt=reply;task.control=nil;task.stopping=NO;task.pausing=NO;task.failure=nil;task.response=nil;task.running=YES;task.state=@"running";
  NSURLSessionConfiguration *config=[self.configuration ?: NSURLSessionConfiguration.ephemeralSessionConfiguration copy];config.HTTPCookieStorage=nil;config.HTTPShouldSetCookies=NO;config.URLCredentialStorage=nil;config.URLCache=nil;config.timeoutIntervalForRequest=task.timeout;config.timeoutIntervalForResource=task.timeout;
  task.session=[NSURLSession sessionWithConfiguration:config delegate:task delegateQueue:NSOperationQueue.mainQueue];task.network=[task.session dataTaskWithRequest:request];task.timer=[NSTimer scheduledTimerWithTimeInterval:task.timeout repeats:NO block:^(NSTimer *timer){task.failure=@"TIMEOUT";[task stop:NO reply:nil];}];[self publish:task];[task.network resume];
}
- (void)retryDisposed {
  if(!self.disposed)return;
  for(MDTask *task in self.records.allValues){
    if(task.running||task.checkpointBusy||task.nativeIOUnknown)continue;
    if(task.committed||[self discard:task]){
      if(task.checkpointClaim)[self finishCheckpointClaim:task success:task.committed completion:^(BOOL completed){if(completed&&self.records[task.identifier]==task)[self.records removeObjectForKey:task.identifier];[self retryDisposed];}];
      else if(self.records[task.identifier]==task)[self.records removeObjectForKey:task.identifier];
    }
  }
  if(!self.records.count&&!self.checkpoints.activeCount){[MDRetained()removeObject:self];self.reserve=nil;self.commit=nil;self.releaseRecord=nil;self.otherSlots=nil;self.emit=nil;}
}
- (void)dispose{if(self.disposed){[self retryDisposed];return;}self.disposed=YES;[self.checkpoints dispose];[MDRetained() addObject:self];for(MDTask *task in self.records.allValues){task.closed=YES;[task stop:NO reply:nil];}[self retryDisposed];}
@end
@implementation MDTask
- (BOOL)canResume{return self.loaded==0||(self.total>(int64_t)self.loaded&&MDETag(self.etag)!=nil);}
- (NSDictionary *)snapshot{return @{@"state":self.state,@"receivedBytes":@(self.loaded),@"totalBytes":self.total<0?(id)NSNull.null:@(self.total),@"canResume":@(([@[@"running",@"paused"] containsObject:self.state])&&self.canResume),@"errorCode":[self.state isEqual:@"failed"]?(self.failure ?: @"NETWORK_ERROR"):[self.state isEqual:@"cancelled"]?(self.failure ?: @"CANCELLED"):(id)NSNull.null};}
- (void)finishRelease:(BOOL)removed {
  if(removed&&self.checkpointClaim){[self.owner finishCheckpointClaim:self success:self.committed completion:^(BOOL completed){[self finishRelease:completed];}];return;}
  NSArray *waiters=self.releaseWaiters.copy;[self.releaseWaiters removeAllObjects];
  if(self.closed&&removed&&self.owner.records[self.identifier]==self)[self.owner.records removeObjectForKey:self.identifier];
  for(void (^reply)(NSDictionary *) in waiters)MDReply(reply,removed?MDOk(nil):MDError(@"MEDIA_ERROR"));
  [self.owner retryDisposed];
}
- (void)stop:(BOOL)pause reply:(void (^)(NSDictionary *))reply {
  self.stopping=YES;self.pausing=pause;if(reply){self.control=reply;self.controlPause=pause;}
  if(self.checkpointBusy){self.checkpointWork.cancelled=YES;return;}
  if(self.running){[self.network cancel];return;}self.control=nil;self.controlPause=NO;
  if(self.committed){[self finishRelease:YES];return;}
  BOOL discarded=[self.owner discard:self];
  void (^complete)(BOOL)=^(BOOL cleanup){
    if(cleanup){self.state=@"cancelled";self.failure=nil;[self.owner publish:self];MDReply(reply,MDOk(self.snapshot));}
    else{self.state=@"failed";self.failure=@"MEDIA_ERROR";[self.owner publish:self];MDReply(reply,MDError(@"MEDIA_ERROR"));}
    [self finishRelease:cleanup];
  };
  if(discarded&&self.checkpointClaim)[self.owner finishCheckpointClaim:self success:NO completion:complete];else complete(discarded);
}
- (BOOL)journalWrite{
  uint64_t size=0;if(!MDIdentity(self.part,self.partDevice,self.partInode,&size)||size!=self.loaded)return NO;int part=open(self.part.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);struct stat partInfo;BOOL flushed=part>=0&&fstat(part,&partInfo)==0&&partInfo.st_dev==self.partDevice&&partInfo.st_ino==self.partInode&&fsync(part)==0;if(part>=0&&close(part)){self.nativeIOUnknown=YES;return NO;}if(!flushed)return NO;
  NSData *data=[NSJSONSerialization dataWithJSONObject:@{@"version":@1,@"resource":self.resource,@"loaded":@(self.loaded),@"total":@(self.total),@"etag":self.etag ?: (id)NSNull.null} options:0 error:NULL];if(!data||data.length>4096)return NO;
  int fd=open(self.stage.fileSystemRepresentation,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW,0600);struct stat stageInfo;if(fd<0)return NO;if(fstat(fd,&stageInfo)||!S_ISREG(stageInfo.st_mode)||stageInfo.st_nlink!=1){close(fd);return NO;}self.stageDevice=stageInfo.st_dev;self.stageInode=stageInfo.st_ino;const uint8_t *bytes=data.bytes;NSUInteger offset=0;while(offset<data.length){ssize_t count=write(fd,bytes+offset,data.length-offset);if(count<=0)break;offset+=count;}BOOL success=offset==data.length&&fsync(fd)==0;if(close(fd)){success=NO;self.nativeIOUnknown=YES;}struct stat info;if(lstat(self.journal.fileSystemRepresentation,&info)==0){if(!MDIdentity(self.journal,self.journalDevice,self.journalInode,NULL)||unlink(self.journal.fileSystemRepresentation))success=NO;else self.journalInode=0;}else if(errno!=ENOENT)success=NO;
  if(success){success=renamex_np(self.stage.fileSystemRepresentation,self.journal.fileSystemRepresentation,RENAME_EXCL)==0;if(success){self.journalDevice=self.stageDevice;self.journalInode=self.stageInode;self.stageInode=0;success=MDSyncDirectory(self.owner.directory);}}return success;
}
- (BOOL)journalRead{
  uint64_t bytes=0,size=0;if(!MDIdentity(self.part,self.partDevice,self.partInode,&size)||size!=self.loaded||!MDIdentity(self.journal,self.journalDevice,self.journalInode,&bytes)||bytes>4096)return NO;int fd=open(self.journal.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);struct stat info;if(fd<0)return NO;if(fstat(fd,&info)||info.st_dev!=self.journalDevice||info.st_ino!=self.journalInode){close(fd);return NO;}NSMutableData *data=[NSMutableData dataWithLength:(NSUInteger)bytes];NSUInteger offset=0;while(offset<bytes){ssize_t count=read(fd,(uint8_t *)data.mutableBytes+offset,(NSUInteger)bytes-offset);if(count<=0)break;offset+=count;}if(close(fd)){self.nativeIOUnknown=YES;return NO;}if(offset!=bytes)return NO;
  NSDictionary *value=[NSJSONSerialization JSONObjectWithData:data options:0 error:NULL];return [value isKindOfClass:NSDictionary.class]&&value.count==5&&MDNumber(value[@"version"],1,1)&&[value[@"resource"] isEqual:self.resource]&&[value[@"loaded"] isEqual:@(self.loaded)]&&[value[@"total"] isEqual:@(self.total)]&&[value[@"etag"] isEqual:self.etag ?: (id)NSNull.null];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))complete{complete(nil);}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveResponse:(NSURLResponse *)response completionHandler:(void (^)(NSURLSessionResponseDisposition))complete{
  if(session!=self.session||task!=self.network||self.stopping){complete(NSURLSessionResponseCancel);return;}if(![response isKindOfClass:NSHTTPURLResponse.class]){self.failure=@"NETWORK_ERROR";complete(NSURLSessionResponseCancel);return;}
  self.response=(NSHTTPURLResponse *)response;NSDictionary *headers=MDHeaders(self.response);NSString *encoding=headers[@"content-encoding"];uint64_t length=0;BOOL declared=headers[@"content-length"]!=nil,valid=!encoding||[encoding caseInsensitiveCompare:@"identity"]==NSOrderedSame;if(declared)valid&=MDUnsigned(headers[@"content-length"],&length)&&length<=self.maximum;
  if(!self.ranged){valid&=self.response.statusCode==200;self.total=declared?(int64_t)length:-1;self.etag=MDETag(headers[@"etag"]);}else{
    NSRegularExpression *regex=[NSRegularExpression regularExpressionWithPattern:@"\\Abytes ([0-9]+)-([0-9]+)/([0-9]+)\\z" options:0 error:NULL];NSString *range=headers[@"content-range"] ?: @"";NSTextCheckingResult *match=[regex firstMatchInString:range options:0 range:NSMakeRange(0,range.length)];uint64_t start=0,end=0,total=0;
    valid&=self.response.statusCode==206&&MDETag(self.etag)!=nil&&[headers[@"etag"] isEqual:self.etag]&&match!=nil;
    if(match)valid&=MDUnsigned([range substringWithRange:[match rangeAtIndex:1]],&start)&&MDUnsigned([range substringWithRange:[match rangeAtIndex:2]],&end)&&MDUnsigned([range substringWithRange:[match rangeAtIndex:3]],&total)&&start==self.loaded&&end+1==total&&total==(uint64_t)self.total&&total<=self.maximum&&total>self.loaded&&(!declared||length==total-self.loaded);
  }
  if(!valid){self.failure=@"NETWORK_ERROR";complete(NSURLSessionResponseCancel);return;}complete(NSURLSessionResponseAllow);
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data{
  if(session!=self.session||task!=self.network||self.stopping||self.failure)return;if(data.length>self.maximum-self.loaded){self.failure=@"RESOURCE_EXHAUSTED";[self.network cancel];return;}if(self.total>=0&&data.length>(uint64_t)self.total-self.loaded){self.failure=@"NETWORK_ERROR";[self.network cancel];return;}
  if(!self.output||fwrite(data.bytes,1,data.length,self.output)!=data.length){self.failure=@"MEDIA_ERROR";[self.network cancel];return;}self.loaded+=data.length;[self.owner publish:self];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error{
  if(session!=self.session||task!=self.network||!self.running)return;BOOL flushed=YES;if(self.output){flushed=fflush(self.output)==0&&fsync(fileno(self.output))==0;if(fclose(self.output)){flushed=NO;self.nativeIOUnknown=YES;if(!self.unknownIO)self.unknownIO=[NSMutableArray new];[self.unknownIO addObject:[NSValue valueWithPointer:self.output]];}self.output=NULL;}[self.timer invalidate];self.timer=nil;[self.session finishTasksAndInvalidate];self.session=nil;self.network=nil;self.running=NO;
  void (^attempt)(NSDictionary *)=self.attempt;void (^control)(NSDictionary *)=self.control;BOOL controlPause=self.controlPause;self.attempt=nil;self.control=nil;self.controlPause=NO;NSDictionary *attemptReply=nil,*controlReply=nil;BOOL removed=NO;
  if(self.pausing&&!self.closed&&!self.owner.disposed){if(flushed&&self.journalWrite){self.state=@"paused";attemptReply=MDError(@"CANCELLED");controlReply=MDOk(self.snapshot);}else{self.state=@"failed";self.failure=@"MEDIA_ERROR";attemptReply=MDError(@"MEDIA_ERROR");controlReply=attemptReply;}}
  else if(self.stopping||self.closed||self.owner.disposed){removed=[self.owner discard:self];if(removed){self.state=@"cancelled";controlReply=controlPause?MDError(@"CANCELLED"):MDOk(self.snapshot);}else{self.state=@"failed";self.failure=@"MEDIA_ERROR";controlReply=MDError(@"MEDIA_ERROR");}attemptReply=MDError(self.failure ?: @"CANCELLED");}
  else if(error||self.failure||!flushed||!self.response||(self.total>=0&&self.loaded!=(uint64_t)self.total)){self.state=@"failed";self.failure=!flushed?@"MEDIA_ERROR":self.failure ?: (error.code==NSURLErrorTimedOut?@"TIMEOUT":@"NETWORK_ERROR");if([self.failure isEqual:@"TIMEOUT"]){removed=[self.owner discard:self];if(!removed)self.failure=@"MEDIA_ERROR";}attemptReply=MDError(self.failure);}
  else{
    uint64_t size=0;BOOL valid=MDIdentity(self.part,self.partDevice,self.partInode,&size)&&size==self.loaded;struct stat info;
    if(lstat(self.journal.fileSystemRepresentation,&info)==0){valid=valid&&MDIdentity(self.journal,self.journalDevice,self.journalInode,NULL)&&unlink(self.journal.fileSystemRepresentation)==0;if(valid)self.journalInode=0;}else if(errno!=ENOENT)valid=NO;
    if(valid)valid=MDSyncDirectory(self.owner.directory)&&renamex_np(self.part.fileSystemRepresentation,self.destination.fileSystemRepresentation,RENAME_EXCL)==0&&MDSyncDirectory(self.owner.directory)&&self.owner.commit&&self.owner.commit(self.resource,self.destination);
    if(!valid){self.state=@"failed";self.failure=@"MEDIA_ERROR";attemptReply=MDError(@"MEDIA_ERROR");}
    else{self.committed=YES;self.reserved=NO;self.state=@"succeeded";attemptReply=MDOk(@{@"statusCode":@(self.response.statusCode),@"headers":MDHeaders(self.response),@"file":@{@"id":self.resource,@"path":self.destination.absoluteString,@"size":@(self.loaded),@"name":self.destination.lastPathComponent,@"mimeType":self.response.MIMEType ?: @"application/octet-stream"}});}
  }
  void (^deliver)(BOOL)=^(BOOL cleanup){[self.owner publish:self];MDReply(attempt,cleanup?attemptReply:MDError(@"MEDIA_ERROR"));if(control&&controlReply)MDReply(control,cleanup?controlReply:MDError(@"MEDIA_ERROR"));if(self.closed)[self finishRelease:cleanup&&(removed||self.committed)];[self.owner retryDisposed];};
  if(self.checkpointClaim&&(removed||self.committed))[self.owner finishCheckpointClaim:self success:self.committed completion:deliver];else deliver(YES);
}
@end
