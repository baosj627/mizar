#import "MizarAlbumSave.h"
#import "MizarTransferLimits.h"
#import <AVFoundation/AVFoundation.h>
#import <Photos/Photos.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <math.h>

static NSError *AlbumError(NSString *code){return [NSError errorWithDomain:@"MizarAlbumSave" code:1 userInfo:@{@"code":code}];}
static NSDictionary *AlbumFailure(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Owned video album save did not complete."}};}
static void AlbumReply(void(^reply)(NSDictionary *),NSDictionary *value){@try{reply(value);}@catch(__unused NSException *exception){}}
static BOOL AlbumID(id value){if(![value isKindOfClass:NSString.class]||![value length]||[value length]>256)return NO;for(NSUInteger i=0;i<[value length];i++){unichar c=[value characterAtIndex:i];if(c<32||c==127)return NO;}return YES;}
static BOOL AlbumRead(int fd,unsigned long long offset,void *bytes,size_t length){size_t loaded=0;while(loaded<length){ssize_t count=pread(fd,(char*)bytes+loaded,length-loaded,(off_t)(offset+loaded));if(count<0&&errno==EINTR)continue;if(count<=0)return NO;loaded+=(size_t)count;}return YES;}
static uint32_t Album32(const uint8_t *bytes){return ((uint32_t)bytes[0]<<24)|((uint32_t)bytes[1]<<16)|((uint32_t)bytes[2]<<8)|bytes[3];}
static BOOL AlbumSame(struct stat a,struct stat b){return a.st_dev==b.st_dev&&a.st_ino==b.st_ino&&a.st_size==b.st_size&&a.st_nlink==b.st_nlink&&a.st_mode==b.st_mode;}
NSString *MizarVideoContainer(int fd,unsigned long long size,NSError **error){
  if(!size){if(error)*error=AlbumError(@"MEDIA_ERROR");return nil;}
  unsigned long long offset=0;NSUInteger boxes=0;NSString *brand=nil;BOOL moov=NO,mdat=NO;
  while(offset<size){uint8_t head[16];if(++boxes>65536||size-offset<8||!AlbumRead(fd,offset,head,8))goto malformed;unsigned long long length=Album32(head);uint32_t type=Album32(head+4);NSUInteger minimum=8;
    if(length==1){if(size-offset<16||!AlbumRead(fd,offset+8,head+8,8))goto malformed;length=((unsigned long long)Album32(head+8)<<32)|Album32(head+12);minimum=16;}else if(!length)length=size-offset;
    if(length<minimum||length>size-offset)goto malformed;
    if(type==0x66747970){uint8_t code[4];if(brand||length<minimum+8||length>4096||!AlbumRead(fd,offset+minimum,code,4))goto malformed;brand=[[NSString alloc]initWithBytes:code length:4 encoding:NSASCIIStringEncoding];if(![@[@"isom",@"iso2",@"iso3",@"iso4",@"iso5",@"iso6",@"mp41",@"mp42",@"avc1",@"M4V ",@"MSNV",@"qt  "]containsObject:brand]){if(error)*error=AlbumError(@"UNSUPPORTED");return nil;}}
    if(type==0x6d6f6f76)moov=length>minimum;if(type==0x6d646174)mdat=length>minimum;offset+=length;
  }
  if(!brand){if(error)*error=AlbumError(@"UNSUPPORTED");return nil;}if(!moov||!mdat)goto malformed;return [brand isEqual:@"qt  "]?@"mov":@"mp4";
malformed:if(error)*error=AlbumError(@"MEDIA_ERROR");return nil;
}
@class MizarAlbumSave;
@interface MizarAlbumTask:NSObject
@property(nonatomic,strong) MizarAlbumSave *owner;
@property(nonatomic,strong) id<MizarAlbumFiles> files;
@property(nonatomic,copy) NSString *identifier,*sourceID,*scratchID;
@property(nonatomic,strong) NSURL *source,*scratch;
@property(nonatomic,copy) void(^reply)(NSDictionary *);
@property(atomic,assign) BOOL terminal;
@property(nonatomic,assign) BOOL unknown,borrowed,reserved,registered,sourceCloseAttempted,destinationCloseAttempted;
@property(nonatomic,assign) BOOL scratchCreated,scratchBorrowed;
@property(nonatomic,assign) unsigned long long scratchDevice,scratchInode,scratchSize;
@property(nonatomic,assign) uint64_t maximum;
@property(nonatomic,assign) int sourceFD,destinationFD;
@property(nonatomic,assign) NSTimeInterval deadline;
@property(nonatomic,strong) NSTimer *timer;
- (BOOL)check:(NSError **)error;
@end
@implementation MizarAlbumTask
- (instancetype)init{if((self=[super init])){_sourceFD=-1;_destinationFD=-1;}return self;}
- (BOOL)check:(NSError **)error{NSString *code=self.terminal?@"CANCELLED":NSProcessInfo.processInfo.systemUptime>=self.deadline?@"TIMEOUT":nil;if(code&&error)*error=AlbumError(code);return !code;}
@end
static MizarAlbumTask *AlbumPhysical;
@interface MizarAlbumSave()
@property(nonatomic,weak) id<MizarAlbumFiles> files;
@property(nonatomic,copy) BOOL(^foreground)(void);
@property(nonatomic,assign) BOOL disposed;
@property(nonatomic,strong) MizarAlbumTask *pending;
@end
@implementation MizarAlbumSave
+ (NSArray<NSString *> *)operations{return @[@"saveVideoToPhotosAlbum",@"cancelAlbumSave"];}
+ (BOOL)handles:(NSString *)action{return [[self operations]containsObject:action];}
- (instancetype)initWithFiles:(id<MizarAlbumFiles>)files foreground:(BOOL(^)(void))foreground{if((self=[super init])){_files=files;_foreground=[foreground copy];}return self;}
- (void)cancel:(MizarAlbumTask *)task code:(NSString *)code{if(task.terminal)return;task.terminal=YES;[task.timer invalidate];task.timer=nil;AlbumReply(task.reply,AlbumFailure(code));}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  BOOL cancel=[action isEqual:@"cancelAlbumSave"],hasMaximum=[args isKindOfClass:NSDictionary.class]&&args[@"maxBytes"]!=nil;NSSet *keys=[NSSet setWithArray:cancel?@[@"requestId"]:hasMaximum?@[@"fileId",@"requestId",@"timeout",@"maxBytes"]:@[@"fileId",@"requestId",@"timeout"]];
  if(![MizarAlbumSave handles:action]||![args isKindOfClass:NSDictionary.class]||![[NSSet setWithArray:args.allKeys]isEqual:keys]||!AlbumID(args[@"requestId"])){AlbumReply(reply,AlbumFailure(@"INVALID_ARGUMENT"));return;}
  if(cancel){if([self.pending.identifier isEqual:args[@"requestId"]])[self cancel:self.pending code:@"CANCELLED"];AlbumReply(reply,@{@"data":NSNull.null});return;}
  NSNumber *timeout=args[@"timeout"];if(!AlbumID(args[@"fileId"])||![timeout isKindOfClass:NSNumber.class]||CFGetTypeID((__bridge CFTypeRef)timeout)==CFBooleanGetTypeID()||!isfinite(timeout.doubleValue)||timeout.doubleValue!=floor(timeout.doubleValue)||timeout.doubleValue<1||timeout.doubleValue>600000){AlbumReply(reply,AlbumFailure(@"INVALID_ARGUMENT"));return;}
  uint64_t maximum=0;if(!MizarOptionalByteLimit(args[@"maxBytes"],&maximum)){AlbumReply(reply,AlbumFailure(@"INVALID_ARGUMENT"));return;}
  if(self.disposed||!self.foreground||!self.foreground()){AlbumReply(reply,AlbumFailure(@"CANCELLED"));return;}if(AlbumPhysical){AlbumReply(reply,AlbumFailure(@"RESOURCE_EXHAUSTED"));return;}
  NSURL *source=[self.files imageAcquireFile:args[@"fileId"]];if(!source){AlbumReply(reply,AlbumFailure(@"INVALID_ARGUMENT"));return;}
  MizarAlbumTask *task=[MizarAlbumTask new];task.owner=self;task.files=self.files;task.identifier=args[@"requestId"];task.sourceID=args[@"fileId"];task.source=source;task.borrowed=YES;task.reply=reply;task.deadline=NSProcessInfo.processInfo.systemUptime+timeout.doubleValue/1000.0;AlbumPhysical=task;self.pending=task;
  task.maximum=maximum;
  task.timer=[NSTimer scheduledTimerWithTimeInterval:timeout.doubleValue/1000.0 repeats:NO block:^(__unused NSTimer *timer){[self cancel:task code:@"TIMEOUT"];}];
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{NSError *error=nil;BOOL saved=NO;@try{saved=[self save:task error:&error];}@catch(__unused NSException *exception){error=AlbumError(@"MEDIA_ERROR");}[self close:task source:YES];[self close:task source:NO];dispatch_async(dispatch_get_main_queue(),^{[self finish:task saved:saved error:error];});});
}
- (void)close:(MizarAlbumTask *)task source:(BOOL)source{
  int fd=source?task.sourceFD:task.destinationFD;if(fd<0||(source?task.sourceCloseAttempted:task.destinationCloseAttempted))return;if(source)task.sourceCloseAttempted=YES;else task.destinationCloseAttempted=YES;
  if(close(fd)==0){if(source)task.sourceFD=-1;else task.destinationFD=-1;}else task.unknown=YES; // Never retry a consumed/reused numeric fd.
}
- (BOOL)copy:(MizarAlbumTask *)task error:(NSError **)error{
  NSURL *root=[self.files ownedMediaDirectory];struct stat before,parent,bound,after;NSString *(^canonical)(NSString *)=^NSString *(NSString *path){NSString *value=path.stringByStandardizingPath;return [value hasPrefix:@"/private/var/"]?[value substringFromIndex:8]:value;};
  if(!root.isFileURL||!task.source.isFileURL||![canonical(task.source.URLByDeletingLastPathComponent.path)isEqual:canonical(root.path)]||lstat(root.fileSystemRepresentation,&parent)||!S_ISDIR(parent.st_mode)||lstat(task.source.fileSystemRepresentation,&before)||!S_ISREG(before.st_mode)||before.st_nlink!=1||before.st_size<=0){*error=AlbumError(@"MEDIA_ERROR");return NO;}
  if(MizarTransferExceeds(0,(uint64_t)before.st_size,task.maximum)){*error=AlbumError(@"RESOURCE_EXHAUSTED");return NO;}task.sourceFD=open(task.source.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);if(task.sourceFD<0||fstat(task.sourceFD,&bound)||!AlbumSame(before,bound)){*error=AlbumError(@"MEDIA_ERROR");return NO;}
  NSString *extension=MizarVideoContainer(task.sourceFD,(unsigned long long)bound.st_size,error);if(!extension||![task check:error])return NO;
  task.scratchID=NSUUID.UUID.UUIDString;task.scratch=[root URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-media-%@.%@",task.scratchID,extension]];
  __block BOOL reserved=NO;dispatch_sync(dispatch_get_main_queue(),^{if(!task.terminal)reserved=[self.files albumReserveFile:task.scratchID bytes:(unsigned long long)bound.st_size];});task.reserved=reserved;if(!reserved){*error=AlbumError(@"RESOURCE_EXHAUSTED");return NO;}
  task.destinationFD=open(task.scratch.fileSystemRepresentation,O_CREAT|O_EXCL|O_WRONLY|O_NOFOLLOW,0600);if(task.destinationFD<0){*error=AlbumError(@"MEDIA_ERROR");return NO;}struct stat created;if(fstat(task.destinationFD,&created)||!S_ISREG(created.st_mode)||created.st_nlink!=1){task.unknown=YES;*error=AlbumError(@"MEDIA_ERROR");return NO;}task.scratchCreated=YES;task.scratchDevice=(unsigned long long)created.st_dev;task.scratchInode=(unsigned long long)created.st_ino;task.scratchSize=(unsigned long long)bound.st_size;unsigned long long total=0;uint8_t bytes[65536];
  while(total<(unsigned long long)bound.st_size){if(![task check:error])return NO;size_t requested=(size_t)MIN(sizeof(bytes),(unsigned long long)bound.st_size-total);ssize_t count=pread(task.sourceFD,bytes,requested,(off_t)total);if(count<0&&errno==EINTR)continue;if(count<=0){*error=AlbumError(@"MEDIA_ERROR");return NO;}size_t written=0;while(written<(size_t)count){if(![task check:error])return NO;ssize_t amount=write(task.destinationFD,bytes+written,(size_t)count-written);if(amount<0&&errno==EINTR)continue;if(amount<=0){*error=AlbumError(@"MEDIA_ERROR");return NO;}written+=(size_t)amount;}total+=(unsigned long long)count;}
  uint8_t extra;if(pread(task.sourceFD,&extra,1,(off_t)total)!=0||fstat(task.sourceFD,&after)||!AlbumSame(bound,after)||lstat(task.source.fileSystemRepresentation,&after)||!AlbumSame(before,after)||fsync(task.destinationFD)!=0){*error=AlbumError(@"MEDIA_ERROR");return NO;}[self close:task source:NO];if(task.unknown){*error=AlbumError(@"MEDIA_ERROR");return NO;}
  __block BOOL registered=NO;dispatch_sync(dispatch_get_main_queue(),^{registered=[self.files imageRegisterFile:task.scratchID url:task.scratch];if(registered)task.scratchBorrowed=[self.files imageAcquireFile:task.scratchID]!=nil;});task.registered=registered;if(!registered||!task.scratchBorrowed){*error=AlbumError(@"MEDIA_ERROR");return NO;}return [task check:error];
}
- (BOOL)save:(MizarAlbumTask *)task error:(NSError **)error{
  if(![task check:error]||![self copy:task error:error])return NO;
  // Photos reads a URL asynchronously. Use an exclusive original managed-pool
  // copy (quota charged), never hand it the caller's rebindable source URL.
  if(![self scratchIdentity:task]){*error=AlbumError(@"MEDIA_ERROR");return NO;}AVURLAsset *asset=[AVURLAsset URLAssetWithURL:task.scratch options:nil];dispatch_semaphore_t probed=dispatch_semaphore_create(0);__block BOOL video=NO;
  [asset loadTracksWithMediaType:AVMediaTypeVideo completionHandler:^(NSArray<AVAssetTrack *> *tracks,NSError *nativeError){if(!nativeError&&!asset.hasProtectedContent)for(AVAssetTrack *track in tracks){double duration=CMTimeGetSeconds(track.timeRange.duration);CGSize size=track.naturalSize;if(isfinite(duration)&&duration>0&&isfinite(size.width)&&isfinite(size.height)&&size.width>0&&size.height>0)video=YES;}dispatch_semaphore_signal(probed);}];dispatch_semaphore_wait(probed,DISPATCH_TIME_FOREVER);
  if(![task check:error])return NO;if(!video){*error=AlbumError(@"MEDIA_ERROR");return NO;}
  dispatch_semaphore_t authorized=dispatch_semaphore_create(0);__block PHAuthorizationStatus status=PHAuthorizationStatusNotDetermined;
  dispatch_async(dispatch_get_main_queue(),^{if(task.terminal){dispatch_semaphore_signal(authorized);return;}[PHPhotoLibrary requestAuthorizationForAccessLevel:PHAccessLevelAddOnly handler:^(PHAuthorizationStatus value){status=value;dispatch_semaphore_signal(authorized);}];});dispatch_semaphore_wait(authorized,DISPATCH_TIME_FOREVER);
  if(![task check:error])return NO;if(status!=PHAuthorizationStatusAuthorized){*error=AlbumError(@"PERMISSION_DENIED");return NO;}
  if(![self scratchIdentity:task]){*error=AlbumError(@"MEDIA_ERROR");return NO;}
  dispatch_semaphore_t completed=dispatch_semaphore_create(0);__block BOOL saved=NO,created=NO;
  [PHPhotoLibrary.sharedPhotoLibrary performChanges:^{if(!task.terminal){PHAssetCreationRequest *request=[PHAssetCreationRequest creationRequestForAsset];created=request!=nil;PHAssetResourceCreationOptions *options=[PHAssetResourceCreationOptions new];options.shouldMoveFile=NO;options.originalFilename=task.scratch.lastPathComponent;[request addResourceWithType:PHAssetResourceTypeVideo fileURL:task.scratch options:options];}} completionHandler:^(BOOL success,__unused NSError *nativeError){saved=success;dispatch_semaphore_signal(completed);}];dispatch_semaphore_wait(completed,DISPATCH_TIME_FOREVER);
  if(![task check:error])return NO;if(!saved||!created||![self scratchIdentity:task]){*error=AlbumError(@"MEDIA_ERROR");return NO;}return YES;
}
- (BOOL)scratchIdentity:(MizarAlbumTask *)task{struct stat current;return task.scratchCreated&&lstat(task.scratch.fileSystemRepresentation,&current)==0&&S_ISREG(current.st_mode)&&current.st_nlink==1&&(unsigned long long)current.st_dev==task.scratchDevice&&(unsigned long long)current.st_ino==task.scratchInode&&(unsigned long long)current.st_size==task.scratchSize;}
- (void)finish:(MizarAlbumTask *)task saved:(BOOL)saved error:(NSError *)error{
  [task.timer invalidate];task.timer=nil;NSError *expired=nil;if(!task.terminal&&![task check:&expired])error=expired;
  // Exact phase flags prevent a retry from decrementing a different file user.
  if(!task.unknown){@try{BOOL borrowed=task.borrowed;if(![self.files albumEndFile:task.sourceID borrowed:&borrowed])task.unknown=YES;task.borrowed=borrowed;}@catch(__unused NSException *exception){task.unknown=YES;}}
  if(!task.unknown&&task.scratchBorrowed){@try{BOOL borrowed=task.scratchBorrowed;if(![self.files albumEndFile:task.scratchID borrowed:&borrowed])task.unknown=YES;task.scratchBorrowed=borrowed;}@catch(__unused NSException *exception){task.unknown=YES;}}
  if(!task.unknown&&task.reserved){@try{if(![self.files albumRetireFile:task.scratchID url:task.scratch created:task.scratchCreated device:task.scratchDevice inode:task.scratchInode])task.unknown=YES;}@catch(__unused NSException *exception){task.unknown=YES;}}
  if(task.unknown)error=AlbumError(@"MEDIA_ERROR");else{if(AlbumPhysical==task)AlbumPhysical=nil;if(self.pending==task)self.pending=nil;task.owner=nil;task.files=nil;}
  if(task.terminal)return;task.terminal=YES;AlbumReply(task.reply,!self.disposed&&!error&&saved?@{@"data":@{@"saved":@YES}}:AlbumFailure(error.userInfo[@"code"]?:@"CANCELLED"));
  // Publication can be irreversible; do not delete/pretend rollback of Photos.
}
- (void)dispose{self.disposed=YES;if(self.pending)[self cancel:self.pending code:@"CANCELLED"];}
@end
