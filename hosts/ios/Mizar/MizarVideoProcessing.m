#import "MizarVideoProcessing.h"
#import <AVFoundation/AVFoundation.h>
#import <ImageIO/ImageIO.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <math.h>

static const unsigned long long VPLimit=52428800;
static NSError *VPError(NSString *code){return [NSError errorWithDomain:code code:1 userInfo:@{NSLocalizedDescriptionKey:@"Owned video processing did not complete"}];}
static void VPReply(void(^reply)(NSDictionary *),NSDictionary *value){@try{reply(value);}@catch(__unused NSException *ignored){}}
static NSDictionary *VPFailure(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Owned video operation failed; unresolved cleanup remains owned"}};}
static BOOL VPKeys(NSDictionary *args,NSArray *keys){if(![args isKindOfClass:NSDictionary.class])return NO;for(id key in args)if(![keys containsObject:key])return NO;return YES;}
static BOOL VPNumber(id n,double low,double high,BOOL integer){return [n isKindOfClass:NSNumber.class]&&CFGetTypeID((__bridge CFTypeRef)n)!=CFBooleanGetTypeID()&&isfinite([n doubleValue])&&[n doubleValue]>=low&&[n doubleValue]<=high&&(!integer||floor([n doubleValue])==[n doubleValue]);}
static BOOL VPId(id value){return [value isKindOfClass:NSString.class]&&[value length]>0&&[value length]<=256&&[value rangeOfCharacterFromSet:[[NSCharacterSet characterSetWithCharactersInString:@"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.:-"]invertedSet]].location==NSNotFound;}
@class MizarVideoProcessing;
@interface VPJob:NSObject
@property(nonatomic,strong) MizarVideoProcessing *owner;
@property(nonatomic,strong) id<MizarPixelFiles> files;
@property(nonatomic,copy) NSString *requestId,*action,*lease,*outputId;
@property(nonatomic,strong) NSURL *source,*output;
@property(nonatomic,copy) NSDictionary *args;
@property(nonatomic,copy) void(^reply)(NSDictionary *);
@property(nonatomic,strong) NSTimer *timer;
@property(nonatomic,strong) AVURLAsset *asset;
@property(nonatomic,strong) AVAssetExportSession *encoder;
@property(nonatomic,strong) AVAssetImageGenerator *generator;
@property(atomic,assign) BOOL cancelled,unknown;
@property(nonatomic,assign) BOOL finished,reserved;
@property(nonatomic,assign) NSTimeInterval deadline;
@property(nonatomic,assign) unsigned long long size;
@end
@implementation VPJob @end
static VPJob *VPPhysical; // Main queue: one actual job, including cancel/cleanup.
@interface MizarVideoProcessing()
@property(nonatomic,weak) id<MizarPixelFiles> files;
@property(atomic,assign) BOOL disposed;
@end
@implementation MizarVideoProcessing
- (instancetype)initWithFiles:(id<MizarPixelFiles>)files{if((self=[super init]))self.files=files;return self;}
+ (BOOL)handles:(NSString *)action{return [@[@"getVideoInfo",@"getVideoThumbnail",@"compressVideo",@"cancelVideoProcessing"]containsObject:action];}
- (NSError *)check:(VPJob *)job{if(job&&NSProcessInfo.processInfo.systemUptime>=job.deadline)return VPError(@"TIMEOUT");if(self.disposed||![self.files pixelActive]||job.cancelled)return VPError(@"CANCELLED");return nil;}
- (void)cancel:(VPJob *)job{job.cancelled=YES;[job.asset cancelLoading];[job.generator cancelAllCGImageGeneration];[job.encoder cancelExport];}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];});return;}VPJob *job=nil;@try{
  if([action isEqual:@"cancelVideoProcessing"]){if(!VPKeys(args,@[@"requestId"])||!VPId(args[@"requestId"])){VPReply(reply,VPFailure(@"INVALID_ARGUMENT"));return;}BOOL requested=VPPhysical.owner==self&&[VPPhysical.requestId isEqual:args[@"requestId"]];if(requested)[self cancel:VPPhysical];VPReply(reply,@{@"data":@{@"requested":@(requested)}});return;}
  NSError *error=[self check:nil];if(error){VPReply(reply,VPFailure(error.domain));return;}BOOL image=[action isEqual:@"getVideoThumbnail"],compress=[action isEqual:@"compressVideo"];
  NSArray *keys=image?@[@"fileId",@"requestId",@"timeout",@"time",@"maxWidth",@"maxHeight",@"quality"]:compress?@[@"fileId",@"requestId",@"timeout",@"quality",@"maxInputBytes"]:@[@"fileId",@"requestId",@"timeout"];
  NSNumber *timeout=args[@"timeout"]?:@(compress?120000:30000);
  NSNumber *inputLimit=compress ? args[@"maxInputBytes"] ?: @(VPLimit) : @(VPLimit);
  if(!VPNumber(inputLimit,1,100*1024*1024,YES)){VPReply(reply,VPFailure(@"INVALID_ARGUMENT"));return;}
  if((!image&&!compress&&![action isEqual:@"getVideoInfo"])||!VPKeys(args,keys)||!VPId(args[@"fileId"])||!VPId(args[@"requestId"])||!VPNumber(timeout,1,600000,YES)||(image&&(!VPNumber(args[@"time"]?:@0,0,86400,NO)||!VPNumber(args[@"maxWidth"]?:@512,1,1024,YES)||!VPNumber(args[@"maxHeight"]?:@512,1,1024,YES)||!VPNumber(args[@"quality"]?:@85,1,100,YES)))||(compress&&args[@"quality"]&&![@[@"low",@"medium"]containsObject:args[@"quality"]])){VPReply(reply,VPFailure(@"INVALID_ARGUMENT"));return;}
  if(VPPhysical){VPReply(reply,VPFailure(@"RESOURCE_EXHAUSTED"));return;}job=[VPJob new];job.owner=self;job.files=self.files;job.action=action;job.args=[args copy];job.requestId=args[@"requestId"];job.reply=reply;job.deadline=NSProcessInfo.processInfo.systemUptime+timeout.doubleValue/1000;VPPhysical=job;
  NSDictionary *lease=[job.files pixelAcquireFile:args[@"fileId"]];job.lease=lease[@"token"];job.source=lease[@"url"];struct stat stat;if(!VPId(job.lease)||!job.source.isFileURL||lstat(job.source.fileSystemRepresentation,&stat)!=0||!S_ISREG(stat.st_mode)||stat.st_nlink!=1||stat.st_size<1||stat.st_size>(off_t)inputLimit.unsignedLongLongValue){[self finish:job result:nil error:VPError(@"INVALID_ARGUMENT")];return;}job.size=stat.st_size;
  __weak VPJob *weak=job;job.timer=[NSTimer scheduledTimerWithTimeInterval:timeout.doubleValue/1000 repeats:NO block:^(__unused NSTimer *timer){VPJob *current=weak;if(current)[self cancel:current];}];VPJob *work=job;
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0),^{@autoreleasepool{NSError *failure=nil;NSDictionary *result=nil;@try{work.asset=[AVURLAsset URLAssetWithURL:work.source options:@{AVURLAssetPreferPreciseDurationAndTimingKey:@YES}];NSDictionary *info=[self info:work asset:work.asset size:work.size error:&failure];if(info&&!failure){if(image)result=[self thumbnail:work info:info error:&failure];else if(compress)result=[self compress:work info:info error:&failure];else result=info;}}@catch(__unused NSException *e){failure=VPError(@"MEDIA_ERROR");}work.generator=nil;work.encoder=nil;work.asset=nil;dispatch_async(dispatch_get_main_queue(),^{[self finish:work result:result error:failure];});}});
}@catch(__unused NSException *e){if(job)[self finish:job result:nil error:VPError(@"MEDIA_ERROR")];else VPReply(reply,VPFailure(@"INVALID_ARGUMENT"));}}
- (NSDictionary *)info:(VPJob *)job asset:(AVURLAsset *)asset size:(unsigned long long)size error:(NSError **)error{
  *error=[self check:job];if(*error)return nil;dispatch_semaphore_t latch=dispatch_semaphore_create(0);NSArray *keys=@[@"tracks",@"duration",@"playable"];
  [asset loadValuesAsynchronouslyForKeys:keys completionHandler:^{dispatch_semaphore_signal(latch);}];
  while(dispatch_semaphore_wait(latch,dispatch_time(DISPATCH_TIME_NOW,100*NSEC_PER_MSEC))!=0){if([self check:job])[asset cancelLoading];} // Wait for actual load completion after cancellation.
  *error=[self check:job];if(*error)return nil;for(NSString *key in keys){NSError *e=nil;if([asset statusOfValueForKey:key error:&e]!=AVKeyValueStatusLoaded){*error=VPError(@"MEDIA_ERROR");return nil;}}
  AVAssetTrack *track=[asset tracksWithMediaType:AVMediaTypeVideo].firstObject;double duration=CMTimeGetSeconds(asset.duration);CGSize encoded=track.naturalSize;CGAffineTransform transform=track.preferredTransform;NSInteger orientation=(NSInteger)llround(atan2(transform.b,transform.a)*180/M_PI);orientation=(orientation%360+360)%360;
  NSInteger w=(NSInteger)llround(fabs(encoded.width)),h=(NSInteger)llround(fabs(encoded.height));if(!track||!asset.playable||!isfinite(duration)||duration<=0||duration>86400||w<=0||h<=0||w>8192||h>8192||(long long)w*h>24000000||![@[@0,@90,@180,@270]containsObject:@(orientation)]){*error=VPError(@"UNSUPPORTED");return nil;}
  BOOL swap=orientation==90||orientation==270;NSString *mime=nil;int descriptor=open(asset.URL.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);uint8_t header[16]={0};ssize_t count=descriptor>=0?read(descriptor,header,sizeof(header)):-1;if(descriptor>=0&&close(descriptor)!=0){job.unknown=YES;*error=VPError(@"MEDIA_ERROR");return nil;}
  if(count>=12&&memcmp(header+4,"ftyp",4)==0){mime=memcmp(header+8,"qt  ",4)==0?@"video/quicktime":@"video/mp4";}else if(count>=8&&(memcmp(header+4,"moov",4)==0||memcmp(header+4,"mdat",4)==0||memcmp(header+4,"wide",4)==0))mime=@"video/quicktime";if(!mime){*error=VPError(@"UNSUPPORTED");return nil;}
  return @{@"width":@(swap?h:w),@"height":@(swap?w:h),@"encodedWidth":@(w),@"encodedHeight":@(h),@"orientation":@(orientation),@"duration":@(duration),@"size":@(size),@"mimeType":mime,@"hasAudio":@([asset tracksWithMediaType:AVMediaTypeAudio].count>0)};
}
- (BOOL)reserve:(VPJob *)job image:(BOOL)image error:(NSError **)error{job.outputId=NSUUID.UUID.UUIDString.lowercaseString;job.output=[[job.files ownedMediaDirectory]URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-media-%@.%@",job.outputId,image?@"jpg":@"mp4"]];__block BOOL ok=NO;dispatch_sync(dispatch_get_main_queue(),^{ok=[job.files pixelReserveFile:job.outputId maximum:image?4194304:VPLimit];});job.reserved=ok;if(!ok)*error=VPError(@"RESOURCE_EXHAUSTED");return ok;}
- (NSDictionary *)thumbnail:(VPJob *)job info:(NSDictionary *)info error:(NSError **)error{double time=[job.args[@"time"]?:@0 doubleValue];if(time>=[info[@"duration"]doubleValue]){*error=VPError(@"INVALID_ARGUMENT");return nil;}*error=[self check:job];if(*error)return nil;
  job.generator=[[AVAssetImageGenerator alloc]initWithAsset:job.asset];job.generator.appliesPreferredTrackTransform=YES;job.generator.maximumSize=CGSizeMake([job.args[@"maxWidth"]?:@512 doubleValue],[job.args[@"maxHeight"]?:@512 doubleValue]);NSError *native=nil;CGImageRef frame=[job.generator copyCGImageAtTime:CMTimeMakeWithSeconds(time,600000) actualTime:NULL error:&native];if(!frame){*error=VPError(@"MEDIA_ERROR");return nil;}
  NSDictionary *result=nil;@try{*error=[self check:job];if(*error)return nil;size_t w=CGImageGetWidth(frame),h=CGImageGetHeight(frame);if(w<1||h<1||w>1024||h>1024){*error=VPError(@"RESOURCE_EXHAUSTED");return nil;}NSMutableData *data=[NSMutableData data];CGImageDestinationRef jpeg=CGImageDestinationCreateWithData((__bridge CFMutableDataRef)data,CFSTR("public.jpeg"),1,NULL);if(!jpeg){*error=VPError(@"MEDIA_ERROR");return nil;}CGImageDestinationAddImage(jpeg,frame,(__bridge CFDictionaryRef)@{(id)kCGImageDestinationLossyCompressionQuality:@([job.args[@"quality"]?:@85 doubleValue]/100)});BOOL encoded=CGImageDestinationFinalize(jpeg);CFRelease(jpeg);if(!encoded||data.length<1||data.length>4194304){*error=VPError(@"RESOURCE_EXHAUSTED");return nil;}if(![self reserve:job image:YES error:error])return nil;int fd=open(job.output.fileSystemRepresentation,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW,0600);if(fd<0){*error=VPError(@"MEDIA_ERROR");return nil;}NSUInteger offset=0;while(offset<data.length&&!(*error=[self check:job])){ssize_t count=write(fd,(const uint8_t *)data.bytes+offset,data.length-offset);if(count<=0){*error=VPError(@"MEDIA_ERROR");break;}offset+=count;}if(fsync(fd)!=0)*error=VPError(@"MEDIA_ERROR");if(close(fd)!=0){job.unknown=YES;*error=VPError(@"MEDIA_ERROR");}if(*error)return nil;result=@{@"id":job.outputId,@"path":job.output.absoluteString,@"name":job.output.lastPathComponent,@"size":@(data.length),@"type":@"image",@"mimeType":@"image/jpeg",@"width":@(w),@"height":@(h)};
  }@finally{CGImageRelease(frame);job.generator=nil;}return result;
}
- (NSDictionary *)compress:(VPJob *)job info:(NSDictionary *)info error:(NSError **)error{if([info[@"duration"]doubleValue]>600){*error=VPError(@"RESOURCE_EXHAUSTED");return nil;}if(![self reserve:job image:NO error:error])return nil;
  NSString *preset=[job.args[@"quality"]isEqual:@"low"]?AVAssetExportPresetLowQuality:AVAssetExportPresetMediumQuality;job.encoder=[[AVAssetExportSession alloc]initWithAsset:job.asset presetName:preset];if(!job.encoder||![job.encoder.supportedFileTypes containsObject:AVFileTypeMPEG4]){*error=VPError(@"UNSUPPORTED");return nil;}job.encoder.outputURL=job.output;job.encoder.outputFileType=AVFileTypeMPEG4;job.encoder.shouldOptimizeForNetworkUse=YES;
  dispatch_semaphore_t latch=dispatch_semaphore_create(0);[job.encoder exportAsynchronouslyWithCompletionHandler:^{dispatch_semaphore_signal(latch);}];while(dispatch_semaphore_wait(latch,dispatch_time(DISPATCH_TIME_NOW,100*NSEC_PER_MSEC))!=0){if([self check:job])[job.encoder cancelExport];}
  *error=[self check:job];if(*error)return nil;if(job.encoder.status!=AVAssetExportSessionStatusCompleted){*error=VPError(@"MEDIA_ERROR");return nil;}struct stat output;if(lstat(job.output.fileSystemRepresentation,&output)!=0||!S_ISREG(output.st_mode)||output.st_nlink!=1||output.st_size<1||output.st_size>(off_t)VPLimit){*error=VPError(@"RESOURCE_EXHAUSTED");return nil;}
  AVURLAsset *asset=[AVURLAsset URLAssetWithURL:job.output options:@{AVURLAssetPreferPreciseDurationAndTimingKey:@YES}];NSDictionary *actual=[self info:job asset:asset size:output.st_size error:error];if(!actual)return nil;AVAssetTrack *track=[asset tracksWithMediaType:AVMediaTypeVideo].firstObject;for(id description in track.formatDescriptions){if(CMFormatDescriptionGetMediaSubType((__bridge CMFormatDescriptionRef)description)!=kCMVideoCodecType_H264){*error=VPError(@"UNSUPPORTED");return nil;}}for(AVAssetTrack *audio in [asset tracksWithMediaType:AVMediaTypeAudio])for(id description in audio.formatDescriptions){if(CMFormatDescriptionGetMediaSubType((__bridge CMFormatDescriptionRef)description)!=kAudioFormatMPEG4AAC){*error=VPError(@"UNSUPPORTED");return nil;}}if([actual[@"duration"]doubleValue]>600){*error=VPError(@"MEDIA_ERROR");return nil;}
  return @{@"id":job.outputId,@"path":job.output.absoluteString,@"name":job.output.lastPathComponent,@"size":@(output.st_size),@"type":@"video",@"mimeType":@"video/mp4",@"width":actual[@"width"],@"height":actual[@"height"],@"duration":actual[@"duration"],@"compressed":@YES};
}
- (void)finish:(VPJob *)job result:(NSDictionary *)result error:(NSError *)error{if(job.finished)return;job.finished=YES;[job.timer invalidate];error=[self check:job]?:error;BOOL clean=!job.unknown;
  if(clean&&job.lease){@try{clean=[job.files pixelReleaseLease:job.lease];if(clean)job.lease=nil;}@catch(__unused NSException *e){clean=NO;}}if(!clean)error=VPError(@"MEDIA_ERROR");
  if(!error&&job.reserved){@try{if([job.files pixelRegisterFile:job.outputId url:job.output])job.reserved=NO;else error=VPError(@"MEDIA_ERROR");}@catch(__unused NSException *e){error=VPError(@"MEDIA_ERROR");}}
  if(job.reserved&&clean){@try{if([job.files pixelDiscardFile:job.outputId url:job.output])job.reserved=NO;else clean=NO;}@catch(__unused NSException *e){clean=NO;}}if(!clean)error=VPError(@"MEDIA_ERROR");if(clean&&VPPhysical==job)VPPhysical=nil;VPReply(job.reply,error?VPFailure(error.domain):@{@"data":result?:NSNull.null});
}
- (void)dispose{if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self dispose];});return;}self.disposed=YES;if(VPPhysical.owner==self)[self cancel:VPPhysical];}
@end
