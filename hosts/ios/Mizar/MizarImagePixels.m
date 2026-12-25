#import "MizarImagePixels.h"
#import <CoreGraphics/CoreGraphics.h>
#import <ImageIO/ImageIO.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <math.h>
#include <stdio.h>
#if MIZAR_RUST_IMAGE
#include "../../../plugins/image-processing/rust/include/mizar_image.h"

static uint32_t PXFilterKind(NSDictionary *args) {
  NSArray *names = @[@"grayscale", @"invert", @"sepia", @"brightness", @"contrast"];
  NSString *filter = args[@"filter"];
  if (![filter isKindOfClass:NSString.class]) return 0;
  NSUInteger index = [names indexOfObject:filter];
  if (index == NSNotFound) return 0;
  NSNumber *amount = args[@"amount"];
  if (index < 3) return amount ? 0 : (uint32_t)index + 1;
  if (![amount isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)amount) == CFBooleanGetTypeID()
      || !isfinite(amount.doubleValue) || fabs(amount.doubleValue) > 1) return 0;
  return (uint32_t)index + 1;
}
#endif

static const NSUInteger PXRawLimit=2097152,PXEncodedLimit=4194304,PXPixelLimit=524288,PXEdgeLimit=4096;
static NSError *PXError(NSString *code){return [NSError errorWithDomain:code code:1 userInfo:@{NSLocalizedDescriptionKey:@"Owned native pixel I/O or cleanup did not complete."}];}
static NSDictionary *PXFailure(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Owned pixel I/O did not complete; unknown resources remain owned."}};}
static void PXReply(void(^reply)(NSDictionary *),NSDictionary *value){@try{if(reply)reply(value);}@catch(__unused NSException *ignored){}}
static BOOL PXKeys(id input,NSArray *keys){if(![input isKindOfClass:NSDictionary.class])return NO;for(id key in input)if(![keys containsObject:key])return NO;return YES;}
static BOOL PXInteger(id value,NSUInteger low,NSUInteger high){return [value isKindOfClass:NSNumber.class]&&CFGetTypeID((__bridge CFTypeRef)value)!=CFBooleanGetTypeID()&&isfinite([value doubleValue])&&[value doubleValue]==[value unsignedLongLongValue]&&[value unsignedLongLongValue]>=low&&[value unsignedLongLongValue]<=high;}
static BOOL PXIdentifier(id value){if(![value isKindOfClass:NSString.class]||[value length]<1||[value length]>256)return NO;return [value rangeOfCharacterFromSet:[[NSCharacterSet characterSetWithCharactersInString:@"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.:-"]invertedSet]].location==NSNotFound;}
static BOOL PXDimensions(size_t width,size_t height,NSError **error){if(!width||!height){*error=PXError(@"MEDIA_ERROR");return NO;}if(width>PXEdgeLimit||height>PXEdgeLimit||width*height>PXPixelLimit){*error=PXError(@"RESOURCE_EXHAUSTED");return NO;}return YES;}
static BOOL PXSame(struct stat a,struct stat b){return a.st_dev==b.st_dev&&a.st_ino==b.st_ino&&a.st_size==b.st_size;}
static uint32_t PXU32(const uint8_t *bytes){return (uint32_t)bytes[0]<<24|(uint32_t)bytes[1]<<16|(uint32_t)bytes[2]<<8|bytes[3];}
static NSString *PXContainer(NSData *data,NSError **error){const uint8_t *bytes=data.bytes;NSUInteger size=data.length;if(size<8){*error=PXError(@"UNSUPPORTED");return nil;}if(size>PXEncodedLimit){*error=PXError(@"RESOURCE_EXHAUSTED");return nil;}
  if(PXU32(bytes)==0x89504e47&&PXU32(bytes+4)==0x0d0a1a0a){NSUInteger offset=8;BOOL header=NO,end=NO;while(offset+12<=size){uint32_t count=PXU32(bytes+offset),type=PXU32(bytes+offset+4);if(count>size-offset-12||(!header&&(type!=0x49484452||count!=13))){*error=PXError(@"MEDIA_ERROR");return nil;}if(type==0x6163544c){*error=PXError(@"UNSUPPORTED");return nil;}if(!header){if(!PXDimensions(PXU32(bytes+offset+8),PXU32(bytes+offset+12),error))return nil;if(bytes[offset+16]>8){*error=PXError(@"UNSUPPORTED");return nil;}header=YES;}offset+=count+12;if(type==0x49454e44){end=count==0;break;}}if(header&&end)return @"public.png";*error=PXError(@"MEDIA_ERROR");return nil;}
  if(bytes[0]!=255||bytes[1]!=216){*error=PXError(@"UNSUPPORTED");return nil;}NSUInteger offset=2;while(offset+2<=size){if(bytes[offset++]!=255)break;while(offset<size&&bytes[offset]==255)offset++;if(offset>=size)break;unsigned marker=bytes[offset++];if(marker==0xda||marker==0xd9)return @"public.jpeg";if(marker==1||(marker>=0xd0&&marker<=0xd7))continue;if(offset+2>size)break;NSUInteger length=(NSUInteger)bytes[offset]<<8|bytes[offset+1];if(length<2||length>size-offset)break;if(marker==0xe2&&length>=6&&PXU32(bytes+offset+2)==0x4d504600){*error=PXError(@"UNSUPPORTED");return nil;}if(marker>=0xc0&&marker<=0xcf&&marker!=0xc4&&marker!=0xc8&&marker!=0xcc){if(length<8){*error=PXError(@"MEDIA_ERROR");return nil;}if(bytes[offset+2]!=8){*error=PXError(@"UNSUPPORTED");return nil;}if(!PXDimensions((NSUInteger)bytes[offset+5]<<8|bytes[offset+6],(NSUInteger)bytes[offset+3]<<8|bytes[offset+4],error))return nil;}offset+=length;}*error=PXError(@"MEDIA_ERROR");return nil;
}
static size_t PXIndex(size_t x,size_t y,size_t width,size_t height,NSUInteger orientation){size_t rawX=x,rawY=y;switch(orientation){case 2:rawX=width-1-x;break;case 3:rawX=width-1-x;rawY=height-1-y;break;case 4:rawY=height-1-y;break;case 5:rawX=y;rawY=x;break;case 6:rawX=y;rawY=height-1-x;break;case 7:rawX=width-1-y;rawY=height-1-x;break;case 8:rawX=width-1-y;rawY=x;break;default:break;}return (rawY*width+rawX)*4;}
@class MizarImagePixels;
@interface PXJob:NSObject
@property(nonatomic,strong) MizarImagePixels *owner;
@property(nonatomic,strong) id<MizarPixelFiles> files;
@property(nonatomic,copy) NSString *requestId,*action,*lease;
@property(nonatomic,strong) NSURL *source,*output;
@property(nonatomic,copy) NSString *outputId;
@property(nonatomic,copy) NSDictionary *args;
@property(nonatomic,copy) void(^reply)(NSDictionary *);
@property(nonatomic,strong) NSTimer *timer;
@property(nonatomic,assign) struct stat identity,outputIdentity;
@property(nonatomic,assign) NSTimeInterval deadline;
@property(atomic,assign) BOOL cancelled,unknown;
@property(nonatomic,assign) BOOL finished,reserved,outputBound;
@property(nonatomic,assign) int unknownDescriptor;
@property(nonatomic,strong) NSMutableData *encoded,*raw;
@end
@implementation PXJob @end
static PXJob *PXPhysical; // main queue only; strong quarantine until acknowledged cleanup/restart
@interface MizarImagePixels()
@property(nonatomic,weak) id<MizarPixelFiles> files;
@property(atomic,assign) BOOL disposed;
@end
@implementation MizarImagePixels
- (instancetype)initWithFiles:(id<MizarPixelFiles>)files{if((self=[super init]))self.files=files;return self;}
+ (BOOL)handles:(NSString *)action {
#if MIZAR_RUST_IMAGE
  if ([action isEqual:@"filterImagePixels"]) return YES;
#endif
  return [@[@"getImagePixelCapabilities",@"readImagePixels",@"writeImagePixels",@"cancelImagePixels"]containsObject:action];
}
- (BOOL)check:(PXJob *)job error:(NSError **)error{if(job&&job.deadline>0&&NSProcessInfo.processInfo.systemUptime>=job.deadline){*error=PXError(@"TIMEOUT");return NO;}if(self.disposed||![self.files pixelActive]||job.cancelled){*error=PXError(@"CANCELLED");return NO;}return YES;}
- (BOOL)releaseLease:(PXJob *)job{if(!job.lease)return YES;if(job.unknown)return NO;@try{if([job.files pixelReleaseLease:job.lease]){job.lease=nil;return YES;}}@catch(__unused NSException *ignored){}return NO;}
- (BOOL)discard:(PXJob *)job{if(!job.reserved)return YES;if(job.unknown)return NO;struct stat current;int observed=lstat(job.output.fileSystemRepresentation,&current);if(observed==0&&(!job.outputBound||!PXSame(current,job.outputIdentity)))return NO;if(observed!=0&&errno!=ENOENT)return NO;@try{if([job.files pixelDiscardFile:job.outputId url:job.output]){job.reserved=NO;return YES;}}@catch(__unused NSException *ignored){}return NO;}
- (void)retryKnown{PXJob *job=PXPhysical;if(job&&job.owner==self&&job.finished&&!job.unknown&&[self releaseLease:job]&&[self discard:job])PXPhysical=nil;}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];});return;}PXJob *job=nil;NSError *error=nil;
  @try{
    if([action isEqual:@"cancelImagePixels"]){if(!PXKeys(args,@[@"requestId"])||!PXIdentifier(args[@"requestId"]))error=PXError(@"INVALID_ARGUMENT");else{BOOL requested=PXPhysical.owner==self&&[PXPhysical.requestId isEqual:args[@"requestId"]];if(requested)PXPhysical.cancelled=YES;PXReply(reply,@{@"data":@{@"requested":@(requested)}});return;}}
    if(!error&&![self check:nil error:&error]){}
    if(!error&&[action isEqual:@"getImagePixelCapabilities"]){if(args.count||!PXKeys(args,@[]))error=PXError(@"INVALID_ARGUMENT");else{PXReply(reply,@{@"data":@{@"available":@YES,@"read":@YES,@"write":@YES,@"supportedFormats":@[@"png",@"jpeg"],@"maxBytes":@2097152,@"maxEncodedBytes":@4194304,@"maxSourcePixels":@524288,@"maxEdge":@4096,@"maxWorkingBytes":@16777216,@"pixelFormat":@"rgba8",@"alphaMode":@"straight",@"colorSpace":@"srgb",@"origin":@"top-left",@"source":@"ios-coregraphics"}});return;}}
    BOOL write=[action isEqual:@"writeImagePixels"];
    if(!error&&![MizarImagePixels handles:action])error=PXError(@"UNSUPPORTED");
    NSArray *allowed=write?@[@"fileId",@"requestId",@"width",@"height",@"rowStride",@"pixelFormat",@"alphaMode",@"colorSpace",@"origin",@"timeout"]:@[@"fileId",@"requestId",@"rect",@"timeout"];
#if MIZAR_RUST_IMAGE
    if (!error && [action isEqual:@"filterImagePixels"]) {
      allowed = @[@"fileId", @"requestId", @"width", @"height", @"filter", @"amount", @"timeout"];
      if (!PXKeys(args, allowed) || !PXFilterKind(args) || !PXInteger(args[@"width"], 1, PXEdgeLimit)
          || !PXInteger(args[@"height"], 1, PXEdgeLimit)) error = PXError(@"INVALID_ARGUMENT");
      else PXDimensions([args[@"width"] unsignedIntegerValue], [args[@"height"] unsignedIntegerValue], &error);
    }
#endif
    NSNumber *timeout=args[@"timeout"]?:@30000;
    if(!error&&(!PXKeys(args,allowed)||!PXIdentifier(args[@"fileId"])||!PXIdentifier(args[@"requestId"])||!PXInteger(timeout,1,120000)))error=PXError(@"INVALID_ARGUMENT");
    if(write&&!error){NSUInteger width=[args[@"width"]unsignedIntegerValue],height=[args[@"height"]unsignedIntegerValue],stride=[args[@"rowStride"]unsignedIntegerValue];if(!PXInteger(args[@"width"],1,4096)||!PXInteger(args[@"height"],1,4096)||!PXDimensions(width,height,&error)||!PXInteger(args[@"rowStride"],width*4,PXRawLimit)||stride%4||stride*height>PXRawLimit||![args[@"pixelFormat"]isEqual:@"rgba8"]||![args[@"alphaMode"]isEqual:@"straight"]||![args[@"colorSpace"]isEqual:@"srgb"]||![args[@"origin"]isEqual:@"top-left"])if(!error)error=PXError(@"INVALID_ARGUMENT");}
    if(!write&&!error&&args[@"rect"]){NSDictionary *rect=args[@"rect"];if(!PXKeys(rect,@[@"x",@"y",@"width",@"height"])||rect.count!=4||!PXInteger(rect[@"x"],0,4095)||!PXInteger(rect[@"y"],0,4095)||!PXInteger(rect[@"width"],1,4096)||!PXInteger(rect[@"height"],1,4096))error=PXError(@"INVALID_ARGUMENT");else PXDimensions([rect[@"width"]unsignedIntegerValue],[rect[@"height"]unsignedIntegerValue],&error);}
    if(error){PXReply(reply,PXFailure(error.domain));return;}[self retryKnown];if(PXPhysical){PXReply(reply,PXFailure(@"RESOURCE_EXHAUSTED"));return;}
    job=[PXJob new];job.owner=self;job.files=self.files;job.requestId=[args[@"requestId"]copy];job.action=[action copy];job.args=[args copy];job.reply=reply;job.deadline=NSProcessInfo.processInfo.systemUptime+timeout.doubleValue/1000;job.unknownDescriptor=-1;PXPhysical=job;
    NSDictionary *lease=[job.files pixelAcquireFile:args[@"fileId"]];job.lease=[lease[@"token"]copy];job.source=lease[@"url"];
    if(!PXIdentifier(job.lease)||!job.source.isFileURL){[self finish:job result:nil error:PXError(@"INVALID_ARGUMENT")];return;}
    struct stat identity={0};BOOL exists=lstat(job.source.fileSystemRepresentation,&identity)==0;job.identity=identity;
    if(!exists||!S_ISREG(identity.st_mode)||identity.st_nlink!=1||identity.st_size<1||identity.st_size>(off_t)(write?PXRawLimit:PXEncodedLimit)){[self finish:job result:nil error:PXError(identity.st_size>(off_t)(write?PXRawLimit:PXEncodedLimit)?@"RESOURCE_EXHAUSTED":@"MEDIA_ERROR")];return;}
    if(write&&job.identity.st_size!=(off_t)([args[@"rowStride"]unsignedIntegerValue]*[args[@"height"]unsignedIntegerValue])){[self finish:job result:nil error:PXError(@"INVALID_ARGUMENT")];return;}
    __weak PXJob *weak=job;job.timer=[NSTimer scheduledTimerWithTimeInterval:timeout.doubleValue/1000 repeats:NO block:^(__unused NSTimer *timer){weak.cancelled=YES;}];PXJob *work=job;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0),^{@autoreleasepool{NSError *failure=nil;NSDictionary *result=nil;@try{if(write)result=[self write:work error:&failure];else result=[self read:work error:&failure];}@catch(__unused NSException *exception){failure=PXError(@"MEDIA_ERROR");}if(work.encoded.length)memset(work.encoded.mutableBytes,0,work.encoded.length);work.encoded=nil;if(work.raw.length)memset(work.raw.mutableBytes,0,work.raw.length);work.raw=nil;dispatch_async(dispatch_get_main_queue(),^{[self finish:work result:result error:failure];});}});
  }@catch(__unused NSException *exception){if(job)[self finish:job result:nil error:PXError(@"MEDIA_ERROR")];else PXReply(reply,PXFailure(@"INVALID_ARGUMENT"));}
}
- (NSMutableData *)readOwned:(PXJob *)job error:(NSError **)error{
  if(![self check:job error:error])return nil;int fd=open(job.source.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW);struct stat opened;NSMutableData *data=nil;
  @try{
  if(fd<0||fstat(fd,&opened)!=0||!PXSame(opened,job.identity)||!S_ISREG(opened.st_mode)||opened.st_nlink!=1){*error=PXError(@"MEDIA_ERROR");}
  if(!*error){data=[NSMutableData dataWithLength:(NSUInteger)opened.st_size];NSUInteger offset=0;while(offset<data.length&&[self check:job error:error]){ssize_t count=read(fd,(uint8_t *)data.mutableBytes+offset,MIN((NSUInteger)65536,data.length-offset));if(count<0&&errno==EINTR)continue;if(count<=0){*error=PXError(@"MEDIA_ERROR");break;}offset+=(NSUInteger)count;}uint8_t extra;struct stat after;if(!*error&&(read(fd,&extra,1)!=0||fstat(fd,&after)!=0||!PXSame(opened,after))) *error=PXError(@"MEDIA_ERROR");}
  }@finally{if(fd>=0&&close(fd)!=0){job.unknown=YES;job.unknownDescriptor=fd;*error=PXError(@"MEDIA_ERROR");}}if(*error){if(data.length)memset(data.mutableBytes,0,data.length);return nil;}return data;
}
- (NSDictionary *)read:(PXJob *)job error:(NSError **)error{
  job.encoded=[self readOwned:job error:error];if(!job.encoded)return nil;NSString *type=PXContainer(job.encoded,error);if(!type)return nil;
  CGImageSourceRef source=CGImageSourceCreateWithData((__bridge CFDataRef)job.encoded,(__bridge CFDictionaryRef)@{(id)kCGImageSourceShouldCache:@NO});CGImageRef image=NULL;CGContextRef context=NULL;CGColorSpaceRef color=NULL;NSMutableData *premul=nil;
  if(!source){*error=PXError(@"MEDIA_ERROR");return nil;}@try{
    if(![(__bridge NSString *)CGImageSourceGetType(source)isEqual:type]||CGImageSourceGetCount(source)!=1){*error=PXError(@"UNSUPPORTED");return nil;}NSDictionary *metadata=CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source,0,NULL));NSNumber *wv=metadata[(id)kCGImagePropertyPixelWidth],*hv=metadata[(id)kCGImagePropertyPixelHeight],*ov=metadata[(id)kCGImagePropertyOrientation]?:@1;
    if(!PXInteger(wv,1,4096)||!PXInteger(hv,1,4096)||!PXInteger(ov,1,8)){*error=PXError(@"MEDIA_ERROR");return nil;}size_t width=wv.unsignedIntegerValue,height=hv.unsignedIntegerValue;NSUInteger orientation=ov.unsignedIntegerValue;if(!PXDimensions(width,height,error)||![self check:job error:error])return nil;
    size_t ow=orientation>=5?height:width,oh=orientation>=5?width:height;NSDictionary *rect=job.args[@"rect"]?:@{@"x":@0,@"y":@0,@"width":@(ow),@"height":@(oh)};size_t x=[rect[@"x"]unsignedIntegerValue],y=[rect[@"y"]unsignedIntegerValue],w=[rect[@"width"]unsignedIntegerValue],h=[rect[@"height"]unsignedIntegerValue];if(w>ow||h>oh||x>ow-w||y>oh-h){*error=PXError(@"INVALID_ARGUMENT");return nil;}
    image=CGImageSourceCreateImageAtIndex(source,0,(__bridge CFDictionaryRef)@{(id)kCGImageSourceShouldCacheImmediately:@YES,(id)kCGImageSourceShouldAllowFloat:@NO});if(!image||CGImageGetWidth(image)!=width||CGImageGetHeight(image)!=height||CGImageGetBitsPerComponent(image)!=8||CGImageGetBitsPerPixel(image)>32||CGImageGetBytesPerRow(image)*height>PXRawLimit){*error=PXError(@"UNSUPPORTED");return nil;}if(![self check:job error:error])return nil;
    premul=[NSMutableData dataWithLength:width*height*4];color=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);context=color?CGBitmapContextCreate(premul.mutableBytes,width,height,8,width*4,color,kCGImageAlphaPremultipliedLast|kCGBitmapByteOrder32Big):NULL;if(!context){*error=PXError(@"RESOURCE_EXHAUSTED");return nil;}
    // A raw bitmap-context row starts with the CGImage's first encoded row.
    // UIKit's drawing flip is not appropriate for this direct byte readback;
    // actual ImageIO/PNG tests cover top/bottom and all eight EXIF mappings.
    CGContextSetBlendMode(context,kCGBlendModeCopy);CGContextSetInterpolationQuality(context,kCGInterpolationNone);CGContextDrawImage(context,CGRectMake(0,0,width,height),image);if(![self check:job error:error])return nil;
    job.raw=[NSMutableData dataWithLength:w*h*4];const uint8_t *from=premul.bytes;uint8_t *to=job.raw.mutableBytes;for(size_t row=0;row<h;row++){if(![self check:job error:error])return nil;for(size_t col=0;col<w;col++){size_t index=PXIndex(x+col,y+row,width,height,orientation),out=(row*w+col)*4;unsigned alpha=from[index+3];for(unsigned c=0;c<3;c++)to[out+c]=alpha?(uint8_t)MIN(255,(from[index+c]*255+alpha/2)/alpha):0;to[out+3]=(uint8_t)alpha;}}
    // Free ImageIO/render allocations before Base64's real string allocation.
    CGContextRelease(context);context=NULL;CGImageRelease(image);image=NULL;CFRelease(source);source=NULL;CGColorSpaceRelease(color);color=NULL;memset(premul.mutableBytes,0,premul.length);premul=nil;memset(job.encoded.mutableBytes,0,job.encoded.length);job.encoded=nil;
