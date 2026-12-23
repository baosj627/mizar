#import "MizarEditorAssets.h"
#import <ImageIO/ImageIO.h>
#import <fcntl.h>
#import <sys/stat.h>
#import <unistd.h>
#import <errno.h>
static const NSUInteger ImageLimit=8388608,PoolLimit=33554432,PoolCount=8;
static NSDictionary *EAError(NSString *code){return @{ @"error":@{@"code":code,@"message":@"Immutable editor image or cleanup did not complete."},@"data":NSNull.null};}
static BOOL EASame(struct stat a,struct stat b){return S_ISREG(a.st_mode)&&S_ISREG(b.st_mode)&&a.st_nlink==1&&b.st_nlink==1&&a.st_dev==b.st_dev&&a.st_ino==b.st_ino&&a.st_size==b.st_size;}
static BOOL EAIdentity(struct stat a,struct stat b){return S_ISREG(a.st_mode)&&S_ISREG(b.st_mode)&&a.st_nlink==1&&b.st_nlink==1&&a.st_dev==b.st_dev&&a.st_ino==b.st_ino;}
@interface EAAsset:NSObject
@property(nonatomic,copy)NSString *identifier,*resource,*mime,*lease;
@property(nonatomic,strong)NSURL *url;
@property(nonatomic,assign)NSUInteger size,width,height,readers;
@property(nonatomic,assign)BOOL unknown;
@property(nonatomic,assign)struct stat identity;
- (NSDictionary *)metadata;
@end
@implementation EAAsset
- (NSDictionary *)metadata{return @{@"assetId":self.identifier,@"mimeType":self.mime,@"size":@(self.size),@"width":@(self.width),@"height":@(self.height)};}
@end
@interface EAJob:NSObject
@property(nonatomic,copy)NSString *resource,*identifier,*sourceToken;
@property(nonatomic,strong)NSURL *source,*output;
@property(nonatomic,copy)BOOL(^alive)(void);
@property(nonatomic,copy)void(^reply)(NSDictionary *);
@property(nonatomic,assign)BOOL reserved,unknown;
@property(nonatomic,assign)BOOL outputCreated;
@property(nonatomic,assign)struct stat outputIdentity;
@property(nonatomic,assign)int input,outputFD;
@property(nonatomic,assign)NSTimeInterval deadline;
@end
@implementation EAJob @end
@interface MizarEditorAssets()
@property(nonatomic,strong)id<MizarPixelFiles> files;
@property(nonatomic,strong)NSMutableDictionary<NSString *,EAAsset *> *assets;
@property(nonatomic,strong)NSMutableDictionary<NSString *,NSMutableSet<NSString *> *> *bindings;
@property(nonatomic,strong)NSMutableSet<EAJob *> *unknownJobs;
@property(nonatomic,strong)NSMutableSet<MizarEditorAssetReader *> *readers;
@property(nonatomic,assign)NSUInteger charged;
@property(nonatomic,assign)BOOL preparing;
@property(atomic,assign)BOOL disposed;
- (void)finishedReader:(MizarEditorAssetReader *)reader asset:(EAAsset *)asset settled:(BOOL)settled;
- (void)retireAll;
@end
@interface MizarEditorAssetReader()
@property(nonatomic,strong)MizarEditorAssets *owner;
@property(nonatomic,strong)EAAsset *asset;
@property(nonatomic,assign)int descriptor;
@property(nonatomic,assign)NSUInteger remaining;
@property(nonatomic,assign)BOOL settled,unknown;
@end
@implementation MizarEditorAssetReader
- (NSString *)mimeType{return self.asset.mime;}
- (NSUInteger)size{return self.asset.size;}
- (NSInteger)read:(void *)bytes maximum:(NSUInteger)maximum{@synchronized(self){if(self.settled||self.unknown)return -1;if(!self.remaining)return 0;ssize_t count;do{count=read(self.descriptor,bytes,MIN(MIN(maximum,32768),self.remaining));}while(count<0&&errno==EINTR);if(count<=0)return -1;self.remaining-=(NSUInteger)count;return count;}}
- (BOOL)close{BOOL settled;MizarEditorAssets *owner;EAAsset *asset;@synchronized(self){if(self.settled)return YES;if(self.unknown)return NO;settled=close(self.descriptor)==0;if(settled){self.settled=YES;self.descriptor=-1;}else self.unknown=YES;owner=self.owner;asset=self.asset;}
  // The original media owner/token tables are main-queue scoped. Physical FD
  // close precedes this exact settlement, but its source lease is not repaid
  // from a scheme worker or ahead of the original owner's acknowledgement.
  void(^finish)(void)=^{[owner finishedReader:self asset:asset settled:settled];};if(NSThread.isMainThread)finish();else dispatch_sync(dispatch_get_main_queue(),finish);if(settled)self.owner=nil;return settled;}
