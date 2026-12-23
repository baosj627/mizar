#import "MizarManagedFileWriter.h"
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
static NSDictionary *MWError(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Managed file bytes could not be retained."}};}
@class MizarManagedFileWriter;
@interface MizarManagedWriteJob:NSObject
@property(nonatomic,strong)id<MizarImageFiles> files;
@property(nonatomic,strong)MizarManagedFileWriter *writer;
@property(nonatomic,strong)NSURL *directory;
@property(nonatomic,strong)NSURL *output;
@property(nonatomic,copy)NSString *identifier;
@property(nonatomic,assign)int fd;
@property(nonatomic,assign)BOOL closeTaken;
@property(nonatomic,assign)BOOL unknown;
@end
@implementation MizarManagedWriteJob
- (instancetype)init{if((self=[super init]))self.fd=-1;return self;}
@end
static NSMutableSet<MizarManagedWriteJob *> *MWPhysical;
static BOOL MWAcquire(MizarManagedWriteJob *job){@synchronized(MizarManagedFileWriter.class){if(!MWPhysical)MWPhysical=[NSMutableSet new];NSUInteger same=0;for(MizarManagedWriteJob *current in MWPhysical)if([current.directory isEqual:job.directory])same++;if(same>=4||MWPhysical.count>=32)return NO;[MWPhysical addObject:job];return YES;}}
static void MWRelease(MizarManagedWriteJob *job){@synchronized(MizarManagedFileWriter.class){[MWPhysical removeObject:job];}}
@interface MizarManagedFileWriter()
@property(nonatomic,weak) id<MizarImageFiles> files;
@property(nonatomic,copy) BOOL(^commit)(NSString *,NSURL *);
@property(nonatomic,copy) BOOL(^discard)(NSString *,NSURL *);
@property(nonatomic,copy) BOOL(^active)(void);
@property(atomic,assign) BOOL disposed;
@property(nonatomic,assign) NSUInteger pending;
@end
@implementation MizarManagedFileWriter
- (instancetype)initWithFiles:(id<MizarImageFiles>)files commit:(BOOL(^)(NSString *,NSURL *))commit active:(BOOL(^)(void))active{if((self=[super init])){self.files=files;self.commit=commit;self.active=active;}return self;}
- (instancetype)initWithFiles:(id<MizarImageFiles>)files commit:(BOOL(^)(NSString *,NSURL *))commit discard:(BOOL(^)(NSString *,NSURL *))discard active:(BOOL(^)(void))active{if((self=[self initWithFiles:files commit:commit active:active]))self.discard=discard;return self;}
- (BOOL)alive{return !self.disposed && self.active && self.active();}
- (void)invoke:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  if(![args isKindOfClass:NSDictionary.class]||args.count!=2||![args[@"encoding"] isEqual:@"base64"]||![args[@"data"] isKindOfClass:NSString.class]){reply(MWError(@"INVALID_ARGUMENT"));return;}
  NSString *encoded=args[@"data"];if(encoded.length>2796204){reply(MWError(@"RESOURCE_EXHAUSTED"));return;}
  NSData *decoded=[[NSData alloc]initWithBase64EncodedString:encoded options:0];if(!decoded||![[decoded base64EncodedStringWithOptions:0] isEqual:encoded]){reply(MWError(@"INVALID_ARGUMENT"));return;}if(decoded.length>2097152){reply(MWError(@"RESOURCE_EXHAUSTED"));return;}
  if(!self.alive){reply(MWError(@"CANCELLED"));return;}if(self.pending>=4){reply(MWError(@"RESOURCE_EXHAUSTED"));return;}
  id<MizarImageFiles> files=self.files;NSString *identifier=NSUUID.UUID.UUIDString;NSURL *directory=[files ownedMediaDirectory];if(!directory.isFileURL){reply(MWError(@"MEDIA_ERROR"));return;}
  NSURL *output=[directory URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-document-%@.bin",identifier]];
  MizarManagedWriteJob *job=[MizarManagedWriteJob new];job.files=files;job.writer=self;job.directory=directory;job.output=output;job.identifier=identifier;
  if(!MWAcquire(job)){reply(MWError(@"RESOURCE_EXHAUSTED"));return;}
  if(![files imageReserveFile:identifier maximum:decoded.length]){MWRelease(job);reply(MWError(self.alive?@"RESOURCE_EXHAUSTED":@"CANCELLED"));return;}self.pending++;NSMutableData *bytes=[decoded mutableCopy];
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0),^{
    NSString *error=nil;int fd=-1;@try{
      if(!self.alive)error=@"CANCELLED";
      else {fd=open(output.fileSystemRepresentation,O_CREAT|O_EXCL|O_WRONLY|O_NOFOLLOW,0600);job.fd=fd;if(fd<0)error=@"MEDIA_ERROR";}
      NSUInteger offset=0;while(!error&&offset<bytes.length){if(!self.alive){error=@"CANCELLED";break;}ssize_t count=write(fd,(const uint8_t *)bytes.bytes+offset,MIN((NSUInteger)65536,bytes.length-offset));if(count<0&&errno==EINTR)continue;if(count<=0||count>(ssize_t)(bytes.length-offset)){error=@"MEDIA_ERROR";break;}offset+=(NSUInteger)count;}
      if(!error&&fsync(fd)!=0)error=@"MEDIA_ERROR";
    }@catch(__unused NSException *failure){error=@"MEDIA_ERROR";}@finally{
      if(fd>=0&&!job.closeTaken){job.closeTaken=YES;if(close(fd)!=0){job.unknown=YES;error=@"MEDIA_ERROR";}else job.fd=-1;}
      if(bytes.length)memset(bytes.mutableBytes,0,bytes.length);
    }
    dispatch_async(dispatch_get_main_queue(),^{
      // close may already have released/reused this number before returning an
      // error. Keep the original job strong; never close/discard/commit again.
      if(job.unknown){reply(MWError(@"MEDIA_ERROR"));return;}
      NSString *code=error;@try{
        NSDictionary *attributes=[NSFileManager.defaultManager attributesOfItemAtPath:output.path error:NULL];
        if(!self.alive)code=@"CANCELLED";if(!code&&(!attributes||![attributes[NSFileType] isEqual:NSFileTypeRegular]||[attributes fileSize]!=decoded.length||!self.commit(identifier,output)))code=self.alive?@"MEDIA_ERROR":@"CANCELLED";
        if(code&&(!self.discard||!self.discard(identifier,output))){job.unknown=YES;code=@"MEDIA_ERROR";}
      }@catch(__unused NSException *failure){job.unknown=YES;code=@"MEDIA_ERROR";}
      if(!job.unknown){self.pending--;MWRelease(job);}
      if(code){reply(MWError(code));return;}
      reply(@{@"data":@{@"id":identifier,@"path":output.absoluteString,@"size":@(decoded.length)}});
    });
  });
}
- (void)dispose{self.disposed=YES;}
@end