#if MIZAR_RUST_IMAGE
    if ([job.action isEqual:@"filterImagePixels"]) {
      // 校验 EXIF 旋转后的实际尺寸，避免把旧预览的规格写到新图片。
      if (w != [job.args[@"width"] unsignedIntegerValue] || h != [job.args[@"height"] unsignedIntegerValue]) {
        *error = PXError(@"INVALID_ARGUMENT"); return nil;
      }
      if (![self check:job error:error]) return nil;
      if (mizar_image_filter_rgba8(job.raw.mutableBytes, job.raw.length, PXFilterKind(job.args), [job.args[@"amount"] doubleValue]) != 0) {
        *error = PXError(@"MEDIA_ERROR"); return nil;
      }
      if (![self check:job error:error]) return nil;
      return [self encodePNG:job width:w height:h stride:w*4 error:error];
    }
#endif
    return @{@"data":[job.raw base64EncodedStringWithOptions:0],@"encoding":@"base64",@"size":@(w*h*4),@"width":@(w),@"height":@(h),@"rowStride":@(w*4),@"pixelFormat":@"rgba8",@"alphaMode":@"straight",@"colorSpace":@"srgb",@"origin":@"top-left",@"source":@"ios-coregraphics"};
  }@finally{if(context)CGContextRelease(context);if(image)CGImageRelease(image);if(source)CFRelease(source);if(color)CGColorSpaceRelease(color);if(premul.length)memset(premul.mutableBytes,0,premul.length);}
}
typedef struct { FILE *stream; unsigned long long size; BOOL failed; void *job; } PXWriter;
static size_t PXWrite(void *opaque,const void *bytes,size_t count){PXWriter *writer=opaque;PXJob *job=(__bridge PXJob *)writer->job;if(job.cancelled||writer->failed||NSProcessInfo.processInfo.systemUptime>=job.deadline||count>PXEncodedLimit-writer->size){writer->failed=YES;return 0;}size_t actual=fwrite(bytes,1,count,writer->stream);writer->size+=actual;if(actual!=count)writer->failed=YES;return actual;}
- (NSDictionary *)write:(PXJob *)job error:(NSError **)error{
  job.raw=[self readOwned:job error:error];if(!job.raw)return nil;
  return [self encodePNG:job width:[job.args[@"width"] unsignedIntegerValue] height:[job.args[@"height"] unsignedIntegerValue] stride:[job.args[@"rowStride"] unsignedIntegerValue] error:error];
}
- (NSDictionary *)encodePNG:(PXJob *)job width:(NSUInteger)width height:(NSUInteger)height stride:(NSUInteger)stride error:(NSError **)error {
  uint8_t *bytes=job.raw.mutableBytes;for(NSUInteger row=0;row<height;row++)for(NSUInteger col=0;col<width;col++){NSUInteger at=row*stride+col*4;if(bytes[at+3]==0)bytes[at]=bytes[at+1]=bytes[at+2]=0;}
  CGColorSpaceRef color=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);CGDataProviderRef provider=CGDataProviderCreateWithCFData((__bridge CFDataRef)job.raw);CGImageRef image=color&&provider?CGImageCreate(width,height,8,32,stride,color,kCGImageAlphaLast|kCGBitmapByteOrder32Big,provider,NULL,NO,kCGRenderingIntentDefault):NULL;CGDataConsumerRef consumer=NULL;CGImageDestinationRef destination=NULL;FILE *stream=NULL;
  @try{
    if(!image){*error=PXError(@"RESOURCE_EXHAUSTED");return nil;}if(![self check:job error:error])return nil;job.outputId=NSUUID.UUID.UUIDString.lowercaseString;job.output=[[job.files ownedMediaDirectory]URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-pixels-%@.png",job.outputId]];
    __block BOOL reserved=NO;dispatch_sync(dispatch_get_main_queue(),^{reserved=[job.files pixelReserveFile:job.outputId maximum:PXEncodedLimit];});if(!reserved){*error=PXError(@"RESOURCE_EXHAUSTED");return nil;}job.reserved=YES;
    int fd=open(job.output.fileSystemRepresentation,O_CREAT|O_EXCL|O_WRONLY|O_NOFOLLOW,0600);if(fd<0){*error=PXError(@"MEDIA_ERROR");return nil;}struct stat opened;if(fstat(fd,&opened)!=0||!S_ISREG(opened.st_mode)||opened.st_nlink!=1||opened.st_size!=0){if(close(fd)!=0){job.unknown=YES;job.unknownDescriptor=fd;}*error=PXError(@"MEDIA_ERROR");return nil;}job.outputIdentity=opened;job.outputBound=YES;stream=fdopen(fd,"wb");if(!stream){if(close(fd)!=0){job.unknown=YES;job.unknownDescriptor=fd;}*error=PXError(@"MEDIA_ERROR");return nil;}
    PXWriter writer={stream,0,NO,(__bridge void *)job};CGDataConsumerCallbacks callbacks={PXWrite,NULL};consumer=CGDataConsumerCreate(&writer,&callbacks);destination=consumer?CGImageDestinationCreateWithDataConsumer(consumer,CFSTR("public.png"),1,NULL):NULL;if(!destination){*error=PXError(@"MEDIA_ERROR");return nil;}
    CGImageDestinationAddImage(destination,image,NULL);BOOL encoded=CGImageDestinationFinalize(destination);CFRelease(destination);destination=NULL;CGDataConsumerRelease(consumer);consumer=NULL;BOOL flushed=fflush(stream)==0&&fsync(fd)==0;struct stat completed;BOOL actual=fstat(fd,&completed)==0&&completed.st_dev==opened.st_dev&&completed.st_ino==opened.st_ino&&completed.st_size>0&&completed.st_size<=(off_t)PXEncodedLimit;
    FILE *owned=stream;stream=NULL;if(fclose(owned)!=0){job.unknown=YES;job.unknownDescriptor=fd;*error=PXError(@"MEDIA_ERROR");return nil;}if(actual)job.outputIdentity=completed;
    if(!encoded||!flushed||!actual||writer.failed||writer.size!=(unsigned long long)completed.st_size){*error=PXError(@"MEDIA_ERROR");return nil;}if(![self check:job error:error])return nil;struct stat path;if(lstat(job.output.fileSystemRepresentation,&path)!=0||!PXSame(path,job.outputIdentity)){*error=PXError(@"MEDIA_ERROR");return nil;}
    return @{@"id":job.outputId,@"path":job.output.absoluteString,@"size":@(completed.st_size),@"name":job.output.lastPathComponent,@"type":@"image",@"mimeType":@"image/png",@"width":@(width),@"height":@(height)};
  }@finally{if(destination)CFRelease(destination);if(consumer)CGDataConsumerRelease(consumer);if(stream){int fd=fileno(stream);FILE *owned=stream;stream=NULL;if(fclose(owned)!=0){job.unknown=YES;job.unknownDescriptor=fd;*error=PXError(@"MEDIA_ERROR");}}if(image)CGImageRelease(image);if(provider)CGDataProviderRelease(provider);if(color)CGColorSpaceRelease(color);}
}
- (void)finish:(PXJob *)job result:(NSDictionary *)result error:(NSError *)error{
  if(job.finished)return;job.finished=YES;[job.timer invalidate];job.timer=nil;NSError *issue=nil;if(![self check:job error:&issue])error=issue;BOOL cleaned=[self releaseLease:job];if(!cleaned)error=PXError(@"MEDIA_ERROR");
  if(cleaned&&!error&&job.reserved){@try{if([job.files pixelRegisterFile:job.outputId url:job.output])job.reserved=NO;else error=PXError(@"MEDIA_ERROR");}@catch(__unused NSException *ignored){error=PXError(@"MEDIA_ERROR");}}
  if(job.reserved&&![self discard:job]){cleaned=NO;error=PXError(@"MEDIA_ERROR");}if(cleaned&&PXPhysical==job)PXPhysical=nil;void(^reply)(NSDictionary *)=job.reply;job.reply=nil;PXReply(reply,error?PXFailure(error.domain):@{@"data":result?:NSNull.null});
}
- (void)dispose{if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self dispose];});return;}self.disposed=YES;if(PXPhysical.owner==self)PXPhysical.cancelled=YES;[self retryKnown];}
@end