@end
@implementation MizarEditorAssets
- (instancetype)initWithFiles:(id<MizarPixelFiles>)files{if((self=[super init])){_files=files;_assets=[NSMutableDictionary new];_bindings=[NSMutableDictionary new];_unknownJobs=[NSMutableSet new];_readers=[NSMutableSet new];}return self;}
- (BOOL)check:(EAJob *)job code:(NSString **)code{if(self.disposed||!job.alive()){*code=@"CANCELLED";return NO;}if(NSProcessInfo.processInfo.systemUptime>=job.deadline){*code=@"TIMEOUT";return NO;}return YES;}
- (void)prepare:(NSString *)fileId alive:(BOOL(^)(void))alive reply:(void(^)(NSDictionary *))reply{
  @synchronized(self){if(self.disposed||![self.files pixelActive]||!alive()){reply(EAError(@"CANCELLED"));return;}if(self.preparing||self.assets.count+self.unknownJobs.count>=PoolCount||self.charged+ImageLimit>PoolLimit){reply(EAError(@"RESOURCE_EXHAUSTED"));return;}
    NSURL *directory=[self.files ownedMediaDirectory];if(!directory.isFileURL||!directory.path.isAbsolutePath){reply(EAError(@"MEDIA_ERROR"));return;}
    NSDictionary *source=[self.files pixelAcquireFile:fileId];if(!source){reply(EAError(@"INVALID_ARGUMENT"));return;}
    EAJob *job=[EAJob new];job.resource=NSUUID.UUID.UUIDString.lowercaseString;job.identifier=[@"editor-asset-" stringByAppendingString:[NSUUID.UUID.UUIDString.lowercaseString stringByReplacingOccurrencesOfString:@"-" withString:@""]];job.source=source[@"url"];job.sourceToken=source[@"token"];job.alive=alive;job.reply=reply;job.input=-1;job.outputFD=-1;job.deadline=NSProcessInfo.processInfo.systemUptime+15;job.output=[directory URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-editor-%@.image",job.resource]];self.preparing=YES;self.charged+=ImageLimit;
    job.reserved=[self.files pixelReserveFile:job.resource maximum:ImageLimit];if(!job.reserved){[self finish:job value:nil code:@"RESOURCE_EXHAUSTED"];return;}
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0),^{@autoreleasepool{NSString *code=nil;EAAsset *value=[self copy:job code:&code];dispatch_async(dispatch_get_main_queue(),^{[self finish:job value:value code:code];});}});
  }
}
- (EAAsset *)copy:(EAJob *)job code:(NSString **)code{
  struct stat expected={0},opened={0},destination={0};uint8_t bytes[32768];EAAsset *asset=nil;
  if(![self check:job code:code])return nil;
  if(lstat(job.source.fileSystemRepresentation,&expected)||!S_ISREG(expected.st_mode)||expected.st_nlink!=1||expected.st_size<1||expected.st_size>ImageLimit){*code=expected.st_size>ImageLimit?@"RESOURCE_EXHAUSTED":@"MEDIA_ERROR";return nil;}
  job.input=open(job.source.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);if(job.input<0||fstat(job.input,&opened)||!EASame(expected,opened)){*code=@"MEDIA_ERROR";goto end;}
  job.outputFD=open(job.output.fileSystemRepresentation,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW,0600);if(job.outputFD<0){*code=@"MEDIA_ERROR";goto end;}
  job.outputCreated=YES;if(fstat(job.outputFD,&destination)||!S_ISREG(destination.st_mode)||destination.st_nlink!=1||destination.st_size!=0){*code=@"MEDIA_ERROR";goto end;}job.outputIdentity=destination;
  {NSUInteger copied=0;ssize_t count;while((count=read(job.input,bytes,sizeof(bytes)))>0){if(![self check:job code:code])goto end;copied+=(NSUInteger)count;if(copied>(NSUInteger)expected.st_size){*code=@"MEDIA_ERROR";goto end;}ssize_t offset=0;while(offset<count){ssize_t written=write(job.outputFD,bytes+offset,(size_t)(count-offset));if(written<0&&errno==EINTR)continue;if(written<=0){*code=@"MEDIA_ERROR";goto end;}offset+=written;}}
    if(count<0||copied!=(NSUInteger)expected.st_size||fstat(job.input,&opened)||!EASame(expected,opened)||fsync(job.outputFD)){*code=@"MEDIA_ERROR";goto end;}}
end:
  memset(bytes,0,sizeof(bytes));
  if(job.input>=0){if(close(job.input)==0)job.input=-1;else job.unknown=YES;}if(job.outputFD>=0){if(close(job.outputFD)==0)job.outputFD=-1;else job.unknown=YES;}
  if(*code||job.unknown)return nil;if(![self check:job code:code])return nil;
  if(lstat(job.output.fileSystemRepresentation,&destination)||!S_ISREG(destination.st_mode)||destination.st_nlink!=1||destination.st_size!=expected.st_size){*code=@"MEDIA_ERROR";return nil;}
  CGImageSourceRef source=CGImageSourceCreateWithURL((__bridge CFURLRef)job.output,(__bridge CFDictionaryRef)@{(id)kCGImageSourceShouldCache:@NO});
  if(!source){*code=@"MEDIA_ERROR";return nil;}
  NSString *type=[(__bridge NSString *)CGImageSourceGetType(source) copy];NSDictionary *metadata=CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source,0,NULL));NSUInteger width=[metadata[(id)kCGImagePropertyPixelWidth]unsignedIntegerValue],height=[metadata[(id)kCGImagePropertyPixelHeight]unsignedIntegerValue],orientation=[metadata[(id)kCGImagePropertyOrientation]?:@1 unsignedIntegerValue];
  BOOL supported=([type isEqual:@"public.png"]||[type isEqual:@"public.jpeg"])&&CGImageSourceGetCount(source)==1&&width>=1&&height>=1&&width<=4096&&height<=4096&&width*height<=16777216&&orientation>=1&&orientation<=8;CFRelease(source);
  if(!supported){*code=@"UNSUPPORTED";return nil;}if(lstat(job.output.fileSystemRepresentation,&opened)||!EASame(destination,opened)){*code=@"MEDIA_ERROR";return nil;}if(![self check:job code:code])return nil;
  asset=[EAAsset new];asset.identifier=job.identifier;asset.resource=job.resource;asset.url=job.output;asset.mime=[type isEqual:@"public.png"]?@"image/png":@"image/jpeg";asset.size=(NSUInteger)destination.st_size;asset.width=orientation>=5?height:width;asset.height=orientation>=5?width:height;asset.identity=destination;return asset;
}
- (void)finish:(EAJob *)job value:(EAAsset *)asset code:(NSString *)code{@synchronized(self){NSString *retired=nil;if(![self check:job code:&retired])code=retired;
  @try{if(job.sourceToken&&!job.unknown){if([self.files pixelReleaseLease:job.sourceToken])job.sourceToken=nil;else job.unknown=YES;}}@catch(__unused NSException *failure){job.unknown=YES;}
  if(!code&&!job.unknown&&asset){if(![self.files pixelRegisterFile:job.resource url:job.output])code=@"MEDIA_ERROR";else{NSDictionary *lease=[self.files pixelAcquireFile:job.resource];if(lease)asset.lease=lease[@"token"];else job.unknown=YES;}}
  if(code||job.unknown||!asset){if(job.reserved&&!job.unknown){struct stat current;BOOL exists=lstat(job.output.fileSystemRepresentation,&current)==0;BOOL safe=exists?job.outputCreated&&EAIdentity(current,job.outputIdentity)&&current.st_size>=0&&current.st_size<=ImageLimit:errno==ENOENT;if(!safe)job.unknown=YES;else @try{if([self.files pixelDiscardFile:job.resource url:job.output])job.reserved=NO;else job.unknown=YES;}@catch(__unused NSException *failure){job.unknown=YES;}}
    if(job.unknown)[self.unknownJobs addObject:job];else{self.charged-=ImageLimit;self.preparing=NO;}job.reply(EAError(job.unknown?@"MEDIA_ERROR":code?:@"MEDIA_ERROR"));return;}
  self.charged-=ImageLimit-asset.size;self.assets[asset.identifier]=asset;self.preparing=NO;job.reply(@{@"data":[asset metadata]});
}}
- (BOOL)bind:(NSArray<NSString *> *)ids request:(NSString *)request error:(NSString **)error{@synchronized(self){if(self.disposed){if(error)*error=@"CANCELLED";return NO;}for(NSString *identifier in ids){EAAsset *asset=self.assets[identifier];if(!asset||asset.unknown){if(error)*error=@"INVALID_ARGUMENT";return NO;}}NSMutableSet *bound=self.bindings[request];if(!bound)self.bindings[request]=bound=[NSMutableSet new];[bound addObjectsFromArray:ids];return YES;}}
- (void)unbind:(NSString *)request{@synchronized(self){[self.bindings removeObjectForKey:request];if(self.disposed)[self retireAll];}}
- (BOOL)bound:(NSString *)identifier{for(NSSet *set in self.bindings.allValues)if([set containsObject:identifier])return YES;return NO;}
- (MizarEditorAssetReader *)open:(NSString *)identifier request:(NSString *)request{@synchronized(self){EAAsset *asset=self.assets[identifier];if(self.disposed||!asset||asset.unknown||![self.bindings[request]containsObject:identifier]||self.readers.count>=16)return nil;int fd=open(asset.url.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);struct stat info;if(fd<0)return nil;BOOL invalid=fstat(fd,&info)||!EASame(info,asset.identity);if(invalid&&close(fd)==0)return nil;MizarEditorAssetReader *reader=[MizarEditorAssetReader new];reader.owner=self;reader.asset=asset;reader.descriptor=fd;reader.remaining=asset.size;asset.readers++;[self.readers addObject:reader];if(invalid){reader.unknown=YES;asset.unknown=YES;return nil;}return reader;}}
- (void)finishedReader:(MizarEditorAssetReader *)reader asset:(EAAsset *)asset settled:(BOOL)settled{@synchronized(self){if(!settled){asset.unknown=YES;return;}[self.readers removeObject:reader];asset.readers--;if(self.disposed)[self retireAll];}}
- (BOOL)retire:(NSString *)identifier{EAAsset *asset=self.assets[identifier];if(!asset)return YES;if(asset.unknown||asset.readers||[self bound:identifier])return NO;@try{if(asset.lease){if(![self.files pixelReleaseLease:asset.lease]){asset.unknown=YES;return NO;}asset.lease=nil;}if(![self.files pixelDiscardFile:asset.resource url:asset.url]){asset.unknown=YES;return NO;}[self.assets removeObjectForKey:identifier];self.charged-=asset.size;return YES;}@catch(__unused NSException *failure){asset.unknown=YES;return NO;}}
- (BOOL)releaseAssets:(NSArray<NSString *> *)ids{@synchronized(self){for(NSString *identifier in ids){EAAsset *asset=self.assets[identifier];if(asset&&(asset.unknown||asset.readers||[self bound:identifier]))return NO;}BOOL settled=YES;for(NSString *identifier in ids)settled=[self retire:identifier]&&settled;return settled;}}
- (void)retireAll{for(NSString *identifier in self.assets.allKeys)[self retire:identifier];}
- (void)dispose{@synchronized(self){self.disposed=YES;[self retireAll];}}
@end
