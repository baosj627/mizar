// Adapted from MizarSvgaUI / SVGAPlayerFork 2.5.8.1.
// Modified: bounded prepared protobuf input only; no parser network, filenames,
// disk/global caches; main-thread owner generations and actual late cleanup.
#import "MizarSvgaUI.h"
#import "MizarSvgaVisualEntity.h"
#import <SVGAPlayerFork/SVGA.h>
#import <SVGAPlayerFork/Svga.pbobjc.h>
#import <Lynx/LynxPropsProcessor.h>
#import <Lynx/LynxUIMethodProcessor.h>
#import <Lynx/LynxEventEmitter.h>
#import <Lynx/LynxEvent.h>
#import <ImageIO/ImageIO.h>
#import <AVFoundation/AVFoundation.h>
#if MIZAR_RUST_SVGA
#import "../../../plugins/svga-processing/native/ios/MizarRustSvga.h"
#endif

static const NSUInteger MizarSvgaSceneBytes = 8 * 1024 * 1024;
static NSInteger MizarSvgaSlots = 0;
static NSMutableSet *MizarSvgaQuarantine;
static NSDictionary *SvgaFailure(NSString *code, NSString *message) { return @{@"error":@{@"code":code, @"message":message}}; }
// Actual byte-backed output audio. Do not activate/reconfigure the app-wide
// AVAudioSession or request microphone permission for output-only playback.
@interface MizarSvgaAudio : NSObject <AVAudioPlayerDelegate>
@property(nonatomic,strong) NSMutableArray<NSMutableDictionary *> *tracks;
@property(nonatomic,strong) NSArray<NSDictionary *> *cues;
@property(nonatomic,assign) NSInteger fps, previous;
@property(nonatomic,assign) BOOL playing,muted;
@property(nonatomic,assign) float volume;
@property(nonatomic,copy) void (^failure)(NSString *);
- (BOOL)prepare:(NSDictionary *)packet fps:(NSInteger)fps frames:(NSInteger)frames muted:(BOOL)muted volume:(float)volume error:(NSError **)error;
- (void)pause;
- (BOOL)start:(NSInteger)frame reverse:(BOOL)reverse;
- (BOOL)frame:(NSInteger)frame;
- (BOOL)configure:(NSDictionary *)params;
- (BOOL)releaseOutputs;
@end
@implementation MizarSvgaAudio
- (instancetype)init { if((self=[super init])){_tracks=[NSMutableArray new];_cues=@[];_previous=-1;_volume=1;}return self; }
- (BOOL)prepare:(NSDictionary *)packet fps:(NSInteger)fps frames:(NSInteger)frames muted:(BOOL)muted volume:(float)volume error:(NSError **)error {
  self.fps=fps;self.muted=muted;self.volume=volume;if(!isfinite(volume)||volume<0||volume>1||fps<1)return NO;if(!packet)return YES;
  NSArray *assets=packet[@"assets"],*cues=packet[@"cues"];if(![assets isKindOfClass:NSArray.class]||assets.count>4||![cues isKindOfClass:NSArray.class]||cues.count>64)return NO;
  NSMutableSet *keys=[NSMutableSet new];NSUInteger total=0;
  for(NSDictionary *asset in assets){if(![asset isKindOfClass:NSDictionary.class])return NO;NSString *key=asset[@"key"],*encoded=asset[@"base64"],*mime=asset[@"mimeType"];if(![key isKindOfClass:NSString.class]||[key rangeOfString:@"^[A-Za-z0-9_.-]{1,128}$" options:NSRegularExpressionSearch].location==NSNotFound||[keys containsObject:key]||!([mime isEqual:@"audio/wav"]||[mime isEqual:@"audio/mpeg"])||![encoded isKindOfClass:NSString.class]||encoded.length>1398104)return NO;[keys addObject:key];NSData *data=[[NSData alloc]initWithBase64EncodedString:encoded options:0];total+=data.length;if(!data.length||total>1024*1024)return NO;
    AVAudioPlayer *output=[[AVAudioPlayer alloc]initWithData:data error:error];if(!output)return NO;NSMutableDictionary *track=[@{@"key":key,@"player":output} mutableCopy];[self.tracks addObject:track];output.delegate=self;output.volume=muted?0:volume;if(![output prepareToPlay]||!isfinite(output.duration)||output.duration<=0||output.duration>120.05)return NO;
  }
  for(NSDictionary *cue in cues){if(![cue isKindOfClass:NSDictionary.class]||![keys containsObject:cue[@"key"]])return NO;NSNumber *start=cue[@"startFrame"],*end=cue[@"endFrame"],*offset=cue[@"startTimeMs"];if(![start isKindOfClass:NSNumber.class]||![end isKindOfClass:NSNumber.class]||![offset isKindOfClass:NSNumber.class]||start.doubleValue!=start.integerValue||end.doubleValue!=end.integerValue||offset.doubleValue!=offset.integerValue||start.integerValue<0||end.integerValue<=start.integerValue||end.integerValue>frames||offset.integerValue<0)return NO;for(NSDictionary *track in self.tracks)if([track[@"key"]isEqual:cue[@"key"]]&&offset.doubleValue/1000.0>=((AVAudioPlayer *)track[@"player"]).duration)return NO;}
  for(NSUInteger i=0;i<cues.count;i++)for(NSUInteger j=0;j<i;j++)if([cues[i][@"key"]isEqual:cues[j][@"key"]]&&[cues[i][@"startFrame"]integerValue]<[cues[j][@"endFrame"]integerValue]&&[cues[j][@"startFrame"]integerValue]<[cues[i][@"endFrame"]integerValue])return NO;self.cues=cues;return YES;
}
- (void)pause { self.playing=NO;self.previous=-1;for(NSMutableDictionary *track in self.tracks){[(AVAudioPlayer *)track[@"player"]pause];[track removeObjectForKey:@"cue"];} }
- (BOOL)start:(NSInteger)frame reverse:(BOOL)reverse { [self pause];self.playing=!reverse;return [self frame:frame]; }
- (BOOL)frame:(NSInteger)frame { if(frame<self.previous){BOOL playing=self.playing;[self pause];self.playing=playing;}self.previous=frame;for(NSMutableDictionary *track in self.tracks){AVAudioPlayer *output=track[@"player"];NSDictionary *cue=nil;for(NSDictionary *value in self.cues)if([value[@"key"]isEqual:track[@"key"]]&&frame>=[value[@"startFrame"]integerValue]&&frame<[value[@"endFrame"]integerValue]){cue=value;break;}
    if(!self.playing||self.muted||!cue){[output pause];[track removeObjectForKey:@"cue"];continue;}if(track[@"cue"]==cue)continue;[output pause];output.currentTime=[cue[@"startTimeMs"]doubleValue]/1000.0+(frame-[cue[@"startFrame"]integerValue])/(double)self.fps;output.volume=self.volume;track[@"cue"]=cue;if(![output play]){[self pause];return NO;}}
  return YES;
}
- (BOOL)configure:(NSDictionary *)params { BOOL playing=self.playing;NSInteger frame=MAX(0,self.previous);[self pause];if(params[@"muted"]){if(![params[@"muted"]isKindOfClass:NSNumber.class])return NO;self.muted=[params[@"muted"]boolValue];}if(params[@"volume"]){if(![params[@"volume"]isKindOfClass:NSNumber.class]||!isfinite([params[@"volume"]doubleValue])||[params[@"volume"]doubleValue]<0||[params[@"volume"]doubleValue]>1)return NO;self.volume=[params[@"volume"]floatValue];}for(NSDictionary *track in self.tracks)((AVAudioPlayer *)track[@"player"]).volume=self.muted?0:self.volume;self.playing=playing;return [self frame:frame]; }
- (BOOL)releaseOutputs { self.playing=NO;BOOL ok=YES;for(NSMutableDictionary *track in [self.tracks copy]){@try{AVAudioPlayer *output=track[@"player"];[output stop];output.delegate=nil;[track removeAllObjects];[self.tracks removeObjectIdenticalTo:track];}@catch(NSException *exception){ok=NO;}}return ok&&self.tracks.count==0; }
- (void)audioPlayerDecodeErrorDidOccur:(AVAudioPlayer *)player error:(NSError *)error { [self pause];if(self.failure)self.failure(error.localizedDescription?:@"SVGA audio decoding failed."); }
@end
@interface MizarSvgaPlayer : SVGAPlayer <SVGAPlayerDelegate>
@property(nonatomic, assign) NSUInteger generation;
@property(nonatomic, assign) BOOL retired;
@property(nonatomic, assign) BOOL decoding;
@property(nonatomic, assign) BOOL leased;
@property(nonatomic, copy) void (^event)(NSDictionary *);
@property(nonatomic,strong) MizarSvgaAudio *audio, *pendingAudio;
- (BOOL)dispose;
- (BOOL)releaseAudio;
- (void)audioFailed:(NSString *)message;
@end
@implementation MizarSvgaPlayer
- (instancetype)initWithFrame:(CGRect)frame { if ((self = [super initWithFrame:frame])) { self.delegate = self; self.backgroundColor = UIColor.clearColor; self.contentMode = UIViewContentModeScaleAspectFit; self.clipsToBounds = YES; self.clearsAfterStop = NO; } return self; }
- (BOOL)releaseAudio { BOOL ok=YES;if(self.audio){if([self.audio releaseOutputs])self.audio=nil;else ok=NO;}if(!self.decoding&&self.pendingAudio){if([self.pendingAudio releaseOutputs])self.pendingAudio=nil;else ok=NO;}if(!ok){if(!MizarSvgaQuarantine)MizarSvgaQuarantine=[NSMutableSet new];[MizarSvgaQuarantine addObject:self];}return ok; }
- (BOOL)dispose { self.retired=YES;self.generation++;[self stopAnimation];[self clear];self.videoItem=nil;BOOL ok=[self releaseAudio];self.event=nil;if(self.leased&&!self.decoding&&!self.audio&&!self.pendingAudio){self.leased=NO;MizarSvgaSlots--;[MizarSvgaQuarantine removeObject:self];}return ok; }
- (void)audioFailed:(NSString *)message { [self pauseAnimation];[self.audio pause];if(self.event&&!self.retired)self.event(@{@"state":@"error",@"generation":@(self.generation),@"code":@"MEDIA_ERROR",@"message":message}); }
- (void)svgaPlayerDidFinishedAnimation:(SVGAPlayer *)player { [self.audio pause];if (self.event && !self.retired) self.event(@{@"state":@"finished", @"generation":@(self.generation)}); }
- (void)svgaPlayer:(SVGAPlayer *)player didAnimatedToFrame:(NSInteger)frame { if(![self.audio frame:frame]&&self.audio)[self audioFailed:@"SVGA audio output did not start."];if (self.event && !self.retired) self.event(@{@"frame":@(frame), @"generation":@(self.generation)}); }
@end
@implementation MizarSvgaUI
- (UIView *)createView {
  MizarSvgaPlayer *player = [[MizarSvgaPlayer alloc] initWithFrame:CGRectZero]; __weak typeof(self) weakSelf = self;
  player.event = ^(NSDictionary *detail) { MizarSvgaUI *owner = weakSelf; if (owner) [owner.context.eventEmitter dispatchCustomEvent:[[LynxDetailEvent alloc] initWithName:@"svgastate" targetSign:owner.sign detail:detail]]; }; return player;
}
LYNX_UI_METHOD(mizarSvga) {
  MizarSvgaPlayer *player = (MizarSvgaPlayer *)self.view;
  NSString *action = params[@"action"]; NSNumber *value = params[@"generation"];
  if (![action isKindOfClass:NSString.class] || ![value isKindOfClass:NSNumber.class] || value.doubleValue != value.unsignedIntegerValue || value.unsignedIntegerValue < player.generation) { callback(kUIMethodSuccess, SvgaFailure(@"CANCELLED", @"Stale SVGA command.")); return; }
  NSUInteger generation = value.unsignedIntegerValue; player.generation = generation;
  if ([action isEqual:@"dispose"]) { BOOL ok=[player dispose];callback(kUIMethodSuccess,ok?@{@"data":NSNull.null}:SvgaFailure(@"MEDIA_ERROR",@"Owned sound release failed; native slot retained."));return; }
  if (player.retired) { callback(kUIMethodSuccess, SvgaFailure(@"CANCELLED", @"SVGA view disposed.")); return; }
  if ([action isEqual:@"stop"]) { [player stopAnimation];[player.audio pause]; if ([params[@"clear"] boolValue]) [player clear]; callback(kUIMethodSuccess, @{@"data":NSNull.null}); return; }
  if (![action isEqual:@"load"]) {
    if (!player.videoItem) { callback(kUIMethodSuccess, SvgaFailure(@"INVALID_ARGUMENT", @"Load SVGA before playback.")); return; }
    if ([action isEqual:@"play"]) { BOOL reverse=[params[@"reverse"]boolValue];if(player.audio&&![player.audio start:reverse?player.videoItem.frames-1:0 reverse:reverse]){callback(kUIMethodSuccess,SvgaFailure(@"MEDIA_ERROR",@"SVGA audio output did not start."));return;}[player startAnimationWithRange:NSMakeRange(0,player.videoItem.frames) reverse:reverse]; }
    else if ([action isEqual:@"pause"]) { [player pauseAnimation];[player.audio pause]; }
    else if ([action isEqual:@"audio"]) { if(player.audio&&![player.audio configure:params]){callback(kUIMethodSuccess,SvgaFailure(@"MEDIA_ERROR",@"SVGA sound configuration/playback failed."));return;} }
    else if ([action isEqual:@"seek"]) { NSInteger frame = [params[@"frame"] integerValue]; if (frame < 0 || frame >= player.videoItem.frames) { callback(kUIMethodSuccess, SvgaFailure(@"INVALID_ARGUMENT", @"Invalid SVGA frame.")); return; }[player.audio pause];BOOL play=[params[@"play"]boolValue];if(play&&player.audio&&![player.audio start:frame reverse:NO]){callback(kUIMethodSuccess,SvgaFailure(@"MEDIA_ERROR",@"SVGA sound seek/play failed."));return;}[player stepToFrame:frame andPlay:play]; }
    else { callback(kUIMethodSuccess, SvgaFailure(@"UNSUPPORTED", @"Unknown SVGA action.")); return; }
    callback(kUIMethodSuccess, @{@"data":NSNull.null}); return;
  }
  if (player.decoding) { callback(kUIMethodSuccess, SvgaFailure(@"RESOURCE_EXHAUSTED", @"Previous native SVGA decoding is active.")); return; }
  BOOL prepare = params[@"sourceBase64"] != nil;
  NSString *encoded = prepare ? params[@"sourceBase64"] : params[@"inflatedBase64"];
  if (![encoded isKindOfClass:NSString.class] || !encoded.length || encoded.length > 4 * ((MizarSvgaSceneBytes + 2) / 3)) { callback(kUIMethodSuccess, SvgaFailure(@"INVALID_ARGUMENT", @"Invalid bounded protobuf.")); return; }
  [player stopAnimation]; [player clear]; player.videoItem = nil;
  if(![player releaseAudio]){callback(kUIMethodSuccess,SvgaFailure(@"MEDIA_ERROR",@"Owned sound cleanup needs retry."));return;}
  if (player.leased) { player.leased = NO; MizarSvgaSlots--; }
  if (MizarSvgaSlots >= 4) { callback(kUIMethodSuccess, SvgaFailure(@"RESOURCE_EXHAUSTED", @"SVGA native entity budget exceeded.")); return; }
  player.leased = YES; player.decoding = YES; MizarSvgaSlots++;
  BOOL autoPlay = [params[@"autoPlay"] boolValue]; NSInteger loops = [params[@"loops"] integerValue];
  MizarSvgaAudio *sounds=[MizarSvgaAudio new];player.pendingAudio=sounds;__weak MizarSvgaPlayer *weakPlayer=player;sounds.failure=^(NSString *message){dispatch_async(dispatch_get_main_queue(),^{[weakPlayer audioFailed:message];});};
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    NSData *data = nil;
    NSDictionary *metadata = nil;
#if MIZAR_RUST_SVGA
    if (prepare) {
      MizarSvgaBytes packet = mizar_svga_prepare(encoded.UTF8String, encoded.length);
      if (packet.size > 4) {
        uint32_t length = 0;
        memcpy(&length, packet.data, sizeof(length));
        NSUInteger end = 4 + (NSUInteger)CFSwapInt32LittleToHost(length);
        if (end <= 2097152 && end < packet.size) {
          NSData *json = [NSData dataWithBytesNoCopy:packet.data+4 length:end-4 freeWhenDone:NO];
          metadata = [NSJSONSerialization JSONObjectWithData:json options:0 error:nil];
          if (metadata) {
            uint8_t *owned = packet.data;
            data = [[NSData alloc] initWithBytesNoCopy:owned+end length:packet.size-end deallocator:^(void *bytes, NSUInteger len) { free(owned); }];
            packet.data = NULL;
          }
        }
      }
      free(packet.data);
    } else data = MizarRustSvgaScene(encoded, MizarSvgaSceneBytes);
#endif
    if (!prepare && !data) data = [[NSData alloc] initWithBase64EncodedString:encoded options:0];
    NSError *error = nil; SVGAProtoMovieEntity *proto = data.length && data.length <= MizarSvgaSceneBytes ? [SVGAProtoMovieEntity parseFromData:data error:&error] : nil; __block BOOL valid = proto && !error && proto.params.viewBoxWidth >= 1 && proto.params.viewBoxWidth <= 2048 && proto.params.viewBoxHeight >= 1 && proto.params.viewBoxHeight <= 2048 && proto.params.frames >= 1 && proto.params.frames <= 1200 && proto.params.fps>=1 && proto.params.fps<=60 && proto.spritesArray.count <= 640 && proto.spritesArray.count * proto.params.frames <= 100000 && proto.images.count <= 512 && !proto.audiosArray.count;
    NSUInteger layerFrames = 0;
    for (SVGAProtoSpriteEntity *sprite in proto.spritesArray) {
      if (sprite.framesArray_Count > 1200 || (layerFrames += sprite.framesArray_Count) > 100000) { valid = NO; break; }
    }
    __block NSUInteger pixels = 0;
    [proto.images enumerateKeysAndObjectsUsingBlock:^(NSString *key, NSData *image, BOOL *stop) {
      if ([key rangeOfString:@"^[A-Za-z0-9_.-]{1,128}$" options:NSRegularExpressionSearch].location == NSNotFound || [key containsString:@".."]) { valid = NO; *stop = YES; return; }
      CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef)image, NULL);
      NSDictionary *metadata = source ? CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source, 0, NULL)) : nil;
      if (source) CFRelease(source); NSUInteger width = [metadata[(NSString *)kCGImagePropertyPixelWidth] unsignedIntegerValue], height = [metadata[(NSString *)kCGImagePropertyPixelHeight] unsignedIntegerValue];
      if (!width || !height || width > 2048 || height > 2048 || (pixels += width * height) > 24 * 1024 * 1024) { valid = NO; *stop = YES; }
    }];
    // cacheDir is nil: visual protobuf only; bounded audio lives in owned data players.
    SVGAVideoEntity *entity = valid ? MizarSvgaMakeVisualEntity(proto) : nil;
    if(entity&&![sounds prepare:(prepare ? metadata[@"audio"] : params[@"audio"]) fps:proto.params.fps frames:proto.params.frames muted:[params[@"muted"]boolValue] volume:params[@"volume"]?[params[@"volume"]floatValue]:1 error:&error])entity=nil;
    BOOL portable = prepare && !metadata;
    NSDictionary *info = metadata[@"info"];
    dispatch_async(dispatch_get_main_queue(), ^{
      player.decoding = NO;
      if (!entity || player.retired || player.generation != generation) {
        BOOL ok=[player releaseAudio];
        if(ok&&player.leased){player.leased=NO;MizarSvgaSlots--;[MizarSvgaQuarantine removeObject:player];}
        NSString *code = !ok ? @"MEDIA_ERROR" : player.retired || player.generation != generation ? @"CANCELLED" : portable ? @"SVGA_PORTABLE" : @"MEDIA_ERROR";
        callback(kUIMethodSuccess,SvgaFailure(code,@"Late/invalid scene or unsettled sound released; failed audio lease retained."));return;
      }
      player.audio=sounds;player.pendingAudio=nil;player.videoItem = entity; player.loops = (int)MAX(0, MIN(1000, loops)); if(autoPlay){if(![sounds start:0 reverse:NO]){callback(kUIMethodSuccess,SvgaFailure(@"MEDIA_ERROR",@"SVGA embedded sound failed to play."));return;}[player startAnimation];}else [player stepToFrame:0 andPlay:NO];callback(kUIMethodSuccess,@{@"data":info ?: NSNull.null});
    });
  });
}
- (void)onNodeRemoved { [(MizarSvgaPlayer *)self.view dispose]; [super onNodeRemoved]; }
@end
