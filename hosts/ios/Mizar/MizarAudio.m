#import "MizarAudio.h"
#import "MizarAudioRouting.h"
#import <AVFoundation/AVFoundation.h>
#import <UIKit/UIKit.h>
#import <fcntl.h>
#import <unistd.h>

static const unsigned long long MizarAudioMaximum = 16ull * 1024 * 1024;
static NSDictionary *MizarAudioSuccess(NSDictionary *data) { return @{ @"data": data }; }
static NSDictionary *MizarAudioFailure(NSString *code) { return @{ @"data": [NSNull null], @"error": @{ @"code": code, @"message": @"Owned audio operation did not complete." } }; }
static BOOL MizarAudioKeys(NSDictionary *args, NSArray *keys) { return [args isKindOfClass:NSDictionary.class] && args.count == keys.count && [[NSSet setWithArray:args.allKeys] isEqualToSet:[NSSet setWithArray:keys]]; }
static BOOL MizarAudioNumber(id n, double min, double max) { return [n isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)n) != CFBooleanGetTypeID() && isfinite([n doubleValue]) && [n doubleValue] >= min && [n doubleValue] <= max; }
@class MizarAudio;
@interface MizarAudioSession : NSObject <AVAudioPlayerDelegate, AVAudioRecorderDelegate>
@property(nonatomic, weak) MizarAudio *owner;
@property(nonatomic, copy) NSString *identifier;
@property(nonatomic, copy) NSString *kind;
@property(nonatomic, copy) NSString *state;
@property(nonatomic, strong, nullable) AVAudioPlayer *player;
@property(nonatomic, strong, nullable) AVAudioRecorder *recorder;
@property(nonatomic, copy, nullable) NSString *sourceId;
@property(nonatomic, copy, nullable) NSString *outputId;
@property(nonatomic, strong, nullable) NSURL *output;
@property(nonatomic, strong, nullable) NSDictionary *recorded;
@property(nonatomic) BOOL closing;
@property(nonatomic) BOOL permissionPending;
@property(nonatomic) BOOL finishing;
@property(nonatomic) BOOL started;
@property(nonatomic) BOOL claimed;
@property(nonatomic) BOOL keep;
@property(nonatomic) double limit;
@property(nonatomic) double volume;
@property(nonatomic) BOOL loop;
@property(nonatomic) BOOL mixWithOthers;
@property(nonatomic) NSUInteger sequence;
@property(nonatomic, copy, nullable) void (^pending)(NSDictionary *);
@property(nonatomic, strong) NSMutableArray<void (^)(NSDictionary *)> *closers;
@end
@interface MizarAudio ()<MizarAudioRoutingOwner>
@property(nonatomic, strong) id<MizarImageFiles> files;
@property(nonatomic, copy) BOOL (^foreground)(void);
@property(nonatomic, copy) void (^events)(NSDictionary *);
@property(nonatomic, strong) NSMutableDictionary<NSString *, MizarAudioSession *> *sessions;
@property(nonatomic) BOOL disposed;
@property(nonatomic) BOOL audioSessionActive;
@property(nonatomic, copy) NSString *previousCategory;
@property(nonatomic, copy) NSString *previousMode;
@property(nonatomic) AVAudioSessionCategoryOptions previousOptions;
@property(nonatomic,strong) MizarAudioRouting *routing;
- (void)emit:(MizarAudioSession *)s type:(NSString *)type error:(nullable NSString *)error;
- (void)recordEnded:(MizarAudioSession *)s success:(BOOL)success;
- (void)close:(MizarAudioSession *)s reply:(nullable void (^)(NSDictionary *))reply;
- (void)restoreIfIdle;
@end
// Retain failed physical cleanup, and protect the process-wide microphone/session from another runtime.
static MizarAudioSession *MizarMicrophoneLease;
static MizarAudio *MizarAudioSessionLease;
static NSMutableSet<MizarAudio *> *MizarAudioCleanup;
@implementation MizarAudioSession
- (instancetype)init { if ((self = [super init])) { _state = @"idle"; _volume = 1; _closers = [NSMutableArray new]; } return self; }
- (void)audioPlayerDidFinishPlaying:(AVAudioPlayer *)player successfully:(BOOL)success { if (player != self.player) return; self.state = success ? @"ended" : @"error"; [self.owner emit:self type:success ? @"ended" : @"error" error:success ? nil : @"MEDIA_ERROR"]; [self.owner restoreIfIdle]; }
- (void)audioPlayerDecodeErrorDidOccur:(AVAudioPlayer *)player error:(NSError *)error { if (player != self.player) return; self.state = @"error"; [self.owner emit:self type:@"error" error:@"MEDIA_ERROR"]; }
- (void)audioRecorderDidFinishRecording:(AVAudioRecorder *)recorder successfully:(BOOL)flag { if (recorder == self.recorder) [self.owner recordEnded:self success:flag]; }
- (void)audioRecorderEncodeErrorDidOccur:(AVAudioRecorder *)recorder error:(NSError *)error { if (recorder == self.recorder) { self.keep = NO; [recorder stop]; [self.owner recordEnded:self success:NO]; } }
@end
@implementation MizarAudio
+ (NSArray<NSString *> *)operations { return [@[@"createAudioContext", @"audioContextCommand", @"closeAudioContext"] arrayByAddingObjectsFromArray:MizarAudioRouting.operations]; }
+ (BOOL)handles:(NSString *)action { return [[self operations] containsObject:action]; }
- (instancetype)initWithFiles:(id<MizarImageFiles>)files foreground:(BOOL (^)(void))foreground events:(void (^)(NSDictionary *))events {
  if ((self = [super init])) { _files = files; _foreground = [foreground copy]; _events = [events copy]; _sessions = [NSMutableDictionary new];_routing=[[MizarAudioRouting alloc] initWithOwner:self foreground:foreground events:events];
    [[NSNotificationCenter defaultCenter] addObserver:self selector:@selector(interruption:) name:AVAudioSessionInterruptionNotification object:nil];
    [[NSNotificationCenter defaultCenter] addObserver:self selector:@selector(route:) name:AVAudioSessionRouteChangeNotification object:nil];
  } return self;
}
- (NSDictionary *)snapshot:(MizarAudioSession *)s { return @{ @"state": s.state, @"currentTime": @(s.player ? s.player.currentTime : s.recorder ? s.recorder.currentTime : 0), @"duration": @(s.player ? s.player.duration : s.recorded ? [s.recorded[@"duration"] doubleValue] : 0), @"volume": @(s.volume), @"loop": @(s.loop) }; }
- (NSDictionary *)stateReply:(MizarAudioSession *)s { return MizarAudioSuccess(@{ @"snapshot": [self snapshot:s] }); }
- (void)emit:(MizarAudioSession *)s type:(NSString *)type error:(NSString *)error { if (self.disposed || s.closing || self.sessions[s.identifier] != s) return; NSMutableDictionary *value = [[self snapshot:s] mutableCopy]; value[@"contextId"] = s.identifier; value[@"sequence"] = @(++s.sequence); value[@"type"] = type; if (error) value[@"errorCode"] = error; self.events(value); }
- (BOOL)activate:(NSString *)category {
  if (MizarAudioSessionLease && MizarAudioSessionLease != self) return NO;
  AVAudioSession *session = AVAudioSession.sharedInstance; NSError *error;
  if (!self.audioSessionActive) { self.previousCategory = session.category; self.previousMode = session.mode; self.previousOptions = session.categoryOptions; }
  if (![session setCategory:category mode:AVAudioSessionModeDefault options:0 error:&error] || ![session setActive:YES error:&error]) return NO;
  MizarAudioSessionLease = self; self.audioSessionActive = YES; return YES;
}
- (void)restoreIfIdle {
  if (!self.audioSessionActive) return;
  for (MizarAudioSession *s in self.sessions.allValues) if ((!s.mixWithOthers && s.player.playing) || s.recorder || s.permissionPending) return;
  NSError *error; AVAudioSession *session = AVAudioSession.sharedInstance;
  if (![self.routing restorePreferredInput]) return;
  if (![session setActive:NO withOptions:AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation error:&error]) return;
  if (![session setCategory:self.previousCategory mode:self.previousMode options:self.previousOptions error:&error]) return;
  self.audioSessionActive = NO; if (MizarAudioSessionLease == self) MizarAudioSessionLease = nil;
}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  if (!NSThread.isMainThread) { dispatch_async(dispatch_get_main_queue(), ^{ [self invoke:action args:args reply:reply]; }); return; }
  if([MizarAudioRouting handles:action]){[self.routing invoke:action args:args reply:reply];return;}
  NSString *identifier = args[@"contextId"];
  if (![identifier isKindOfClass:NSString.class] || identifier.length > 110 || ![identifier hasPrefix:@"mz-audio-"] || [identifier rangeOfCharacterFromSet:[[NSCharacterSet characterSetWithCharactersInString:@"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-"] invertedSet]].location != NSNotFound) { reply(MizarAudioFailure(@"INVALID_ARGUMENT")); return; }
  MizarAudioSession *s = self.sessions[identifier];
  if ([action isEqual:@"closeAudioContext"]) { if (!MizarAudioKeys(args, @[@"contextId"])) { reply(MizarAudioFailure(@"INVALID_ARGUMENT")); return; } if (s) [self close:s reply:reply]; else reply(MizarAudioSuccess(@{@"closed": @YES})); return; }
  if (self.disposed) { reply(MizarAudioFailure(@"CANCELLED")); return; }
  if ([action isEqual:@"createAudioContext"]) {
    NSString *kind = args[@"kind"]; if (!MizarAudioKeys(args, @[@"contextId", @"kind"]) || ![@[@"player", @"recorder"] containsObject:kind] || s) { reply(MizarAudioFailure(@"INVALID_ARGUMENT")); return; }
    if (self.sessions.count >= 4) { reply(MizarAudioFailure(@"RESOURCE_EXHAUSTED")); return; }
    s = [MizarAudioSession new]; s.owner = self; s.identifier = identifier; s.kind = kind; self.sessions[identifier] = s; reply(MizarAudioSuccess(@{@"created": @YES})); return;
  }
  NSString *operation = args[@"action"];
  if (![action isEqual:@"audioContextCommand"] || ![operation isKindOfClass:NSString.class]) { reply(MizarAudioFailure(@"UNSUPPORTED")); return; }
  if (!s || s.closing) { reply(MizarAudioFailure(@"CANCELLED")); return; }
  if ([operation isEqual:@"getState"] && MizarAudioKeys(args, @[@"contextId", @"action"])) { reply([self stateReply:s]); return; }
  if (s.pending || s.finishing || s.permissionPending) { reply(MizarAudioFailure(@"RESOURCE_EXHAUSTED")); return; }
  if ([s.kind isEqual:@"player"]) [self player:s operation:operation args:args reply:reply]; else [self recorder:s operation:operation args:args reply:reply];
}
- (void)releasePlayer:(MizarAudioSession *)s { [s.player stop]; s.player.delegate = nil; s.player = nil; if (s.sourceId) { [self.files imageReleaseFile:s.sourceId]; s.sourceId = nil; } [self restoreIfIdle]; }
- (void)player:(MizarAudioSession *)s operation:(NSString *)op args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  if ([op isEqual:@"load"]) {
    id loop = args[@"loop"], mix = args[@"mixWithOthers"]; NSString *fileId = args[@"fileId"];
    NSArray *keys = @[@"contextId", @"action", @"fileId", @"loop", @"volume"];
    if (mix && (![mix isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)mix) != CFBooleanGetTypeID())) { reply(MizarAudioFailure(@"INVALID_ARGUMENT")); return; }
    if (!MizarAudioKeys(args, mix ? [keys arrayByAddingObject:@"mixWithOthers"] : keys) || ![fileId isKindOfClass:NSString.class] || ![loop isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)loop) != CFBooleanGetTypeID() || !MizarAudioNumber(args[@"volume"], 0, 1)) { reply(MizarAudioFailure(@"INVALID_ARGUMENT")); return; }
    [self releasePlayer:s]; NSURL *source = [self.files imageAcquireFile:fileId]; if (!source) { reply(MizarAudioFailure(@"INVALID_ARGUMENT")); return; }
    // 混音只加入当前输出，不接管直播播放器持有的进程音频会话。
    s.mixWithOthers = [mix boolValue]; s.sourceId = fileId; NSError *error; s.player = [[AVAudioPlayer alloc] initWithContentsOfURL:source error:&error];
    if (!s.player || s.player.duration <= 0 || s.player.duration > 86400 || ![s.player prepareToPlay]) { [self releasePlayer:s]; reply(MizarAudioFailure(@"MEDIA_ERROR")); return; }
    s.volume = [args[@"volume"] doubleValue]; s.loop = [loop boolValue]; s.player.volume = s.volume; s.player.numberOfLoops = s.loop ? -1 : 0; s.player.delegate = s; s.state = @"ready";
  } else if (!s.player) { reply(MizarAudioFailure(@"INVALID_ARGUMENT")); return; }
  else if ([op isEqual:@"seek"]) { if (!MizarAudioKeys(args, @[@"contextId", @"action", @"seconds"]) || !MizarAudioNumber(args[@"seconds"], 0, s.player.duration)) { reply(MizarAudioFailure(@"INVALID_ARGUMENT")); return; } s.player.currentTime = [args[@"seconds"] doubleValue]; }
  else if ([op isEqual:@"volume"]) { if (!MizarAudioKeys(args, @[@"contextId", @"action", @"volume"]) || !MizarAudioNumber(args[@"volume"], 0, 1)) { reply(MizarAudioFailure(@"INVALID_ARGUMENT")); return; } s.volume = [args[@"volume"] doubleValue]; s.player.volume = s.volume; }
  else if (!MizarAudioKeys(args, @[@"contextId", @"action"])) { reply(MizarAudioFailure(@"INVALID_ARGUMENT")); return; }
  else if ([op isEqual:@"play"]) { if (!self.foreground()) { reply(MizarAudioFailure(@"CANCELLED")); return; } if (MizarMicrophoneLease || (!s.mixWithOthers && ![self activate:AVAudioSessionCategoryPlayback]) || ![s.player play]) { reply(MizarAudioFailure(@"MEDIA_ERROR")); return; } s.state = @"playing"; [self tick:s]; }
  else if ([op isEqual:@"pause"]) { [s.player pause]; s.state = @"paused"; [self restoreIfIdle]; }
  else if ([op isEqual:@"stop"]) { [s.player stop]; s.player.currentTime = 0; s.state = @"stopped"; [self restoreIfIdle]; }
  else { reply(MizarAudioFailure(@"UNSUPPORTED")); return; }
  reply([self stateReply:s]); [self emit:s type:@"statechange" error:nil];
}
- (void)recorder:(MizarAudioSession *)s operation:(NSString *)op args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  if ([op isEqual:@"recordStart"]) {
    if (!MizarAudioKeys(args, @[@"contextId", @"action", @"maxDuration"]) || !MizarAudioNumber(args[@"maxDuration"], 1, 300) || floor([args[@"maxDuration"] doubleValue]) != [args[@"maxDuration"] doubleValue]) { reply(MizarAudioFailure(@"INVALID_ARGUMENT")); return; }
    if (MizarMicrophoneLease || s.output || s.recorded) { reply(MizarAudioFailure(@"RESOURCE_EXHAUSTED")); return; }
    if (!self.foreground()) { reply(MizarAudioFailure(@"CANCELLED")); return; }
    NSString *description = [NSBundle.mainBundle objectForInfoDictionaryKey:@"NSMicrophoneUsageDescription"]; if (![description isKindOfClass:NSString.class] || !description.length) { reply(MizarAudioFailure(@"UNSUPPORTED")); return; }
    MizarMicrophoneLease = s; s.permissionPending = YES; s.pending = reply; s.limit = [args[@"maxDuration"] doubleValue];
    [AVAudioSession.sharedInstance requestRecordPermission:^(BOOL granted) { dispatch_async(dispatch_get_main_queue(), ^{
      s.permissionPending = NO; void (^done)(NSDictionary *) = s.pending; s.pending = nil;
      if (!granted || self.disposed || s.closing || !self.foreground()) { if (MizarMicrophoneLease == s) MizarMicrophoneLease = nil; if (done) done(MizarAudioFailure(granted ? @"CANCELLED" : @"PERMISSION_DENIED")); if (s.closing) [self close:s reply:nil]; return; }
      for (MizarAudioSession *other in self.sessions.allValues) if (other.player.playing) { [other.player pause]; other.state = @"paused"; [self emit:other type:@"interruption" error:nil]; }
      if (![self activate:AVAudioSessionCategoryRecord]) { if (MizarMicrophoneLease == s) MizarMicrophoneLease = nil; if (done) done(MizarAudioFailure(@"MEDIA_ERROR")); return; }
      s.outputId = NSUUID.UUID.UUIDString.lowercaseString; s.output = [[self.files ownedMediaDirectory] URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-recording-%@.m4a", s.outputId]];
      if (![self.files imageReserveFile:s.outputId maximum:MizarAudioMaximum]) { [self close:s reply:nil]; if (done) done(MizarAudioFailure(@"RESOURCE_EXHAUSTED")); return; }
      int descriptor = open(s.output.fileSystemRepresentation, O_CREAT | O_EXCL | O_WRONLY | O_NOFOLLOW, 0600); if (descriptor < 0) { [self close:s reply:nil]; if (done) done(MizarAudioFailure(@"MEDIA_ERROR")); return; } close(descriptor);
      NSError *error; s.recorder = [[AVAudioRecorder alloc] initWithURL:s.output settings:@{ AVFormatIDKey: @(kAudioFormatMPEG4AAC), AVSampleRateKey: @44100, AVNumberOfChannelsKey: @1, AVEncoderBitRateKey: @64000 } error:&error]; s.recorder.delegate = s;
      if (!s.recorder || ![s.recorder prepareToRecord] || ![s.recorder recordForDuration:s.limit]) { [self close:s reply:nil]; if (done) done(MizarAudioFailure(@"MEDIA_ERROR")); return; }
      s.started = YES; s.state = @"recording"; if (done) done([self stateReply:s]); [self emit:s type:@"statechange" error:nil]; [self recordBudget:s];
    }); }]; return;
  }
  if (!MizarAudioKeys(args, @[@"contextId", @"action"])) { reply(MizarAudioFailure(@"INVALID_ARGUMENT")); return; }
  if ([op isEqual:@"recordStop"] && s.recorded) { s.claimed = YES; reply(MizarAudioSuccess(@{@"file": s.recorded})); return; }
  if ([op isEqual:@"recordCancel"] && !s.recorder && !s.output) { reply(MizarAudioSuccess(@{@"cancelled": @YES})); return; }
  if (!s.recorder) { reply(MizarAudioFailure(@"INVALID_ARGUMENT")); return; }
  if ([op isEqual:@"recordPause"] && [s.state isEqual:@"recording"]) { [s.recorder pause]; s.state = @"paused"; }
  else if ([op isEqual:@"recordResume"] && [s.state isEqual:@"paused"]) { if (!self.foreground()) { reply(MizarAudioFailure(@"CANCELLED")); return; } if (![s.recorder record]) { reply(MizarAudioFailure(@"MEDIA_ERROR")); return; } s.state = @"recording"; }
  else if ([op isEqual:@"recordStop"] || [op isEqual:@"recordCancel"]) { s.pending = reply; s.keep = [op isEqual:@"recordStop"]; s.finishing = YES; [s.recorder stop]; return; }
  else { reply(MizarAudioFailure(@"INVALID_ARGUMENT")); return; }
  reply([self stateReply:s]); [self emit:s type:@"statechange" error:nil];
}
- (void)recordBudget:(MizarAudioSession *)s {
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 500 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{ if (!s.recorder || s.finishing || s.closing) return;
    NSNumber *size; [s.output getResourceValue:&size forKey:NSURLFileSizeKey error:nil]; if (size.unsignedLongLongValue > MizarAudioMaximum || s.recorder.currentTime >= s.limit) { s.keep = size.unsignedLongLongValue <= MizarAudioMaximum; s.finishing = YES; [s.recorder stop]; if (!s.keep) [self emit:s type:@"error" error:@"RESOURCE_EXHAUSTED"]; } else [self recordBudget:s];
  });
}
- (void)recordEnded:(MizarAudioSession *)s success:(BOOL)success {
  if (!NSThread.isMainThread) { dispatch_async(dispatch_get_main_queue(), ^{ [self recordEnded:s success:success]; }); return; }
  if (!s.recorder) return;
  // Natural recordForDuration completion is a successful stop; explicit cancellation retains keep=NO.
  BOOL keep = success && !s.closing && (!s.finishing || s.keep); s.recorder.delegate = nil; s.recorder = nil; s.started = NO; s.finishing = NO;
  NSString *failure = nil;
  if (keep) {
    NSNumber *size; [s.output getResourceValue:&size forKey:NSURLFileSizeKey error:nil]; AVURLAsset *asset = [AVURLAsset URLAssetWithURL:s.output options:@{AVURLAssetPreferPreciseDurationAndTimingKey: @YES}]; double duration = CMTimeGetSeconds(asset.duration);
    if (size.unsignedLongLongValue < 1 || size.unsignedLongLongValue > MizarAudioMaximum || !isfinite(duration) || duration <= 0 || duration > s.limit + 1 || [asset tracksWithMediaType:AVMediaTypeAudio].count != 1 || [asset tracksWithMediaType:AVMediaTypeVideo].count || ![self.files imageRegisterFile:s.outputId url:s.output]) failure = @"MEDIA_ERROR";
    else { s.recorded = @{ @"id": s.outputId, @"path": s.output.absoluteString, @"size": size, @"name": @"recording.m4a", @"mimeType": @"audio/mp4", @"duration": @(duration) }; s.output = nil; s.outputId = nil; }
  }
  if (s.output) { @try { [self.files imageDiscardFile:s.outputId url:s.output]; s.output = nil; s.outputId = nil; } @catch (NSException *exception) { failure = @"MEDIA_ERROR"; } }
  if (!s.output && MizarMicrophoneLease == s) MizarMicrophoneLease = nil;
  s.state = failure ? @"error" : @"stopped"; void (^done)(NSDictionary *) = s.pending; s.pending = nil;
  if (done) { if (!failure && s.keep && s.recorded) s.claimed = YES; done(failure ? MizarAudioFailure(failure) : s.keep && s.recorded ? MizarAudioSuccess(@{@"file": s.recorded}) : MizarAudioSuccess(@{@"cancelled": @YES})); }
  [self restoreIfIdle]; if (s.closing) [self close:s reply:nil]; else [self emit:s type:failure ? @"error" : @"ended" error:failure];
}
- (void)close:(MizarAudioSession *)s reply:(void (^)(NSDictionary *))reply {
  s.closing = YES; if (reply) [s.closers addObject:[reply copy]];
  if (s.permissionPending || s.finishing) return;
  [self releasePlayer:s];
  if (s.recorder) { s.keep = NO; if (s.started) { s.finishing = YES; [s.recorder stop]; return; } s.recorder.delegate = nil; [s.recorder stop]; s.recorder = nil; }
  if (s.output) { @try { [self.files imageDiscardFile:s.outputId url:s.output]; s.output = nil; s.outputId = nil; } @catch (NSException *exception) { for (void (^done)(NSDictionary *) in s.closers) done(MizarAudioFailure(@"MEDIA_ERROR")); [s.closers removeAllObjects]; return; } }
  if (s.recorded && !s.claimed) { @try { [self.files imageDiscardFile:s.recorded[@"id"] url:[NSURL URLWithString:s.recorded[@"path"]]]; s.recorded = nil; } @catch (NSException *exception) { for (void (^done)(NSDictionary *) in s.closers) done(MizarAudioFailure(@"MEDIA_ERROR")); [s.closers removeAllObjects]; return; } }
  if (MizarMicrophoneLease == s) MizarMicrophoneLease = nil;
  s.state = @"closed"; [self.sessions removeObjectForKey:s.identifier]; [self restoreIfIdle]; for (void (^done)(NSDictionary *) in s.closers) done(MizarAudioSuccess(@{@"closed": @YES})); [s.closers removeAllObjects];
  if (!self.sessions.count && !self.audioSessionActive) { if (self.disposed) { [[NSNotificationCenter defaultCenter] removeObserver:self]; self.files = nil; } [MizarAudioCleanup removeObject:self]; }
}
- (void)tick:(MizarAudioSession *)s { dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 500 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{ if (!self.disposed && !s.closing && s.player.playing) { [self emit:s type:@"timeupdate" error:nil]; [self tick:s]; } }); }
- (void)interruption:(NSNotification *)note { if ([note.userInfo[AVAudioSessionInterruptionTypeKey] unsignedIntegerValue] != AVAudioSessionInterruptionTypeBegan) return; dispatch_async(dispatch_get_main_queue(), ^{ [self interrupt:@"interruption"]; }); }
- (void)route:(NSNotification *)note { if ([note.userInfo[AVAudioSessionRouteChangeReasonKey] unsignedIntegerValue] != AVAudioSessionRouteChangeReasonOldDeviceUnavailable) return; dispatch_async(dispatch_get_main_queue(), ^{ [self interrupt:@"routechange"]; }); }
- (void)interrupt:(NSString *)type { for (MizarAudioSession *s in self.sessions.allValues) { if (s.player.playing) { [s.player pause]; s.state = @"paused"; [self emit:s type:type error:nil]; } if (s.recorder || s.permissionPending) { [self emit:s type:type error:nil]; [self close:s reply:nil]; } } [self restoreIfIdle]; }
- (void)background { [self interrupt:@"interruption"]; }
- (BOOL)routingSessionOwned{return !self.disposed&&self.audioSessionActive&&MizarAudioSessionLease==self;}
- (BOOL)activeRoutingRecorder:(NSString *)identifier{for(MizarAudioSession *s in self.sessions.allValues)if((!identifier||[s.identifier isEqual:identifier])&&[s.kind isEqual:@"recorder"]&&!s.closing&&s.recorder&&[s.state isEqual:@"recording"])return YES;return NO;}
- (void)dispose { if (self.disposed) return; self.disposed = YES; [self.routing dispose]; if (!MizarAudioCleanup) MizarAudioCleanup = [NSMutableSet new]; [MizarAudioCleanup addObject:self]; for (MizarAudioSession *s in self.sessions.allValues) [self close:s reply:nil]; if (!self.sessions.count && !self.audioSessionActive) { [[NSNotificationCenter defaultCenter] removeObserver:self]; self.files = nil; [MizarAudioCleanup removeObject:self]; } }
@end
