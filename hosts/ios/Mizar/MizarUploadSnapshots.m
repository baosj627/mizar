#import "MizarUploadSnapshots.h"
#import "MizarMediaRecovery.h"
#import <CommonCrypto/CommonDigest.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <time.h>
static const uint64_t USMaximum=52428800;
static double USClock(void){struct timespec value;clock_gettime(CLOCK_MONOTONIC,&value);return value.tv_sec*1000.0+value.tv_nsec/1000000.0;}
static NSDictionary *USError(NSString *code,BOOL pending){return @{@"data":NSNull.null,@"error":@{@"code":code,@"physicalPending":@(pending),@"message":@"Owned upload snapshot I/O or cleanup did not complete."}};}
static BOOL USID(id value){if(![value isKindOfClass:NSString.class]||![value length]||[value length]>256)return NO;return [[NSRegularExpression regularExpressionWithPattern:@"\\A[A-Za-z0-9._:-]{1,256}\\z" options:0 error:NULL]firstMatchInString:value options:0 range:NSMakeRange(0,[value length])]!=nil;}
static BOOL USKeys(NSDictionary *args,NSArray *fields){return [args isKindOfClass:NSDictionary.class]&&args.count==fields.count&&[[NSSet setWithArray:args.allKeys]isEqual:[NSSet setWithArray:fields]];}
static BOOL USInteger(id value,uint64_t minimum,uint64_t maximum){return [value isKindOfClass:NSNumber.class]&&CFGetTypeID((__bridge CFTypeRef)value)!=CFBooleanGetTypeID()&&[value doubleValue]>=(double)minimum&&[value doubleValue]<=(double)maximum&&[value doubleValue]==(double)[value unsignedLongLongValue];}
static BOOL USSame(struct stat a,struct stat b){return a.st_dev==b.st_dev&&a.st_ino==b.st_ino&&a.st_size==b.st_size&&a.st_mtimespec.tv_sec==b.st_mtimespec.tv_sec&&a.st_mtimespec.tv_nsec==b.st_mtimespec.tv_nsec&&a.st_ctimespec.tv_sec==b.st_ctimespec.tv_sec&&a.st_ctimespec.tv_nsec==b.st_ctimespec.tv_nsec;}
@class MizarUploadSnapshots;
@interface USJob:NSObject
@property(nonatomic,strong) MizarUploadSnapshots *owner;
@property(nonatomic,strong) id<MizarPixelFiles> files;
@property(nonatomic,strong) MizarMediaOwner *media;
@property(nonatomic,strong) NSDictionary *source;
@property(nonatomic,strong) NSURL *output;
@property(nonatomic,copy) NSString *requestId;
@property(nonatomic,copy) NSString *identifier;
@property(nonatomic,copy) NSString *sha256;
@property(nonatomic,assign) uint64_t size;
@property(nonatomic,assign) double deadline;
@property(nonatomic,assign) struct stat original;
@property(nonatomic,assign) struct stat identity;
@property(nonatomic,assign) BOOL knownIdentity;
@property(nonatomic,assign) BOOL reserved;
@property(nonatomic,assign) BOOL prepared;
@property(atomic,assign) BOOL retired;
@property(atomic,assign) BOOL cancelled;
@property(nonatomic,assign) BOOL unknown;
@property(nonatomic,assign) int input;
@property(nonatomic,assign) int outputFd;
@property(nonatomic,assign) BOOL inputClosed;
@property(nonatomic,assign) BOOL outputClosed;
@end
@implementation USJob
- (instancetype)init{if((self=[super init])){self.input=-1;self.outputFd=-1;}return self;}
@end
static NSMutableSet<USJob *> *USPhysical;
@interface MizarUploadSnapshots()
@property(nonatomic,weak) id<MizarPixelFiles> files;
@property(nonatomic,strong) MizarMediaOwner *media;
@property(nonatomic,strong) NSMutableDictionary<NSString *,USJob *> *owned;
@property(nonatomic,strong) NSMutableSet<NSString *> *released;
@property(nonatomic,strong) dispatch_queue_t worker;
@property(atomic,assign) BOOL disposed;
@end
@implementation MizarUploadSnapshots
+ (NSArray<NSString *> *)operations{return @[@"prepareUploadSnapshot",@"readUploadSnapshot",@"releaseUploadSnapshot",@"cancelUploadSnapshotPrepare"];}
+ (BOOL)handles:(NSString *)action{return [self.operations containsObject:action];}
- (instancetype)initWithFiles:(id<MizarPixelFiles>)files{if((self=[super init])){self.files=files;self.media=[MizarMediaRecovery.shared newOwner];self.owned=[NSMutableDictionary new];self.released=[NSMutableSet new];self.worker=dispatch_queue_create("org.mizar.upload-snapshots",DISPATCH_QUEUE_SERIAL);}return self;}
- (NSString *)check:(USJob *)job{if(USClock()>=job.deadline)return @"TIMEOUT";if(self.disposed||![job.files pixelActive]||job.cancelled)return @"CANCELLED";return nil;}
- (BOOL)close:(USJob *)job input:(BOOL)input{int fd=input?job.input:job.outputFd;if(fd<0||(input?job.inputClosed:job.outputClosed))return !job.unknown;if(input)job.inputClosed=YES;else job.outputClosed=YES;if(close(fd)!=0){job.unknown=YES;return NO;}if(input)job.input=-1;else job.outputFd=-1;return YES;}
- (void)deliver:(void(^)(NSDictionary *))reply value:(NSDictionary *)value{dispatch_async(dispatch_get_main_queue(),^{reply(value);});}
- (BOOL)releaseSource:(USJob *)job{if(!job.source)return YES;if(job.unknown)return NO;__block BOOL released=NO;void(^release)(void)=^{released=[job.files pixelReleaseLease:job.source[@"token"]];if(released)job.source=nil;};if(NSThread.isMainThread)release();else dispatch_sync(dispatch_get_main_queue(),release);return released;}
- (BOOL)cleanup:(USJob *)job{if(job.unknown)return NO;if(![self close:job input:YES]||![self close:job input:NO]||![self releaseSource:job])return NO;if(job.reserved){struct stat actual;if(lstat(job.output.fileSystemRepresentation,&actual)==0){if(!job.knownIdentity||actual.st_dev!=job.identity.st_dev||actual.st_ino!=job.identity.st_ino||!S_ISREG(actual.st_mode)||actual.st_nlink!=1)return NO;}else if(errno!=ENOENT)return NO;if(![job.media release:job.identifier url:job.output])return NO;job.reserved=NO;}@synchronized(self){[self.owned removeObjectForKey:job.identifier];[self.released addObject:job.identifier];}@synchronized(MizarUploadSnapshots.class){[USPhysical removeObject:job];}return YES;}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];});return;}
  if([action isEqual:@"cancelUploadSnapshotPrepare"]){if(!USKeys(args,@[@"requestId"])||!USID(args[@"requestId"])){reply(USError(@"INVALID_ARGUMENT",NO));return;}@synchronized(self){for(USJob *job in self.owned.allValues)if([job.requestId isEqual:args[@"requestId"]]&&!job.prepared)job.cancelled=YES;}reply(@{@"data":@{@"requested":@YES}});return;}
  if([action isEqual:@"releaseUploadSnapshot"]){if(!USKeys(args,@[@"snapshotId"])||!USID(args[@"snapshotId"])){reply(USError(@"INVALID_ARGUMENT",NO));return;}USJob *job;@synchronized(self){job=self.owned[args[@"snapshotId"]];if(!job){reply([self.released containsObject:args[@"snapshotId"]]?@{@"data":@{@"released":@YES}}:USError(@"INVALID_ARGUMENT",NO));return;}job.retired=YES;job.cancelled=YES;}dispatch_async(self.worker,^{BOOL clean=[self cleanup:job];[self deliver:reply value:clean?@{@"data":@{@"released":@YES}}:USError(@"MEDIA_ERROR",YES)];});return;}
  if(self.disposed||![self.files pixelActive]){reply(USError(@"CANCELLED",NO));return;}
  if([action isEqual:@"readUploadSnapshot"]){if(!USKeys(args,@[@"snapshotId",@"offset",@"length"])||!USID(args[@"snapshotId"])||!USInteger(args[@"offset"],0,USMaximum)||!USInteger(args[@"length"],1,65536)){reply(USError(@"INVALID_ARGUMENT",NO));return;}USJob *job;@synchronized(self){job=self.owned[args[@"snapshotId"]];}uint64_t offset=[args[@"offset"]unsignedLongLongValue];NSUInteger length=[args[@"length"]unsignedIntegerValue];if(!job||!job.prepared||job.retired||job.unknown||length>job.size||offset>job.size-length){reply(USError(@"INVALID_ARGUMENT",NO));return;}dispatch_async(self.worker,^{[self read:job offset:offset length:length reply:reply];});return;}
  if(![action isEqual:@"prepareUploadSnapshot"]||!USKeys(args,@[@"requestId",@"fileId",@"maxBytes",@"timeout"])||!USID(args[@"requestId"])||!USID(args[@"fileId"])||!USInteger(args[@"maxBytes"],USMaximum,USMaximum)||!USInteger(args[@"timeout"],1,120000)){reply(USError(@"INVALID_ARGUMENT",NO));return;}
  USJob *job=[USJob new];job.owner=self;job.files=self.files;job.media=self.media;job.requestId=args[@"requestId"];job.identifier=NSUUID.UUID.UUIDString.lowercaseString;job.deadline=USClock()+[args[@"timeout"]doubleValue];job.output=[self.media.directory URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-transfer-%@.bin",job.identifier]];
  @synchronized(self){if(self.owned.count+self.released.count>=256){reply(USError(@"RESOURCE_EXHAUSTED",NO));return;}}
  @synchronized(MizarUploadSnapshots.class){if(!USPhysical)USPhysical=[NSMutableSet new];if(USPhysical.count>=4){reply(USError(@"RESOURCE_EXHAUSTED",NO));return;}for(USJob *old in USPhysical)if(old.owner==self&&[old.requestId isEqual:job.requestId]){reply(USError(@"INVALID_ARGUMENT",NO));return;}[USPhysical addObject:job];}@synchronized(self){self.owned[job.identifier]=job;}
  job.source=[self.files pixelAcquireFile:args[@"fileId"]];NSString *error=nil;NSURL *source=job.source[@"url"];struct stat original;if(!job.source)error=@"INVALID_ARGUMENT";else if(!source.isFileURL||lstat(source.fileSystemRepresentation,&original)!=0||!S_ISREG(original.st_mode)||original.st_nlink!=1||original.st_size<0)error=@"MEDIA_ERROR";else if(original.st_size>USMaximum)error=@"RESOURCE_EXHAUSTED";else{job.original=original;job.size=original.st_size;if(![self.media reserve:job.identifier bytes:job.size])error=@"RESOURCE_EXHAUSTED";else job.reserved=YES;}
  if(error){BOOL clean=[self cleanup:job];reply(USError(clean?error:@"MEDIA_ERROR",!clean));return;}dispatch_async(self.worker,^{[self prepare:job reply:reply];});
}
- (void)prepare:(USJob *)job reply:(void(^)(NSDictionary *))reply{NSString *error=[self check:job];CC_SHA256_CTX digest;CC_SHA256_Init(&digest);uint8_t buffer[32768];@try{
  if(!error){job.input=open([job.source[@"url"]fileSystemRepresentation],O_RDONLY|O_NOFOLLOW);struct stat opened;if(job.input<0||fstat(job.input,&opened)!=0||!USSame(opened,job.original)||!S_ISREG(opened.st_mode)||opened.st_nlink!=1)error=@"MEDIA_ERROR";}
  if(!error){job.outputFd=open(job.output.fileSystemRepresentation,O_CREAT|O_EXCL|O_WRONLY|O_NOFOLLOW,0600);struct stat created;if(job.outputFd<0||fstat(job.outputFd,&created)!=0||!S_ISREG(created.st_mode)||created.st_nlink!=1||created.st_size!=0)error=@"MEDIA_ERROR";else{job.identity=created;job.knownIdentity=YES;}}
  uint64_t offset=0;while(!error&&offset<job.size){error=[self check:job];if(error)break;ssize_t count=read(job.input,buffer,MIN((uint64_t)sizeof(buffer),job.size-offset));if(count<0&&errno==EINTR)continue;if(count<=0){error=@"MEDIA_ERROR";break;}CC_SHA256_Update(&digest,buffer,(CC_LONG)count);NSUInteger written=0;while(written<(NSUInteger)count){ssize_t n=write(job.outputFd,buffer+written,count-written);if(n<0&&errno==EINTR)continue;if(n<=0){error=@"MEDIA_ERROR";break;}written+=(NSUInteger)n;}offset+=count;}
  struct stat source,leaf,complete;if(!error&&(read(job.input,buffer,1)!=0||fstat(job.input,&source)!=0||!USSame(source,job.original)||lstat([job.source[@"url"]fileSystemRepresentation],&leaf)!=0||!USSame(leaf,job.original)||fsync(job.outputFd)!=0||fstat(job.outputFd,&complete)!=0||complete.st_size!=job.size))error=@"MEDIA_ERROR";if(!error){job.identity=complete;uint8_t hash[CC_SHA256_DIGEST_LENGTH];CC_SHA256_Final(hash,&digest);NSMutableString *text=[NSMutableString new];for(NSUInteger i=0;i<sizeof(hash);i++)[text appendFormat:@"%02x",hash[i]];job.sha256=text;memset(hash,0,sizeof(hash));}
}@catch(__unused NSException *failed){error=@"MEDIA_ERROR";}@finally{memset(buffer,0,sizeof(buffer));memset(&digest,0,sizeof(digest));if(![self close:job input:YES]||![self close:job input:NO])error=@"MEDIA_ERROR";}
  if(!error)error=[self check:job];struct stat final;if(!error&&(lstat(job.output.fileSystemRepresentation,&final)!=0||!USSame(final,job.identity)||![job.media commit:job.identifier url:job.output]))error=@"MEDIA_ERROR";
  if(![self releaseSource:job]){job.unknown=YES;error=@"MEDIA_ERROR";}if(!error){job.prepared=YES;[self deliver:reply value:@{@"data":@{@"snapshotId":job.identifier,@"size":@(job.size),@"sha256":job.sha256}}];}else{BOOL clean=[self cleanup:job];[self deliver:reply value:USError(clean?error:@"MEDIA_ERROR",!clean)];}
}
- (void)read:(USJob *)job offset:(uint64_t)offset length:(NSUInteger)length reply:(void(^)(NSDictionary *))reply{NSString *error=nil;int fd=-1;NSMutableData *bytes=[NSMutableData dataWithLength:length];struct stat leaf,opened;if(self.disposed||job.retired||job.unknown)error=@"CANCELLED";if(!error&&(lstat(job.output.fileSystemRepresentation,&leaf)!=0||!USSame(leaf,job.identity)))error=@"MEDIA_ERROR";if(!error){fd=open(job.output.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);if(fd<0||fstat(fd,&opened)!=0||!USSame(opened,job.identity)||lseek(fd,(off_t)offset,SEEK_SET)!=(off_t)offset)error=@"MEDIA_ERROR";}NSUInteger consumed=0;while(!error&&consumed<length){ssize_t count=read(fd,(uint8_t *)bytes.mutableBytes+consumed,length-consumed);if(count<0&&errno==EINTR)continue;if(count<=0){error=@"MEDIA_ERROR";break;}consumed+=(NSUInteger)count;}if(!error&&(fstat(fd,&opened)!=0||!USSame(opened,job.identity)))error=@"MEDIA_ERROR";if(fd>=0&&close(fd)!=0){job.input=fd;job.inputClosed=YES;job.unknown=YES;error=@"MEDIA_ERROR";}if(!error&&(job.retired||self.disposed))error=@"CANCELLED";NSDictionary *result=error?USError(error,job.unknown):@{@"data":@{@"offset":@(offset),@"size":@(length),@"base64":[bytes base64EncodedStringWithOptions:0]}};memset(bytes.mutableBytes,0,bytes.length);[self deliver:reply value:result];}
- (void)dispose{self.disposed=YES;NSArray<USJob *> *jobs;@synchronized(self){jobs=self.owned.allValues;for(USJob *job in jobs){job.retired=YES;job.cancelled=YES;}}for(USJob *job in jobs)dispatch_async(self.worker,^{[self cleanup:job];});}
@end
