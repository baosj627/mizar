#import "MizarRuntimeModule.h"
#import "MizarTrailingBarRegion.h"
#import "MizarTopBarGeometry.h"
#import "MizarFoldOrientation.h"
#import "MizarControlBackdrop.h"
#import "../MizarModules.h"
#import "MizarViewController.h"
#import "MizarCaptureService.h"
#import "MizarCaptureVideo.h"
#import "MizarCameraUI.h"
#if MIZAR_MODULE_CAMERA
#import "MizarCameraPolicy.h"
#endif
#if MIZAR_MODULE_FACE_DETECTION
#import "MizarFaceDetector.h"
#endif
#import "MizarBundleHost.h"
#import "MizarImageProcessor.h"
#import "MizarPhysicalSensors.h"
#import "MizarScreenPrivacy.h"
#if MIZAR_MODULE_VIDEO_PROCESSING
#import "MizarVideoProcessing.h"
#endif
#import "MizarAlbumSave.h"
#import "MizarTransferLimits.h"
#import "MizarUploadPart.h"
#include <sys/stat.h>
#import "MizarMediaRecovery.h"
#import "MizarSandboxFiles.h"
#import "MizarMmkvStorage.h"
#import "MizarStorageMigration.h"
#if MIZAR_MODULE_MAP
#import "MizarMapOwner.h"
#endif
#import "MizarWifi.h"
#import "MizarWifiJoin.h"
#import "MizarWebViewOwner.h"
#import "MizarMemoryWarning.h"
#import "MizarImageCache.h"
#import "MizarImageSourceCache.h"
#import "MizarScreenReaderEvents.h"
#import "MizarPerformance.h"
#import "MizarARSession.h"
#import "MizarUploadSnapshots.h"
#import "MizarSystemBackgroundDownload.h"
#import "MizarEditorAssets.h"
#import "MizarImagePixels.h"
#import "MizarStorageInspection.h"
#import "MizarSecureStorage.h"
#import "MizarEncryptedStorageMaintenance.h"
#import "MizarCrypto.h"
#import "MizarCryptoTasks.h"
#import "MizarWindowControls.h"
#import "MizarManagedFileWriter.h"
#if MIZAR_RUST_DECIMAL
#import "../../../plugins/decimal-processing/native/ios/MizarRustDecimal.h"
#endif
#if MIZAR_RUST_GEO
#import "../../../plugins/geo-processing/native/ios/MizarRustGeo.h"
#endif
#if MIZAR_RUST_FILE
#define MIZAR_FILE_TRANSFORMS
#import "../../../plugins/file-processing/native/ios/MizarRustFile.h"
#endif
#import "MizarClipboardImage.h"
#import "MizarClipboardHTML.h"
#import "MizarAppLauncher.h"
#import "MizarMapNavigation.h"
#import "MizarFontFace.h"
#import "MizarDocumentAccess.h"
#import "MizarDocumentShare.h"
#if MIZAR_MODULE_AUDIO
#import "MizarAudio.h"
#endif
#if MIZAR_MODULE_VIDEO_PLAYER
#import "MizarVideoPlayer.h"
#endif
#import "MizarLocalNotifications.h"
#import "MizarFileLocations.h"
#import "MizarViewportCapture.h"
#import "MizarAppBaseInfo.h"
#import "MizarSceneLifecycle.h"
#import "MizarSocketOwner.h"
#import "MizarAppStateOwner.h"
#import "MizarSystemPreferences.h"
#import "MizarSceneDelegate.h"
#import "MizarAppEnterSource.h"
#import "MizarAccessibility.h"
#import "MizarSmsOwner.h"
#import "MizarPermissions.h"
#import "../../../plugins/request/native/ios/MizarURLSessionRequestEngine.h"
#import "MizarResumableDownload.h"
#if MIZAR_MODULE_NATIVE_TASKS || MIZAR_MODULE_DATABASE
#import "../../../plugins/tasks/native/ios/MizarNativeTasks.h"
#endif
#import <Lynx/LynxView.h>
#include <math.h>
#include <stdio.h>
@import PhotosUI;
@import AVFoundation;
@import CoreLocation;
@import UserNotifications;
@import Network;
@import UniformTypeIdentifiers;
@import ImageIO;
@import CoreHaptics;
#import <TargetConditionals.h>

static NSDictionary *MizarFailure(NSString *code, NSString *message);
static MizarAppEnterSource *MizarOwnedAppEnterSource(UIView *viewport) {
  UIWindowScene *scene = MizarSceneForView(viewport);
  id delegate = scene.delegate;
  return [delegate isKindOfClass:MizarSceneDelegate.class] ? ((MizarSceneDelegate *)delegate).appEnterSource : nil;
}
static dispatch_queue_t MizarStorageQueue(void);
static NSMutableDictionary<NSString *,NSDictionary *> *MizarEncryptedMaintenancePending;
static void MizarDeliverCallback(LynxCallbackBlock callback, id result) {
  @try { if (callback) callback(result); }
  @catch (NSException *error) { NSLog(@"MizarRuntime callback consumer is unavailable."); }
}
static const NSUInteger MizarImageByteLimit = 32 * 1024 * 1024;
static BOOL MizarStringArray(id value, BOOL emptyAllowed) {
  if (![value isKindOfClass:NSArray.class] || (!emptyAllowed && ![value count])) return NO;
  for (id item in value) if (![item isKindOfClass:NSString.class] || ![item length]) return NO;
  return YES;
}
static BOOL MizarInteger(id value, NSInteger minimum, NSInteger maximum) {
  return [value isKindOfClass:NSNumber.class] && [value doubleValue] == [value integerValue] && [value integerValue] >= minimum && [value integerValue] <= maximum;
}

static BOOL MizarMatches(NSString *value, NSString *pattern) {
  return [value rangeOfString:pattern options:NSRegularExpressionSearch].location != NSNotFound;
}
static BOOL MizarActionHostname(NSString *value) {
  if (value.length > 253) return NO;
  if ([value hasPrefix:@"["] && [value hasSuffix:@"]"]) {
    NSString *address = [value substringWithRange:NSMakeRange(1, value.length - 2)];
    if (!MizarMatches(address, @"\\A[0-9a-fA-F:]+\\z") || [address containsString:@":::"] || ([address hasPrefix:@":"] && ![address hasPrefix:@"::"]) || ([address hasSuffix:@":"] && ![address hasSuffix:@"::"]) || [address componentsSeparatedByString:@"::"].count > 2) return NO;
    NSUInteger count = 0; for (NSString *group in [address componentsSeparatedByString:@":"]) { if (group.length > 4) return NO; if (group.length) count++; }
    return [address containsString:@"::"] ? count < 8 : count == 8;
  }
  NSArray<NSString *> *labels = [value componentsSeparatedByString:@"."];
  if (MizarMatches(value, @"\\A[0-9.]+\\z")) {
    if (labels.count != 4) return NO;
    for (NSString *part in labels) if (!MizarMatches(part, @"\\A(?:0|[1-9][0-9]{0,2})\\z") || part.integerValue > 255) return NO;
    return YES;
  }
  for (NSString *label in labels) if (!MizarMatches(label, @"\\A[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\\z")) return NO;
  return YES;
}
static BOOL MizarActionKeys(NSDictionary *args, NSArray<NSString *> *allowed) {
  for (NSString *key in args) if (![allowed containsObject:key]) return NO;
  return YES;
}
static BOOL MizarActionText(id value, NSUInteger maximum) {
  if (![value isKindOfClass:NSString.class] || [value length] > maximum) return NO;
  NSString *text = value;
  for (NSUInteger i = 0; i < text.length; i++) {
    unichar c = [text characterAtIndex:i];
    if (CFStringIsSurrogateHighCharacter(c)) { if (++i >= text.length || !CFStringIsSurrogateLowCharacter([text characterAtIndex:i])) return NO; }
    else if (CFStringIsSurrogateLowCharacter(c)) return NO;
  }
  return YES;
}
/** 外部应用协议由系统解析；不维护厂商白名单，也不解析或重写业务参数。 */
static NSURL *MizarActionExternalURL(id value) {
  if (!MizarActionText(value, 8192) || !MizarMatches(value, @"(?i)\\A[a-z][a-z0-9+.-]*:[\\s\\S]+\\z") ||
      MizarMatches(value, @"[\\s\\p{Z}\\x00-\\x1f\\x7f-\\x9f\\\\]") || MizarMatches(value, @"(?i)%(?:0[0-9a-f]|1[0-9a-f]|7f)")) return nil;
  NSString *scheme = [[value substringToIndex:[value rangeOfString:@":"].location] lowercaseString];
  if ([@[@"javascript", @"vbscript", @"data", @"blob", @"file", @"content", @"intent", @"about"] containsObject:scheme]) return nil;
  if ([scheme isEqual:@"http"] || [scheme isEqual:@"https"]) {
    NSRegularExpression *expression = [NSRegularExpression regularExpressionWithPattern:@"(?i)\\Ahttps?://(\\[[0-9a-f:]+\\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?(?:[/?#][\\s\\S]*)?\\z" options:0 error:NULL];
    NSTextCheckingResult *match = [expression firstMatchInString:value options:0 range:NSMakeRange(0, [value length])];
    if (!match || !MizarActionHostname([value substringWithRange:[match rangeAtIndex:1]])) return nil;
    if ([match rangeAtIndex:2].location != NSNotFound) {
      NSInteger port = [[value substringWithRange:[match rangeAtIndex:2]] integerValue];
      if (port < 1 || port > 65535) return nil;
    }
  }
  return [NSURL URLWithString:value];
}
static BOOL MizarMailbox(id value) {
  if (!MizarActionText(value, 254) || !MizarMatches(value, @"\\A[\\x21-\\x7e]+\\z")) return NO;
  NSArray<NSString *> *parts = [value componentsSeparatedByString:@"@"];
  if (parts.count != 2 || parts[0].length > 64 || !MizarMatches(parts[0], @"^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$")) return NO;
  NSArray<NSString *> *labels = [parts[1] componentsSeparatedByString:@"."]; if (labels.count < 2 || MizarMatches(parts[1], @"\\A[0-9.]+\\z") || !MizarActionHostname(parts[1])) return NO;
  for (NSString *label in labels) if (!MizarMatches(label, @"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$")) return NO;
  return YES;
}
static NSString *MizarActionEncode(NSString *value) {
  return [value stringByAddingPercentEncodingWithAllowedCharacters:[NSCharacterSet characterSetWithCharactersInString:@"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"]];
}

// Independent native feedback validation. Do not accept a legacy impact style
// or silently turn an unknown notification into a success pattern.
static NSString *MizarSemanticFeedbackType(NSString *action, NSDictionary *args) {
  if (![args isKindOfClass:NSDictionary.class]) return nil;
  if ([action isEqual:@"selectionFeedback"]) return args.count == 0 ? @"selection" : nil;
  if (![action isEqual:@"notificationFeedback"] || args.count != 1 || ![args[@"type"] isKindOfClass:NSString.class]) return nil;
  NSString *type = args[@"type"];
  return [@[@"success", @"warning", @"error"] containsObject:type] ? type : nil;
}
static UINotificationFeedbackType MizarNotificationFeedbackType(NSString *type) {
  if ([type isEqual:@"success"]) return UINotificationFeedbackTypeSuccess;
  if ([type isEqual:@"warning"]) return UINotificationFeedbackTypeWarning;
  return UINotificationFeedbackTypeError; // Caller has validated the three-value set.
}

static NSString *MizarHapticFailureCode(NSError *error) {
  if ([error.domain isEqual:CoreHapticsErrorDomain]) {
    if (error.code == CHHapticErrorCodeNotSupported) return @"UNSUPPORTED";
    if (error.code == CHHapticErrorCodeOperationNotPermitted) return @"PERMISSION_DENIED";
    if (error.code == CHHapticErrorCodeEngineStartTimeout) return @"TIMEOUT";
    if (error.code == CHHapticErrorCodeInsufficientPower) return @"RESOURCE_EXHAUSTED";
  }
  return @"SYSTEM_ERROR";
}
/** Exact JSON-number duration. Zero is an invalid sentinel, never an OS request. */
static NSTimeInterval MizarVibrationDuration(id args) {
  if (![args isKindOfClass:NSDictionary.class] || !MizarActionKeys(args, @[@"duration"])) return 0;
  id raw = args[@"duration"];
  if (![raw isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)raw) == CFBooleanGetTypeID()) return 0;
  double milliseconds = [raw doubleValue];
  if (!isfinite(milliseconds) || milliseconds < 1 || milliseconds > 1000 || milliseconds != floor(milliseconds)) return 0;
  return milliseconds / 1000.0;
}
/** All calls are on main. A lease belongs to one native broker AND JS ownerId. */
@interface MizarBrightnessState : NSObject
@property(nonatomic, assign) CGFloat baseline;
@property(nonatomic, assign) CGFloat last;
@property(nonatomic, strong) NSMutableArray<NSString *> *order;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSNumber *> *values;
@end
@implementation MizarBrightnessState
- (instancetype)init { if ((self = [super init])) { self.order = [NSMutableArray new]; self.values = [NSMutableDictionary new]; } return self; }
@end
static NSMapTable<UIScreen *, MizarBrightnessState *> *MizarBrightnessStates(void) {
  static NSMapTable *states; static dispatch_once_t once;
  dispatch_once(&once, ^{ states = [NSMapTable weakToStrongObjectsMapTable]; }); return states;
}
static BOOL MizarBrightnessEqual(CGFloat first, CGFloat second) { return fabs(first - second) <= 0.00001; }
static void MizarSetBrightness(UIScreen *screen, NSString *owner, CGFloat value) {
  NSMapTable *states = MizarBrightnessStates(); MizarBrightnessState *state = [states objectForKey:screen];
  CGFloat current = screen.brightness;
  if (state && !MizarBrightnessEqual(current, state.last)) { [states removeObjectForKey:screen]; state = nil; }
  if (!state) { state = [MizarBrightnessState new]; state.baseline = current; }
  screen.brightness = value;
  [state.order removeObject:owner]; [state.order addObject:owner]; state.values[owner] = @(value); state.last = value;
  [states setObject:state forKey:screen];
}
static void MizarRestoreBrightness(UIScreen *screen, NSString *owner) {
  NSMapTable *states = MizarBrightnessStates(); MizarBrightnessState *state = [states objectForKey:screen];
  if (!state || !state.values[owner]) return;
  // UIKit exposes no write owner. Same-value external writes cannot be detected;
  // observable Control Center/other-module changes must never be overwritten.
  if (!MizarBrightnessEqual(screen.brightness, state.last)) { [states removeObjectForKey:screen]; return; }
  if (![state.order.lastObject isEqual:owner]) { [state.order removeObject:owner]; [state.values removeObjectForKey:owner]; return; }
  CGFloat next = state.order.count > 1 ? [state.values[state.order[state.order.count - 2]] doubleValue] : state.baseline;
  screen.brightness = next;
  [state.order removeObject:owner]; [state.values removeObjectForKey:owner]; state.last = next;
  if (!state.order.count) [states removeObjectForKey:screen];
}
static void MizarRetireBrightness(UIScreen *screen, NSString *owner) {
  MizarBrightnessState *state = [MizarBrightnessStates() objectForKey:screen];
  [state.order removeObject:owner]; [state.values removeObjectForKey:owner];
  // Preserve a failed restoration's baseline journal, never a dead owner that
  // a later native broker could accidentally restore as if it were still live.
}
@interface MizarSystemActions : NSObject
@property(nonatomic, strong) NSMutableSet<NSString *> *screenOwners;
@property(nonatomic, strong) NSMutableDictionary<NSString *, UIScreen *> *brightnessOwners;
@property(nonatomic, copy) NSString *brightnessPrefix;
@property(nonatomic, strong) CHHapticEngine *hapticEngine;
@property(nonatomic, strong) id<CHHapticPatternPlayer> hapticPlayer;
@property(nonatomic, weak) UIView *viewport;
- (void)invoke:(NSString *)action args:(NSDictionary *)args callback:(LynxCallbackBlock)callback;
- (void)releaseScreen;
+ (BOOL)handles:(NSString *)action;
@end
@implementation MizarSystemActions
static NSUInteger MizarScreenOwnerCount = 0;
static BOOL MizarScreenBaseline = NO;
static BOOL MizarScreenWrote = NO;
static NSArray<NSDictionary *> *MizarVibrationSegments(NSDictionary *args) {
  if (!MizarActionKeys(args, @[@"segments"]) || args.count != 1 || ![args[@"segments"] isKindOfClass:NSArray.class]) return nil;
  NSArray *entries = args[@"segments"]; if (entries.count < 1 || entries.count > 16) return nil;
  NSUInteger total = 0; BOOL pulse = NO;
  for (id entry in entries) {
    if (!MizarActionKeys(entry, @[@"duration", @"intensity"])) return nil;
    id duration = entry[@"duration"], intensity = entry[@"intensity"];
    if (![duration isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)duration) == CFBooleanGetTypeID()) return nil;
    double milliseconds = [duration doubleValue];
    if (!isfinite(milliseconds) || milliseconds != floor(milliseconds) || milliseconds < 1 || milliseconds > 1000) return nil;
    if (intensity && (![intensity isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)intensity) == CFBooleanGetTypeID() || !isfinite([intensity doubleValue]) || [intensity doubleValue] < 0 || [intensity doubleValue] > 1)) return nil;
    total += (NSUInteger)milliseconds; pulse |= !intensity || [intensity doubleValue] > 0;
  }
  return total <= 1000 && pulse ? entries : nil;
}
+ (BOOL)handles:(NSString *)action { return [@[@"openURL", @"makePhoneCall", @"composeEmail", @"openSystemSettings", @"getBatteryInfo", @"setKeepScreenOn", @"getHapticCapabilities", @"vibrateShort", @"vibrateLong", @"vibrate", @"getVibrationCapabilities", @"vibratePattern", @"selectionFeedback", @"notificationFeedback", @"getScreenBrightness", @"setScreenBrightness", @"restoreScreenBrightness"] containsObject:action]; }
- (instancetype)init { if ((self = [super init])) { self.screenOwners = [NSMutableSet new]; self.brightnessOwners = [NSMutableDictionary new]; self.brightnessPrefix = [NSUUID.UUID.UUIDString stringByAppendingString:@":"]; } return self; }
- (void)restoreScreenIfIdle {
  // A same-value write by unrelated code is not observable in UIKit. Preserve
  // the initial baseline and never restore after an observable external change.
  if (!MizarScreenOwnerCount && MizarScreenWrote && UIApplication.sharedApplication.idleTimerDisabled == YES) UIApplication.sharedApplication.idleTimerDisabled = MizarScreenBaseline;
  if (!MizarScreenOwnerCount) MizarScreenWrote = NO;
}
- (void)releaseScreen {
  MizarScreenOwnerCount -= self.screenOwners.count; [self.screenOwners removeAllObjects]; [self restoreScreenIfIdle];
  for (NSString *owner in self.brightnessOwners.allKeys) {
    @try { MizarRestoreBrightness(self.brightnessOwners[owner], [self.brightnessPrefix stringByAppendingString:owner]); [self.brightnessOwners removeObjectForKey:owner]; }
    @catch (NSException *error) { MizarRetireBrightness(self.brightnessOwners[owner], [self.brightnessPrefix stringByAppendingString:owner]); [self.brightnessOwners removeObjectForKey:owner]; }
  }
  CHHapticEngine *engine = self.hapticEngine; self.hapticEngine = nil; self.hapticPlayer = nil;
  [engine stopWithCompletionHandler:nil]; // This engine belongs to this broker, not unrelated app haptics.
}
- (void)invoke:(NSString *)action args:(NSDictionary *)args callback:(LynxCallbackBlock)callback {
  void (^invalid)(void) = ^{ callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid system action arguments.")); };
  if (![args isKindOfClass:NSDictionary.class]) { invalid(); return; }
  if ([@[@"getVibrationCapabilities", @"vibratePattern"] containsObject:action]) {
    BOOL query = [action isEqual:@"getVibrationCapabilities"];
    NSArray<NSDictionary *> *segments = query ? nil : MizarVibrationSegments(args);
    if (query ? args.count != 0 : segments == nil) { invalid(); return; }
#if TARGET_OS_SIMULATOR
    BOOL hardware = NO;
#else
    BOOL hardware = CHHapticEngine.capabilitiesForHardware.supportsHaptics;
#endif
    if (query) { callback(@{@"data":@{@"platform":@"ios", @"hardware":@(hardware), @"pattern":@(hardware), @"intensity":@(hardware), @"maxSegments":@16, @"maxDuration":@1000}}); return; }
    if (!hardware) { callback(MizarFailure(@"UNSUPPORTED", @"This device does not support Core Haptics.")); return; }
    if (!MizarSceneIsActive(self.viewport)) { callback(MizarFailure(@"CANCELLED", @"Haptics require a foreground host.")); return; }
    NSError *error = nil;
    if (!self.hapticEngine) { self.hapticEngine = [[CHHapticEngine alloc] initAndReturnError:&error]; self.hapticEngine.playsHapticsOnly = YES; self.hapticEngine.autoShutdownEnabled = YES; }
    if (!self.hapticEngine || ![self.hapticEngine startAndReturnError:&error]) { callback(MizarFailure(MizarHapticFailureCode(error), @"The haptic engine could not start.")); return; }
    NSMutableArray<CHHapticEvent *> *events = [NSMutableArray new]; NSTimeInterval time = 0;
    for (NSDictionary *segment in segments) {
      NSTimeInterval duration = [segment[@"duration"] doubleValue] / 1000.0; NSNumber *value = segment[@"intensity"];
      if (!value || value.doubleValue > 0) {
        NSArray<CHHapticEventParameter *> *parameters = value ? @[[[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity value:value.floatValue]] : @[];
        [events addObject:[[CHHapticEvent alloc] initWithEventType:CHHapticEventTypeHapticContinuous parameters:parameters relativeTime:time duration:duration]];
      }
      time += duration;
    }
    CHHapticPattern *pattern = [[CHHapticPattern alloc] initWithEvents:events parameters:@[] error:&error];
    if (pattern) self.hapticPlayer = [self.hapticEngine createPlayerWithPattern:pattern error:&error];
    if (!pattern || !self.hapticPlayer || ![self.hapticPlayer startAtTime:0 error:&error]) { callback(MizarFailure(MizarHapticFailureCode(error), @"The haptic pattern could not start.")); return; }
    callback(@{@"data":NSNull.null}); return;
  }
  if ([@[@"getHapticCapabilities", @"vibrateShort", @"vibrateLong", @"vibrate", @"selectionFeedback", @"notificationFeedback"] containsObject:action]) {
    NSString *type = args[@"type"];
    NSTimeInterval duration = 0.4; // Preserve the original vibrateLong request.
    BOOL semantic = [action isEqual:@"selectionFeedback"] || [action isEqual:@"notificationFeedback"];
    if (semantic) {
      type = MizarSemanticFeedbackType(action, args);
      if (!type) { invalid(); return; }
    } else if ([action isEqual:@"vibrateShort"]) {
      if (!MizarActionKeys(args, @[@"type"]) || ![type isKindOfClass:NSString.class] || ![@[@"light", @"medium", @"heavy"] containsObject:type]) { invalid(); return; }
    } else if ([action isEqual:@"vibrate"]) {
      duration = MizarVibrationDuration(args);
      if (duration == 0) { invalid(); return; }
    } else if (args.count) { invalid(); return; }
#if TARGET_OS_SIMULATOR
    BOOL hardware = NO;
#else
    BOOL hardware = CHHapticEngine.capabilitiesForHardware.supportsHaptics;
#endif
    if ([action isEqual:@"getHapticCapabilities"]) {
      callback(@{@"data":@{@"platform":@"ios", @"hardware":@(hardware), @"intensityControl":@(hardware), @"vibrateShort":@(hardware), @"vibrateLong":@(hardware), @"shortTypes":hardware ? @[@"light", @"medium", @"heavy"] : @[],
        @"selectionFeedback":@(hardware), @"notificationFeedback":@(hardware), @"notificationTypes":hardware ? @[@"success", @"warning", @"error"] : @[]}}); return;
    }
    if (!hardware) { callback(MizarFailure(@"UNSUPPORTED", @"This device does not support Core Haptics.")); return; }
    if (!MizarSceneIsActive(self.viewport)) { callback(MizarFailure(@"CANCELLED", @"Haptics require a foreground host.")); return; }
    if (semantic) {
      // iOS 15 APIs only. UIKit applies user settings; no AudioServices fallback,
      // permission prompt, global engine or claim that physical motion occurred.
      if ([action isEqual:@"selectionFeedback"]) {
        UISelectionFeedbackGenerator *generator = [UISelectionFeedbackGenerator new];
        [generator prepare]; [generator selectionChanged];
      } else {
        UINotificationFeedbackGenerator *generator = [UINotificationFeedbackGenerator new];
        [generator prepare]; [generator notificationOccurred:MizarNotificationFeedbackType(type)];
      }
      callback(@{@"data":NSNull.null}); return;
    }
    if ([action isEqual:@"vibrateShort"]) {
      UIImpactFeedbackStyle style = [type isEqual:@"light"] ? UIImpactFeedbackStyleLight : [type isEqual:@"heavy"] ? UIImpactFeedbackStyleHeavy : UIImpactFeedbackStyleMedium;
      UIImpactFeedbackGenerator *generator = [[UIImpactFeedbackGenerator alloc] initWithStyle:style]; [generator prepare]; [generator impactOccurred];
      callback(@{@"data":NSNull.null}); return; // Dispatch acceptance, not proof of a physical effect.
    }
    NSError *error = nil;
    if (!self.hapticEngine) {
      self.hapticEngine = [[CHHapticEngine alloc] initAndReturnError:&error];
      self.hapticEngine.playsHapticsOnly = YES;
      self.hapticEngine.autoShutdownEnabled = YES;
    }
    if (!self.hapticEngine || ![self.hapticEngine startAndReturnError:&error]) { callback(MizarFailure(MizarHapticFailureCode(error), @"The haptic engine could not start.")); return; }
    CHHapticEventParameter *intensity = [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity value:0.8];
    CHHapticEvent *event = [[CHHapticEvent alloc] initWithEventType:CHHapticEventTypeHapticContinuous parameters:@[intensity] relativeTime:0 duration:duration];
    CHHapticPattern *pattern = [[CHHapticPattern alloc] initWithEvents:@[event] parameters:@[] error:&error];
    if (pattern) self.hapticPlayer = [self.hapticEngine createPlayerWithPattern:pattern error:&error];
    if (!pattern || !self.hapticPlayer || ![self.hapticPlayer startAtTime:0 error:&error]) { callback(MizarFailure(MizarHapticFailureCode(error), @"The haptic pattern could not start.")); return; }
    callback(@{@"data":NSNull.null}); return;
  }
  if ([@[@"getScreenBrightness", @"setScreenBrightness", @"restoreScreenBrightness"] containsObject:action]) {
    NSString *owner = args[@"ownerId"];
    BOOL set = [action isEqual:@"setScreenBrightness"], restore = [action isEqual:@"restoreScreenBrightness"];
    if (set || restore) {
      if (!MizarActionKeys(args, set ? @[@"value", @"ownerId"] : @[@"ownerId"]) || !MizarActionText(owner, 160) || !owner.length || MizarMatches(owner, @"[\\x00-\\x1f\\x7f-\\x9f]")) { invalid(); return; }
    } else if (args.count) { invalid(); return; }
    UIScreen *screen = restore ? self.brightnessOwners[owner] : self.viewport.window.screen;
    if (restore && !screen) { callback(@{@"data":NSNull.null}); return; }
    if (!screen || screen != UIScreen.mainScreen) { callback(MizarFailure(@"UNSUPPORTED", @"Brightness is available only for the host's main screen.")); return; }
    CGFloat value = screen.brightness;
    if (!isfinite(value) || value < 0 || value > 1) { callback(MizarFailure(@"UNSUPPORTED", @"Screen brightness cannot be read reliably.")); return; }
    if (!set && !restore) {
      MizarBrightnessState *state = [MizarBrightnessStates() objectForKey:screen];
      BOOL application = state.order.count && MizarBrightnessEqual(value, state.last);
      callback(@{@"data":@{@"value":@(value), @"scope":@"screen", @"mode":application ? @"application" : @"system"}}); return;
    }
    if (set) {
      id raw = args[@"value"];
      if (![raw isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)raw) == CFBooleanGetTypeID() || !isfinite([raw doubleValue]) || [raw doubleValue] < 0 || [raw doubleValue] > 1) { invalid(); return; }
      if (!MizarSceneIsActive(self.viewport)) { callback(MizarFailure(@"CANCELLED", @"Brightness changes require a foreground host.")); return; }
    }
    @try {
      NSString *token = [self.brightnessPrefix stringByAppendingString:owner];
      if (set) { MizarSetBrightness(screen, token, [args[@"value"] doubleValue]); self.brightnessOwners[owner] = screen; }
      else { MizarRestoreBrightness(screen, token); [self.brightnessOwners removeObjectForKey:owner]; }
    } @catch (NSException *error) { callback(MizarFailure(@"SYSTEM_ERROR", @"The screen rejected this brightness operation.")); return; }
    callback(@{@"data":NSNull.null}); return;
  }
  if ([action isEqual:@"setKeepScreenOn"]) {
    NSString *owner = args[@"ownerId"]; id keep = args[@"keepScreenOn"];
    if (!MizarActionKeys(args, @[@"keepScreenOn", @"ownerId"]) || !MizarActionText(owner, 160) || !owner.length || MizarMatches(owner, @"[\\x00-\\x1f\\x7f-\\x9f]") || ![keep isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)keep) != CFBooleanGetTypeID()) { invalid(); return; }
    if ([keep boolValue]) {
      if (!MizarSceneIsActive(self.viewport)) { callback(MizarFailure(@"CANCELLED", @"Screen leases require a foreground host.")); return; }
      if (![self.screenOwners containsObject:owner]) {
        if (!MizarScreenOwnerCount) {
          MizarScreenBaseline = UIApplication.sharedApplication.idleTimerDisabled;
          MizarScreenWrote = !MizarScreenBaseline;
          if (MizarScreenWrote) UIApplication.sharedApplication.idleTimerDisabled = YES;
        }
        [self.screenOwners addObject:owner]; MizarScreenOwnerCount++;
      }
    } else if ([self.screenOwners containsObject:owner]) {
      [self.screenOwners removeObject:owner]; MizarScreenOwnerCount--; [self restoreScreenIfIdle];
    }
    callback(@{@"data":NSNull.null}); return;
  }
  if ([action isEqual:@"getBatteryInfo"]) {
    if (args.count) { invalid(); return; }
    UIDevice *device = UIDevice.currentDevice; BOOL previous = device.batteryMonitoringEnabled;
    device.batteryMonitoringEnabled = YES;
    float level = device.batteryLevel; UIDeviceBatteryState state = device.batteryState;
    device.batteryMonitoringEnabled = previous;
    id charging = state == UIDeviceBatteryStateUnknown ? (id)NSNull.null : ((state == UIDeviceBatteryStateCharging || state == UIDeviceBatteryStateFull) ? @YES : @NO);
    callback(@{@"data":@{@"level":isfinite(level) && level >= 0 && level <= 1 ? @(level) : (id)NSNull.null, @"isCharging":charging}}); return;
  }
  NSURL *url = nil; NSString *section = nil;
  if ([action isEqual:@"openURL"]) {
    if (!MizarActionKeys(args, @[@"url"]) || !(url = MizarActionExternalURL(args[@"url"]))) { invalid(); return; }
  } else if ([action isEqual:@"makePhoneCall"]) {
    NSString *value = args[@"phoneNumber"];
    if (!MizarActionKeys(args, @[@"phoneNumber"]) || !MizarActionText(value, 64) || !MizarMatches(value, @"\\A\\+?[0-9 ()-]+\\z")) { invalid(); return; }
    NSString *digits = [[value componentsSeparatedByCharactersInSet:NSCharacterSet.decimalDigitCharacterSet.invertedSet] componentsJoinedByString:@""];
    if (digits.length < 1 || digits.length > 20) { invalid(); return; }
    NSString *number = [[value componentsSeparatedByCharactersInSet:[NSCharacterSet characterSetWithCharactersInString:@" ()-"]] componentsJoinedByString:@""];
    // iOS 10.3+ presents the system confirmation before calling (minimum is 15).
    url = [NSURL URLWithString:[@"tel:" stringByAppendingString:MizarActionEncode(number)]];
  } else if ([action isEqual:@"composeEmail"]) {
    NSArray *to = args[@"to"]; NSString *subject = args[@"subject"] ?: @"", *body = args[@"body"] ?: @"";
    if (!MizarActionKeys(args, @[@"to", @"subject", @"body"]) || ![to isKindOfClass:NSArray.class] || to.count < 1 || to.count > 20 || !MizarActionText(subject, 200) || !MizarActionText(body, 10000) || MizarMatches(subject, @"[\\x00-\\x1f\\x7f-\\x9f]") || MizarMatches(body, @"[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f-\\x9f]")) { invalid(); return; }
    NSMutableArray *recipients = [NSMutableArray new];
    for (id item in to) { if (!MizarMailbox(item)) { invalid(); return; } [recipients addObject:MizarActionEncode(item)]; }
    url = [NSURL URLWithString:[NSString stringWithFormat:@"mailto:%@?subject=%@&body=%@", [recipients componentsJoinedByString:@","], MizarActionEncode(subject), MizarActionEncode(body)]];
  } else {
    section = args[@"section"];
    if (!MizarActionKeys(args, @[@"section"]) || ![section isKindOfClass:NSString.class] || ![@[@"app", @"wifi", @"wireless", @"location", @"security", @"lock-password", @"bluetooth", @"data-roaming", @"date", @"display", @"notifications", @"sound", @"storage", @"battery-optimization", @"nfc", @"device", @"vpn", @"accessibility", @"development", @"hotspot"] containsObject:section]) { invalid(); return; }
    if ([section isEqual:@"app"]) url = [NSURL URLWithString:UIApplicationOpenSettingsURLString];
    else if ([section isEqual:@"notifications"]) {
      if (@available(iOS 15.4, *)) url = [NSURL URLWithString:UIApplicationOpenNotificationSettingsURLString];
    }
    if (!url) { callback(MizarFailure(@"UNSUPPORTED", @"This settings section has no public API on this iOS version.")); return; }
  }
  if (!url) { invalid(); return; }
  [UIApplication.sharedApplication openURL:url options:@{} completionHandler:^(BOOL opened) {
    callback(opened ? @{@"data":section ? @{@"opened":@YES, @"section":section} : @{@"opened":@YES}} : MizarFailure(@"UNSUPPORTED", @"The operating system could not open a handler."));
  }];
}
@end

@interface MizarLocationSession : NSObject
@property(nonatomic, copy) NSString *key;
@property(nonatomic, copy) NSString *identifier;
@property(nonatomic, assign) BOOL watch;
@property(nonatomic, assign) BOOL highAccuracy;
@property(nonatomic, assign) BOOL established;
@property(nonatomic, strong) NSDate *started;
@property(nonatomic, strong) NSTimer *timer;
@property(nonatomic, copy) LynxCallbackBlock reply;
@end
@implementation MizarLocationSession
@end

@interface MizarGeocodeJob : NSObject
@property(nonatomic, strong) CLGeocoder *geocoder;
@property(nonatomic, strong) NSTimer *timer;
@property(nonatomic, copy) LynxCallbackBlock reply;
@end
@implementation MizarGeocodeJob
@end

/** 单个前台 CLLocationManager；实时请求与显式缓存读取分离，不申请后台定位。 */
@interface MizarLocationService : NSObject <CLLocationManagerDelegate>
@property(nonatomic, weak) UIView *viewport;
@property(nonatomic, strong) CLLocationManager *manager;
@property(nonatomic, strong) NSMutableDictionary<NSString *, MizarLocationSession *> *sessions;
@property(nonatomic, strong) NSMutableDictionary<NSString *, MizarGeocodeJob *> *geocodes;
@property(nonatomic, copy) void (^authorize)(LynxCallbackBlock callback);
@property(nonatomic, copy) void (^emit)(NSDictionary *event);
@property(nonatomic, assign) BOOL requestingPermission;
@property(atomic, assign) BOOL closing;
@property(nonatomic, assign) BOOL disposed;
+ (BOOL)handles:(NSString *)action;
- (void)invoke:(NSString *)action args:(NSDictionary *)args callback:(LynxCallbackBlock)callback;
- (void)dispose;
@end

@implementation MizarLocationService
- (instancetype)init {
  if ((self = [super init])) {
    self.sessions = [NSMutableDictionary new];
    self.geocodes = [NSMutableDictionary new];
    self.manager = [CLLocationManager new]; self.manager.delegate = self;
    self.manager.allowsBackgroundLocationUpdates = NO;
    self.manager.pausesLocationUpdatesAutomatically = NO;
    self.manager.distanceFilter = kCLDistanceFilterNone;
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(background:) name:UISceneDidEnterBackgroundNotification object:nil];
  }
  return self;
}
+ (BOOL)handles:(NSString *)action { return [@[@"getLocation", @"watchLocation", @"cancelLocationRequest", @"unwatchLocation", @"getLocationState", @"getLastKnownLocation", @"reverseGeocode", @"cancelReverseGeocode"] containsObject:action]; }
- (BOOL)foreground { return MizarSceneIsForeground(self.viewport); }
- (BOOL)active:(MizarLocationSession *)session { return !self.closing && !self.disposed && self.sessions[session.key] == session; }
- (BOOL)authorized {
  CLAuthorizationStatus status = self.manager.authorizationStatus;
  return status == kCLAuthorizationStatusAuthorizedAlways || status == kCLAuthorizationStatusAuthorizedWhenInUse;
}
- (void)send:(NSDictionary *)event {
  @try { if (!self.closing && self.emit) self.emit(event); }
  @catch (NSException *error) { NSLog(@"MizarRuntime location event consumer is unavailable."); }
}
- (void)remove:(MizarLocationSession *)session {
  [self.sessions removeObjectForKey:session.key]; [session.timer invalidate]; session.timer = nil;
  if (!self.sessions.count) [self.manager stopUpdatingLocation];
}
- (void)finish:(MizarLocationSession *)session code:(NSString *)code message:(NSString *)message notify:(BOOL)notify {
  if (self.sessions[session.key] != session) return;
  [self remove:session];
  LynxCallbackBlock reply = session.reply; session.reply = nil;
  if (session.watch && session.established) {
    if (notify) [self send:@{@"subscriptionId":session.identifier, @"error":@{@"code":code, @"message":message}}];
  } else MizarDeliverCallback(reply, MizarFailure(code, message));
}
- (void)failLocationSessions:(NSString *)code message:(NSString *)message {
  for (MizarLocationSession *session in self.sessions.allValues) [self finish:session code:code message:message notify:YES];
}
- (void)failAll:(NSString *)code message:(NSString *)message {
  [self failLocationSessions:code message:message];
  for (NSString *identifier in self.geocodes.allKeys) [self finishGeocode:identifier result:MizarFailure(code, message)];
}
- (void)finishGeocode:(NSString *)identifier result:(NSDictionary *)result {
  MizarGeocodeJob *job = self.geocodes[identifier]; if (!job) return;
  [self.geocodes removeObjectForKey:identifier]; [job.timer invalidate]; job.timer = nil;
  LynxCallbackBlock reply = job.reply; job.reply = nil;
  [job.geocoder cancelGeocode]; MizarDeliverCallback(reply, result);
}
- (void)geocode:(NSString *)action args:(NSDictionary *)args callback:(LynxCallbackBlock)callback {
  NSString *identifier = args[@"requestId"];
  if (![identifier isKindOfClass:NSString.class] || !identifier.length || identifier.length > 128) { MizarDeliverCallback(callback, MizarFailure(@"INVALID_ARGUMENT", @"Invalid geocoder request id.")); return; }
  if ([action isEqual:@"cancelReverseGeocode"]) { [self finishGeocode:identifier result:MizarFailure(@"CANCELLED", @"Reverse geocode cancelled.")]; MizarDeliverCallback(callback, @{@"data":NSNull.null}); return; }
  if (self.disposed || self.closing || ![self foreground]) { MizarDeliverCallback(callback, MizarFailure(@"CANCELLED", @"Geocoder requires an active foreground owner.")); return; }
  NSNumber *latitude = args[@"latitude"], *longitude = args[@"longitude"];
  if (![latitude isKindOfClass:NSNumber.class] || ![longitude isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)latitude) == CFBooleanGetTypeID() || CFGetTypeID((__bridge CFTypeRef)longitude) == CFBooleanGetTypeID() || !isfinite(latitude.doubleValue) || !isfinite(longitude.doubleValue) || fabs(latitude.doubleValue) > 90 || fabs(longitude.doubleValue) > 180) { MizarDeliverCallback(callback, MizarFailure(@"INVALID_ARGUMENT", @"Invalid WGS84 coordinates.")); return; }
  if (self.geocodes.count >= 4 || self.geocodes[identifier]) { MizarDeliverCallback(callback, MizarFailure(@"RESOURCE_EXHAUSTED", @"System geocoder is busy.")); return; }
  MizarGeocodeJob *job = [MizarGeocodeJob new]; job.geocoder = [CLGeocoder new]; job.reply = callback; self.geocodes[identifier] = job;
  __weak typeof(self) weakSelf = self;
  job.timer = [NSTimer scheduledTimerWithTimeInterval:14 repeats:NO block:^(NSTimer *timer) { [weakSelf finishGeocode:identifier result:MizarFailure(@"TIMEOUT", @"System geocoder timed out.")]; }];
  CLLocation *location = [[CLLocation alloc] initWithLatitude:latitude.doubleValue longitude:longitude.doubleValue];
  [job.geocoder reverseGeocodeLocation:location preferredLocale:[NSLocale localeWithLocaleIdentifier:@"zh_CN"] completionHandler:^(NSArray<CLPlacemark *> *places, NSError *error) {
    dispatch_async(dispatch_get_main_queue(), ^{
      typeof(self) self = weakSelf; if (!self || self.geocodes[identifier] != job) return;
      if (self.disposed || self.closing || ![self foreground]) { [self finishGeocode:identifier result:MizarFailure(@"CANCELLED", @"Geocoder owner ended.")]; return; }
      CLPlacemark *place = places.firstObject;
      if (error || !place) { [self finishGeocode:identifier result:MizarFailure(@"SYSTEM_ERROR", @"System reverse geocoding failed.")]; return; }
      NSString *province = place.administrativeArea ?: @"", *city = place.locality ?: @"", *district = place.subLocality ?: @"";
      if (!city.length && [@[@"北京市", @"天津市", @"上海市", @"重庆市"] containsObject:province]) city = province;
      NSMutableArray<NSString *> *parts = [NSMutableArray new];
      for (NSString *part in @[province, city, district, place.thoroughfare ?: @"", place.subThoroughfare ?: @""]) if (part.length && ![parts containsObject:part]) [parts addObject:part];
      NSString *formatted = [parts componentsJoinedByString:@""];
      [self finishGeocode:identifier result:@{@"data":@{@"province":province, @"city":city, @"district":district, @"address":formatted, @"formattedAddress":formatted}}];
    });
  }];
}
- (void)startUpdates {
  if (self.closing || self.disposed || !self.sessions.count) return;
  if (![self foreground]) { [self failAll:@"CANCELLED" message:@"App entered background."]; return; }
  if (![CLLocationManager locationServicesEnabled]) { [self failLocationSessions:@"SYSTEM_ERROR" message:@"系统定位服务未开启。"]; return; }
  BOOL high = NO; for (MizarLocationSession *session in self.sessions.allValues) high |= session.highAccuracy;
  self.manager.desiredAccuracy = high ? kCLLocationAccuracyBest : kCLLocationAccuracyHundredMeters;
  [self.manager startUpdatingLocation];
}
- (void)readLastKnownLocation:(NSDictionary *)args callback:(LynxCallbackBlock)callback {
  NSNumber *maxAge = args[@"maxAge"], *maxAccuracy = args[@"maxAccuracy"];
  if (!MizarInteger(maxAge, 1, 300000) || ![maxAccuracy isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)maxAccuracy) == CFBooleanGetTypeID() || !isfinite(maxAccuracy.doubleValue) || maxAccuracy.doubleValue <= 0 || maxAccuracy.doubleValue > 10000) {
    MizarDeliverCallback(callback, MizarFailure(@"INVALID_ARGUMENT", @"位置缓存的时效或精度限制无效。")); return;
  }
  if (self.closing || self.disposed || ![self foreground]) { MizarDeliverCallback(callback, MizarFailure(@"CANCELLED", @"只能在有效的前台页面读取位置缓存。")); return; }
  if (![self authorized]) { MizarDeliverCallback(callback, MizarFailure(@"PERMISSION_DENIED", @"尚未获得定位权限。")); return; }
  if (![CLLocationManager locationServicesEnabled]) { MizarDeliverCallback(callback, MizarFailure(@"SYSTEM_ERROR", @"系统定位服务未开启。")); return; }
  // location 属性只读取已有结果；不得调用 requestLocation/startUpdatingLocation 或授权方法。
  CLLocation *location = self.manager.location;
  double timestamp = location.timestamp ? [location.timestamp timeIntervalSince1970] * 1000 : NAN;
  double age = NSDate.date.timeIntervalSince1970 * 1000 - timestamp;
  if (!location || !CLLocationCoordinate2DIsValid(location.coordinate) || !isfinite(location.coordinate.latitude) || !isfinite(location.coordinate.longitude) ||
      !isfinite(location.horizontalAccuracy) || location.horizontalAccuracy < 0 || location.horizontalAccuracy > maxAccuracy.doubleValue ||
      !isfinite(timestamp) || timestamp <= 0 || !isfinite(age) || age < 0 || age > maxAge.doubleValue) {
    MizarDeliverCallback(callback, @{@"data":NSNull.null}); return;
  }
  BOOL vertical = isfinite(location.verticalAccuracy) && location.verticalAccuracy >= 0;
  NSDictionary *info = @{@"latitude":@(location.coordinate.latitude), @"longitude":@(location.coordinate.longitude), @"accuracy":@(location.horizontalAccuracy),
    @"altitude":vertical && isfinite(location.altitude) ? @(location.altitude) : (id)NSNull.null,
    @"altitudeAccuracy":vertical ? @(location.verticalAccuracy) : (id)NSNull.null,
    @"heading":isfinite(location.course) && location.course >= 0 && location.course < 360 ? @(location.course) : (id)NSNull.null,
    @"speed":isfinite(location.speed) && location.speed >= 0 ? @(location.speed) : (id)NSNull.null,
    @"timestamp":@(timestamp), @"coordinateSystem":@"wgs84"};
  MizarDeliverCallback(callback, @{@"data":info});
}
- (void)invoke:(NSString *)action args:(NSDictionary *)args callback:(LynxCallbackBlock)callback {
  if ([action isEqual:@"getLocationState"]) { MizarDeliverCallback(callback, self.disposed ? MizarFailure(@"CANCELLED", @"Location owner ended.") : @{@"data":@{@"available":@YES, @"enabled":@([CLLocationManager locationServicesEnabled])}}); return; }
  if ([action isEqual:@"getLastKnownLocation"]) { [self readLastKnownLocation:args callback:callback]; return; }
  if ([action isEqual:@"reverseGeocode"] || [action isEqual:@"cancelReverseGeocode"]) { [self geocode:action args:args callback:callback]; return; }
  BOOL watch = [action isEqual:@"watchLocation"] || [action isEqual:@"unwatchLocation"];
  NSString *identifier = args[watch ? @"subscriptionId" : @"requestId"];
  if (![identifier isKindOfClass:NSString.class] || !identifier.length || identifier.length > 128) {
    MizarDeliverCallback(callback, MizarFailure(@"INVALID_ARGUMENT", @"Location id must contain 1 to 128 characters.")); return;
  }
  NSString *key = [NSString stringWithFormat:@"%@:%@", watch ? @"watch" : @"request", identifier];
  if ([action isEqual:@"cancelLocationRequest"] || [action isEqual:@"unwatchLocation"]) {
    MizarLocationSession *session = self.sessions[key];
    if (session) [self finish:session code:@"CANCELLED" message:@"Location operation cancelled." notify:NO];
    MizarDeliverCallback(callback, @{@"data":NSNull.null}); return;
  }
  id accuracy = args[@"accuracy"] ?: @"balanced"; id timeout = args[@"timeout"] ?: @15000;
  if (![@[@"balanced", @"high"] containsObject:accuracy] || !MizarInteger(timeout, 1, 120000)) {
    MizarDeliverCallback(callback, MizarFailure(@"INVALID_ARGUMENT", @"Invalid location accuracy or timeout.")); return;
  }
  if (self.closing || self.disposed || ![self foreground]) {
    MizarDeliverCallback(callback, MizarFailure(@"CANCELLED", @"Location is available only while the app is in the foreground.")); return;
  }
  if (self.sessions[key]) { MizarDeliverCallback(callback, MizarFailure(@"INVALID_ARGUMENT", @"Location id is already active.")); return; }
  MizarLocationSession *session = [MizarLocationSession new];
  session.key = key; session.identifier = identifier; session.watch = watch;
  session.highAccuracy = [accuracy isEqual:@"high"]; session.started = NSDate.date; session.reply = callback;
  self.sessions[key] = session;
  __weak typeof(self) weakSelf = self; __weak MizarLocationSession *weakSession = session;
  session.timer = [NSTimer scheduledTimerWithTimeInterval:[timeout doubleValue] / 1000.0 repeats:NO block:^(NSTimer *timer) {
    MizarLocationSession *pending = weakSession;
    if (pending) [weakSelf finish:pending code:@"TIMEOUT" message:@"在限定时间内未能获取当前位置，请稍后重试。" notify:YES];
  }];
  if ([self authorized]) [self startUpdates];
  else if (!self.requestingPermission) {
    self.requestingPermission = YES;
    self.authorize(^(id envelope) {
      void (^resume)(void) = ^{
        MizarLocationService *owner = weakSelf;
        if (!owner || owner.closing || owner.disposed) return;
        owner.requestingPermission = NO;
        if ([owner authorized]) [owner startUpdates];
        else {
          NSDictionary *error = [envelope isKindOfClass:NSDictionary.class] ? envelope[@"error"] : nil;
          [owner failLocationSessions:error[@"code"] ?: @"PERMISSION_DENIED" message:error[@"message"] ?: @"尚未获得定位权限。"];
        }
      };
      if (NSThread.isMainThread) resume(); else dispatch_async(dispatch_get_main_queue(), resume);
    });
  }
}
- (void)locationManager:(CLLocationManager *)manager didUpdateLocations:(NSArray<CLLocation *> *)locations {
  if (self.closing || self.disposed) return;
  if (![self foreground]) { [self failAll:@"CANCELLED" message:@"App entered background."]; return; }
  CLLocation *location = locations.lastObject;
  if (!location || !CLLocationCoordinate2DIsValid(location.coordinate) || !isfinite(location.coordinate.latitude) || !isfinite(location.coordinate.longitude)
      || !isfinite(location.horizontalAccuracy) || location.horizontalAccuracy < 0) return;
  double timestamp = [location.timestamp timeIntervalSince1970] * 1000;
  BOOL vertical = isfinite(location.verticalAccuracy) && location.verticalAccuracy >= 0;
  NSDictionary *info = @{@"latitude":@(location.coordinate.latitude), @"longitude":@(location.coordinate.longitude), @"accuracy":@(location.horizontalAccuracy),
    @"altitude":vertical && isfinite(location.altitude) ? @(location.altitude) : (id)NSNull.null,
    @"altitudeAccuracy":vertical ? @(location.verticalAccuracy) : (id)NSNull.null,
    @"heading":isfinite(location.course) && location.course >= 0 && location.course < 360 ? @(location.course) : (id)NSNull.null,
    @"speed":isfinite(location.speed) && location.speed >= 0 ? @(location.speed) : (id)NSNull.null,
    @"timestamp":isfinite(timestamp) && timestamp > 0 ? @(timestamp) : (id)NSNull.null, @"coordinateSystem":@"wgs84"};
  for (MizarLocationSession *session in self.sessions.allValues) {
    // CLLocation may first report a cached fix. Accept only a sample measured
    // since this request began; never stamp the response with the delivery time.
    if (![self active:session] || !location.timestamp || [location.timestamp compare:session.started] == NSOrderedAscending) continue;
    [session.timer invalidate]; session.timer = nil;
    LynxCallbackBlock reply = session.reply; session.reply = nil;
    if (session.watch) {
      BOOL first = !session.established; session.established = YES;
      [self send:@{@"subscriptionId":session.identifier, @"location":info}];
      if (first) MizarDeliverCallback(reply, @{@"data":@{@"subscribed":@YES}});
    } else { [self remove:session]; MizarDeliverCallback(reply, @{@"data":info}); }
  }
}
- (void)locationManager:(CLLocationManager *)manager didFailWithError:(NSError *)error {
  if (self.closing || self.disposed || manager != self.manager || !self.sessions.count) return;
  BOOL coreLocation = [error.domain isEqualToString:kCLErrorDomain];
#if DEBUG
  // 仅记录系统错误类型，不记录坐标、地址或请求参数。
  NSLog(@"[MizarLocation] iOS location update error coreLocation=%d code=%ld", coreLocation, (long)error.code);
#endif
  // startUpdatingLocation 在暂时无法确定位置时会继续采样；保留原超时和 watch，
  // 既不重启定位，也不影响使用独立 CLGeocoder 的地址请求。
  if (coreLocation && error.code == kCLErrorLocationUnknown) return;
  BOOL denied = coreLocation && error.code == kCLErrorDenied;
  NSString *message = denied ? @"尚未获得定位权限。" :
    (coreLocation && error.code == kCLErrorNetwork ? @"定位网络暂不可用，请检查网络后重试。" : @"系统未能获取当前位置，请稍后重试。");
  [self failLocationSessions:denied ? @"PERMISSION_DENIED" : @"SYSTEM_ERROR" message:message];
}
- (void)locationManagerDidChangeAuthorization:(CLLocationManager *)manager {
  if (self.closing || self.disposed) return;
  if (manager.authorizationStatus == kCLAuthorizationStatusDenied || manager.authorizationStatus == kCLAuthorizationStatusRestricted) {
    [self failLocationSessions:@"PERMISSION_DENIED" message:@"尚未获得定位权限。"];
  }
}
- (void)background:(NSNotification *)notification { if (MizarSceneNotificationOwnsView(notification, self.viewport)) [self failAll:@"CANCELLED" message:@"App entered background."]; }
- (void)dispose {
  if (self.disposed) return;
  self.closing = YES; self.disposed = YES;
  [self failAll:@"CANCELLED" message:@"Runtime disposed."];
  [self.manager stopUpdatingLocation]; self.manager.delegate = nil;
  [NSNotificationCenter.defaultCenter removeObserver:self]; self.authorize = nil; self.emit = nil;
}
- (void)dealloc { [_manager stopUpdatingLocation]; _manager.delegate = nil; [NSNotificationCenter.defaultCenter removeObserver:self]; }
@end

/** Bounded network reads: the limit applies while downloading, not after allocation. */
@interface MizarImageRequest : NSObject <NSURLSessionDataDelegate>
@property(nonatomic, strong) NSURLSession *session;
@property(nonatomic, strong) NSURLSessionDataTask *task;
@property(nonatomic, strong) NSMutableData *bytes;
@property(nonatomic, copy) void (^completion)(NSData *data);
- (void)load:(NSURL *)url completion:(void (^)(NSData *data))completion;
- (void)cancel;
@end
@implementation MizarImageRequest
- (void)finish:(NSData *)data {
  void (^completion)(NSData *) = self.completion; self.completion = nil;
  [self.session invalidateAndCancel]; self.session = nil; self.task = nil; self.bytes = nil;
  if (completion) completion(data);
}
- (void)load:(NSURL *)url completion:(void (^)(NSData *))completion {
  self.completion = completion;
  if (url.isFileURL) {
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
      NSInputStream *stream = [NSInputStream inputStreamWithURL:url]; [stream open];
      NSMutableData *data = [NSMutableData new]; uint8_t buffer[16384]; NSInteger length; BOOL failed = NO;
      while ((length = [stream read:buffer maxLength:sizeof(buffer)]) > 0) {
        if (data.length + (NSUInteger)length > MizarImageByteLimit) { failed = YES; break; }
        [data appendBytes:buffer length:(NSUInteger)length];
      }
      failed |= length < 0; [stream close];
      dispatch_async(dispatch_get_main_queue(), ^{ [self finish:failed ? nil : data]; });
    });
    return;
  }
  NSURLSessionConfiguration *configuration = NSURLSessionConfiguration.ephemeralSessionConfiguration;
  configuration.timeoutIntervalForRequest = 15; configuration.timeoutIntervalForResource = 30;
  configuration.URLCache = nil;
  self.bytes = [NSMutableData new];
  self.session = [NSURLSession sessionWithConfiguration:configuration delegate:self delegateQueue:NSOperationQueue.mainQueue];
  self.task = [self.session dataTaskWithURL:url]; [self.task resume];
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveResponse:(NSURLResponse *)response completionHandler:(void (^)(NSURLSessionResponseDisposition))completionHandler {
  NSInteger status = [response isKindOfClass:NSHTTPURLResponse.class] ? ((NSHTTPURLResponse *)response).statusCode : 0;
  BOOL valid = status >= 200 && status < 300 && response.expectedContentLength <= (int64_t)MizarImageByteLimit;
  completionHandler(valid ? NSURLSessionResponseAllow : NSURLSessionResponseCancel);
  if (!valid) [self finish:nil];
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
  if (!self.completion) return;
  if (self.bytes.length + data.length > MizarImageByteLimit) [self finish:nil];
  else [self.bytes appendData:data];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))completionHandler {
  BOOL secure = [request.URL.scheme.lowercaseString isEqual:@"https"];
  completionHandler(secure ? request : nil); if (!secure) [self finish:nil];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error { [self finish:error ? nil : self.bytes]; }
- (void)cancel { [self finish:nil]; }
@end

/** 所有权与回调留在主线程；文件操作和网络数据回调共用有序后台队列。 */
@interface MizarTransferTask : NSObject <NSURLSessionDataDelegate, NSURLSessionTaskDelegate>
@property(nonatomic, copy) NSString *identifier;
@property(nonatomic, assign) BOOL download;
@property(nonatomic, assign) NSUInteger maximum;
@property(nonatomic, assign) NSUInteger loaded;
@property(atomic, assign) BOOL terminal;
@property(nonatomic, assign) BOOL preparing;
@property(nonatomic, assign) BOOL cleaned;
@property(nonatomic, assign) BOOL registered;
@property(nonatomic, strong) NSURL *temporary;
@property(nonatomic, strong) NSURL *destination;
@property(nonatomic, strong) NSURL *source;
@property(nonatomic, strong) NSURL *multipart;
@property(nonatomic, strong) NSData *prefix;
@property(nonatomic, strong) NSData *suffix;
@property(nonatomic, copy) NSArray<NSURL *> *multipartSources;
@property(nonatomic, assign) uint64_t uploadSourceBytes;
@property(nonatomic, copy) NSArray<NSData *> *multipartPrefixes;
@property(nonatomic, strong) NSMutableURLRequest *request;
@property(nonatomic, strong) NSURLSession *session;
@property(nonatomic, strong) NSURLSessionTask *networkTask;
@property(nonatomic, strong) dispatch_queue_t ioQueue;
@property(nonatomic, strong) NSOperationQueue *delegateQueue;
@property(nonatomic, assign) BOOL ioStopped;
@property(nonatomic, assign) BOOL networkStarted, networkFinished, completionReceived;
@property(nonatomic, copy) NSDictionary *pendingProgress;
@property(nonatomic, assign) NSTimeInterval lastProgressTime;
@property(nonatomic, assign) BOOL progressScheduled;
@property(nonatomic, assign) BOOL progressInFlight;
@property(nonatomic, strong) NSHTTPURLResponse *response;
@property(nonatomic, strong) NSMutableData *bytes;
@property(nonatomic, assign) FILE *output;
@property(nonatomic, strong) NSTimer *timer;
@property(nonatomic, copy) LynxCallbackBlock reply;
@property(nonatomic, copy) void (^emit)(NSDictionary *event);
@property(nonatomic, copy) BOOL (^registerFile)(NSURL *file);
@property(nonatomic, copy) void (^releaseResources)(NSArray<NSURL *> *);
@property(atomic, copy) BOOL (^ownerActive)(void);
@property(nonatomic, copy) NSString *resourceId;
- (void)start:(NSTimeInterval)timeout;
- (void)cancel:(NSString *)code message:(NSString *)message;
@end

@implementation MizarTransferTask
- (instancetype)init {
  if ((self = [super init])) {
    self.ioQueue = dispatch_queue_create("org.mizar.transfer.io", dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_UTILITY, 0));
    self.delegateQueue = [NSOperationQueue new];
    self.delegateQueue.maxConcurrentOperationCount = 1;
    self.delegateQueue.qualityOfService = NSQualityOfServiceUtility;
    self.delegateQueue.underlyingQueue = self.ioQueue;
  }
  return self;
}
- (void)closeOutput { if (self.output) { fclose(self.output); self.output = NULL; } }
- (void)cleanup {
  // cancel 只发起异步取消；已启动的会话须等真实 delegate 完成，再释放名额和文件。
  if (self.networkStarted && !self.networkFinished) return;
  if (self.cleaned) return; self.cleaned = YES;
  [self.timer invalidate]; self.timer = nil;
  [self.session finishTasksAndInvalidate]; self.session = nil; self.networkTask = nil;
  NSMutableSet<NSURL *> *outputs = [NSMutableSet new];
  if (self.temporary) [outputs addObject:self.temporary];
  if (self.multipart) [outputs addObject:self.multipart];
  if (!self.registered && self.destination) [outputs addObject:self.destination];
  void (^release)(NSArray<NSURL *> *) = self.releaseResources; self.releaseResources = nil;
  self.emit = nil; self.registerFile = nil;
  // 排在已有写入/拼包之后清理，不能在 UI 线程关闭仍由后台写入的 FILE。
  dispatch_async(self.ioQueue, ^{
    [self closeOutput];
    NSMutableArray<NSURL *> *retained = [NSMutableArray new];
    for (NSURL *url in outputs) if (!MizarRemoveOwnedFile(url, (id<MizarCaptureCleanupFilesystem>)NSFileManager.defaultManager)) [retained addObject:url];
    self.pendingProgress = nil; self.progressScheduled = NO;
    self.bytes = nil; self.prefix = nil; self.suffix = nil;
    self.multipartSources = nil; self.multipartPrefixes = nil;
    self.ownerActive = nil;
    // 原始 owner 的配额、文件登记与源文件租约仍只在主线程修改。
    dispatch_async(dispatch_get_main_queue(), ^{ if (release) release(retained); });
  });
}
- (void)cancel:(NSString *)code message:(NSString *)message {
  if (!NSThread.isMainThread) { dispatch_async(dispatch_get_main_queue(), ^{ [self cancel:code message:message]; }); return; }
  if (self.terminal) return; self.terminal = YES;
  [self.timer invalidate]; self.timer = nil;
  [self.networkTask cancel];
  LynxCallbackBlock reply = self.reply; self.reply = nil; MizarDeliverCallback(reply, MizarFailure(code, message));
  [self cleanup];
}
- (void)failIO:(NSString *)code message:(NSString *)message {
  if (self.ioStopped || self.terminal) return;
  self.ioStopped = YES;
  [self cancel:code message:message];
}
- (void)startNetwork:(NSTimeInterval)timeout {
  if (self.terminal) { [self cleanup]; return; }
  if (self.ownerActive && !self.ownerActive()) { [self cancel:@"CANCELLED" message:@"Runtime disposed."]; return; }
  NSURLSessionConfiguration *configuration = NSURLSessionConfiguration.ephemeralSessionConfiguration;
  configuration.URLCache = nil; configuration.HTTPCookieStorage = nil; configuration.HTTPShouldSetCookies = NO;
  configuration.URLCredentialStorage = nil; configuration.HTTPMaximumConnectionsPerHost = 4;
  configuration.timeoutIntervalForRequest = timeout; configuration.timeoutIntervalForResource = timeout;
  self.session = [NSURLSession sessionWithConfiguration:configuration delegate:self delegateQueue:self.delegateQueue];
  if (self.download) self.networkTask = [self.session dataTaskWithRequest:self.request];
  else self.networkTask = [self.session uploadTaskWithRequest:self.request fromFile:self.multipart];
  self.networkStarted = self.networkTask != nil;
  [self.networkTask resume];
}
- (void)start:(NSTimeInterval)timeout {
  __weak typeof(self) weakSelf = self;
  self.timer = [NSTimer scheduledTimerWithTimeInterval:timeout repeats:NO block:^(NSTimer *timer) { [weakSelf cancel:@"TIMEOUT" message:@"Transfer timed out."]; }];
  if (self.download) {
    dispatch_async(self.ioQueue, ^{
      if (self.terminal) return;
      self.output = fopen(self.temporary.fileSystemRepresentation, "wb");
      BOOL opened = self.output != NULL;
      dispatch_async(dispatch_get_main_queue(), ^{
        if (self.terminal) return;
        if (!opened) { [self cancel:@"MEDIA_ERROR" message:@"Unable to create transfer cache."]; return; }
        [self startNetwork:timeout];
      });
    });
    return;
  }
  self.bytes = [NSMutableData new]; self.preparing = YES;
  // Spool the multipart body with bounded buffers; it is never bridged through JavaScript.
  dispatch_async(self.ioQueue, ^{
    if (self.terminal) return;
    FILE *output = fopen(self.multipart.fileSystemRepresentation, "wb");
    NSArray<NSURL *> *sources = self.multipartSources;
    NSArray<NSData *> *prefixes = self.multipartPrefixes;
    BOOL success = output && !self.terminal && sources.count > 0 && sources.count == prefixes.count;
    unsigned char buffer[32768]; unsigned long long copied = 0;
    for (NSUInteger index = 0; success && index < sources.count; index++) {
      if (self.terminal || (self.ownerActive && !self.ownerActive())) { success = NO; break; }
      NSData *prefix = prefixes[index];
      success = fwrite(prefix.bytes, 1, prefix.length, output) == prefix.length;
      FILE *input = success ? fopen(sources[index].fileSystemRepresentation, "rb") : NULL;
      if (!input) { success = NO; break; }
      size_t count = 0;
      while (success && !self.terminal && (!self.ownerActive || self.ownerActive()) && (count = fread(buffer, 1, sizeof(buffer), input)) > 0) {
        copied += count;
        if (copied > self.uploadSourceBytes || fwrite(buffer, 1, count, output) != count) success = NO;
      }
      if (ferror(input) || self.terminal || (self.ownerActive && !self.ownerActive())) success = NO;
      fclose(input);
    }
    if (success && copied != self.uploadSourceBytes) success=NO;
    if (success && !self.terminal) success = fwrite(self.suffix.bytes, 1, self.suffix.length, output) == self.suffix.length;
    if (output && fclose(output) != 0) success = NO;
    dispatch_async(dispatch_get_main_queue(), ^{
      self.preparing = NO;
      if (self.terminal) { [self cleanup]; return; }
      if (!success) { [self cancel:@"MEDIA_ERROR" message:@"Unable to prepare upload body."]; return; }
      [self startNetwork:timeout];
    });
  });
}
- (void)progress:(int64_t)loaded total:(int64_t)expected {
  if (self.terminal || self.ioStopped || loaded < 0) return;
  BOOL known = expected > 0 && expected >= loaded;
  self.pendingProgress = @{@"taskId":self.identifier, @"loaded":@(loaded), @"total":known ? @(expected) : NSNull.null,
    @"progress":known ? @(MIN(100.0, loaded * 100.0 / expected)) : NSNull.null};
  [self scheduleProgress];
}
- (void)scheduleProgress {
  if (self.terminal || self.ioStopped || self.progressInFlight || !self.pendingProgress) return;
  NSTimeInterval delay = MAX(0, .1 - (NSProcessInfo.processInfo.systemUptime - self.lastProgressTime));
  if (delay == 0) { [self flushProgress]; return; }
  if (self.progressScheduled) return;
  self.progressScheduled = YES;
  __weak typeof(self) weakSelf = self;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(delay * NSEC_PER_SEC)), self.ioQueue, ^{
    MizarTransferTask *owner = weakSelf;
    owner.progressScheduled = NO;
    if (owner && !owner.terminal && !owner.ioStopped) [owner flushProgress];
  });
}
- (void)flushProgress {
  if (self.progressInFlight) return;
  NSDictionary *event = self.pendingProgress; self.pendingProgress = nil;
  if (!event || self.terminal || self.ioStopped) return;
  self.lastProgressTime = NSProcessInfo.processInfo.systemUptime;
  self.progressInFlight = YES;
  dispatch_async(dispatch_get_main_queue(), ^{
    if (!self.terminal && (!self.ownerActive || self.ownerActive())) {
      @try { if (self.emit) self.emit(event); } @catch (NSException *error) {}
    }
    // 主线程尚未消费时只保留最新值，不能每个节流周期继续堆积 UI 消息。
    dispatch_async(self.ioQueue, ^{ self.progressInFlight = NO; [self scheduleProgress]; });
  });
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didSendBodyData:(int64_t)sent totalBytesSent:(int64_t)totalSent totalBytesExpectedToSend:(int64_t)expected {
  if (!self.download) [self progress:totalSent total:expected];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))completionHandler {
  completionHandler(nil); // All HTTP statuses, including redirects, are returned to the caller.
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveResponse:(NSURLResponse *)response completionHandler:(void (^)(NSURLSessionResponseDisposition))completionHandler {
  if (self.terminal || self.ioStopped) { completionHandler(NSURLSessionResponseCancel); return; }
  if (![response isKindOfClass:NSHTTPURLResponse.class]) { completionHandler(NSURLSessionResponseCancel); [self failIO:@"NETWORK_ERROR" message:@"Invalid HTTP response."]; return; }
  self.response = (NSHTTPURLResponse *)response;
  if (self.maximum && response.expectedContentLength > (int64_t)self.maximum) { completionHandler(NSURLSessionResponseCancel); [self failIO:@"RESOURCE_EXHAUSTED" message:@"Transfer response exceeds its byte limit."]; return; }
  completionHandler(NSURLSessionResponseAllow);
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
  if (self.terminal || self.ioStopped) return;
  if (self.ownerActive && !self.ownerActive()) { [self failIO:@"CANCELLED" message:@"Runtime disposed."]; return; }
  if (MizarTransferExceeds(self.loaded, data.length, self.maximum)) { [self failIO:@"RESOURCE_EXHAUSTED" message:@"Transfer response exceeds its byte limit."]; return; }
  if (self.download) {
    if (!self.output || fwrite(data.bytes, 1, data.length, self.output) != data.length) { [self failIO:@"MEDIA_ERROR" message:@"Unable to write transfer cache."]; return; }
  } else [self.bytes appendData:data];
  self.loaded += data.length;
  if (self.download) [self progress:self.loaded total:self.response.expectedContentLength];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
  if (self.completionReceived) return;
  self.completionReceived = YES;
  // 真正的网络完成先回原 owner；清理仍排在本次关闭/改名之后，不在 UI 线程碰 FILE。
  dispatch_async(dispatch_get_main_queue(), ^{
    self.networkFinished = YES;
    if (self.terminal) [self cleanup];
  });
  if (self.terminal || self.ioStopped) return;
  if (self.output) {
    int status = fclose(self.output); self.output = NULL;
    if (status != 0) { [self failIO:@"MEDIA_ERROR" message:@"Unable to finalize transfer cache."]; return; }
  }
  if (error || !self.response) {
    [self failIO:error.code == NSURLErrorTimedOut ? @"TIMEOUT" : @"NETWORK_ERROR" message:@"Transfer failed."]; return;
  }
  NSMutableDictionary *headers = [NSMutableDictionary new];
  for (NSString *key in self.response.allHeaderFields) if (![key.lowercaseString isEqual:@"set-cookie"]) headers[key.lowercaseString] = [self.response.allHeaderFields[key] description];
  NSMutableDictionary *result = [@{@"statusCode":@(self.response.statusCode), @"headers":headers} mutableCopy];
  if (self.download) {
    if (![NSFileManager.defaultManager moveItemAtURL:self.temporary toURL:self.destination error:NULL]) {
      [self failIO:@"MEDIA_ERROR" message:@"Unable to retain downloaded file."]; return;
    }
    result[@"file"] = @{@"id":self.resourceId, @"path":self.destination.absoluteString, @"size":@(self.loaded), @"name":self.destination.lastPathComponent, @"mimeType":self.response.MIMEType ?: @"application/octet-stream"};
  } else {
    // Prefer UTF-8; retain non-UTF8 response bytes as Latin-1 instead of inventing an empty body.
    NSString *text = [[NSString alloc] initWithData:self.bytes encoding:NSUTF8StringEncoding];
    if (!text) text = [[NSString alloc] initWithData:self.bytes encoding:NSISOLatin1StringEncoding];
    result[@"data"] = text ?: @"";
  }
  // 完成通知排在最后一笔进度之后；未知总长度仍保持 null，不伪造 100%。
  NSDictionary *finalProgress = self.pendingProgress; self.pendingProgress = nil;
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self.terminal) return;
    if (self.ownerActive && !self.ownerActive()) { [self cancel:@"CANCELLED" message:@"Runtime disposed."]; return; }
    @try { if (finalProgress && self.emit) self.emit(finalProgress); } @catch (NSException *error) {}
    if (self.download) {
      if (!self.registerFile || !self.registerFile(self.destination)) { [self cancel:@"MEDIA_ERROR" message:@"Unable to register downloaded file."]; return; }
      self.registered = YES;
    }
    self.terminal = YES; [self.timer invalidate]; self.timer = nil;
    LynxCallbackBlock reply = self.reply; self.reply = nil; MizarDeliverCallback(reply, @{@"data":result}); [self cleanup];
  });
}
@end

/** Owns only private copies. The OS URLs are read under security scope and are never deleted. */
@interface MizarDocumentPickerSession : NSObject <UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate>
@property(nonatomic, copy) NSString *requestId;
@property(nonatomic, strong) NSArray<NSString *> *extensions;
@property(nonatomic, assign) NSUInteger limit;
@property(nonatomic, assign) unsigned long long maxBytes;
@property(nonatomic, strong) id<MizarImageFiles> files;
@property(nonatomic, copy) BOOL (^registerBatch)(NSArray<NSDictionary *> *files);
@property(nonatomic, copy) LynxCallbackBlock reply;
@property(nonatomic, strong) UIDocumentPickerViewController *controller;
@property(nonatomic, strong) NSTimer *timer;
@property(atomic, assign) BOOL terminal;
@property(nonatomic, assign) BOOL uiPending;
@property(nonatomic, assign) BOOL copying;
@property(nonatomic, assign) BOOL presenting;
@property(nonatomic, assign) BOOL closing;
- (void)startFrom:(UIViewController *)presenter timeout:(NSTimeInterval)timeout;
- (void)cancel:(NSString *)code message:(NSString *)message;
@end
@implementation MizarDocumentPickerSession
- (void)cleanup {
  if (!self.terminal || self.uiPending || self.copying) return;
  self.files = nil; self.registerBatch = nil; self.controller = nil;
  [MizarCaptureService releasePicker:self];
}
- (void)settle:(NSDictionary *)result {
  if (self.terminal) return; self.terminal = YES; [self.timer invalidate]; self.timer = nil;
  LynxCallbackBlock reply = self.reply; self.reply = nil; MizarDeliverCallback(reply, result); [self cleanup];
}
- (void)closeUI {
  // A timeout can arrive during UIKit's presentation animation. Its completion
  // owns the next dismissal attempt; do not release the shared slot early.
  if (self.presenting || self.closing) return;
  UIDocumentPickerViewController *controller = self.controller;
  if (controller.presentingViewController) { self.closing = YES; [controller dismissViewControllerAnimated:NO completion:^{ self.closing = NO; self.uiPending = NO; [self cleanup]; }]; }
  else { self.uiPending = NO; [self cleanup]; }
}
- (void)cancel:(NSString *)code message:(NSString *)message { [self settle:MizarFailure(code, message)]; [self closeUI]; }
- (void)startFrom:(UIViewController *)presenter timeout:(NSTimeInterval)timeout {
  if (![MizarCaptureService acquirePicker:self]) { [self settle:MizarFailure(@"RESOURCE_EXHAUSTED", @"Another camera or picker session is active.")]; return; }
  // Suffix filtering is verified from the actual filename after selection;
  // arbitrary suffixes do not imply a trustworthy UTType/MIME classification.
  self.controller = [[UIDocumentPickerViewController alloc] initForOpeningContentTypes:@[UTTypeData] asCopy:NO];
  self.controller.allowsMultipleSelection = self.limit > 1; self.controller.delegate = self; self.uiPending = YES;
  __weak typeof(self) weakSelf = self;
  self.timer = [NSTimer scheduledTimerWithTimeInterval:timeout repeats:NO block:^(NSTimer *timer) { [weakSelf cancel:@"TIMEOUT" message:@"Document selection timed out."]; }];
  self.presenting = YES;
  [presenter presentViewController:self.controller animated:YES completion:^{ self.presenting = NO; if (self.terminal || self.copying) [self closeUI]; }];
  self.controller.presentationController.delegate = self;
}
- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller { if (controller == self.controller) [self cancel:@"CANCELLED" message:@"Document selection cancelled."]; }
- (void)presentationControllerDidDismiss:(UIPresentationController *)presentationController {
  if (presentationController.presentedViewController != self.controller) return;
  self.uiPending = NO; [self settle:MizarFailure(@"CANCELLED", @"Document selection cancelled.")]; [self cleanup];
}
- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
  if (controller != self.controller || self.terminal || self.copying) return;
  if (!urls.count || urls.count > self.limit) { [self cancel:urls.count ? @"MEDIA_ERROR" : @"CANCELLED" message:@"The document batch is empty or exceeds count."]; return; }
  self.copying = YES; [self closeUI];
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSMutableArray<NSDictionary *> *output = [NSMutableArray new]; NSMutableDictionary<NSString *, NSURL *> *created = [NSMutableDictionary new];
    __block NSString *failure = nil;
    for (NSURL *source in urls) {
      if (self.terminal) { failure = @"CANCELLED"; break; }
      NSString *name = source.lastPathComponent;
      if (!source.isFileURL || !MizarActionText(name, 1024) || MizarMatches(name, @"[\\x00-\\x1f\\x7f-\\x9f]") || (self.extensions.count && ![self.extensions containsObject:name.pathExtension.lowercaseString])) { failure = @"MEDIA_ERROR"; break; }
      NSString *identifier = NSUUID.UUID.UUIDString;
      NSURL *cache = [self.files ownedMediaDirectory];
      NSString *suffix = [name.pathExtension.lowercaseString isEqualToString:@"pdf"] ? @"pdf" : @"bin";
      NSURL *destination = [cache URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-document-%@.%@", identifier, suffix]];
      created[identifier] = destination;
      BOOL scoped = [source startAccessingSecurityScopedResource];
      @try {
        NSFileCoordinator *coordinator = [[NSFileCoordinator alloc] initWithFilePresenter:nil]; NSError *coordinationError = nil;
        [coordinator coordinateReadingItemAtURL:source options:NSFileCoordinatorReadingWithoutChanges error:&coordinationError byAccessor:^(NSURL *readURL) {
          NSDictionary *attributes = [NSFileManager.defaultManager attributesOfItemAtPath:readURL.path error:NULL];
          unsigned long long size = [attributes fileSize];
          if (!attributes || ![attributes[NSFileType] isEqual:NSFileTypeRegular]) { failure = @"MEDIA_ERROR"; return; }
          if (size > self.maxBytes) { failure = @"RESOURCE_EXHAUSTED"; return; }
          __block BOOL reserved = NO;
          dispatch_sync(dispatch_get_main_queue(), ^{ if (!self.terminal) reserved = [self.files imageReserveFile:identifier maximum:size]; });
          if (!reserved) { failure = self.terminal ? @"CANCELLED" : @"RESOURCE_EXHAUSTED"; return; }
          NSInputStream *input = [NSInputStream inputStreamWithURL:readURL]; NSOutputStream *target = [NSOutputStream outputStreamWithURL:destination append:NO];
          [input open]; [target open]; unsigned long long total = 0; uint8_t buffer[65536]; NSInteger count;
          while (!self.terminal && (count = [input read:buffer maxLength:sizeof(buffer)]) > 0) {
            if ((unsigned long long)count > size - total || (unsigned long long)count > self.maxBytes - total) { failure = @"MEDIA_ERROR"; break; }
            NSInteger offset = 0;
            while (offset < count && !self.terminal) { NSInteger written = [target write:buffer + offset maxLength:count - offset]; if (written <= 0 || written > count - offset) { failure = @"MEDIA_ERROR"; break; } offset += written; }
            if (failure || self.terminal) break; total += count;
          }
          if (self.terminal) failure = @"CANCELLED";
          else if (input.streamError || target.streamError || total != size) failure = @"MEDIA_ERROR";
          [input close]; [target close];
          if (!failure) { NSMutableDictionary *file = [@{@"id":identifier, @"path":destination.absoluteString, @"size":@(total)} mutableCopy]; if (name.length) file[@"name"] = name; [output addObject:file]; }
        }];
        if (coordinationError && !failure) failure = @"MEDIA_ERROR";
      } @finally { if (scoped) [source stopAccessingSecurityScopedResource]; }
      if (failure) break;
    }
    dispatch_async(dispatch_get_main_queue(), ^{
      BOOL accepted = !failure && !self.terminal && output.count == urls.count && self.registerBatch && self.registerBatch(output);
      if (!accepted) for (NSString *identifier in created) [self.files imageDiscardFile:identifier url:created[identifier]];
      self.copying = NO;
      if (!self.terminal) [self settle:accepted ? @{@"data":@{@"files":output, @"source":@"system"}} : MizarFailure(failure ?: @"CANCELLED", @"Unable to retain the selected document batch within its limits.")];
      [self cleanup];
    });
  });
}
@end

@interface MizarSystemBroker : NSObject <PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate, MizarImageFiles, MizarAlbumFiles, MizarFontFiles, MizarCameraFiles, MizarCaptureCleanupOwner, MizarPixelFiles, MizarSystemBackgroundDownloadFiles>
#if MIZAR_MODULE_MAP
@property(nonatomic,strong) MizarMapOwner *mapOwner;
#endif
@property(nonatomic,strong) MizarWifi *wifi;
@property(nonatomic,strong) MizarWifiJoin *wifiJoin;
@property(nonatomic,strong) MizarWebViewOwner *packagedWebView;
@property(nonatomic,strong) MizarMemoryWarning *memoryWarning;
@property(nonatomic,strong) MizarImageCache *imageCache;
@property(nonatomic,strong) MizarImageSourceCache *imageSourceCache;
@property(nonatomic,strong) MizarClipboardHTML *clipboardHTML;
@property(nonatomic,strong) MizarScreenReaderEvents *screenReaderEvents;
@property(nonatomic,strong) MizarPerformance *performance;
@property(nonatomic,strong) MizarARSession *arSession;
@property(nonatomic,strong) MizarUploadSnapshots *uploadSnapshots;
@property(nonatomic,strong) MizarEditorAssets *editorAssets;
#if MIZAR_MODULE_IMAGE_PROCESSING
@property(nonatomic,strong) MizarImagePixels *imagePixels;
#endif
@property(nonatomic,strong) MizarPhysicalSensors *physicalSensors;
@property(nonatomic,strong) MizarScreenPrivacy *screenPrivacy;
#if MIZAR_MODULE_VIDEO_PROCESSING
@property(nonatomic,strong) MizarVideoProcessing *videoProcessing;
#endif
@property(nonatomic,strong) MizarEncryptedStorageOwner *encryptedStorage;
@property(nonatomic, weak) UIView *viewport;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSURL *> *files;
@property(nonatomic, strong) MizarMediaOwner *mediaOwner;
@property(nonatomic, strong) MizarPermissions *permissions;
@property(nonatomic, strong) MizarLocationService *locationService;
@property(nonatomic, copy) LynxCallbackBlock pickerReply;
@property(nonatomic, copy) NSString *pickerRequestId;
@property(nonatomic, strong) NSTimer *pickerTimer;
@property(atomic, assign) NSUInteger pickerGeneration;
@property(nonatomic, assign) uint64_t pickerVideoBudget;
@property(nonatomic, strong) MizarCaptureService *capture;
@property(nonatomic, strong) MizarCameraPorts *cameraPorts;
#if MIZAR_MODULE_FACE_DETECTION
@property(nonatomic, strong) MizarFaceDetector *faceDetector;
#endif
@property(nonatomic, strong) MizarImageProcessor *imageProcessor;
@property(nonatomic, strong) MizarAlbumSave *albumSave;
@property(nonatomic, strong) UIViewController *previewController;
@property(nonatomic, assign) BOOL previewPresenting,previewClosing,previewEndAcknowledged;
@property(nonatomic, strong) NSMutableArray<LynxCallbackBlock> *previewCloseReplies;
@property(nonatomic, strong) MizarSystemActions *systemActions;
@property(nonatomic, strong) MizarURLSessionRequestEngine *requestEngine;
@property(nonatomic, strong) MizarResumableDownload *downloadTasks;
#if MIZAR_MODULE_NATIVE_TASKS || MIZAR_MODULE_DATABASE
@property(nonatomic, strong) MizarNativeTasks *nativeTasks;
#endif
@property(nonatomic, strong) MizarCryptoTasks *cryptoTasks;
@property(nonatomic, strong) MizarSocketOwner *socketOwner;
@property(nonatomic, strong) MizarAppStateOwner *appStateOwner;
@property(nonatomic, strong) MizarAppEnterOwner *appEnterOwner;
@property(nonatomic, strong) MizarAccessibility *accessibility;
@property(nonatomic, strong) MizarWindowPolicyOwner *windowControlOwner;
@property(nonatomic, strong) MizarManagedFileWriter *managedFileWriter;
#if MIZAR_RUST_DECIMAL || MIZAR_RUST_GEO
@property(nonatomic, assign) NSUInteger activeCalculations;
#endif
#if MIZAR_RUST_FILE
@property(nonatomic, assign) NSUInteger activeFileHashes;
#endif
@property(nonatomic, strong) MizarViewportCapture *viewportCapture;
@property(nonatomic, strong) MizarClipboardImage *clipboardImages;
@property(nonatomic, strong) MizarAppLauncher *appLauncher;
@property(nonatomic, strong) MizarMapNavigation *mapNavigation;
@property(nonatomic, strong) MizarFontFace *fontFace;
@property(nonatomic, strong) NSMutableDictionary<NSString*,NSMutableDictionary*> *fontLeases;
@property(nonatomic, strong) MizarDocumentAccess *documentAccess;
@property(nonatomic, strong) MizarDocumentShare *documentShare;
#if MIZAR_MODULE_AUDIO
@property(nonatomic, strong) MizarAudio *audioOwner;
#endif
#if MIZAR_MODULE_VIDEO_PLAYER
@property(nonatomic, strong) MizarVideoPlayer *videoPlayer;
#endif
@property(nonatomic, strong) MizarLocalNotifications *localNotifications;
@property(nonatomic, weak) MizarWindowControls *windowControlSource;
@property(nonatomic, weak) UIWindowScene *appEnterScene;
@property(nonatomic, strong) MizarSystemPreferences *systemPreferences;
@property(nonatomic, strong) MizarSmsOwner *smsOwner;
@property(nonatomic, strong) MizarDocumentPickerSession *documentSession;
@property(nonatomic, assign) BOOL pickerWorkPending;
@property(nonatomic, assign) BOOL pickerClosing;
@property(nonatomic, assign) BOOL pickerPresenting;
@property(atomic, assign) NSUInteger captureGeneration;
@property(nonatomic, strong) UIViewController *presented;
@property(atomic, assign) BOOL disposed;
@property(nonatomic, strong) NSMutableDictionary<NSString *, LynxCallbackBlock> *pending;
@property(nonatomic, strong) NSMutableSet<NSString *> *held;
@property(nonatomic, strong) NSMutableSet<NSString *> *deferredRelease;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSNumber *> *transferLeases;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSNumber *> *transferReservations;
@property(nonatomic, strong) NSMutableDictionary<NSString *, MizarTransferTask *> *transfers;
@property(nonatomic, strong) NSMutableSet<MizarImageRequest *> *imageRequests;
@property(nonatomic, strong) NSMutableDictionary<NSString *, id> *networkSubscriptions;
@property(nonatomic, strong) NSMutableDictionary<NSString *, LynxCallbackBlock> *networkRequests;
@property(nonatomic, strong) nw_path_monitor_t networkMonitor;
@property(nonatomic, copy) NSDictionary *networkSnapshot;
@property(nonatomic, weak) LynxView *networkView;
@property(nonatomic, assign) NSUInteger networkGeneration;
@property(atomic, assign) BOOL networkClosed;
- (LynxView *)networkEventView;
- (MizarResumableDownload *)originalDownloadTasks;
- (void)invoke:(NSString *)action args:(NSDictionary *)args callback:(LynxCallbackBlock)callback;
- (void)invokeWindowControl:(NSString *)action args:(NSDictionary *)args callback:(LynxCallbackBlock)callback;
- (void)finishWindowRetirement:(LynxCallbackBlock)callback;
- (void)dispose;
@end

@implementation MizarSystemBroker
- (instancetype)init {
  if ((self = [super init])) {
    self.files = [NSMutableDictionary new]; self.pending = [NSMutableDictionary new];
    self.fontLeases=[NSMutableDictionary new];
    self.mediaOwner = [MizarMediaRecovery.shared newOwner];
    self.held = [NSMutableSet new]; self.deferredRelease = [NSMutableSet new]; self.imageRequests = [NSMutableSet new];
    self.transferLeases = [NSMutableDictionary new]; self.transferReservations = [NSMutableDictionary new]; self.transfers = [NSMutableDictionary new];
    self.networkSubscriptions = [NSMutableDictionary new]; self.networkRequests = [NSMutableDictionary new];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(captureBackground:) name:UISceneDidEnterBackgroundNotification object:nil];
  }
  return self;
}
- (LynxCallbackBlock)track:(LynxCallbackBlock)callback {
  NSString *key = NSUUID.UUID.UUIDString; __weak typeof(self) weakSelf = self;
  LynxCallbackBlock once = ^(id result) {
    void (^deliver)(void) = ^{
      MizarSystemBroker *owner = weakSelf;
      if (!owner) { MizarDeliverCallback(callback, MizarFailure(@"CANCELLED", @"Runtime disposed.")); return; }
      if (!owner.pending[key]) return;
      [owner.pending removeObjectForKey:key];
      MizarDeliverCallback(callback, owner.disposed ? MizarFailure(@"CANCELLED", @"Runtime disposed.") : result);
    };
    if (NSThread.isMainThread) deliver(); else dispatch_async(dispatch_get_main_queue(), deliver);
  };
  self.pending[key] = once; return once;
}
- (BOOL)releaseMedia:(NSString *)key {
  if ([self.held containsObject:key] || self.transferLeases[key]) { [self.deferredRelease addObject:key]; return YES; }
  NSURL *url = self.files[key];
  if (url && ![self.mediaOwner release:key url:url]) {
    [self.deferredRelease addObject:key]; [MizarCaptureCleanup updateOwner:self]; return NO;
  }
  [self.files removeObjectForKey:key];
  if (!url) [self.mediaOwner cancelReservation:key];
  [self.transferReservations removeObjectForKey:key];
  [self.deferredRelease removeObject:key]; [MizarCaptureCleanup updateOwner:self]; return YES;
}
- (MizarResumableDownload *)originalDownloadTasks {
  if (self.downloadTasks) return self.downloadTasks;
  if (self.disposed || ![self networkEventView]) return nil;
  __weak typeof(self) weakSelf = self;
  // Physical retirement may outlive the broker/view. Keep only these exact
  // original ledger ports alive, not the entire UI broker through a cycle.
  MizarMediaOwner *originalMediaOwner = self.mediaOwner;
  NSMutableDictionary *originalReservations = self.transferReservations;
  NSMutableDictionary *originalFiles = self.files;
  NSMutableSet *originalDeferredRelease = self.deferredRelease;
  self.downloadTasks = [[MizarResumableDownload alloc] initWithDirectory:[self ownedMediaDirectory] reserve:^BOOL(NSString *identifier, uint64_t bytes) {
    MizarSystemBroker *owner = weakSelf; return owner && !owner.disposed && !owner.networkClosed && [owner reserveCapture:identifier maximum:bytes];
  } commit:^BOOL(NSString *identifier, NSURL *file) {
    MizarSystemBroker *owner = weakSelf; if (!owner || owner.disposed || owner.networkClosed || !owner.transferReservations[identifier] || ![owner.mediaOwner commit:identifier url:file]) return NO;
    [owner.transferReservations removeObjectForKey:identifier]; owner.files[identifier] = file; return YES;
  } release:^BOOL(NSString *identifier) {
    if (![originalMediaOwner release:identifier url:nil]) return NO;
    [originalReservations removeObjectForKey:identifier]; [originalFiles removeObjectForKey:identifier]; [originalDeferredRelease removeObject:identifier];
    MizarSystemBroker *owner = weakSelf; if (owner) [MizarCaptureCleanup updateOwner:owner]; return YES;
  } otherSlots:^NSUInteger { return weakSelf.transfers.count; } emit:^(NSDictionary *event) {
    MizarSystemBroker *owner = weakSelf; if (owner && !owner.disposed) [[owner networkEventView] sendGlobalEvent:@"MizarDownloadTask" withParams:@[event]];
  }];
  // Installation identity and OS Keychain purpose are fixed native ports,
  // never storage appId, caller-supplied paths or a JS authentication claim.
  [self.downloadTasks configureCheckpoints:MizarMediaRecovery.shared product:NSBundle.mainBundle.bundleIdentifier vault:^NSDictionary *(NSString *action, NSDictionary *arguments) {
    // Hash maintenance is reachable only from the fixed native coordinator's
    // own authenticated recovery scan, never from the JS five-action wire.
    if (arguments[@"namespaceHash"]) return [MizarSecureStorage checkpointPerformHash:action arguments:arguments];
    return [MizarSecureStorage checkpointPerform:action arguments:arguments];
  }];
  return self.downloadTasks;
}
- (MizarCaptureCleanupUsage)captureCleanupUsage {
  MizarCaptureCleanupUsage usage = {0, 0};
  for (NSString *key in self.deferredRelease) {
    NSURL *url = self.files[key]; if (!url) continue;
    usage.count++;
    if ([self.mediaOwner isStreaming:key]) continue;
    NSNumber *reserved = self.transferReservations[key];
    NSDictionary *attributes = [NSFileManager.defaultManager attributesOfItemAtPath:url.path error:NULL];
    // Failed stat is unknown, never zero. A codec may overshoot its requested
    // output limit; failed unlink charges at least the real size/reservation.
    uint64_t bytes = attributes ? MAX(reserved.unsignedLongLongValue, [attributes fileSize]) : 256ULL * 1024 * 1024;
    usage.bytes = bytes > UINT64_MAX - usage.bytes ? UINT64_MAX : usage.bytes + bytes;
  }
  return usage;
}
- (void)retryCaptureCleanup {
  for (NSString *key in self.deferredRelease.allObjects) [self releaseMedia:key];
  [MizarCaptureCleanup updateOwner:self];
}
- (void)retainCaptureCleanupURLs:(NSArray<NSURL *> *)urls resourceId:(NSString *)identifier {
  NSUInteger index = 0;
  for (NSURL *url in urls) {
    if (![url isKindOfClass:NSURL.class] || !url.isFileURL) continue;
    NSString *key = index++ ? NSUUID.UUID.UUIDString : identifier;
    self.files[key] = url; [self.deferredRelease addObject:key];
    if (!self.transferReservations[key]) self.transferReservations[key] = @(50ULL * 1024 * 1024);
  }
  if (!index) { [self.mediaOwner cancelReservation:identifier]; [self.transferReservations removeObjectForKey:identifier]; }
  [MizarCaptureCleanup updateOwner:self];
}
- (NSURL *)imageAcquireFile:(NSString *)identifier {
  NSURL *url = self.files[identifier];
  if (self.disposed || !url || [self.deferredRelease containsObject:identifier] || ![NSFileManager.defaultManager fileExistsAtPath:url.path]) return nil;
  self.transferLeases[identifier] = @([self.transferLeases[identifier] unsignedIntegerValue] + 1); return url;
}
- (void)imageReleaseFile:(NSString *)identifier {
  NSUInteger count = [self.transferLeases[identifier] unsignedIntegerValue];
  if (count <= 1) [self.transferLeases removeObjectForKey:identifier]; else self.transferLeases[identifier] = @(count - 1);
  if ([self.deferredRelease containsObject:identifier]) [self releaseMedia:identifier];
}
- (NSDictionary*)fontAcquireFile:(NSString*)identifier{if(self.fontLeases.count>=32)return nil;NSURL *url=[self imageAcquireFile:identifier];if(!url)return nil;NSString *token=NSUUID.UUID.UUIDString.lowercaseString;self.fontLeases[token]=[@{@"id":identifier,@"decremented":@NO}mutableCopy];return @{@"token":token,@"url":url};}
- (BOOL)pixelActive{return !self.disposed&&MizarSceneIsActive(self.viewport);}
- (NSDictionary*)pixelAcquireFile:(NSString*)identifier{return [self fontAcquireFile:identifier];}
- (BOOL)pixelReleaseLease:(NSString*)token{return [self fontReleaseLease:token];}
- (BOOL)pixelReserveFile:(NSString*)identifier maximum:(unsigned long long)maximum{return [self imageReserveFile:identifier maximum:maximum];}
- (BOOL)pixelRegisterFile:(NSString*)identifier url:(NSURL*)url{return [self imageRegisterFile:identifier url:url];}
- (BOOL)pixelDiscardFile:(NSString*)identifier url:(NSURL*)url{if(url)self.files[identifier]=url;return [self releaseMedia:identifier];}
- (BOOL)fontReleaseLease:(NSString*)token{NSMutableDictionary *record=self.fontLeases[token];if(!record)return YES;NSString *identifier=record[@"id"];if(![record[@"decremented"]boolValue]){NSUInteger count=[self.transferLeases[identifier]unsignedIntegerValue];if(!count)return NO;if(count==1)[self.transferLeases removeObjectForKey:identifier];else self.transferLeases[identifier]=@(count-1);record[@"decremented"]=@YES;}if([self.deferredRelease containsObject:identifier]&&![self releaseMedia:identifier])return NO;[self.fontLeases removeObjectForKey:token];return YES;}
- (BOOL)albumEndFile:(NSString *)identifier borrowed:(BOOL *)borrowed {
  if(*borrowed){NSUInteger count=[self.transferLeases[identifier]unsignedIntegerValue];if(!count)return NO;if(count==1)[self.transferLeases removeObjectForKey:identifier];else self.transferLeases[identifier]=@(count-1);*borrowed=NO;}
  return ![self.deferredRelease containsObject:identifier]||[self releaseMedia:identifier];
}
- (BOOL)albumReserveFile:(NSString *)identifier bytes:(unsigned long long)bytes { return [self reserveStreamingMedia:identifier bytes:bytes]; }
- (BOOL)albumRetireFile:(NSString *)identifier url:(NSURL *)url created:(BOOL)created device:(unsigned long long)device inode:(unsigned long long)inode {
  if(!created)return [self releaseMedia:identifier];struct stat info;
  if(lstat(url.fileSystemRepresentation,&info)){if(errno!=ENOENT)return NO;return [self releaseMedia:identifier];}
  if(!S_ISREG(info.st_mode)||info.st_nlink!=1||(unsigned long long)info.st_dev!=device||(unsigned long long)info.st_ino!=inode)return NO;
  self.files[identifier]=url;return [self releaseMedia:identifier];
}
- (BOOL)imageReserveFile:(NSString *)identifier maximum:(unsigned long long)maximum { return [self reserveCapture:identifier maximum:maximum]; }
- (NSURL *)ownedMediaDirectory { return self.mediaOwner.directory; }
- (BOOL)systemDownloadActive { return !self.disposed&&self.viewport&&MizarSceneIsActive(self.viewport); }
- (NSURL *)systemDownloadDirectory { return self.mediaOwner.directory; }
- (BOOL)systemDownloadReserve:(NSString *)identifier bytes:(uint64_t)bytes { return [self systemDownloadActive]&&[self reserveCapture:identifier maximum:bytes]; }
- (BOOL)systemDownloadCommit:(NSString *)identifier url:(NSURL *)url { if(![self systemDownloadActive]||!self.transferReservations[identifier]||![self.mediaOwner commit:identifier url:url])return NO;[self.transferReservations removeObjectForKey:identifier];self.files[identifier]=url;return YES; }
- (BOOL)systemDownloadDiscard:(NSString *)identifier url:(NSURL *)url { self.files[identifier]=url;return [self releaseMedia:identifier]; }
- (BOOL)imageRegisterFile:(NSString *)identifier url:(NSURL *)url {
  NSNumber *maximum = self.transferReservations[identifier];
  NSDictionary *attributes = [NSFileManager.defaultManager attributesOfItemAtPath:url.path error:NULL];
  if (self.disposed || !maximum || !attributes || ![attributes fileSize] || [attributes fileSize] > maximum.unsignedLongLongValue || ![self.mediaOwner commit:identifier url:url]) return NO;
  [self.transferReservations removeObjectForKey:identifier]; self.files[identifier] = url; return YES;
}
- (void)imageDiscardFile:(NSString *)identifier url:(NSURL *)url {
  if (url) self.files[identifier] = url;
  [self releaseMedia:identifier];
}
- (void)cameraDiscardFile:(NSString *)identifier url:(NSURL *)url {
  [self imageDiscardFile:identifier url:url];
}
- (BOOL)releasePreview {
  for (MizarImageRequest *request in self.imageRequests.allObjects) [request cancel];
  [self.imageRequests removeAllObjects]; [self.held removeAllObjects];
  BOOL success=YES;for (NSString *key in self.deferredRelease.allObjects)success&=[self releaseMedia:key];return success;
}
- (void)finishPreviewClosed:(UIViewController *)controller {
  if(self.previewController!=controller)return;self.previewEndAcknowledged=YES;BOOL released=NO;@try{released=[self releasePreview];}@catch(__unused NSException *exception){}
  if(released){self.previewController=nil;if(self.presented==controller)self.presented=nil;self.previewClosing=NO;self.previewEndAcknowledged=NO;}
  NSArray<LynxCallbackBlock> *waiting=self.previewCloseReplies.copy;[self.previewCloseReplies removeAllObjects];for(LynxCallbackBlock reply in waiting)MizarDeliverCallback(reply,released?@{@"data":NSNull.null}:MizarFailure(@"MEDIA_ERROR",@"Owned preview cleanup did not complete."));
}
- (void)closePreview:(NSDictionary *)args callback:(LynxCallbackBlock)callback {
  if(![args isKindOfClass:NSDictionary.class]||args.count){MizarDeliverCallback(callback,MizarFailure(@"INVALID_ARGUMENT",@"Preview close takes no arguments."));return;}
  UIViewController *controller=self.previewController;if(!controller){MizarDeliverCallback(callback,@{@"data":NSNull.null});return;}
  if(!self.previewCloseReplies)self.previewCloseReplies=[NSMutableArray new];if(self.previewCloseReplies.count>=8){MizarDeliverCallback(callback,MizarFailure(@"RESOURCE_EXHAUSTED",@"Too many preview close requests."));return;}[self.previewCloseReplies addObject:[callback copy]];
  [self beginPreviewClose];
}
- (void)beginPreviewClose {
  UIViewController *controller=self.previewController;if(!controller||self.previewPresenting)return;if(self.previewEndAcknowledged){[self finishPreviewClosed:controller];return;}if(self.previewClosing)return;self.previewClosing=YES;
  for(MizarImageRequest *request in self.imageRequests.allObjects)[request cancel];
  __weak typeof(self) weak=self;[controller dismissViewControllerAnimated:!self.disposed completion:^{MizarSystemBroker *owner=weak;if(owner&&owner.previewController==controller)[owner finishPreviewClosed:controller];}];
}
- (void)transfer:(NSString *)action args:(NSDictionary *)args callback:(LynxCallbackBlock)callback {
  NSString *identifier = args[@"taskId"];
  if (![identifier isKindOfClass:NSString.class] || !identifier.length || identifier.length > 256) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid taskId.")); return; }
  if ([action isEqual:@"cancelTransfer"]) { [self.transfers[identifier] cancel:@"CANCELLED" message:@"Transfer cancelled."]; callback(@{@"data":NSNull.null}); return; }
  if (self.transfers[identifier]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Transfer id is already active.")); return; }
  if (self.transfers.count + self.downloadTasks.activeCount >= 4) { callback(MizarFailure(@"RESOURCE_EXHAUSTED", @"At most four transfers may run concurrently.")); return; }
  if (![self networkEventView]) { callback(MizarFailure(@"UNSUPPORTED", @"Runtime transfer events are unavailable.")); return; }
  BOOL download = [action isEqual:@"downloadFile"];
  NSString *value = args[@"url"];
  NSURLComponents *components = [value isKindOfClass:NSString.class] && value.length <= 8192 ? [NSURLComponents componentsWithString:value] : nil;
  BOOL local = NO;
#if DEBUG
  local = [args[@"allowInsecureLocalhost"] isEqual:@YES] && [components.scheme.lowercaseString isEqual:@"http"] && [@[@"localhost", @"127.0.0.1", @"::1", @"[::1]"] containsObject:components.host.lowercaseString];
#endif
  if (!components.URL || !components.host.length || (!local && ![components.scheme.lowercaseString isEqual:@"https"]) || components.user.length || components.password.length || components.fragment != nil) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Transfer requires HTTPS (or explicitly allowed debug localhost).")); return; }
  NSNumber *timeout = args[@"timeout"] ?: @60000;
  uint64_t maximum=0;
  BOOL validMaximum=download?MizarOptionalByteLimit(args[@"maxBytes"],&maximum):MizarOptionalByteLimit(args[@"maxBytes"]?:@(50*1024*1024),&maximum)&&maximum>=1&&maximum<=50*1024*1024;
  if (!MizarInteger(timeout, 1, 600000) || !validMaximum || CFGetTypeID((__bridge CFTypeRef)timeout) == CFBooleanGetTypeID()) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid transfer timeout or byte limit.")); return; }
  NSDictionary *headers = args[@"headers"] ?: @{};
  if (![headers isKindOfClass:NSDictionary.class]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid headers.")); return; }
  NSRegularExpression *headerName = [NSRegularExpression regularExpressionWithPattern:@"^[!#$%&'*+.^_`|~0-9A-Za-z-]+$" options:0 error:NULL];
  NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:components.URL cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:timeout.doubleValue / 1000];
  request.HTTPMethod = download ? @"GET" : @"POST"; request.HTTPShouldHandleCookies = NO;
  for (NSString *key in headers) {
    id content = headers[key]; NSString *lower = key.lowercaseString;
    BOOL forbidden = [@[@"host", @"content-length", @"cookie", @"referer", @"origin", @"connection", @"transfer-encoding"] containsObject:lower] || (!download && [lower isEqual:@"content-type"]);
    if (![key isKindOfClass:NSString.class] || ![headerName firstMatchInString:key options:0 range:NSMakeRange(0, key.length)] || ![content isKindOfClass:NSString.class] || [content rangeOfCharacterFromSet:[NSCharacterSet characterSetWithCharactersInString:@"\r\n\0"]].location != NSNotFound || forbidden) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid or transport-owned header.")); return; }
    [request setValue:content forHTTPHeaderField:key];
  }
  MizarTransferTask *task = [MizarTransferTask new];
  task.identifier = identifier; task.download = download; task.maximum = download ? (NSUInteger)maximum : 4 * 1024 * 1024;
  task.request = request; task.reply = callback;
  NSString *resourceId = NSUUID.UUID.UUIDString; task.resourceId = resourceId;
  NSURL *cache = [self ownedMediaDirectory];
  task.temporary = [cache URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-transfer-%@.part", resourceId]];
  task.destination = [cache URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-transfer-%@.bin", resourceId]];
  NSMutableArray<NSString *> *sourceIds = [NSMutableArray new];
  if (download) {
    // 网络文件只登记真实磁盘占用，不预占无限额度，也不受图片池的 256 MiB 上限约束。
    if (![self reserveStreamingMedia:resourceId bytes:0]) { callback(MizarFailure(@"RESOURCE_EXHAUSTED", @"Unable to reserve an owned download resource.")); return; }
  } else {
    NSRegularExpression *fieldName = [NSRegularExpression regularExpressionWithPattern:@"^[a-zA-Z0-9_.-]{1,100}$" options:0 error:NULL];
    id additional = args[@"additionalFiles"] ?: @[];
    NSNumber *videoBudget=args[@"maxVideoBytes"];
    if (videoBudget && (!MizarInteger(videoBudget,1,100*1024*1024) || CFGetTypeID((__bridge CFTypeRef)videoBudget)==CFBooleanGetTypeID() || ![additional isEqual:@[]])) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid video upload budget.")); return; }
    if (![additional isKindOfClass:NSArray.class] || [additional count] > 8) { callback(MizarFailure(@"INVALID_ARGUMENT", @"At most nine upload files are supported.")); return; }
    NSMutableArray<NSDictionary *> *parts = [NSMutableArray arrayWithObject:@{@"fileId":args[@"fileId"] ?: NSNull.null, @"name":args[@"name"] ?: @"file"}];
    [parts addObjectsFromArray:additional];
    NSMutableArray<NSURL *> *sources = [NSMutableArray new];
    NSMutableSet<NSString *> *fileFieldNames = [NSMutableSet new];
    unsigned long long sourceBytes = 0;
    for (id part in parts) {
      if (![part isKindOfClass:NSDictionary.class]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid upload file.")); return; }
      NSString *sourceId = part[@"fileId"], *name = part[@"name"];
      if (![sourceId isKindOfClass:NSString.class] || !sourceId.length || sourceId.length > 256 || !self.files[sourceId] || [self.deferredRelease containsObject:sourceId] || ![name isKindOfClass:NSString.class] || ![fieldName firstMatchInString:name options:0 range:NSMakeRange(0, name.length)]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Upload requires owned fileIds and valid field names.")); return; }
      NSURL *source = self.files[sourceId];
      NSDictionary *attributes = [NSFileManager.defaultManager attributesOfItemAtPath:source.path error:NULL];
      if (!attributes) { callback(MizarFailure(@"MEDIA_ERROR", @"Upload source is unavailable.")); return; }
      unsigned long long size = [attributes fileSize];
      if (videoBudget && ![@[@"mp4",@"mov",@"m4v",@"3gp",@"3gpp",@"mkv",@"webm",@"avi",@"mpeg",@"mpg",@"wmv",@"asf",@"rmvb"] containsObject:source.pathExtension.lowercaseString]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Video budget requires one owned video.")); return; }
      uint64_t limit=videoBudget ? videoBudget.unsignedLongLongValue : maximum;
      if (size>limit || sourceBytes>limit-size) { callback(MizarFailure(@"RESOURCE_EXHAUSTED", @"Upload exceeds its file budget.")); return; }
      sourceBytes += size;
      [sources addObject:source]; [sourceIds addObject:sourceId]; [fileFieldNames addObject:name];
    }
    NSDictionary *fields = args[@"formData"] ?: @{};
    if (![fields isKindOfClass:NSDictionary.class]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid multipart fields.")); return; }
    NSString *boundary = [@"Mizar-" stringByAppendingString:NSUUID.UUID.UUIDString];
    NSMutableData *prefix = [NSMutableData new]; NSUInteger fieldBytes = 0;
    for (NSString *key in fields) {
      id content = fields[key];
      if (![key isKindOfClass:NSString.class] || ![fieldName firstMatchInString:key options:0 range:NSMakeRange(0, key.length)] || [fileFieldNames containsObject:key] || ![content isKindOfClass:NSString.class]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid multipart field.")); return; }
      fieldBytes += [key lengthOfBytesUsingEncoding:NSUTF8StringEncoding] + [content lengthOfBytesUsingEncoding:NSUTF8StringEncoding];
      if (fieldBytes > 65536) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Multipart fields exceed 64 KiB.")); return; }
      [prefix appendData:[[NSString stringWithFormat:@"--%@\r\nContent-Disposition: form-data; name=\"%@\"\r\n\r\n%@\r\n", boundary, key, content] dataUsingEncoding:NSUTF8StringEncoding]];
    }
    NSMutableArray<NSData *> *prefixes = [NSMutableArray new];
    unsigned long long prefixBytes = 0;
    for (NSUInteger index = 0; index < sources.count; index++) {
      NSString *extension = sources[index].pathExtension;
      if (!extension.length || extension.length > 16 || [extension rangeOfCharacterFromSet:NSCharacterSet.alphanumericCharacterSet.invertedSet].location != NSNotFound) extension = @"bin";
      NSString *uploadName = [[NSString stringWithFormat:@"%@-%lu", resourceId, (unsigned long)index] stringByAppendingPathExtension:extension];
      NSMutableData *partPrefix = index == 0 ? prefix : [NSMutableData new];
      NSString *name = parts[index][@"name"];
      NSString *partType = MizarOwnedUploadPartType(sources[index].lastPathComponent, sourceIds[index]);
      [partPrefix appendData:[[NSString stringWithFormat:@"%@--%@\r\nContent-Disposition: form-data; name=\"%@\"; filename=\"%@\"\r\nContent-Type: %@\r\n\r\n", index == 0 ? @"" : @"\r\n", boundary, name, uploadName, partType] dataUsingEncoding:NSUTF8StringEncoding]];
      [prefixes addObject:partPrefix]; prefixBytes += partPrefix.length;
    }
    task.multipartSources = sources; task.multipartPrefixes = prefixes; task.uploadSourceBytes = sourceBytes;
    task.suffix = [[NSString stringWithFormat:@"\r\n--%@--\r\n", boundary] dataUsingEncoding:NSUTF8StringEncoding];
    task.multipart = [cache URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-upload-%@.part", resourceId]];
    unsigned long long reservedBytes = sourceBytes + prefixBytes + task.suffix.length;
    if (![self reserveCapture:resourceId maximum:reservedBytes]) { callback(MizarFailure(@"RESOURCE_EXHAUSTED", @"Owned cache quota exhausted (including multipart spool).")); return; }
    [request setValue:[@"multipart/form-data; boundary=" stringByAppendingString:boundary] forHTTPHeaderField:@"Content-Type"];
    for (NSString *sourceId in sourceIds) self.transferLeases[sourceId] = @([self.transferLeases[sourceId] unsignedIntegerValue] + 1);
  }
  self.transfers[identifier] = task;
  __weak MizarTransferTask *weakTask = task; __weak typeof(self) weakSelf = self;
  task.ownerActive = ^BOOL { MizarSystemBroker *owner = weakSelf; return owner && !owner.disposed && !owner.networkClosed; };
  task.emit = ^(NSDictionary *event) { MizarSystemBroker *owner = weakSelf; if (owner && !owner.disposed) [[owner networkEventView] sendGlobalEvent:@"MizarTransferProgress" withParams:@[event]]; };
  task.registerFile = ^BOOL(NSURL *file) {
    MizarSystemBroker *owner = weakSelf;
    if (!owner || owner.disposed || owner.networkClosed || !owner.transferReservations[resourceId] || ![owner.mediaOwner commit:resourceId url:file]) return NO;
    [owner.transferReservations removeObjectForKey:resourceId]; owner.files[resourceId] = file; return YES;
  };
  // Keep the registry alive until native I/O releases its last source lease, even after runtime disposal.
  task.releaseResources = ^(NSArray<NSURL *> *retained) {
    if (self.transfers[identifier] == weakTask) [self.transfers removeObjectForKey:identifier];
    if (retained.count) [self retainCaptureCleanupURLs:retained resourceId:resourceId];
    else if (!self.files[resourceId]) { [self.mediaOwner cancelReservation:resourceId]; [self.transferReservations removeObjectForKey:resourceId]; }
    for (NSString *sourceId in sourceIds) {
      NSUInteger count = [self.transferLeases[sourceId] unsignedIntegerValue];
      if (count <= 1) [self.transferLeases removeObjectForKey:sourceId]; else self.transferLeases[sourceId] = @(count - 1);
      if ([self.deferredRelease containsObject:sourceId]) [self releaseMedia:sourceId];
    }
  };
  [task start:timeout.doubleValue / 1000];
}
- (UIViewController *)presenter {
  if (!MizarSceneIsForeground(self.viewport)) return nil;
  UIResponder *responder = self.viewport;
  while (responder && ![responder isKindOfClass:UIViewController.class]) responder = responder.nextResponder;
  UIViewController *controller = (UIViewController *)responder;
  return controller.presentedViewController ? nil : controller;
}
- (NSDictionary *)device { return @{@"brand":@"Apple", @"model":UIDevice.currentDevice.model, @"platform":@"ios", @"systemVersion":UIDevice.currentDevice.systemVersion}; }
- (void)permission:(NSString *)name request:(BOOL)request callback:(LynxCallbackBlock)callback {
  if (!self.permissions) self.permissions = [MizarPermissions new];
  [self.permissions permission:name request:request callback:callback];
}
- (void)emitNetworkSnapshot:(NSDictionary *)snapshot subscription:(NSString *)subscription {
  if (self.disposed || self.networkClosed || !self.networkSubscriptions[subscription] || [self.networkSubscriptions[subscription] isEqual:snapshot]) return;
  self.networkSubscriptions[subscription] = snapshot;
  NSMutableDictionary *payload = [snapshot mutableCopy]; payload[@"subscriptionId"] = subscription;
  @try { [self.networkView sendGlobalEvent:@"MizarNetworkStatusChanged" withParams:@[payload]]; }
  @catch (NSException *error) { NSLog(@"MizarRuntime network event consumer is unavailable."); }
}
- (void)stopNetworkObserverIfIdle {
  if (self.networkSubscriptions.count || self.networkRequests.count) return;
  self.networkGeneration++;
  if (self.networkMonitor) {
    nw_path_monitor_cancel(self.networkMonitor);
    self.networkMonitor = nil;
  }
  self.networkSnapshot = nil; self.networkView = nil;
}
- (BOOL)startNetworkObserver {
  if (self.networkMonitor) return YES;
  nw_path_monitor_t monitor = nw_path_monitor_create();
  if (!monitor) return NO;
  self.networkMonitor = monitor;
  NSUInteger generation = ++self.networkGeneration;
  __weak typeof(self) weakSelf = self;
  nw_path_monitor_set_queue(monitor, dispatch_get_main_queue());
  nw_path_monitor_set_update_handler(monitor, ^(nw_path_t path) {
    MizarSystemBroker *owner = weakSelf;
    if (!owner || owner.disposed || owner.networkClosed || owner.networkGeneration != generation) return;
    BOOL connected = nw_path_get_status(path) == nw_path_status_satisfied;
    NSString *type = !connected ? @"none" : nw_path_uses_interface_type(path, nw_interface_type_wifi) ? @"wifi" : nw_path_uses_interface_type(path, nw_interface_type_cellular) ? @"cellular" : nw_path_uses_interface_type(path, nw_interface_type_wired) ? @"ethernet" : @"unknown";
    // Path status is a connection signal, not a probe of Internet/service reachability.
    NSDictionary *snapshot = @{@"networkType":type, @"isConnected":@(connected)};
    owner.networkSnapshot = snapshot;
    for (NSString *subscription in owner.networkSubscriptions.allKeys) [owner emitNetworkSnapshot:snapshot subscription:subscription];
    NSArray<LynxCallbackBlock> *queries = owner.networkRequests.allValues;
    [owner.networkRequests removeAllObjects];
    for (LynxCallbackBlock reply in queries) reply(@{@"data":snapshot});
    [owner stopNetworkObserverIfIdle];
  });
  nw_path_monitor_start(monitor);
  return YES;
}
- (LynxView *)networkEventView {
  if (self.networkClosed || self.disposed) return nil;
  for (UIView *view in self.viewport.subviews) if ([view isKindOfClass:LynxView.class]) return (LynxView *)view;
  return nil;
}
- (void)networkSubscription:(NSString *)action args:(NSDictionary *)args callback:(LynxCallbackBlock)callback {
  NSString *subscription = args[@"subscriptionId"];
  if (![subscription isKindOfClass:NSString.class] || !subscription.length || subscription.length > 128) {
    callback(MizarFailure(@"INVALID_ARGUMENT", @"subscriptionId must contain 1 to 128 characters.")); return;
  }
  if ([action isEqual:@"offNetworkStatusChange"]) {
    [self.networkSubscriptions removeObjectForKey:subscription]; [self stopNetworkObserverIfIdle];
    callback(@{@"data":NSNull.null}); return;
  }
  if (self.networkSubscriptions[subscription]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"subscriptionId is already active.")); return; }
  if (!self.networkView) self.networkView = [self networkEventView];
  if (!self.networkView) { callback(MizarFailure(@"UNSUPPORTED", @"Runtime network events are unavailable.")); return; }
  self.networkSubscriptions[subscription] = NSNull.null;
  if (![self startNetworkObserver]) {
    [self.networkSubscriptions removeObjectForKey:subscription];
    callback(MizarFailure(@"SYSTEM_ERROR", @"Network observer could not start.")); return;
  }
  callback(@{@"data":@{@"subscribed":@YES}});
  if (self.networkSnapshot) [self emitNetworkSnapshot:self.networkSnapshot subscription:subscription];
}
- (void)readNetworkSnapshot:(LynxCallbackBlock)callback {
  if (self.networkSnapshot) { callback(@{@"data":self.networkSnapshot}); return; }
  NSString *query = NSUUID.UUID.UUIDString;
  self.networkRequests[query] = callback;
  if (![self startNetworkObserver]) {
    [self.networkRequests removeObjectForKey:query];
    callback(MizarFailure(@"SYSTEM_ERROR", @"Network observer could not start.")); return;
  }
  __weak typeof(self) weakSelf = self;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 4 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
    MizarSystemBroker *owner = weakSelf;
    LynxCallbackBlock reply = owner.networkRequests[query];
    if (!reply) return;
    [owner.networkRequests removeObjectForKey:query];
    reply(MizarFailure(@"TIMEOUT", @"Network status timed out."));
    [owner stopNetworkObserverIfIdle];
  });
}
- (void)invokeWindowControl:(NSString *)action args:(NSDictionary *)args callback:(LynxCallbackBlock)callback {
  BOOL restore=[@[@"restoreSystemBars",@"restoreScreenOrientation"] containsObject:action];
  if(self.disposed){
    if(!restore||!self.windowControlOwner){MizarDeliverCallback(callback,MizarFailure(@"SYSTEM_ERROR",@"The original window runtime retired before this request was dispatched."));return;}
    // Only the captured original owner may compensate after runtime retirement.
    // Never look up the current viewport, create a new owner or affect replacement.
    [self.windowControlOwner invoke:action arguments:args reply:^(NSDictionary *result){MizarDeliverCallback(callback,result);}];return;
  }
  if(self.windowControlOwner){
    MizarWindowControls *original=self.windowControlSource;
    if(!original||![original ownsViewport:self.viewport]){MizarDeliverCallback(callback,MizarFailure(@"SYSTEM_ERROR",@"Owning window source changed before this request was dispatched."));return;}
  } else {
    MizarWindowControls *source=[MizarWindowControls forViewport:self.viewport];
    if(!source){MizarDeliverCallback(callback,MizarFailure(@"UNSUPPORTED",@"Owning window source is unavailable."));return;}
    self.windowControlSource=source;self.windowControlOwner=[source owner];
  }
  [self.windowControlOwner invoke:action arguments:args reply:^(NSDictionary *result){MizarDeliverCallback(callback,result);}];
}
- (void)finishWindowRetirement:(LynxCallbackBlock)callback {
  MizarWindowPolicyOwner *original=self.windowControlOwner;
  if(!original){MizarDeliverCallback(callback,@{@"data":NSNull.null});return;}
  [original disposeWithReply:^(NSDictionary *result){MizarDeliverCallback(callback,result[@"error"]?result:@{@"data":NSNull.null});}];
}
- (MizarViewController *)backGestureController {
  if (self.disposed || !self.cameraPorts || !self.cameraPorts.rootViewport) return nil;
  UIResponder *owner = self.viewport;
  while (owner && ![owner isKindOfClass:MizarViewController.class]) owner = owner.nextResponder;
  MizarViewController *controller = (MizarViewController *)owner;
  return [controller ownsBackGesturePorts:self.cameraPorts] ? controller : nil;
}
- (void)invoke:(NSString *)action args:(NSDictionary *)args callback:(LynxCallbackBlock)callback {
  if ([action isEqual:@"dispose"]) { [self dispose]; [self finishWindowRetirement:callback]; return; }
  if ([action isEqual:@"configureBackGesture"]) {
    id enabled = args[@"enabled"], key = args[@"pageKey"], revision = args[@"revision"];
    if (args.count != 3 || ![enabled isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)enabled) != CFBooleanGetTypeID() ||
        ![key isKindOfClass:NSString.class] || ![key length] || [key length] > 256 || !MizarInteger(revision, 1, 9007199254740991) ||
        CFGetTypeID((__bridge CFTypeRef)revision) == CFBooleanGetTypeID()) {
      callback(MizarFailure(@"INVALID_ARGUMENT", @"Back gesture configuration requires enabled, pageKey and a positive revision.")); return;
    }
    MizarViewController *owner = [self backGestureController];
    if (!owner || ![owner configureBackGestureForPorts:self.cameraPorts enabled:[enabled boolValue] pageKey:key revision:[revision unsignedIntegerValue]]) {
      callback(MizarFailure(@"CANCELLED", @"The original back gesture runtime has retired.")); return;
    }
    callback(@{@"data":NSNull.null}); return;
  }
  if ([MizarWindowControlPolicy.operations containsObject:action]) { [self invokeWindowControl:action args:args callback:callback]; return; }
  if ([MizarClipboardHTML handles:action]) {
    if (self.disposed || !self.viewport) { MizarDeliverCallback(callback,MizarFailure(@"CANCELLED",@"Raw HTML clipboard owner retired.")); return; }
    if (!self.clipboardHTML) { __weak typeof(self) weak=self; self.clipboardHTML=[[MizarClipboardHTML alloc]initWithForeground:^BOOL{MizarSystemBroker *owner=weak;return owner&&!owner.disposed&&MizarSceneIsActive(owner.viewport);}]; }
    [self.clipboardHTML invoke:action args:args reply:^(NSDictionary *result){MizarDeliverCallback(callback,result);}]; return;
  }
  // Real SDK completion, not generic tracked retirement, settles this cache
  // call. Clearing never scans or destroys application managed files.
  if ([MizarImageSourceCache.operations containsObject:action]) {
    if (self.disposed || !self.viewport) { MizarDeliverCallback(callback,MizarFailure(@"CANCELLED",@"Image source cache owner retired.")); return; }
    if (!self.imageSourceCache) { __weak typeof(self) weak=self; self.imageSourceCache=[[MizarImageSourceCache alloc]initWithActive:^BOOL{MizarSystemBroker *owner=weak;return owner&&!owner.disposed&&owner.viewport!=nil;}]; }
    [self.imageSourceCache invoke:action args:args reply:^(NSDictionary *result){MizarDeliverCallback(callback,result);}]; return;
  }
  if ([MizarImageCache handles:action]) {
    if (self.disposed || !self.viewport) { MizarDeliverCallback(callback,MizarFailure(@"CANCELLED",@"Original renderer cache owner retired.")); return; }
    if (!self.imageCache) { __weak typeof(self) weak=self; self.imageCache=[[MizarImageCache alloc]initWithActive:^BOOL{MizarSystemBroker *owner=weak;return owner&&!owner.disposed&&owner.viewport!=nil;}]; }
    [self.imageCache invoke:action args:args reply:^(NSDictionary *result){MizarDeliverCallback(callback,result);}]; return;
  }
  if ([MizarScreenReaderEvents.operations containsObject:action]) {
    BOOL stop=[action isEqual:@"stopScreenReaderListener"];
    if (!stop && (self.disposed || !self.viewport || ![self networkEventView])) { MizarDeliverCallback(callback,MizarFailure(@"CANCELLED",@"Original reader owner retired.")); return; }
    if (!self.screenReaderEvents) {
      if (stop) { MizarDeliverCallback(callback,MizarFailure(@"UNSUPPORTED",@"Original reader observer is absent.")); return; }
      __weak typeof(self) weak=self; self.screenReaderEvents=[[MizarScreenReaderEvents alloc]initWithEmit:^(NSDictionary *event){MizarSystemBroker *owner=weak;if(owner&&!owner.disposed){LynxView *view=[owner networkEventView];if(view)[view sendGlobalEvent:@"MizarScreenReaderChanged" withParams:@[event]];}}];
    }
    [self.screenReaderEvents invoke:action arguments:args reply:^(NSDictionary *result){MizarDeliverCallback(callback,result);}]; return;
  }
  if ([MizarResumableDownload.checkpointOperations containsObject:action] || [action isEqual:@"releaseDownloadTask"]) {
    BOOL releaseTask = [action isEqual:@"releaseDownloadTask"];
    MizarResumableDownload *original = self.downloadTasks;
    if (!original && releaseTask) {
      NSString *identifier = args[@"taskId"];
      NSRegularExpression *pattern = [NSRegularExpression regularExpressionWithPattern:@"\\A[A-Za-z0-9._:-]{1,256}\\z" options:0 error:NULL];
      if (args.count != 1 || ![identifier isKindOfClass:NSString.class] || ![pattern firstMatchInString:identifier options:0 range:NSMakeRange(0,identifier.length)]) {
        callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid original download task arguments.")); return;
      }
      callback(@{@"data":NSNull.null}); return;
    }
    if (!original) original = [self originalDownloadTasks];
    if (!original) { callback(MizarFailure(self.disposed ? @"CANCELLED" : @"UNSUPPORTED", @"Original download checkpoint context is unavailable.")); return; }
    // Exact actual completion; generic track/dispose cannot settle ahead of
    // file/Keychain work, claim retirement or a late owned-file release.
    if (releaseTask) [original invoke:action args:args reply:^(NSDictionary *result) { MizarDeliverCallback(callback, result); }];
    else [original invokeCheckpoint:action args:args reply:^(NSDictionary *result) { MizarDeliverCallback(callback, result); }];
    return;
  }
  if ([action isEqual:@"readManagedFile"]) {
    NSString *identifier = args[@"fileId"];
    BOOL svga = args.count == 3 && [args[@"purpose"] isEqual:@"svga"];
    NSUInteger limit = (svga ? 8 : 2) * 1024 * 1024;
    if ((!svga && args.count != 2) || ![identifier isKindOfClass:NSString.class] || !identifier.length || identifier.length > 256 || ![args[@"maxBytes"] isKindOfClass:NSNumber.class] || [args[@"maxBytes"] doubleValue] != limit) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid bounded managed read.")); return; }
    NSURL *url = [self imageAcquireFile:identifier];
    if (!url) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Managed read requires a live owned file.")); return; }
    LynxCallbackBlock reply = [self track:callback];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
      NSInputStream *stream = [NSInputStream inputStreamWithURL:url]; [stream open];
      NSMutableData *data = [NSMutableData new]; uint8_t buffer[16384]; NSInteger length; NSString *code = nil;
      while ((length = [stream read:buffer maxLength:sizeof(buffer)]) > 0) {
        if (data.length + (NSUInteger)length > limit) { code = @"RESOURCE_EXHAUSTED"; break; }
        [data appendBytes:buffer length:(NSUInteger)length];
      }
      if (length < 0) code = @"MEDIA_ERROR"; [stream close];
      NSDictionary *value = code ? MizarFailure(code, @"Owned file cannot be read within its byte budget.") : @{@"data":@{@"base64":[data base64EncodedStringWithOptions:0], @"size":@(data.length)}};
      dispatch_async(dispatch_get_main_queue(), ^{ [self imageReleaseFile:identifier]; reply(self.disposed ? MizarFailure(@"CANCELLED", @"Managed read owner disposed.") : value); });
    }); return;
  }
  // Embedded camera completions own authorization/session/photo/IO settlement.
  // Generic dispose must not deliver their stop callbacks ahead of cleanup.
#if MIZAR_MODULE_CAMERA
  if ([MizarCameraActions() containsObject:action]) {
    if (!self.cameraPorts) { callback(MizarFailure(@"UNSUPPORTED", @"Embedded camera is not registered by this host.")); return; }
    [self.cameraPorts invoke:action arguments:args reply:^(NSDictionary *result) { MizarDeliverCallback(callback, result); }]; return;
  }
#endif
  // Like camera cleanup, cryptographic work has its own physical completion.
  // Generic pending retirement cannot refund a queued/native task early.
  if ([MizarCryptoTasks.operations containsObject:action]) {
    if(self.disposed){callback(MizarFailure(@"CANCELLED",@"Runtime disposed."));return;}
    if(!self.cryptoTasks)self.cryptoTasks=[[MizarCryptoTasks alloc]initWithQueue:MizarStorageQueue()];
    [self.cryptoTasks invoke:action arguments:args reply:^(NSDictionary *result){callback(result);}];return;
  }
  // Snapshot's actual worker callback, not generic pending retirement, owns
  // its physical sample obligation and the exact owner completion.
  if([MizarPerformance.operations containsObject:action]){
    if(self.disposed||!self.viewport||![self networkEventView]){callback(MizarFailure(@"CANCELLED",@"Exact performance owner is unavailable."));return;}
    if(!self.performance){__weak typeof(self) weak=self;self.performance=[[MizarPerformance alloc]initWithAlive:^BOOL{MizarSystemBroker *owner=weak;return owner&&!owner.disposed&&owner.viewport!=nil;} foreground:^BOOL{MizarSystemBroker *owner=weak;return owner&&!owner.disposed&&MizarSceneIsActive(owner.viewport);} emit:^(NSDictionary *event){MizarSystemBroker *owner=weak;if(owner&&!owner.disposed){LynxView *view=[owner networkEventView];if(view)[view sendGlobalEvent:@"MizarPerformanceFrames" withParams:@[event]];}}];}
    [self.performance invoke:action args:args reply:^(NSDictionary *result){callback(result);}];return;
  }
  if([MizarARSession handles:action]){
    if(!self.arSession){if(self.disposed||!self.viewport){callback(MizarFailure(@"CANCELLED",@"Exact AR owner is unavailable."));return;}__weak typeof(self) weak=self;self.arSession=[[MizarARSession alloc]initWithViewport:self.viewport active:^BOOL{MizarSystemBroker *owner=weak;return owner&&!owner.disposed&&owner.viewport!=nil;}];}
    [self.arSession invoke:action args:args reply:^(NSDictionary *result){MizarDeliverCallback(callback,result);}];return;
  }
  if([MizarUploadSnapshots handles:action]){
    if(!self.uploadSnapshots)self.uploadSnapshots=[[MizarUploadSnapshots alloc]initWithFiles:self];
    [self.uploadSnapshots invoke:action args:args reply:^(NSDictionary *result){MizarDeliverCallback(callback,result);}];return;
  }
  if([MizarSystemBackgroundDownload handles:action]){
    // Capture the exact old claimant/callback through real OS and file cleanup;
    // shared background requests are not disposed with an ordinary page.
    [MizarSystemBackgroundDownload.shared invoke:action arguments:args files:self reply:^(NSDictionary *result){MizarDeliverCallback(callback,result);}];return;
  }
  if([@[@"prepareEditorImage",@"bindEditorImages",@"releaseEditorImages"]containsObject:action]){
    if(!self.packagedWebView){callback(MizarFailure(self.disposed?@"CANCELLED":@"NOT_INITIALIZED",@"Exact editing window has not been prepared."));return;}
    [self.packagedWebView invoke:action arguments:args reply:^(NSDictionary *result){MizarDeliverCallback(callback,result);}];return;
  }
  if([MizarEncryptedStorageMaintenance.operations containsObject:action]){
    // Preserve the original physical completion even when the public runtime
    // logically retires. Generic track/dispose must not refund the MMKV slot.
    NSTimeInterval entered=NSProcessInfo.processInfo.systemUptime;
    NSString *admission=NSUUID.UUID.UUIDString;
    @synchronized(MizarEncryptedStorageMaintenance.class){
      if(!MizarEncryptedMaintenancePending)MizarEncryptedMaintenancePending=[NSMutableDictionary new];
      if(MizarEncryptedMaintenancePending.count>=4){callback(@{@"data":NSNull.null,@"error":@{@"code":@"RESOURCE_EXHAUSTED",@"message":@"Original native maintenance owners are occupied."},@"maintenancePhysicalComplete":@YES});return;}
      MizarEncryptedMaintenancePending[admission]=@{@"owner":self,@"callback":[callback copy]};
    }
    void (^finish)(NSDictionary *)=^(NSDictionary *packet){
      NSNumber *physical=packet[@"maintenancePhysicalComplete"];
      if([physical isKindOfClass:NSNumber.class]&&CFGetTypeID((__bridge CFTypeRef)physical)==CFBooleanGetTypeID()&&physical.boolValue){@synchronized(MizarEncryptedStorageMaintenance.class){[MizarEncryptedMaintenancePending removeObjectForKey:admission];}}
      callback(packet);
    };
    dispatch_async(MizarStorageQueue(), ^{
      if(self.disposed){finish(@{@"data":NSNull.null,@"error":@{@"code":@"CANCELLED",@"message":@"Runtime disposed before maintenance admission."},@"maintenancePhysicalComplete":@YES});return;}
      NSMutableDictionary *wire=[args mutableCopy];
      NSNumber *budget=args[@"timeout"];
      if([budget isKindOfClass:NSNumber.class]&&CFGetTypeID((__bridge CFTypeRef)budget)!=CFBooleanGetTypeID()&&isfinite(budget.doubleValue)&&floor(budget.doubleValue)==budget.doubleValue&&budget.doubleValue>=1&&budget.doubleValue<=120000){
        double remaining=[args[@"timeout"]doubleValue]-(NSProcessInfo.processInfo.systemUptime-entered)*1000;
        if(remaining<1){finish(@{@"data":NSNull.null,@"error":@{@"code":@"TIMEOUT",@"message":@"Maintenance expired before physical admission."},@"maintenancePhysicalComplete":@YES});return;}
        wire[@"timeout"]=@(ceil(remaining));
      }
      finish([MizarMmkvStorage performEncryptedMaintenance:action arguments:wire]);
    });return;
  }
#if MIZAR_MODULE_AUDIO
  if ([action isEqual:@"closeAudioContext"] && self.audioOwner) { [self.audioOwner invoke:action args:args reply:^(NSDictionary *result) { MizarDeliverCallback(callback, result); }]; return; }
  if ([action isEqual:@"stopAudioRoutingListener"] && self.audioOwner) { [self.audioOwner invoke:action args:args reply:^(NSDictionary *result) { MizarDeliverCallback(callback, result); }]; return; }
#endif
#if MIZAR_MODULE_VIDEO_PLAYER
  if ([action isEqual:@"closeVideoPlayer"] && self.videoPlayer) { [self.videoPlayer invoke:action args:args reply:^(NSDictionary *result) { MizarDeliverCallback(callback, result); }]; return; }
#endif
  if ([action isEqual:@"cancelLocalNotification"] && self.localNotifications) { [self.localNotifications invoke:action args:args reply:^(NSDictionary *result) { MizarDeliverCallback(callback, result); }]; return; }
  if ([MizarPhysicalSensors handles:action] || [MizarScreenPrivacy handles:action]
#if MIZAR_MODULE_VIDEO_PROCESSING
    || [MizarVideoProcessing handles:action]
#endif
  ) {
    BOOL cleanup=[action isEqual:@"stopSensorListener"]||[action isEqual:@"stopScreenPrivacyListener"]||([action isEqual:@"configureBackgroundPrivacyMask"]&&[args[@"enabled"] isEqual:@NO])||[action isEqual:@"cancelVideoProcessing"];
    if(self.disposed&&!cleanup){MizarDeliverCallback(callback,MizarFailure(@"CANCELLED",@"Original native owner retired."));return;}
    __weak typeof(self) weak=self;
    if([MizarPhysicalSensors handles:action]){
      if(!self.physicalSensors){if(cleanup||!self.viewport){MizarDeliverCallback(callback,MizarFailure(@"UNSUPPORTED",@"Original sensor owner is unavailable."));return;}self.physicalSensors=[[MizarPhysicalSensors alloc]initWithView:self.viewport foreground:^BOOL{return weak&&!weak.disposed&&MizarSceneIsActive(weak.viewport);} emit:^(NSDictionary *event){if(weak&&!weak.disposed)[[weak networkEventView] sendGlobalEvent:@"MizarSensorEvent" withParams:@[event]];}];}
      [self.physicalSensors invoke:action args:args reply:^(NSDictionary *result){MizarDeliverCallback(callback,result);}];return;
    }
    if([MizarScreenPrivacy handles:action]){
      if(!self.screenPrivacy){if(cleanup||!self.viewport){MizarDeliverCallback(callback,MizarFailure(@"UNSUPPORTED",@"Original privacy owner is unavailable."));return;}self.screenPrivacy=[[MizarScreenPrivacy alloc]initWithView:self.viewport foreground:^BOOL{return weak&&!weak.disposed&&MizarSceneIsActive(weak.viewport);} emit:^(NSDictionary *event){if(weak&&!weak.disposed)[[weak networkEventView] sendGlobalEvent:@"MizarScreenPrivacyEvent" withParams:@[event]];}];}
      [self.screenPrivacy invoke:action args:args reply:^(NSDictionary *result){MizarDeliverCallback(callback,result);}];return;
    }
#if MIZAR_MODULE_VIDEO_PROCESSING
    if(!self.videoProcessing){if(cleanup){MizarDeliverCallback(callback,MizarFailure(@"UNSUPPORTED",@"Original processor is unavailable."));return;}self.videoProcessing=[[MizarVideoProcessing alloc]initWithFiles:self];}
    [self.videoProcessing invoke:action args:args reply:^(NSDictionary *result){MizarDeliverCallback(callback,result);}];return;
#endif
  }
  // New worker/channel/OS receipts must survive logical Pending retirement;
  // actual helper completion remains the only physical acknowledgement.
  if (![@[@"measureText", @"reloadWebViewContext", @"getVibrationCapabilities", @"vibratePattern"] containsObject:action]) callback = [self track:callback];
  if (self.disposed) { callback(MizarFailure(@"CANCELLED", @"Runtime disposed.")); return; }
  if([MizarAppLauncher handles:action]){
    if(!self.appLauncher){__weak typeof(self) weak=self;self.appLauncher=[[MizarAppLauncher alloc]initWithForeground:^BOOL{MizarSystemBroker *owner=weak;return owner&&!owner.disposed&&MizarSceneIsActive(owner.viewport);}];}
    [self.appLauncher invoke:action args:args reply:callback];return;
  }
  if([MizarMapNavigation handles:action]){
    if(!self.mapNavigation)self.mapNavigation=[[MizarMapNavigation alloc]initWithViewport:self.viewport];
    [self.mapNavigation invoke:action args:args reply:callback];return;
  }
  if([MizarFontFace handles:action]){if(!self.fontFace){__weak typeof(self) weak=self;self.fontFace=[[MizarFontFace alloc]initWithFiles:self active:^BOOL{MizarSystemBroker *owner=weak;return owner&&!owner.disposed&&MizarSceneIsActive(owner.viewport);}];}[self.fontFace invoke:action args:args reply:callback];return;}
  if([MizarAlbumSave handles:action]){if(!self.albumSave){__weak typeof(self) weak=self;self.albumSave=[[MizarAlbumSave alloc]initWithFiles:self foreground:^BOOL{MizarSystemBroker *owner=weak;return owner&&!owner.disposed&&MizarSceneIsActive(owner.viewport);}];}[self.albumSave invoke:action args:args reply:callback];return;}
  if([MizarFileLocations handles:action]){
    callback([MizarFileLocations perform:action args:args files:self active:^BOOL{return !self.disposed;}]);return;
  }
  if([MizarViewportCapture handles:action]){
    if(!self.viewportCapture){__weak typeof(self) weak=self;id<MizarViewportSource> source=MizarViewportSourceForView(^UIView *{MizarSystemBroker *owner=weak;return owner&&!owner.disposed?owner.cameraPorts.rootViewport:nil;},^BOOL{MizarSystemBroker *owner=weak;return owner&&!owner.disposed&&MizarSceneIsActive(owner.cameraPorts.rootViewport);});self.viewportCapture=[[MizarViewportCapture alloc]initWithSource:source files:self retire:^BOOL(NSString *identifier){MizarSystemBroker *owner=weak;return owner&&[owner releaseMedia:identifier];}];}
    [self.viewportCapture invoke:action args:args reply:callback];return;
  }
  if([MizarClipboardImage handles:action]){
    if(!self.clipboardImages){__weak typeof(self) weak=self;
      if(!self.managedFileWriter)self.managedFileWriter=[[MizarManagedFileWriter alloc]initWithFiles:self commit:^BOOL(NSString *identifier,NSURL *url){MizarSystemBroker *owner=weak;NSNumber *reserved=owner.transferReservations[identifier];NSDictionary *attributes=[NSFileManager.defaultManager attributesOfItemAtPath:url.path error:NULL];if(!owner||owner.disposed||!reserved||!attributes||![attributes[NSFileType] isEqual:NSFileTypeRegular]||[attributes fileSize]>reserved.unsignedLongLongValue||![owner.mediaOwner commit:identifier url:url])return NO;[owner.transferReservations removeObjectForKey:identifier];owner.files[identifier]=url;return YES;} discard:^BOOL(NSString *identifier,NSURL *url){MizarSystemBroker *owner=weak;if(!owner)return NO;owner.files[identifier]=url;return [owner releaseMedia:identifier];} active:^BOOL{return weak&&!weak.disposed;}];
      if(!self.imageProcessor)self.imageProcessor=[[MizarImageProcessor alloc]initWithFiles:self];
      self.clipboardImages=[[MizarClipboardImage alloc]initWithFiles:self writer:self.managedFileWriter images:self.imageProcessor foreground:^BOOL{MizarSystemBroker *owner=weak;return owner&&!owner.disposed&&MizarSceneIsActive(owner.viewport);} retire:^BOOL(NSString *identifier){MizarSystemBroker *owner=weak;return owner&&[owner releaseMedia:identifier];}];
    }[self.clipboardImages invoke:action args:args reply:callback];return;
  }
  if([MizarDocumentAccess handles:action]){
    if(!self.documentAccess){__weak typeof(self) weak=self;NSURL *root=[[NSFileManager.defaultManager URLsForDirectory:NSLibraryDirectory inDomains:NSUserDomainMask].firstObject URLByAppendingPathComponent:@"mizar-document-grants-v1" isDirectory:YES];
      self.documentAccess=[[MizarDocumentAccess alloc]initWithFiles:self root:root presenter:^UIViewController *{return [weak presenter];} commit:^BOOL(NSString *identifier,NSURL *url){MizarSystemBroker *owner=weak;NSNumber *reserved=owner.transferReservations[identifier];NSDictionary *attributes=[NSFileManager.defaultManager attributesOfItemAtPath:url.path error:NULL];if(!owner||owner.disposed||!reserved||!attributes||![attributes[NSFileType] isEqual:NSFileTypeRegular]||[attributes fileSize]>reserved.unsignedLongLongValue||![owner.mediaOwner commit:identifier url:url])return NO;[owner.transferReservations removeObjectForKey:identifier];owner.files[identifier]=url;return YES;} active:^BOOL{MizarSystemBroker *owner=weak;return owner&&!owner.disposed;} foreground:^BOOL{MizarSystemBroker *owner=weak;return owner&&MizarSceneIsActive(owner.viewport);}];
    }[self.documentAccess invoke:action args:args reply:callback];return;
  }
  if([MizarDocumentShare handles:action]){
    if(!self.documentShare){__weak typeof(self) weak=self;self.documentShare=[[MizarDocumentShare alloc]initWithFiles:self presenter:^UIViewController *{return [weak presenter];} active:^BOOL{return weak&&!weak.disposed;} foreground:^BOOL{return weak&&MizarSceneIsActive(weak.viewport);}];}
    [self.documentShare invoke:action args:args reply:callback];return;
  }
#if MIZAR_MODULE_AUDIO
  if ([MizarAudio handles:action]) {
    if (![self networkEventView]) { callback(MizarFailure(@"UNSUPPORTED", @"Owning audio host is unavailable.")); return; }
    if (!self.audioOwner) { __weak typeof(self) weak = self; self.audioOwner = [[MizarAudio alloc] initWithFiles:self foreground:^BOOL { MizarSystemBroker *owner = weak; return owner && !owner.disposed && MizarSceneIsActive(owner.viewport); } events:^(NSDictionary *event) { MizarSystemBroker *owner = weak; if (owner && !owner.disposed) [[owner networkEventView] sendGlobalEvent:@"MizarAudioEvent" withParams:@[event]]; }]; }
    [self.audioOwner invoke:action args:args reply:callback]; return;
  }
#endif
#if MIZAR_MODULE_VIDEO_PLAYER
  if ([MizarVideoPlayer handles:action]) {
    if (!self.viewport) { callback(MizarFailure(@"UNSUPPORTED", @"Owning video host is unavailable.")); return; }
    if (!self.videoPlayer) { __weak typeof(self) weak = self; self.videoPlayer = [[MizarVideoPlayer alloc] initWithFiles:self presenter:^UIViewController * { return [weak presenter]; } active:^BOOL { MizarSystemBroker *owner = weak; return owner && !owner.disposed && MizarSceneIsActive(owner.viewport); } viewOwner:self.cameraPorts]; }
    [self.videoPlayer invoke:action args:args reply:callback]; return;
  }
#endif
  if ([MizarLocalNotifications handles:action]) {
    if (![self networkEventView]) { callback(MizarFailure(@"UNSUPPORTED", @"Owning notification event host is unavailable.")); return; }
    if (!self.localNotifications) { __weak typeof(self) weak = self; self.localNotifications = [[MizarLocalNotifications alloc] initWithClick:^(NSDictionary *event) { MizarSystemBroker *owner = weak; if (owner && !owner.disposed) [[owner networkEventView] sendGlobalEvent:@"MizarLocalNotificationClick" withParams:@[event]]; }]; }
    [self.localNotifications invoke:action args:args reply:callback]; return;
  }
#if MIZAR_RUST_DECIMAL || MIZAR_RUST_GEO
  int32_t (*calculate)(const uint8_t *, size_t, uint8_t *, size_t) = NULL;
#if MIZAR_RUST_DECIMAL
  if (MizarRustDecimalHandles(action)) calculate = mizar_decimal_batch;
#endif
#if MIZAR_RUST_GEO
  if (MizarRustGeoHandles(action)) calculate = mizar_geo_batch;
#endif
  if (calculate) {
    NSString *raw = [args isKindOfClass:NSDictionary.class] ? args[@"input"] : nil;
    if (![raw isKindOfClass:NSString.class] || raw.length > 131072 || self.activeCalculations >= 2) {
      callback(@{@"data": NSNull.null}); return;
    }
    NSString *input = [raw copy];
    self.activeCalculations++;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{ @autoreleasepool {
      NSData *bytes = [input dataUsingEncoding:NSASCIIStringEncoding];
      NSMutableData *output = [NSMutableData dataWithLength:32768];
      int32_t n = bytes ? calculate(bytes.bytes, bytes.length, output.mutableBytes, output.length) : -1;
      NSString *result = n > 0 && n <= 32768 ? [[NSString alloc] initWithBytes:output.bytes length:n encoding:NSASCIIStringEncoding] : nil;
      dispatch_async(dispatch_get_main_queue(), ^{
        self.activeCalculations--;
        MizarDeliverCallback(callback, @{@"data": self.disposed || !result ? (id)NSNull.null : result});
      });
    }});
    return;
  }
#endif
#if MIZAR_RUST_FILE
  if ([action isEqual:@"transformManagedFile"]) {
    NSArray *ids = [args isKindOfClass:NSDictionary.class] ? args[@"fileIds"] : nil;
    NSNumber *limit = args[@"maxBytes"];
    NSInteger op = [@[@"merge", @"gzip", @"gunzip"] indexOfObject:args[@"operation"] ?: NSNull.null];
    if (![ids isKindOfClass:NSArray.class] || !ids.count || ids.count > 32 || op == NSNotFound ||
        (op && ids.count != 1) || args.count != 3 || !MizarInteger(limit, 1, 134217728) ||
        CFGetTypeID((__bridge CFTypeRef)limit) == CFBooleanGetTypeID()) {
      callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid managed file transform.")); return;
    }
    if (self.activeFileHashes >= 2) {
      callback(MizarFailure(@"RESOURCE_EXHAUSTED", @"Managed file workers are busy.")); return;
    }
    ids = [ids copy];
    NSMutableArray<NSURL *> *sources = [NSMutableArray new];
    NSString *identifier = NSUUID.UUID.UUIDString.lowercaseString;
    NSURL *target = [self.ownedMediaDirectory URLByAppendingPathComponent:
      [NSString stringWithFormat:@"mizar-transfer-%@.%@", identifier, op == 1 ? @"gz" : @"bin"]];
    for (NSString *key in ids) {
      if (![key isKindOfClass:NSString.class] || !key.length || key.length > 256) break;
      NSURL *source = [self imageAcquireFile:key];
      if (!source.isFileURL) { if (source) [self imageReleaseFile:key]; break; }
      [sources addObject:source];
    }
    if (sources.count != ids.count || !target || ![self imageReserveFile:identifier maximum:limit.unsignedIntegerValue]) {
      for (NSUInteger i = 0; i < sources.count; i++) [self imageReleaseFile:ids[i]];
      callback(MizarFailure(sources.count != ids.count ? @"INVALID_ARGUMENT" : @"RESOURCE_EXHAUSTED",
                            @"Managed file input or reservation unavailable.")); return;
    }
    self.activeFileHashes++;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{ @autoreleasepool {
      int result = -1;
      @try {
        const char *paths[32];
        for (NSUInteger i = 0; i < sources.count; i++) paths[i] = sources[i].fileSystemRepresentation;
        BOOL (^cancelled)(void) = ^BOOL{ return self.disposed; };
        result = mizar_transform_owned((int)op, paths, sources.count, target.fileSystemRepresentation,
                                       limit.unsignedIntegerValue, MizarFileCancelled, (__bridge void *)cancelled);
      } @catch (__unused NSException *exception) { result = -1; }
      dispatch_async(dispatch_get_main_queue(), ^{
        for (NSString *key in ids) [self imageReleaseFile:key];
        self.activeFileHashes--;
        if (self.disposed || result < 0 || !self.transferReservations[identifier] ||
            ![self.mediaOwner commit:identifier url:target]) {
          [self imageDiscardFile:identifier url:target];
          NSString *code = self.disposed ? @"CANCELLED" : result == -2 ? @"RESOURCE_EXHAUSTED" : @"MEDIA_ERROR";
          MizarDeliverCallback(callback, MizarFailure(code, @"Managed file transform failed."));
          return;
        }
        [self.transferReservations removeObjectForKey:identifier];
        self.files[identifier] = target;
        MizarDeliverCallback(callback, @{@"data": @{@"id": identifier, @"path": target.absoluteString, @"size": @(result)}});
      });
    }});
    return;
  }
  if ([action isEqual:@"hashManagedFile"]) {
    NSString *identifier = [args isKindOfClass:NSDictionary.class] ? args[@"fileId"] : nil;
    if (![identifier isKindOfClass:NSString.class] || !identifier.length || identifier.length > 256 || args.count != 1) {
      callback(MizarFailure(@"INVALID_ARGUMENT", @"An owned file identifier is required.")); return;
    }
    if (self.activeFileHashes >= 2) {
      callback(MizarFailure(@"RESOURCE_EXHAUSTED", @"Too many managed file hashes in progress.")); return;
    }
    identifier = [identifier copy];
    NSURL *source = [self imageAcquireFile:identifier];
    if (!source) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Unknown or released managed file.")); return; }
    self.activeFileHashes++;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{ @autoreleasepool {
      NSDictionary *result = nil;
      NSString *failure = nil;
      @try { result = MizarRustHashManagedFile(source, ^BOOL{ return self.disposed; }, &failure); }
      @catch (__unused NSException *exception) { failure = @"MEDIA_ERROR"; }
      dispatch_async(dispatch_get_main_queue(), ^{
        [self imageReleaseFile:identifier];
        self.activeFileHashes--;
        NSString *issue = self.disposed ? @"CANCELLED" : failure;
        MizarDeliverCallback(callback, issue ? MizarFailure(issue, @"Managed file hashing did not complete.") : @{@"data": result});
      });
    }});
    return;
  }
#endif
  if ([action isEqual:@"writeManagedFile"]) {
    if(!self.managedFileWriter){__weak typeof(self) weak=self;self.managedFileWriter=[[MizarManagedFileWriter alloc]initWithFiles:self commit:^BOOL(NSString *identifier,NSURL *url){MizarSystemBroker *owner=weak;NSNumber *reserved=owner.transferReservations[identifier];NSDictionary *attributes=[NSFileManager.defaultManager attributesOfItemAtPath:url.path error:NULL];if(!owner||owner.disposed||!reserved||!attributes||![attributes[NSFileType] isEqual:NSFileTypeRegular]||[attributes fileSize]>reserved.unsignedLongLongValue||![owner.mediaOwner commit:identifier url:url])return NO;[owner.transferReservations removeObjectForKey:identifier];owner.files[identifier]=url;return YES;} discard:^BOOL(NSString *identifier,NSURL *url){MizarSystemBroker *owner=weak;if(!owner)return NO;owner.files[identifier]=url;return [owner releaseMedia:identifier];} active:^BOOL{return weak && !weak.disposed;}];}
    [self.managedFileWriter invoke:args reply:^(NSDictionary *result){callback(result);}];return;
  }
  if ([MizarSystemPreferencesOwner.operations containsObject:action]) {
    if (!self.viewport) { callback(MizarFailure(@"UNSUPPORTED", @"Owning preferences viewport is unavailable.")); return; }
    if (![action isEqual:@"getSystemPreferences"] && ![self networkEventView]) { callback(MizarFailure(@"UNSUPPORTED", @"System preferences event context is unavailable.")); return; }
    if (!self.systemPreferences) {
      __weak typeof(self) weakSelf = self;
      self.systemPreferences = [[MizarSystemPreferences alloc] initWithViewport:self.viewport emit:^(NSDictionary *event) {
        MizarSystemBroker *owner = weakSelf; if (owner && !owner.disposed) [[owner networkEventView] sendGlobalEvent:@"MizarSystemPreferencesChanged" withParams:@[event]];
      }];
    }
    [self.systemPreferences invoke:action arguments:args reply:^(NSDictionary *result) { callback(result); }]; return;
  }
  if ([action isEqual:@"composeSMS"]) {
    if (!self.viewport) { callback(MizarFailure(@"UNSUPPORTED", @"Owning message composer viewport is unavailable.")); return; }
    if (!self.smsOwner) self.smsOwner = [[MizarSmsOwner alloc] initWithViewport:self.viewport];
    [self.smsOwner invoke:args presenter:[self presenter] reply:^(NSDictionary *result) { callback(result); }]; return;
  }
  if ([MizarAccessibility.operations containsObject:action]) {
    if (!self.viewport) { callback(MizarFailure(@"UNSUPPORTED", @"Owning accessibility viewport is unavailable.")); return; }
    if (!self.accessibility) {
      __weak typeof(self) weakSelf = self;
      self.accessibility = [[MizarAccessibility alloc] initWithViewport:self.viewport fontScale:^NSNumber * {
        MizarSystemBroker *owner = weakSelf; if (!owner || owner.disposed || !owner.viewport) return nil;
        if (!owner.systemPreferences) owner.systemPreferences = [[MizarSystemPreferences alloc] initWithViewport:owner.viewport emit:^(NSDictionary *event) {
          MizarSystemBroker *current = weakSelf; if (current && !current.disposed) [[current networkEventView] sendGlobalEvent:@"MizarSystemPreferencesChanged" withParams:@[event]];
        }];
        return [owner.systemPreferences currentFontScale];
      }];
    }
    [self.accessibility invoke:action arguments:args reply:^(NSDictionary *result) { callback(result); }]; return;
  }
  if ([MizarAppEnterSource.operations containsObject:action]) {
    MizarAppEnterSource *source = MizarOwnedAppEnterSource(self.viewport);
    UIWindowScene *scene = MizarSceneForView(self.viewport);
    if (!source.ready || (self.appEnterOwner && self.appEnterScene != scene)) { callback(MizarFailure(@"UNSUPPORTED", @"No matching scene-owned application entry source.")); return; }
    if (![action isEqual:@"getLaunchOptions"] && ![action isEqual:@"getEnterOptions"] && ![self networkEventView]) { callback(MizarFailure(@"UNSUPPORTED", @"Application entry event context is unavailable.")); return; }
    if (!self.appEnterOwner) {
      __weak typeof(self) weakSelf = self; self.appEnterScene = scene;
      self.appEnterOwner = [source ownerWithEmit:^(NSDictionary *event) {
        MizarSystemBroker *owner = weakSelf;
        if (owner && !owner.disposed && owner.appEnterScene == MizarSceneForView(owner.viewport)) [[owner networkEventView] sendGlobalEvent:@"MizarAppEntered" withParams:@[event]];
      }];
      if (!self.appEnterOwner) { callback(MizarFailure(@"RESOURCE_EXHAUSTED", @"Application entry owner budget is exhausted.")); return; }
    }
    [self.appEnterOwner invoke:action arguments:args reply:^(NSDictionary *result) { callback(result); }]; return;
  }
  if ([MizarAppStateOwner.operations containsObject:action]) {
    if (!self.viewport) { callback(MizarFailure(@"UNSUPPORTED", @"Owning app viewport is unavailable.")); return; }
    if (![action isEqual:@"getAppState"] && ![self networkEventView]) { callback(MizarFailure(@"UNSUPPORTED", @"App state event context is unavailable.")); return; }
    if (!self.appStateOwner) {
      __weak typeof(self) weakSelf = self;
      self.appStateOwner = [[MizarAppStateOwner alloc] initWithSnapshot:^NSDictionary * {
        MizarSystemBroker *owner = weakSelf; if (!owner || owner.disposed) return nil;
        UIWindowScene *scene = MizarSceneForView(owner.viewport); NSString *state = @"unknown";
        if (scene) switch (scene.activationState) {
          case UISceneActivationStateForegroundActive: state = @"foreground"; break;
          case UISceneActivationStateForegroundInactive: state = @"inactive"; break;
          case UISceneActivationStateBackground: state = @"background"; break;
          case UISceneActivationStateUnattached: state = @"unknown"; break;
        }
        return @{@"state":state,@"source":@"ios-scene",@"timestamp":@((long long)(NSDate.date.timeIntervalSince1970 * 1000))};
      } ownsNotification:^BOOL(NSNotification *notification) {
        MizarSystemBroker *owner = weakSelf; UIWindowScene *scene = owner && !owner.disposed ? MizarSceneForView(owner.viewport) : nil;
        return scene != nil && notification.object == scene;
      } names:@[UISceneDidActivateNotification,UISceneWillDeactivateNotification,UISceneWillEnterForegroundNotification,UISceneDidEnterBackgroundNotification] emit:^(NSDictionary *event) {
        MizarSystemBroker *owner = weakSelf; if (owner && !owner.disposed) [[owner networkEventView] sendGlobalEvent:@"MizarAppStateChanged" withParams:@[event]];
      }];
    }
    [self.appStateOwner invoke:action arguments:args reply:^(NSDictionary *result) { callback(result); }]; return;
  }
  if ([MizarSocketOwner.operations containsObject:action]) {
    if (![self networkEventView]) { callback(MizarFailure(@"UNSUPPORTED", @"WebSocket host context is unavailable.")); return; }
    if ([action isEqual:@"socketConnect"] && !MizarSceneIsForeground(self.viewport)) { callback(MizarFailure(@"CANCELLED", @"WebSocket connect requires a foreground host.")); return; }
    if (!self.socketOwner) {
      __weak typeof(self) weakSelf = self;
      self.socketOwner = [[MizarSocketOwner alloc] initWithActive:^BOOL { MizarSystemBroker *owner = weakSelf; return owner && !owner.disposed && [owner networkEventView] != nil; } emit:^(NSDictionary *event) {
        MizarSystemBroker *owner = weakSelf; if (owner && !owner.disposed) [[owner networkEventView] sendGlobalEvent:@"MizarSocketEvent" withParams:@[event]];
      }];
    }
    [self.socketOwner invoke:action arguments:args reply:^(NSDictionary *result) { callback(result); }]; return;
  }
#if MIZAR_MODULE_FACE_DETECTION
  if ([@[@"detectFaces", @"cancelFaceDetection"] containsObject:action]) {
    if (!self.faceDetector) self.faceDetector = [[MizarFaceDetector alloc] initWithFiles:self];
    [self.faceDetector invoke:action arguments:args reply:^(NSDictionary *result) { MizarDeliverCallback(callback, result); }]; return;
  }
#endif
  if ([action isEqual:@"reportStartupReady"] || [action isEqual:@"reportStartupPreview"]) {
    MizarBundleHost *host = [MizarBundleHost startupHostForPorts:self.cameraPorts];
    if (!host) { callback(MizarFailure(@"CANCELLED", @"Startup runtime owner ended.")); return; }
    [host invoke:action arguments:args reply:^(NSDictionary *result) { MizarDeliverCallback(callback, result); }]; return;
  }
  if ([@[@"getBundleUpdateState", @"checkBundleUpdate", @"applyPendingBundle", @"reportBundleBooted"] containsObject:action]) {
    MizarBundleHost *host = [MizarBundleHost hostForPorts:self.cameraPorts];
    if (!host) { callback(MizarFailure(@"UNSUPPORTED", @"Configure the App's trusted bundle update directory first.")); return; }
    [host invoke:action arguments:args reply:^(NSDictionary *result) { MizarDeliverCallback(callback, result); }]; return;
  }
  if ([action isEqual:@"getHostAppInfo"]) {
    callback([MizarAppBaseInfo readFromBundle:(id<MizarAppBaseInfoBundle>)NSBundle.mainBundle arguments:args]);
    return;
  }
  if([MizarEncryptedStorageOwner.operations containsObject:action]){
    dispatch_async(MizarStorageQueue(), ^{
      if(self.disposed){callback(MizarFailure(@"CANCELLED",@"Runtime disposed."));return;}
      if(!self.encryptedStorage)self.encryptedStorage=[MizarEncryptedStorageOwner new];
      NSDictionary *result=[self.encryptedStorage perform:action arguments:args];
      callback(self.disposed?MizarFailure(@"CANCELLED",@"Runtime disposed."):result);
    });return;
  }
  if ([MizarSecureStorage.operations containsObject:action]) {
    dispatch_async(MizarStorageQueue(), ^{
      if (self.disposed) { callback(MizarFailure(@"CANCELLED", @"Runtime disposed.")); return; }
      NSDictionary *result = [MizarSecureStorage perform:action arguments:args];
      callback(self.disposed ? MizarFailure(@"CANCELLED", @"Runtime disposed.") : result);
    }); return;
  }
  if ([MizarCrypto.operations containsObject:action]) {
    dispatch_async(MizarStorageQueue(), ^{
      if (self.disposed) { callback(MizarFailure(@"CANCELLED", @"Runtime disposed.")); return; }
      NSDictionary *result = [MizarCrypto perform:args];
      callback(self.disposed ? MizarFailure(@"CANCELLED", @"Runtime disposed.") : result);
    }); return;
  }
  if ([MizarWifi handles:action]) {
    if(!self.wifi){__weak typeof(self) weak=self;self.wifi=[[MizarWifi alloc]initWithForeground:^BOOL{MizarSystemBroker *owner=weak;return owner&&!owner.disposed&&MizarSceneIsActive(owner.viewport);}];}
    [self.wifi invoke:action args:args reply:^(NSDictionary *result){callback(result);}];return;
  }
  if([MizarWifiJoin handles:action]){if(!self.wifiJoin){__weak typeof(self) weak=self;self.wifiJoin=[[MizarWifiJoin alloc]initWithForeground:^BOOL{MizarSystemBroker *owner=weak;return owner&&!owner.disposed&&MizarSceneIsActive(owner.viewport);} alive:^BOOL{MizarSystemBroker *owner=weak;return owner&&!owner.disposed&&owner.viewport!=nil;}];}[self.wifiJoin invoke:action args:args reply:^(NSDictionary *result){callback(result);}];return;}
#if MIZAR_MODULE_IMAGE_PROCESSING
  if([MizarImagePixels handles:action]){if(!self.imagePixels)self.imagePixels=[[MizarImagePixels alloc]initWithFiles:self];[self.imagePixels invoke:action args:args reply:^(NSDictionary *result){callback(result);}];return;}
#endif
  if([MizarMemoryWarning.operations containsObject:action]){
    if(!self.memoryWarning){__weak typeof(self) weak=self;self.memoryWarning=[[MizarMemoryWarning alloc]initWithEmit:^(NSDictionary *event){MizarSystemBroker *owner=weak;if(owner&&!owner.disposed){LynxView *view=[owner networkEventView];if(view)[view sendGlobalEvent:@"MizarMemoryWarning" withParams:@[event]];}}];}
    [self.memoryWarning invoke:action arguments:args reply:^(NSDictionary *result){callback(result);}];return;
  }
  if ([MizarWebViewOwner.operations containsObject:action]) {
    if(!self.packagedWebView){__weak typeof(self) weak=self;self.packagedWebView=[[MizarWebViewOwner alloc]initWithViewport:self.viewport emit:^(NSDictionary *event){MizarSystemBroker *owner=weak;if(owner&&!owner.disposed){LynxView *view=[owner networkEventView];if(view)[view sendGlobalEvent:@"MizarWebViewContextEvent" withParams:@[event]];}}];self.editorAssets=[[MizarEditorAssets alloc]initWithFiles:self];[self.packagedWebView setEditorAssets:self.editorAssets];}
    [self.packagedWebView invoke:action arguments:args reply:^(NSDictionary *result){callback(result);}];return;
  }
#if MIZAR_MODULE_MAP
  if([MizarMapOwner.operations containsObject:action]){
    if([action isEqual:@"createMapContext"]&&![self networkEventView]){callback(MizarFailure(@"UNSUPPORTED",@"Owned map event context is unavailable."));return;}
    if(!self.mapOwner){__weak typeof(self) weak=self;self.mapOwner=[[MizarMapOwner alloc]initWithViewport:self.viewport location:^(NSString *operation,NSDictionary *parameters,void(^reply)(NSDictionary *)){MizarSystemBroker *owner=weak;if(!owner||owner.disposed){reply(MizarFailure(@"CANCELLED",@"Runtime disposed."));return;}[owner invoke:operation args:parameters callback:^(id result){reply(result);}];} emit:^(NSDictionary *event){MizarSystemBroker *owner=weak;if(owner&&!owner.disposed){LynxView *view=[owner networkEventView];if(view)[view sendGlobalEvent:@"MizarMapContextEvent" withParams:@[event]];}}];}
    [self.mapOwner invoke:action arguments:args reply:^(NSDictionary *result){callback(result);}];return;
  }
#endif
  if ([MizarStorageInspection handles:action]) {
    if (![MizarStorageInspection validArguments:args action:action]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid application storage inspection arguments.")); return; }
    dispatch_async(MizarStorageQueue(), ^{
      if (self.disposed) { callback(MizarFailure(@"CANCELLED", @"Runtime disposed.")); return; }
      NSDictionary *result = [MizarMmkvStorage performAction:action arguments:args];
      callback(self.disposed ? MizarFailure(@"CANCELLED", @"Runtime disposed.") : result);
    });
    return;
  }
  if ([MizarURLSessionRequestEngine handles:action]) {
    if (!self.requestEngine) self.requestEngine = [MizarURLSessionRequestEngine new];
    if ([self networkEventView]) {
      __weak typeof(self) weakSelf = self;
      self.requestEngine.streamEvent = ^(NSDictionary *event) { MizarSystemBroker *owner = weakSelf; if (owner && !owner.disposed) [[owner networkEventView] sendGlobalEvent:@"MizarRequestStream" withParams:@[event]]; };
    }
    [self.requestEngine invoke:action args:args reply:^(NSDictionary *result) { callback(result); }]; return;
  }
#if MIZAR_MODULE_NATIVE_TASKS || MIZAR_MODULE_DATABASE
  if ([MizarNativeTasks handles:action]) {
    if (!self.nativeTasks) self.nativeTasks = [MizarNativeTasks new];
    [self.nativeTasks invoke:action args:args reply:^(NSDictionary *result) { callback(result); }]; return;
  }
#endif
  if ([MizarSandboxFiles handles:action]) {
    [MizarSandboxFiles invoke:action args:args disposed:^BOOL { return self.disposed; } reply:^(NSDictionary *result) { callback(result); }]; return;
  }
  if ([MizarSystemActions handles:action]) {
    if (!self.systemActions) self.systemActions = [MizarSystemActions new];
    self.systemActions.viewport = self.viewport;
    [self.systemActions invoke:action args:args callback:callback]; return;
  }
  if ([MizarImageProcessor handles:action]) {
    if (!self.imageProcessor) self.imageProcessor = [[MizarImageProcessor alloc] initWithFiles:self];
    [self.imageProcessor invoke:action args:args reply:^(NSDictionary *result) { callback(result); }]; return;
  }
  if ([action isEqual:@"cancelCapture"]) {
    NSString *identifier = args[@"requestId"];
    if (![identifier isKindOfClass:NSString.class] || !identifier.length || identifier.length > 160) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid capture request id.")); return; }
    if ([self.capture.requestId isEqual:identifier]) { self.captureGeneration++; [self.capture cancel]; }
    if ([self.pickerRequestId isEqual:identifier]) [self cancelPicker:@"CANCELLED" message:@"Media selection cancelled."];
    if ([self.documentSession.requestId isEqual:identifier]) [self.documentSession cancel:@"CANCELLED" message:@"Document selection cancelled."];
    callback(@{@"data":NSNull.null}); return;
  }
#if MIZAR_MODULE_SCAN
  if ([action isEqual:@"scanCode"]) { [self capture:args scan:YES callback:callback]; return; }
#endif
  if ([action isEqual:@"chooseFile"]) { [self chooseFile:args callback:callback]; return; }
  if ([@[@"downloadFile", @"uploadFile", @"cancelTransfer"] containsObject:action]) { [self transfer:action args:args callback:callback]; return; }
  if ([MizarResumableDownload.operations containsObject:action]) {
    if (![self networkEventView]) { callback(MizarFailure(@"UNSUPPORTED", @"Owning download event context is unavailable.")); return; }
    [[self originalDownloadTasks] invoke:action args:args reply:^(NSDictionary *result) { callback(result); }]; return;
  }
  if ([MizarLocationService handles:action]) {
    if (!self.locationService) {
      if (![self networkEventView]) { callback(MizarFailure(@"UNSUPPORTED", @"Runtime location events are unavailable.")); return; }
      self.locationService = [MizarLocationService new];
      self.locationService.viewport = self.viewport;
      __weak typeof(self) weakSelf = self;
      self.locationService.authorize = ^(LynxCallbackBlock reply) {
        MizarSystemBroker *owner = weakSelf;
        if (!owner || owner.disposed) { MizarDeliverCallback(reply, MizarFailure(@"CANCELLED", @"Runtime disposed.")); return; }
        [owner permission:@"location" request:YES callback:reply];
      };
      self.locationService.emit = ^(NSDictionary *event) {
        MizarSystemBroker *owner = weakSelf;
        if (!owner || owner.disposed || owner.networkClosed) return;
        [[owner networkEventView] sendGlobalEvent:@"MizarLocationChanged" withParams:@[event]];
      };
    }
    [self.locationService invoke:action args:args callback:callback]; return;
  }
  if (([action isEqual:@"checkPermission"] || [action isEqual:@"requestPermission"]) && (args.count != 1 || ![args[@"name"] isKindOfClass:NSString.class])) { callback(MizarFailure(@"INVALID_ARGUMENT", @"A permission name is required.")); return; }
  if ([action isEqual:@"getPermissionCapabilities"]) {
    if (args.count != 0) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Permission capabilities take no options.")); return; }
    if (!self.permissions) self.permissions = [MizarPermissions new];
    callback(@{@"data":[self.permissions capabilities]}); return;
  }
  if ([action isEqual:@"getDeviceInfo"]) callback(@{@"data":[self device]});
  else if ([action isEqual:@"getSystemInfo"]) {
    UIView *v = self.viewport; UIEdgeInsets i = v.safeAreaInsets;
    if (!v.window) { callback(MizarFailure(@"UNSUPPORTED", @"Host window is unavailable.")); return; }
    NSMutableDictionary *info = [[self device] mutableCopy];
    info[@"supportsMaterialBackdrop"] = @YES;
    info[@"trailingBarRegion"] = MizarTrailingBarRegion(v);
    NSDictionary *bars = MizarWindowBarGeometry(v, info[@"trailingBarRegion"] != nil);
    if (bars) [info addEntriesFromDictionary:bars];
    info[@"foldPosture"] = MizarWindowFoldPosture(v.window.windowScene);
    info[@"supportsLightMaterialBackdrop"] = @YES;
    [info addEntriesFromDictionary:@{@"windowWidth":@(v.bounds.size.width), @"windowHeight":@(v.bounds.size.height), @"pixelRatio":@(v.window.screen.scale), @"language":NSLocale.preferredLanguages.firstObject ?: (id)NSNull.null,
      @"safeAreaInsets":@{@"top":@(i.top), @"right":@(i.right), @"bottom":@(i.bottom), @"left":@(i.left)}}];
    callback(@{@"data":info});
  } else if ([action isEqual:@"getNetworkType"]) {
    [self readNetworkSnapshot:callback];
  } else if ([action isEqual:@"onNetworkStatusChange"] || [action isEqual:@"offNetworkStatusChange"]) {
    [self networkSubscription:action args:args callback:callback];
  } else if ([action isEqual:@"setClipboardData"]) {
    if (![args[@"data"] isKindOfClass:NSString.class]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Clipboard data must be a string.")); return; }
    UIPasteboard.generalPasteboard.string = args[@"data"]; callback(@{@"data":NSNull.null});
  } else if ([action isEqual:@"getClipboardData"]) callback(@{@"data":@{@"data":UIPasteboard.generalPasteboard.string ?: @""}});
  else if ([action isEqual:@"checkPermission"] || [action isEqual:@"requestPermission"]) [self permission:args[@"name"] request:[action isEqual:@"requestPermission"] callback:callback];
  else if ([action isEqual:@"openAppSettings"]) [UIApplication.sharedApplication openURL:[NSURL URLWithString:UIApplicationOpenSettingsURLString] options:@{} completionHandler:^(BOOL success) { callback(success ? @{@"data":NSNull.null} : MizarFailure(@"SYSTEM_ERROR", @"Could not open application settings.")); }];
  else if ([action isEqual:@"hideKeyboard"]) { [self.viewport endEditing:YES]; callback(@{@"data":NSNull.null}); }
  else if ([action isEqual:@"getKeyboardInfo"]) {
    UIResponder *owner = self.viewport;
    while (owner && ![owner isKindOfClass:MizarViewController.class]) owner = owner.nextResponder;
    callback(owner ? @{@"data":[(MizarViewController *)owner keyboardInfo]} : MizarFailure(@"UNSUPPORTED", @"Keyboard owner unavailable."));
  }
#if MIZAR_MODULE_CAMERA
  else if ([action isEqual:@"capturePhoto"] || [action isEqual:@"captureVideo"]) {
    BOOL video = [action isEqual:@"captureVideo"];
    NSArray *sources = args[@"sourceType"], *types = args[@"mediaType"]; id count = args[@"count"];
    if (!MizarActionKeys(args, video ? @[@"requestId", @"timeout", @"sourceType", @"mediaType", @"count", @"maxDuration", @"maxVideoBytes"] : @[@"requestId", @"timeout", @"sourceType", @"mediaType", @"count"]) || ![sources isKindOfClass:NSArray.class] || sources.count != 1 || ![sources.firstObject isEqual:@"camera"] || ![types isKindOfClass:NSArray.class] || types.count != 1 || ![types.firstObject isEqual:video ? @"video" : @"image"] || !MizarInteger(count, 1, 1) || CFGetTypeID((__bridge CFTypeRef)count) == CFBooleanGetTypeID()) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Capture action requires its exact camera source, media type and count of one.")); return; }
    [self choose:args callback:callback];
  }
#endif
  else if ([action isEqual:@"chooseMedia"]) [self choose:args callback:callback];
  else if ([action isEqual:@"previewImage"]) [self preview:args callback:callback];
  else if ([action isEqual:@"closePreviewImage"]) [self closePreview:args callback:callback];
  else if ([action isEqual:@"releaseMedia"] || [action isEqual:@"releaseFiles"]) {
    if (!MizarStringArray(args[@"ids"], YES) || [args[@"ids"] count] > 1000) { callback(MizarFailure(@"INVALID_ARGUMENT", @"File ids must be strings.")); return; }
    for (NSString *key in args[@"ids"]) if (key.length > 256) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid file id.")); return; }
    [MizarCaptureCleanup retryOwnersExcept:self]; [self retryCaptureCleanup];
    BOOL released = YES;
    for (NSString *key in args[@"ids"]) if (![self releaseMedia:key]) released = NO;
    callback(released ? @{@"data":NSNull.null} : MizarFailure(@"MEDIA_ERROR", @"Some owned files could not be removed; release may be retried."));
  } else callback(MizarFailure(@"UNSUPPORTED", @"Unknown system operation."));
}
- (void)choose:(NSDictionary *)args callback:(LynxCallbackBlock)callback {
  NSArray *sources = args[@"sourceType"] ?: @[@"album"];
  NSArray *types = args[@"mediaType"] ?: @[@"image"];
  if (!MizarStringArray(sources, NO) || !MizarStringArray(types, NO) || (args[@"count"] && !MizarInteger(args[@"count"], 1, 9))) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid media selection options.")); return; }
  NSNumber *videoBudget=args[@"maxVideoBytes"];
  if (videoBudget && (!MizarInteger(videoBudget,1,100*1024*1024) || CFGetTypeID((__bridge CFTypeRef)videoBudget)==CFBooleanGetTypeID() || ![types isEqual:@[@"video"]] || [(args[@"count"] ?: @1) integerValue]!=1)) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid video selection budget.")); return; }
  for (NSString *source in sources) if (![@[@"album", @"camera"] containsObject:source]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Unknown media source.")); return; }
  for (NSString *type in types) if (![@[@"image", @"video"] containsObject:type]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Unknown media type.")); return; }
  if ([sources containsObject:@"camera"]) {
#if MIZAR_MODULE_CAMERA
    if (sources.count != 1 || types.count != 1 || (args[@"count"] && [args[@"count"] integerValue] != 1)) { callback(MizarFailure(@"UNSUPPORTED", @"Camera capture supports one image or video from camera only.")); return; }
    if (args[@"count"] && CFGetTypeID((__bridge CFTypeRef)args[@"count"]) == CFBooleanGetTypeID()) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Capture count must be an integer.")); return; }
    BOOL video = [types.firstObject isEqual:@"video"];
    id duration = args[@"maxDuration"] ?: @10;
    if ((args[@"maxDuration"] && !video) || (video && (!MizarInteger(duration, 3, 60) || CFGetTypeID((__bridge CFTypeRef)duration) == CFBooleanGetTypeID()))) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Camera video maxDuration must be an integer from 3 to 60 seconds.")); return; }
    [self capture:args scan:NO callback:callback]; return;
#else
    callback(MizarFailure(@"UNSUPPORTED", @"Camera module is not included in this build.")); return;
#endif
  }
  if (args[@"maxDuration"]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"maxDuration applies only to camera video.")); return; }
  NSString *identifier = args[@"requestId"] ?: NSUUID.UUID.UUIDString; NSNumber *timeout = args[@"timeout"] ?: @120000;
  if (![identifier isKindOfClass:NSString.class] || !identifier.length || identifier.length > 160 || !MizarInteger(timeout, 1, 600000)) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid media request id or timeout.")); return; }
  UIViewController *presenter = [self presenter];
  if (!presenter || self.pickerReply || self.capture) { callback(MizarFailure(@"RESOURCE_EXHAUSTED", @"Another system dialog is active.")); return; }
  PHPickerConfiguration *config = [[PHPickerConfiguration alloc] init];
  config.selectionLimit = MAX(1, MIN(9, args[@"count"] ? [args[@"count"] integerValue] : 1));
  config.filter = types.count == 1 ? ([types.firstObject isEqual:@"video"] ? PHPickerFilter.videosFilter : PHPickerFilter.imagesFilter) : [PHPickerFilter anyFilterMatchingSubfilters:@[PHPickerFilter.imagesFilter, PHPickerFilter.videosFilter]];
  PHPickerViewController *picker = [[PHPickerViewController alloc] initWithConfiguration:config]; picker.delegate = self;
  if (![MizarCaptureService acquirePicker:self]) { callback(MizarFailure(@"RESOURCE_EXHAUSTED", @"Another camera or picker session is active.")); return; }
  self.pickerReply = callback; self.pickerRequestId = identifier; self.pickerGeneration++; self.pickerVideoBudget = videoBudget.unsignedLongLongValue; self.presented = picker;
  __weak typeof(self) weakSelf = self;
  self.pickerTimer = [NSTimer scheduledTimerWithTimeInterval:timeout.doubleValue / 1000 repeats:NO block:^(NSTimer *timer) { [weakSelf cancelPicker:@"TIMEOUT" message:@"Media selection timed out."]; }];
  self.pickerPresenting = YES;
  [presenter presentViewController:picker animated:YES completion:^{ self.pickerPresenting = NO; if (!self.pickerReply) [self dismissPickerUI]; }]; picker.presentationController.delegate = self;
}
- (void)presentationControllerDidDismiss:(UIPresentationController *)presentationController {
  if (self.presented != presentationController.presentedViewController) return;
  self.presented = nil;
  [self cancelPicker:@"CANCELLED" message:@"Media selection cancelled."];
}
- (void)picker:(PHPickerViewController *)picker didFinishPicking:(NSArray<PHPickerResult *> *)results {
  if (self.presented != picker) return;
  LynxCallbackBlock callback = self.pickerReply; self.presented = nil; NSUInteger generation = self.pickerGeneration; uint64_t budget=self.pickerVideoBudget;
  self.pickerClosing = YES;
  [picker dismissViewControllerAnimated:YES completion:^{ self.pickerClosing = NO; [self releasePickerIfIdle]; }];
  if (!callback) return;
  if (!results.count) { [self cancelPicker:@"CANCELLED" message:@"Media selection cancelled."]; return; }
  self.pickerWorkPending = YES;
  dispatch_group_t group = dispatch_group_create(); NSMutableArray *output = [NSMutableArray new];
  __block BOOL failed = NO, tooLarge = NO;
  for (NSUInteger index = 0; index < results.count; index++) [output addObject:NSNull.null];
  [results enumerateObjectsUsingBlock:^(PHPickerResult *result, NSUInteger index, BOOL *stop) {
    NSItemProvider *provider = result.itemProvider;
    BOOL video = [provider hasItemConformingToTypeIdentifier:UTTypeMovie.identifier];
    NSString *type = video ? UTTypeMovie.identifier : UTTypeImage.identifier;
    dispatch_group_enter(group);
    [provider loadFileRepresentationForTypeIdentifier:type completionHandler:^(NSURL *url, NSError *error) {
      NSString *key = NSUUID.UUID.UUIDString;
      NSString *extension = url.pathExtension;
      if (!extension.length || [extension rangeOfString:@"^[A-Za-z0-9]{1,10}$" options:NSRegularExpressionSearch].location == NSNotFound) extension = @"bin";
      NSURL *destination = [[self ownedMediaDirectory] URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-media-%@.%@", key, extension]];
      NSDictionary *attrs = url ? [NSFileManager.defaultManager attributesOfItemAtPath:url.path error:NULL] : nil;
      __block BOOL reserved = NO;
      if (url && (!budget || (video && [attrs[NSFileType] isEqual:NSFileTypeRegular] && [attrs fileSize]>0)) && [attrs fileSize] <= (budget ?: 256ULL * 1024 * 1024)) {
        dispatch_block_t reserve = ^{ if (!self.disposed && self.pickerGeneration == generation && [self reserveCapture:key maximum:[attrs fileSize]]) reserved = YES; };
        if (NSThread.isMainThread) reserve(); else dispatch_sync(dispatch_get_main_queue(), reserve);
      }
      BOOL copied = reserved && !self.disposed && self.pickerGeneration == generation && [NSFileManager.defaultManager copyItemAtURL:url toURL:destination error:NULL];
      double duration=0;
      if (copied && budget) {
        AVURLAsset *asset=[AVURLAsset URLAssetWithURL:destination options:@{AVURLAssetPreferPreciseDurationAndTimingKey:@YES,AVURLAssetReferenceRestrictionsKey:@(AVAssetReferenceRestrictionForbidAll)}];
        duration=CMTimeGetSeconds(asset.duration);
        NSDictionary *actual=[NSFileManager.defaultManager attributesOfItemAtPath:destination.path error:NULL];
        copied=[actual fileSize]==[attrs fileSize] && isfinite(duration) && duration>0 && [asset tracksWithMediaType:AVMediaTypeVideo].count>0;
      }
      if (!copied && reserved) dispatch_async(dispatch_get_main_queue(), ^{ [self imageDiscardFile:key url:destination]; });
      @synchronized (output) {
        if (copied) { NSMutableDictionary *file=[@{@"id":key, @"path":destination.absoluteString, @"type":video ? @"video" : @"image", @"size":@([attrs fileSize]), @"name":destination.lastPathComponent} mutableCopy]; if (budget) file[@"duration"]=@(duration); output[index]=file; }
        else { failed = YES; if (budget && [attrs fileSize]>budget) tooLarge=YES; }
      }
      dispatch_group_leave(group);
    }];
  }];
  dispatch_group_notify(group, dispatch_get_main_queue(), ^{
    self.pickerWorkPending = NO;
    BOOL cancelled = self.disposed || self.pickerGeneration != generation;
    if (!failed && !cancelled) for (NSDictionary *file in output) if (![self.mediaOwner commit:file[@"id"] url:[NSURL URLWithString:file[@"path"]]]) { failed = YES; break; }
    if (failed || cancelled) {
      for (id file in output) if ([file isKindOfClass:NSDictionary.class]) [self imageDiscardFile:file[@"id"] url:[NSURL URLWithString:file[@"path"]]];
      if (!cancelled) [self finishPicker:tooLarge ? MizarFailure(@"RESOURCE_EXHAUSTED", [NSString stringWithFormat:@"所选录像超过本次大小上限（%llu 字节）", (unsigned long long)budget]) : MizarFailure(@"MEDIA_ERROR", @"Unable to copy selected media within the owned cache quota.")];
    } else { for (NSDictionary *file in output) { [self.transferReservations removeObjectForKey:file[@"id"]]; self.files[file[@"id"]] = [NSURL URLWithString:file[@"path"]]; } [self finishPicker:@{@"data":@{@"files":output}}]; }
    [self releasePickerIfIdle];
  });
}
- (void)finishPicker:(NSDictionary *)result {
  LynxCallbackBlock callback = self.pickerReply; self.pickerReply = nil; self.pickerRequestId = nil;
  [self.pickerTimer invalidate]; self.pickerTimer = nil; [self releasePickerIfIdle]; if (callback) callback(result);
}
- (void)releasePickerIfIdle { if (!self.pickerReply && !self.pickerWorkPending && !self.pickerClosing && !self.pickerPresenting) [MizarCaptureService releasePicker:self]; }
- (void)dismissPickerUI {
  if (self.pickerPresenting) return;
  if ([self.presented isKindOfClass:PHPickerViewController.class]) { self.pickerClosing = YES; [self.presented dismissViewControllerAnimated:NO completion:^{ self.pickerClosing = NO; [self releasePickerIfIdle]; }]; self.presented = nil; }
  else [self releasePickerIfIdle];
}
- (void)cancelPicker:(NSString *)code message:(NSString *)message {
  if (!self.pickerReply) return; self.pickerGeneration++;
  [self dismissPickerUI];
  [self finishPicker:MizarFailure(code, message)];
}
- (void)captureBackground:(NSNotification *)notification {
  if (!MizarSceneNotificationOwnsView(notification, self.viewport)) return;
  [self.mapNavigation background];
#if MIZAR_MODULE_AUDIO
  [self.audioOwner background];
#endif
#if MIZAR_MODULE_VIDEO_PLAYER
  [self.videoPlayer background];
#endif
  [self.physicalSensors background]; [self.wifi background]; [self.viewportCapture background]; [self.documentAccess background]; [self.systemActions releaseScreen]; [self cancelPicker:@"CANCELLED" message:@"App entered background during media selection."];
}
- (void)chooseFile:(NSDictionary *)args callback:(LynxCallbackBlock)callback {
  NSString *identifier = args[@"requestId"];
  NSNumber *count = args[@"count"] ?: @1, *maximum = args[@"maxBytes"] ?: @(50ULL * 1024 * 1024), *timeout = args[@"timeout"] ?: @120000;
  NSArray *extensions = args[@"extensions"] ?: @[];
  if (!MizarActionKeys(args, @[@"requestId", @"timeout", @"count", @"maxBytes", @"extensions"]) || !MizarActionText(identifier, 160) || !identifier.length || !MizarInteger(count, 1, 9) || !MizarInteger(maximum, 1, 50 * 1024 * 1024) || !MizarInteger(timeout, 1, 600000) || ![extensions isKindOfClass:NSArray.class] || extensions.count > 20 || (args[@"extensions"] && !extensions.count)) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid document selection options.")); return; }
  for (id extension in extensions) if (![extension isKindOfClass:NSString.class] || !MizarMatches(extension, @"\\A[a-z0-9]{1,16}\\z")) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid document extension.")); return; }
  for (NSNumber *number in @[count, maximum, timeout]) if (CFGetTypeID((__bridge CFTypeRef)number) == CFBooleanGetTypeID()) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Document limits must be integers.")); return; }
  UIViewController *presenter = [self presenter];
  if (!presenter || !presenter.view.window || self.documentSession || self.pickerReply || self.capture || self.disposed) { callback(MizarFailure(@"RESOURCE_EXHAUSTED", @"Another picker is active or the host is unavailable.")); return; }
  MizarDocumentPickerSession *session = [MizarDocumentPickerSession new]; self.documentSession = session;
  session.requestId = identifier; session.extensions = [[NSOrderedSet orderedSetWithArray:extensions] array]; session.limit = count.unsignedIntegerValue; session.maxBytes = maximum.unsignedLongLongValue; session.files = self;
  __weak typeof(self) weakSelf = self;
  session.registerBatch = ^BOOL(NSArray<NSDictionary *> *files) {
    MizarSystemBroker *owner = weakSelf; if (!owner || owner.disposed) return NO;
    for (NSDictionary *file in files) { NSNumber *reserved = owner.transferReservations[file[@"id"]]; NSURL *url = [NSURL URLWithString:file[@"path"]]; NSDictionary *attributes = [NSFileManager.defaultManager attributesOfItemAtPath:url.path error:NULL]; if (!reserved || !attributes || [attributes fileSize] != [file[@"size"] unsignedLongLongValue] || [attributes fileSize] > reserved.unsignedLongLongValue || ![owner.mediaOwner commit:file[@"id"] url:url]) return NO; }
    for (NSDictionary *file in files) { [owner.transferReservations removeObjectForKey:file[@"id"]]; owner.files[file[@"id"]] = [NSURL URLWithString:file[@"path"]]; }
    return YES;
  };
  session.reply = ^(id result) { weakSelf.documentSession = nil; callback(result); };
  [session startFrom:presenter timeout:timeout.doubleValue / 1000];
}
- (BOOL)reserveStreamingMedia:(NSString *)key bytes:(unsigned long long)bytes {
  if (self.disposed) return NO;
  [self retryCaptureCleanup]; [MizarCaptureCleanup retryOwnersExcept:self];
  if (![self.mediaOwner reserveStreaming:key bytes:bytes]) return NO;
  self.transferReservations[key]=@(bytes); return YES;
}
- (BOOL)reserveCapture:(NSString *)key maximum:(unsigned long long)maximum {
  if (self.disposed) return NO;
  [self retryCaptureCleanup]; [MizarCaptureCleanup retryOwnersExcept:self];
  NSMutableSet *identifiers = [NSMutableSet setWithArray:self.files.allKeys]; [identifiers addObjectsFromArray:self.transferReservations.allKeys];
  uint64_t bytes = 0;
  for (NSString *identifier in identifiers) {
    if ([self.mediaOwner isStreaming:identifier]) continue;
    NSNumber *reserved = self.transferReservations[identifier];
    NSURL *url = self.files[identifier];
    NSDictionary *attributes = url ? [NSFileManager.defaultManager attributesOfItemAtPath:url.path error:NULL] : nil;
    uint64_t size = url ? attributes ? MAX(reserved.unsignedLongLongValue, [attributes fileSize]) : 256ULL * 1024 * 1024 : reserved.unsignedLongLongValue;
    bytes = size > UINT64_MAX - bytes ? UINT64_MAX : bytes + size;
  }
  if (![MizarCaptureCleanup canReserveBytes:maximum ownedCount:identifiers.count ownedBytes:bytes exceptOwner:self] || ![self.mediaOwner reserve:key bytes:maximum]) return NO;
  self.transferReservations[key] = @(maximum); return YES;
}
#if MIZAR_MODULE_CAMERA || MIZAR_MODULE_SCAN
- (void)capture:(NSDictionary *)args scan:(BOOL)scan callback:(LynxCallbackBlock)callback {
  NSString *identifier = args[@"requestId"] ?: NSUUID.UUID.UUIDString; NSNumber *timeout = args[@"timeout"] ?: @120000;
  NSArray *scanTypes = args[@"scanType"] ?: @[@"qrCode", @"barCode"];
  if (![identifier isKindOfClass:NSString.class] || !identifier.length || identifier.length > 160 || !MizarInteger(timeout, 1, 600000) || CFGetTypeID((__bridge CFTypeRef)timeout) == CFBooleanGetTypeID()) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid capture request id or timeout.")); return; }
  if (scan) {
    if (!MizarStringArray(scanTypes, NO)) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid scanType.")); return; }
    for (NSString *type in scanTypes) if (![@[@"qrCode", @"barCode"] containsObject:type]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid scanType.")); return; }
    if (args[@"onlyFromCamera"] && (![args[@"onlyFromCamera"] isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)args[@"onlyFromCamera"]) != CFBooleanGetTypeID())) { callback(MizarFailure(@"INVALID_ARGUMENT", @"onlyFromCamera must be a boolean.")); return; }
  }
  UIViewController *presenter = [self presenter];
  if (!presenter || self.capture || self.pickerReply) { callback(MizarFailure(@"RESOURCE_EXHAUSTED", @"Another media dialog is active.")); return; }
  NSString *fileId = NSUUID.UUID.UUIDString;
  BOOL video = !scan && [args[@"mediaType"] isEqual:@[@"video"]];
  uint64_t videoBudget=video && args[@"maxVideoBytes"] ? [args[@"maxVideoBytes"] unsignedLongLongValue] : 50ULL * 1024 * 1024;
  if (!scan && ![self reserveCapture:fileId maximum:videoBudget]) { callback(MizarFailure(@"RESOURCE_EXHAUSTED", @"Owned cache quota exhausted (256 MiB / 128 resources).")); return; }
  MizarCaptureService *service = [MizarCaptureService new]; self.capture = service; NSUInteger generation = ++self.captureGeneration;
  service.ownedMediaDirectory = [self ownedMediaDirectory]; service.ownedResourceIdentifier = fileId; service.videoByteBudget=videoBudget;
  service.scanAllowsAlbum = scan && ![args[@"onlyFromCamera"] boolValue];
  // Keep the real resource owner through cancellation/metadata/UI cleanup.
  // The service clears its completion before delivery, breaking this cycle.
  MizarSystemBroker *captureOwner = self;
  [service startFrom:presenter requestId:identifier scan:scan scanTypes:scanTypes video:video maxDuration:[(args[@"maxDuration"] ?: @10) doubleValue] timeout:timeout.doubleValue / 1000 completion:^(NSData *photo, NSDictionary *result, NSString *code, NSString *message) {
    MizarSystemBroker *owner = captureOwner;
    NSURL *ownedVideo = video && [result[@"ownedURL"] isKindOfClass:NSURL.class] ? result[@"ownedURL"] : nil;
    if (code || owner.disposed || owner.captureGeneration != generation) {
      NSMutableArray *retained = [result[@"cleanupURLs"] isKindOfClass:NSArray.class] ? [result[@"cleanupURLs"] mutableCopy] : [NSMutableArray new];
      if (ownedVideo && ![retained containsObject:ownedVideo] && !MizarRemoveOwnedFile(ownedVideo, (id<MizarCaptureCleanupFilesystem>)NSFileManager.defaultManager)) [retained addObject:ownedVideo];
      owner.capture = nil; [owner retainCaptureCleanupURLs:retained resourceId:fileId];
      callback(MizarFailure(owner.disposed || owner.captureGeneration != generation ? @"CANCELLED" : code, message ?: @"Capture was cancelled.")); return;
    }
#if MIZAR_MODULE_SCAN
    if (scan) { owner.capture = nil; callback(@{@"data":result}); return; }
#endif
#if MIZAR_MODULE_CAMERA
    if (video) {
      NSDictionary *attributes = ownedVideo ? [NSFileManager.defaultManager attributesOfItemAtPath:ownedVideo.path error:NULL] : nil;
      NSNumber *size = result[@"size"], *reserved = owner.transferReservations[fileId];
      NSNumber *duration = result[@"duration"], *width = result[@"width"], *height = result[@"height"];
      NSString *mime = result[@"mimeType"];
      BOOL valid = ownedVideo.isFileURL && attributes && [attributes[NSFileType] isEqual:NSFileTypeRegular] && [size isKindOfClass:NSNumber.class] && [size unsignedLongLongValue] > 0 && [attributes fileSize] == [size unsignedLongLongValue] && reserved && [size unsignedLongLongValue] <= [reserved unsignedLongLongValue] && [mime isKindOfClass:NSString.class] && [@[@"video/quicktime", @"video/mp4"] containsObject:mime] && [duration isKindOfClass:NSNumber.class] && isfinite(duration.doubleValue) && duration.doubleValue > 0 && duration.doubleValue <= [(args[@"maxDuration"] ?: @10) doubleValue] + 1 && MizarInteger(width, 1, 8192) && MizarInteger(height, 1, 8192) && width.unsignedLongLongValue * height.unsignedLongLongValue <= 24000000;
      owner.capture = nil;
      if (!valid || ![owner.mediaOwner commit:fileId url:ownedVideo]) {
        NSArray *retained = ownedVideo ? [MizarCaptureVideo cleanupFiles:@[ownedVideo] filesystem:(id<MizarCaptureCleanupFilesystem>)NSFileManager.defaultManager] : @[];
        [owner retainCaptureCleanupURLs:retained resourceId:fileId]; callback(MizarFailure(@"MEDIA_ERROR", @"Recorded video could not be registered.")); return;
      }
      [owner.transferReservations removeObjectForKey:fileId];
      owner.files[fileId] = ownedVideo;
      callback(@{@"data":@{@"files":@[@{@"id":fileId, @"path":ownedVideo.absoluteString, @"type":@"video", @"size":size, @"name":ownedVideo.lastPathComponent, @"mimeType":mime, @"duration":duration, @"width":width, @"height":height}]}});
      return;
    }
    NSURL *cache = [owner ownedMediaDirectory];
    NSURL *destination = [cache URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-camera-%@.jpg", fileId]];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
      BOOL written = !owner.disposed && owner.captureGeneration == generation && photo.length && photo.length <= 50ULL * 1024 * 1024 && [photo writeToURL:destination options:NSDataWritingAtomic error:NULL];
      dispatch_async(dispatch_get_main_queue(), ^{
        owner.capture = nil;
        if (!written || owner.disposed || owner.captureGeneration != generation || ![owner.mediaOwner commit:fileId url:destination]) {
          NSArray *retained = [MizarCaptureVideo cleanupFiles:@[destination] filesystem:(id<MizarCaptureCleanupFilesystem>)NSFileManager.defaultManager];
          [owner retainCaptureCleanupURLs:retained resourceId:fileId]; callback(MizarFailure(owner.disposed || owner.captureGeneration != generation ? @"CANCELLED" : @"MEDIA_ERROR", @"Unable to retain captured image.")); return;
        }
        [owner.transferReservations removeObjectForKey:fileId];
        owner.files[fileId] = destination;
        callback(@{@"data":@{@"files":@[@{@"id":fileId, @"path":destination.absoluteString, @"type":@"image", @"size":@(photo.length), @"name":@"capture.jpg", @"mimeType":@"image/jpeg"}]}});
      });
    });
#endif
  }];
}
#endif
- (void)preview:(NSDictionary *)args callback:(LynxCallbackBlock)callback {
  if(self.previewController){callback(MizarFailure(@"SYSTEM_ERROR",@"An owned image preview is already open."));return;}
  if(!MizarSceneIsActive(self.viewport)){callback(MizarFailure(@"CANCELLED",@"Preview owner is not foreground."));return;}
  if (!MizarStringArray(args[@"urls"], NO) || (args[@"current"] && !MizarInteger(args[@"current"], 0, [args[@"urls"] count] - 1))) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid image preview options.")); return; }
  NSArray *urls = args[@"urls"]; NSInteger current = [args[@"current"] integerValue];
  UIViewController *presenter = [self presenter];
  if (![urls isKindOfClass:NSArray.class] || !urls.count || current < 0 || current >= urls.count) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Invalid preview URLs.")); return; }
  if (!presenter) { callback(MizarFailure(@"SYSTEM_ERROR", @"Another system dialog is active.")); return; }
  for (NSString *value in urls) {
    NSURL *url = [NSURL URLWithString:value];
    if (![url.scheme isEqual:@"https"] && ![self.files.allValues containsObject:url]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Preview allows HTTPS or owned media only.")); return; }
    for (NSString *key in self.deferredRelease) if ([self.files[key] isEqual:url]) { callback(MizarFailure(@"INVALID_ARGUMENT", @"Preview file was released.")); return; }
  }
  for (NSString *key in self.files) if ([urls containsObject:self.files[key].absoluteString]) [self.held addObject:key];
  UIViewController *controller = [UIViewController new]; controller.modalPresentationStyle = UIModalPresentationFullScreen; controller.view.backgroundColor = UIColor.blackColor;
  UIImageView *image = [UIImageView new]; image.contentMode = UIViewContentModeScaleAspectFit; image.translatesAutoresizingMaskIntoConstraints = NO;
  UIStackView *bar = [UIStackView new]; bar.axis = UILayoutConstraintAxisHorizontal; bar.distribution = UIStackViewDistributionFillEqually; bar.translatesAutoresizingMaskIntoConstraints = NO;
  MizarInstallControlBackdrop(bar);
  [controller.view addSubview:image]; [controller.view addSubview:bar];
  [NSLayoutConstraint activateConstraints:@[[image.topAnchor constraintEqualToAnchor:controller.view.safeAreaLayoutGuide.topAnchor], [image.leadingAnchor constraintEqualToAnchor:controller.view.leadingAnchor], [image.trailingAnchor constraintEqualToAnchor:controller.view.trailingAnchor], [image.bottomAnchor constraintEqualToAnchor:controller.view.safeAreaLayoutGuide.bottomAnchor], [bar.leadingAnchor constraintEqualToAnchor:controller.view.safeAreaLayoutGuide.leadingAnchor constant:16], [bar.trailingAnchor constraintEqualToAnchor:controller.view.safeAreaLayoutGuide.trailingAnchor constant:-16], [bar.bottomAnchor constraintEqualToAnchor:controller.view.safeAreaLayoutGuide.bottomAnchor constant:-6], [bar.heightAnchor constraintEqualToConstant:52]]];
  __block NSInteger index = current; __block NSInteger generation = 0;
  __weak typeof(self) weakSelf = self; __weak UIViewController *weakController = controller; __weak UIImageView *weakImage = image;
  void (^load)(void) = ^{
    NSInteger ticket = ++generation; NSURL *url = [NSURL URLWithString:urls[index]]; weakImage.image = nil;
    for (MizarImageRequest *previous in weakSelf.imageRequests.allObjects) [previous cancel];
    MizarImageRequest *request = [MizarImageRequest new]; __weak MizarImageRequest *weakRequest = request;
    [weakSelf.imageRequests addObject:request];
    [request load:url completion:^(NSData *data) {
      [weakSelf.imageRequests removeObject:weakRequest];
      if (!weakSelf || weakSelf.disposed || weakSelf.previewClosing || ticket != generation || weakSelf.previewController != weakController) return;
      dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        CGImageSourceRef source = data.length ? CGImageSourceCreateWithData((__bridge CFDataRef)data, (__bridge CFDictionaryRef)@{(id)kCGImageSourceShouldCache:@NO}) : NULL;
        CGImageRef thumbnail = source ? CGImageSourceCreateThumbnailAtIndex(source, 0, (__bridge CFDictionaryRef)@{(id)kCGImageSourceCreateThumbnailFromImageAlways:@YES, (id)kCGImageSourceCreateThumbnailWithTransform:@YES, (id)kCGImageSourceThumbnailMaxPixelSize:@2048}) : NULL;
        UIImage *bitmap = thumbnail ? [UIImage imageWithCGImage:thumbnail] : nil;
        if (thumbnail) CGImageRelease(thumbnail); if (source) CFRelease(source);
        dispatch_async(dispatch_get_main_queue(), ^{
          if (!weakSelf || weakSelf.disposed || weakSelf.previewClosing || ticket != generation || weakSelf.previewController != weakController) return;
          if (bitmap) { weakImage.image = bitmap; callback(@{@"data":NSNull.null}); }
          else { callback(MizarFailure(@"MEDIA_ERROR", @"Unable to load preview image."));[weakSelf closePreview:@{} callback:^(__unused NSDictionary *result){}]; }
        });
      });
    }];
  };
  for (NSString *title in @[@"上一张", @"下一张", @"关闭"]) {
    UIButton *button = [UIButton buttonWithType:UIButtonTypeSystem]; [button setTitle:title forState:UIControlStateNormal];
    [button setTitleColor:UIColor.whiteColor forState:UIControlStateNormal];
    [button addAction:[UIAction actionWithHandler:^(__kindof UIAction *action) { if ([title isEqual:@"关闭"]) { generation++;[weakSelf closePreview:@{} callback:callback]; } else { index = (index + ([title isEqual:@"下一张"] ? 1 : urls.count - 1)) % urls.count; load(); } }] forControlEvents:UIControlEventTouchUpInside];
    [bar addArrangedSubview:button];
  }
  self.previewController=controller;self.previewPresenting=YES;self.previewClosing=NO;self.previewEndAcknowledged=NO;self.presented = controller;
  [presenter presentViewController:controller animated:YES completion:^{if(weakSelf.previewController!=controller)return;weakSelf.previewPresenting=NO;if(weakSelf.disposed||weakSelf.previewCloseReplies.count){[weakSelf beginPreviewClose];}else load();}];
}
- (void)dispose {
  if (self.disposed) { [self retryCaptureCleanup]; [MizarCaptureCleanup retryOwnersExcept:self]; return; }
  [[self backGestureController] retireBackGestureForPorts:self.cameraPorts];
  [self.systemActions releaseScreen];
  [self.cameraPorts dispose];
#if MIZAR_MODULE_MAP
  [self.mapOwner dispose];self.mapOwner=nil;
#endif
  [self.wifi dispose];self.wifi=nil;
  [self.wifiJoin dispose];self.wifiJoin=nil;
  [self.packagedWebView dispose];
  [self.memoryWarning dispose];self.memoryWarning=nil;
  [self.imageCache dispose];
  [self.imageSourceCache dispose]; self.imageSourceCache=nil;
  [self.clipboardHTML dispose];
  [self.screenReaderEvents dispose]; // Retain exact source for a late stop ACK.
  [self.performance dispose];self.performance=nil;
  [self.arSession dispose];
  [self.uploadSnapshots dispose];
  [self.editorAssets dispose];
#if MIZAR_MODULE_IMAGE_PROCESSING
  [self.imagePixels dispose];self.imagePixels=nil;
#endif
  [self.physicalSensors dispose];[self.screenPrivacy dispose];
#if MIZAR_MODULE_VIDEO_PROCESSING
  [self.videoProcessing dispose];
#endif
#if MIZAR_MODULE_FACE_DETECTION
  [self.faceDetector dispose]; self.faceDetector = nil;
#endif
  [self.documentSession cancel:@"CANCELLED" message:@"Runtime disposed."];
  [self.clipboardImages dispose]; self.clipboardImages=nil;
  [self.appLauncher dispose]; self.appLauncher=nil;
  [self.mapNavigation dispose]; self.mapNavigation=nil;
  [self.fontFace dispose]; self.fontFace=nil;
  [self.albumSave dispose];self.albumSave=nil;
  [self.imageProcessor dispose]; self.imageProcessor = nil;
  [self.requestEngine dispose]; self.requestEngine = nil;
  // Retain the original engine for actual late checkpoint/claim cleanup.
  [self.downloadTasks dispose];
#if MIZAR_MODULE_NATIVE_TASKS || MIZAR_MODULE_DATABASE
  [self.nativeTasks dispose]; self.nativeTasks = nil;
#endif
  [self.cryptoTasks dispose]; self.cryptoTasks = nil;
  [self.socketOwner dispose]; self.socketOwner = nil;
  [self.appStateOwner dispose]; self.appStateOwner = nil;
  [self.appEnterOwner dispose]; self.appEnterOwner = nil; self.appEnterScene = nil;
  [self.accessibility dispose]; self.accessibility = nil;
  // This original owner outlives logical teardown until its actual queue proves
  // restoration. Ordinary media/network retirement below remains synchronous.
  [self.windowControlOwner dispose];
  [self.managedFileWriter dispose]; self.managedFileWriter=nil;
  [self.documentAccess dispose]; self.documentAccess=nil;
  [self.documentShare dispose]; self.documentShare=nil;
#if MIZAR_MODULE_AUDIO
  [self.audioOwner dispose];
#endif
#if MIZAR_MODULE_VIDEO_PLAYER
  [self.videoPlayer dispose];
#endif
  [self.localNotifications dispose]; self.localNotifications=nil;
  [self.viewportCapture dispose];
  [self.systemPreferences dispose]; self.systemPreferences = nil;
  [self.smsOwner dispose]; self.smsOwner = nil;
  dispatch_async(MizarStorageQueue(), ^{[self.encryptedStorage dispose];self.encryptedStorage=nil;});
  [self.capture dispose]; [self cancelPicker:@"CANCELLED" message:@"Runtime disposed."];
  [NSNotificationCenter.defaultCenter removeObserver:self];
  self.disposed = YES;
  // The album's presentation completion owns a deferred cancellation. Keep its
  // controller until that path observes the actual dismissal completion.
  if(self.previewController)[self beginPreviewClose];
  if (self.presented!=self.previewController&&!(self.pickerPresenting && [self.presented isKindOfClass:PHPickerViewController.class])) { [self.presented dismissViewControllerAnimated:NO completion:nil]; self.presented = nil; }
  for (MizarTransferTask *task in self.transfers.allValues) [task cancel:@"CANCELLED" message:@"Runtime disposed."];
  self.networkClosed = YES;
  [self.locationService dispose]; self.locationService = nil;
  [self.networkSubscriptions removeAllObjects]; [self.networkRequests removeAllObjects]; [self stopNetworkObserverIfIdle];
  for (LynxCallbackBlock callback in self.pending.allValues) callback(MizarFailure(@"CANCELLED", @"Runtime disposed."));
  [self.pending removeAllObjects]; if(!self.previewController)[self releasePreview];
  if (self.pickerReply) self.pickerReply(MizarFailure(@"CANCELLED", @"Runtime disposed.")); self.pickerReply = nil;
  [self.permissions dispose];
  for (NSString *key in self.files.allKeys) [self releaseMedia:key];
  [MizarCaptureCleanup updateOwner:self]; [MizarCaptureCleanup retryOwnersExcept:self];
}
@end

@interface MizarRuntimeModule ()
@property(nonatomic, weak) UIView *viewport;
@property(nonatomic, strong) MizarSystemBroker *system;
@property(nonatomic, strong) dispatch_queue_t invocationQueue;
@end

static const void *MizarStorageQueueIdentity = &MizarStorageQueueIdentity;
static dispatch_queue_t MizarStorageQueue(void) {
  static dispatch_queue_t queue;
  static dispatch_once_t once;
  dispatch_once(&once, ^{ queue = dispatch_queue_create("org.mizar.storage", DISPATCH_QUEUE_SERIAL); dispatch_queue_set_specific(queue, MizarStorageQueueIdentity, (void *)MizarStorageQueueIdentity, NULL); });
  return queue;
}
static NSDictionary *MizarFailure(NSString *code, NSString *message) {
  return @{@"data":NSNull.null, @"error":@{@"code":code, @"message":message}};
}

@implementation MizarRuntimeModule
+ (NSString *)nativeReadStorageDocument:(NSString *)key {
  if (![key isKindOfClass:NSString.class] || ![key hasPrefix:@"mizar:"] || key.length > 512) return nil;
  __block NSString *value;
  dispatch_block_t operation = ^{
    NSDictionary *result = [MizarMmkvStorage perform:key value:nil mode:0];
    if (!result[@"error"] && [result[@"data"] isKindOfClass:NSString.class]) value = result[@"data"];
  };
  dispatch_queue_t queue = MizarStorageQueue();
  if (dispatch_get_specific(MizarStorageQueueIdentity)) operation(); else dispatch_sync(queue, operation);
  return value;
}
+ (NSURL *)nativeLookupFileForPorts:(MizarCameraPorts *)ports identifier:(NSString *)identifier {
  __block NSURL *url;
  dispatch_block_t operation = ^{
    id files = ports.files; if (![files isKindOfClass:MizarSystemBroker.class]) return;
    MizarSystemBroker *owner = files;
    if (owner.cameraPorts != ports || owner.disposed || [owner.deferredRelease containsObject:identifier]) return;
    NSURL *candidate = owner.files[identifier];
    if (candidate.isFileURL && [NSFileManager.defaultManager fileExistsAtPath:candidate.path]) url = candidate;
  };
  if (NSThread.isMainThread) operation(); else dispatch_sync(dispatch_get_main_queue(), operation);
  return url;
}
+ (NSDictionary *)nativeAcquireFileForPorts:(MizarCameraPorts *)ports identifier:(NSString *)identifier {
  if (![identifier isKindOfClass:NSString.class] || !identifier.length || identifier.length > 256) return nil;
  __block NSDictionary *lease;
  dispatch_block_t operation = ^{
    id files = ports.files; if (![files isKindOfClass:MizarSystemBroker.class]) return;
    MizarSystemBroker *owner = files; if (owner.cameraPorts != ports || owner.disposed) return;
    NSURL *url = [owner imageAcquireFile:identifier]; if (!url) return;
    NSString *ownedId = identifier.copy;
    NSObject *guard = [NSObject new]; __block BOOL released = NO;
    dispatch_block_t release = ^{
      @synchronized(guard) { if (released) return; released = YES; }
      dispatch_block_t finish = ^{ [owner imageReleaseFile:ownedId]; };
      if (NSThread.isMainThread) finish(); else dispatch_async(dispatch_get_main_queue(), finish);
    };
    lease = @{@"url":url, @"release":[release copy]};
  };
  if (NSThread.isMainThread) operation(); else dispatch_sync(dispatch_get_main_queue(), operation);
  return lease;
}
+ (void)performanceVisibilityForPorts:(MizarCameraPorts *)ports hidden:(BOOL)hidden {
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self performanceVisibilityForPorts:ports hidden:hidden];});return;}
  id files=ports.files;if(![files isKindOfClass:MizarSystemBroker.class])return;
  MizarSystemBroker *owner=files;if(owner.cameraPorts!=ports||owner.disposed)return;
  if(hidden)[owner.performance background];else [owner.performance foreground];
}
+ (NSString *)name { return @"MizarRuntime"; }
+ (NSDictionary<NSString *, NSString *> *)methodLookup {
  return @{
    @"getCapabilities":NSStringFromSelector(@selector(getCapabilities:)),
    @"invoke":NSStringFromSelector(@selector(invoke:json:callback:)),
    @"getWindowInfo":NSStringFromSelector(@selector(getWindowInfo:)),
    @"getStorage":NSStringFromSelector(@selector(getStorage:callback:)),
    @"setStorage":NSStringFromSelector(@selector(setStorage:value:callback:)),
    @"removeStorage":NSStringFromSelector(@selector(removeStorage:callback:))
  };
}
- (instancetype)initWithParam:(id)param {
  if ((self = [super init])) {
    // 每个 Runtime 独立排队，避免慢解析阻塞其他页面/窗口，也保持本 owner 的调用顺序。
    self.invocationQueue = dispatch_queue_create("org.mizar.runtime.arguments", dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INITIATED, 0));
    MizarCameraPorts *ports = [param isKindOfClass:MizarCameraPorts.class] ? param : nil;
    self.viewport = ports ? ports.viewport : [param isKindOfClass:UIView.class] ? param : nil;
    self.system = [MizarSystemBroker new]; self.system.viewport = self.viewport;
    self.system.cameraPorts = ports; ports.files = self.system;
  }
  return self;
}
- (void)enqueueMain:(dispatch_block_t)operation {
  // 无 JSON 的入口也经过同一条有序入口，不能越过前面的 invoke 参数解析。
  dispatch_async(self.invocationQueue, ^{ dispatch_async(dispatch_get_main_queue(), operation); });
}
- (void)getCapabilities:(LynxCallbackBlock)callback {
  [self enqueueMain:^{
    LynxCallbackBlock reply = [self.system track:callback];
    NSMutableArray<NSString *> *operations = [@[@"getDeviceInfo", @"getSystemInfo", @"getNetworkType", @"setClipboardData", @"getClipboardData", @"checkPermission", @"getPermissionCapabilities", @"requestPermission", @"openAppSettings", @"chooseMedia", @"cancelCapture", @"getImageInfo", @"cancelImageProcess", @"previewImage", @"releaseMedia", @"releaseFiles", @"hideKeyboard", @"getKeyboardInfo"] mutableCopy];
    if ([self.system backGestureController]) [operations addObject:@"configureBackGesture"]; // Internal Shell negotiation, not a business API.
#if MIZAR_MODULE_SVGA
    [operations addObject:@"svgaPlayback"];
#if MIZAR_RUST_SVGA
    [operations addObject:@"svgaPrepareV1"];
#endif
#endif
    [operations addObjectsFromArray:@[@"getHostAppInfo", @"openURL", @"makePhoneCall", @"composeEmail", @"openSystemSettings", @"getBatteryInfo", @"setKeepScreenOn", @"chooseFile", @"readManagedFile", @"saveImageToPhotosAlbum"]];
#if MIZAR_MODULE_CAMERA
    [operations addObjectsFromArray:@[@"capturePhoto", @"captureVideo"]];
#endif
#if MIZAR_MODULE_SCAN
    [operations addObjectsFromArray:@[@"scanCode", @"scanImage"]];
#endif
#if MIZAR_MODULE_IMAGE_PROCESSING
    [operations addObjectsFromArray:@[@"compressImage", @"cropImage", @"composeImage"]];
#endif
    [operations addObject:@"writeManagedFile"];
#if MIZAR_RUST_DECIMAL
    [operations addObject:@"decimalBatch"];
#endif
#if MIZAR_RUST_GEO
    [operations addObject:@"geoBatch"];
#endif
#if MIZAR_RUST_FILE
    [operations addObject:@"hashManagedFile"];
    [operations addObject:@"transformManagedFile"];
#endif
    [operations addObjectsFromArray:MizarUploadSnapshots.operations];
    if(MizarSystemBackgroundDownload.available)[operations addObjectsFromArray:MizarSystemBackgroundDownload.operations];
    [operations addObjectsFromArray:MizarFileLocations.operations];
    [operations addObjectsFromArray:@[@"getAppLauncherCapabilities",@"canOpenApp",@"launchApp"]];
    [operations addObjectsFromArray:@[@"getFontCapabilities",@"loadFontFace"]];
    if(self.system.cameraPorts.rootViewport)[operations addObjectsFromArray:MizarViewportCapture.operations];
    [operations addObjectsFromArray:@[@"getClipboardTypes",@"getClipboardImage",@"setClipboardImage"]];
    [operations addObjectsFromArray:@[@"closePreviewImage",@"saveVideoToPhotosAlbum",@"cancelAlbumSave"]];
    [operations addObjectsFromArray:@[@"exportManagedFile",@"chooseFileAccess",@"cancelFileAccess",@"listFileAccess",@"importFileAccess",@"releaseFileAccess"]];
    [operations addObjectsFromArray:@[@"openDocument",@"share",@"cancelDocumentShare"]];
    if ([self.system networkEventView]) {
#if MIZAR_MODULE_AUDIO
      [operations addObjectsFromArray:MizarAudio.operations];
      [operations addObjectsFromArray:@[@"recordAudio", @"pauseAudioRecording", @"audioMixWithOthers", @"audioInterruptionEvents", @"audioRouteEvents"]];
#endif
#if MIZAR_MODULE_VIDEO_PLAYER
      [operations addObjectsFromArray:@[@"embeddedVideoPlayer", @"remoteVideoPlayer", @"videoEmbeddedFullscreen"]];
#endif
      [operations addObjectsFromArray:@[@"showLocalNotification", @"cancelLocalNotification", @"localNotificationClickEvents", @"localNotificationActionEvents", @"incomingAppLinks", @"getSensorCapabilities", @"startSensorListener", @"stopSensorListener", @"getScreenPrivacyCapabilities", @"getScreenCaptureState", @"startScreenPrivacyListener", @"stopScreenPrivacyListener", @"configureBackgroundPrivacyMask"]];
    }
#if MIZAR_MODULE_VIDEO_PLAYER
    if (self.viewport) [operations addObjectsFromArray:@[@"createVideoPlayer", @"controlVideoPlayer", @"closeVideoPlayer"]];
#endif
#if MIZAR_MODULE_VIDEO_PROCESSING
    if (self.viewport) [operations addObjectsFromArray:@[@"getVideoInfo", @"getVideoThumbnail", @"compressVideo", @"cancelVideoProcessing"]];
#endif
    if ([self.system networkEventView]) [operations addObjectsFromArray:@[@"nativeRuntimeErrors", @"nativePromiseRejections"]];
    [operations addObjectsFromArray:@[@"getHapticCapabilities", @"vibrateShort", @"vibrateLong", @"vibrate", @"selectionFeedback", @"notificationFeedback", @"getScreenBrightness", @"setScreenBrightness", @"restoreScreenBrightness"]];
#if MIZAR_MODULE_CAMERA
    if (self.system.cameraPorts) [operations addObjectsFromArray:MizarCameraActions()];
#endif
#if MIZAR_MODULE_FACE_DETECTION
    [operations addObjectsFromArray:@[@"detectFaces", @"cancelFaceDetection"]];
#endif
    if ([MizarBundleHost hostForPorts:self.system.cameraPorts]) [operations addObjectsFromArray:@[@"getBundleUpdateState", @"checkBundleUpdate", @"applyPendingBundle", @"reportBundleBooted"]];
    [operations addObjectsFromArray:MizarSandboxFiles.operations];
#if MIZAR_MODULE_MAP
    if(self.viewport)[operations addObjectsFromArray:MizarMapOwner.operations];
#endif
    if(self.viewport)[operations addObjectsFromArray:MizarMapNavigation.operations];
    if(self.viewport)[operations addObjectsFromArray:@[@"getWifiCapabilities",@"getConnectedWifi",@"cancelWifiTask"]];
    if(self.viewport)[operations addObjectsFromArray:@[@"getWifiJoinCapabilities",@"requestWifiJoin",@"cancelWifiJoin"]];
    if(self.viewport&&[self.system networkEventView])[operations addObjectsFromArray:MizarMemoryWarning.operations];
    if(self.viewport)[operations addObjectsFromArray:@[@"getImageCacheCapabilities",@"getImageCacheInfo",@"clearImageCache"]];
    if(self.viewport)[operations addObjectsFromArray:MizarImageSourceCache.operations];
    if(self.viewport)[operations addObjectsFromArray:@[@"getClipboardHTML",@"setClipboardHTML"]];
    if(self.viewport&&[self.system networkEventView])[operations addObjectsFromArray:MizarScreenReaderEvents.operations];
    if(self.viewport&&[self.system networkEventView])[operations addObjectsFromArray:MizarPerformance.operations];
    if(self.viewport)[operations addObjectsFromArray:@[@"getARCapabilities",@"createARSession",@"getARFrame",@"raycastARSession",@"addARAnchor",@"removeARAnchor",@"pauseARSession",@"resumeARSession",@"closeARSession",@"cancelARSessionPrepare"]];
    [operations addObjectsFromArray:@[@"getImageCompositionCapabilities", @"measureText", @"getVibrationCapabilities", @"vibratePattern"]];
#if MIZAR_MODULE_IMAGE_PROCESSING
    if(self.viewport)[operations addObjectsFromArray:@[@"getImagePixelCapabilities",@"readImagePixels",@"writeImagePixels",@"cancelImagePixels"]];
#if MIZAR_RUST_IMAGE
    if(self.viewport)[operations addObject:@"filterImagePixels"];
    if(self.viewport)[operations addObject:@"composeQrMatrixV1"];
#endif
#endif
    if(self.viewport&&[self.system networkEventView])[operations addObjectsFromArray:MizarWebViewOwner.operations];
    [operations addObjectsFromArray:@[@"request", @"cancelRequest"]];
    [operations addObjectsFromArray:@[@"requestBinary", @"configureRequestCookies", @"getRequestCookies", @"setRequestCookie", @"removeRequestCookies"]];
    if ([self.system networkEventView]) [operations addObject:@"requestStream"];
#if MIZAR_MODULE_NATIVE_TASKS || MIZAR_MODULE_DATABASE
    [operations addObjectsFromArray:MizarNativeTasks.operations];
#endif
    if ([self.system networkEventView]) [operations addObjectsFromArray:MizarSocketOwner.operations];
    if (self.viewport) [operations addObject:@"getAppState"];
    if (self.viewport) [operations addObjectsFromArray:MizarAccessibility.operations];
    if ([MizarWindowControls forViewport:self.viewport]) { [operations addObjectsFromArray:MizarWindowControlPolicy.operations]; [operations addObject:@"subscribeScreenOrientation"]; } // Event capability marker, never a new invoke action.
    if (MizarOwnedAppEnterSource(self.viewport).ready) {
      [operations addObjectsFromArray:@[@"getLaunchOptions",@"getEnterOptions"]];
      if ([self.system networkEventView]) [operations addObjectsFromArray:@[@"startAppEnterListener",@"stopAppEnterListener"]];
    }
    if ([self.system networkEventView]) [operations addObjectsFromArray:@[@"startAppStateListener",@"stopAppStateListener"]];
    if (self.viewport) [operations addObjectsFromArray:@[@"getSystemPreferences",@"composeSMS"]];
    if ([self.system networkEventView]) [operations addObjectsFromArray:@[@"startSystemPreferencesListener",@"stopSystemPreferencesListener"]];
    if ([self.system networkEventView]) [operations addObjectsFromArray:@[@"onNetworkStatusChange", @"getLocation", @"watchLocation", @"getLocationState", @"getLastKnownLocation", @"reverseGeocode", @"cancelReverseGeocode", @"downloadFile", @"uploadFile"]];
    if ([self.system networkEventView]) [operations addObjectsFromArray:MizarResumableDownload.operations];
    if ([self.system networkEventView]) [operations addObjectsFromArray:MizarResumableDownload.checkpointOperations];
    BOOL hasViewport = self.viewport != nil;
    if(!self.system.disposed&&!self.system.cryptoTasks)self.system.cryptoTasks=[[MizarCryptoTasks alloc]initWithQueue:MizarStorageQueue()];
    dispatch_async(MizarStorageQueue(), ^{
      if (self.system.disposed) { reply(MizarFailure(@"CANCELLED", @"Runtime disposed.")); return; }
      BOOL storageAvailable = [MizarMmkvStorage available];
      if (!self.system.disposed) [operations addObjectsFromArray:MizarSecureStorage.operations];
      if (!self.system.disposed) [operations addObjectsFromArray:MizarCrypto.operations];
      if (!self.system.disposed) [operations addObjectsFromArray:MizarCryptoTasks.operations];
      if (storageAvailable) { [operations addObjectsFromArray:MizarStorageInspection.operations]; [operations addObjectsFromArray:MizarEncryptedStorageOwner.operations]; [operations addObjectsFromArray:MizarEncryptedStorageMaintenance.operations]; }
      if (self.system.disposed) { reply(MizarFailure(@"CANCELLED", @"Runtime disposed.")); return; }
      NSArray<NSString *> *actual = [NSOrderedSet orderedSetWithArray:operations].array;
      // Only the actually registered invoke protocol is described. No arbitrary
      // class/selector authority or vendor SDK version is inferred here.
      NSDictionary *catalog = @{@"schema":@1,@"bridgeVersion":@"2",@"metadataOnly":@YES,@"source":@"ios-native-registry",@"modules":@[@{@"key":@"MizarRuntime",@"version":@"2",@"scope":@"runtime",@"operations":actual}]};
reply(@{@"data":@{@"version":@"2", @"storage":storageAvailable ? @"persistent" : @"unavailable", @"window":@(hasViewport), @"operations":actual,@"nativeCatalog":catalog,@"cryptoTasks":self.system.cryptoTasks.capabilities,@"ar":@{@"supported":@(hasViewport&&MizarARSession.supported)},@"editorContext":@{@"create":(hasViewport&&[operations containsObject:@"createWebViewContext"]&&MizarWebViewOwner.editorAvailable)?@YES:@NO}}});
    });
  }];
}
- (void)invoke:(NSString *)action json:(NSString *)json callback:(LynxCallbackBlock)callback {
  NSObject *lock = [NSObject new]; __block BOOL settled = NO;
  LynxCallbackBlock once = ^(id result) {
    @synchronized(lock) { if (settled) return; settled = YES; }
    dispatch_block_t deliver = ^{ MizarDeliverCallback(callback, result); };
    if (NSThread.isMainThread) deliver(); else dispatch_async(dispatch_get_main_queue(), deliver);
  };
  dispatch_async(self.invocationQueue, ^{
    if (![json isKindOfClass:NSString.class] || ![action isKindOfClass:NSString.class]) { once(MizarFailure(@"INVALID_ARGUMENT", @"Action and JSON arguments must be strings.")); return; }
    BOOL crypto = [MizarCryptoTasks.operations containsObject:action];
    if (crypto && json.length > 2802688) { once(MizarFailure(@"INVALID_ARGUMENT", @"Invalid exact bounded cryptographic wire.")); return; }
    id args = [NSJSONSerialization JSONObjectWithData:[json dataUsingEncoding:NSUTF8StringEncoding] options:0 error:NULL];
    if (![args isKindOfClass:NSDictionary.class]) { once(MizarFailure(@"INVALID_ARGUMENT", @"Arguments must be a JSON object.")); return; }
    if (crypto) {
      NSRegularExpression *keys=[NSRegularExpression regularExpressionWithPattern:@"\"(?:[^\"\\\\]|\\\\.)*\"\\s*:" options:0 error:NULL];
      if([keys numberOfMatchesInString:json options:0 range:NSMakeRange(0,json.length)]!=[args count]){once(MizarFailure(@"INVALID_ARGUMENT",@"Invalid exact bounded cryptographic wire."));return;}
    }
    // 解析、编码转换及纯参数校验不占 UI 线程；broker 内部既有的 owner/销毁规则保持不变。
    dispatch_async(dispatch_get_main_queue(), ^{ [self.system invoke:action args:args callback:once]; });
  });
}
- (void)destroy {
  // The SDK explicitly destroys modules before releasing retained native callbacks.
  // Do not rely on dealloc or best-effort JS teardown for cancellation/cleanup.
  MizarSystemBroker *system = self.system;
  system.networkClosed = YES;
  system.locationService.closing = YES;
  if (NSThread.isMainThread) [system dispose];
  else dispatch_async(dispatch_get_main_queue(), ^{ [system dispose]; });
}
- (void)dealloc {
  MizarSystemBroker *system = _system;
  system.networkClosed = YES;
  system.locationService.closing = YES;
  if (NSThread.isMainThread) [system dispose];
  else dispatch_async(dispatch_get_main_queue(), ^{ [system dispose]; });
}
- (void)getWindowInfo:(LynxCallbackBlock)callback {
  [self enqueueMain:^{
    LynxCallbackBlock reply = [self.system track:callback];
    UIView *view = self.viewport;
    if (!view || view.bounds.size.width <= 0 || view.bounds.size.height <= 0) {
      reply(MizarFailure(@"UNSUPPORTED", @"The host viewport is not attached."));
      return;
    }
    UIEdgeInsets insets = view.safeAreaInsets;
    id safeArea = view.window ? @{@"top":@(insets.top), @"right":@(insets.right), @"bottom":@(insets.bottom), @"left":@(insets.left)} : NSNull.null;
    NSMutableDictionary *info = [@{@"windowWidth":@(view.bounds.size.width), @"windowHeight":@(view.bounds.size.height), @"safeAreaInsets":safeArea, @"pixelRatio":@(view.window.screen.scale ?: UIScreen.mainScreen.scale), @"reducedMotion":@(UIAccessibilityIsReduceMotionEnabled())} mutableCopy];
    NSProcessInfo *process = NSProcessInfo.processInfo;
    unsigned long long memory = process.physicalMemory;
    info[@"lightMotion"] = @(process.lowPowerModeEnabled || (memory > 0 && memory < 3ULL * 1024 * 1024 * 1024));
    info[@"trailingBarRegion"] = MizarTrailingBarRegion(view);
    NSDictionary *bars = MizarWindowBarGeometry(view, info[@"trailingBarRegion"] != nil);
    if (bars) [info addEntriesFromDictionary:bars];
    info[@"foldPosture"] = MizarWindowFoldPosture(view.window.windowScene);
    reply(@{@"data":info});
  }];
}
- (void)storage:(NSString *)key value:(NSString *)value mode:(NSInteger)mode callback:(LynxCallbackBlock)callback {
  [self enqueueMain:^{
    LynxCallbackBlock reply = [self.system track:callback];
    if (self.system.disposed) { reply(MizarFailure(@"CANCELLED", @"Runtime disposed.")); return; }
    [self performStorage:key value:value mode:mode callback:reply];
  }];
}
- (void)performStorage:(NSString *)key value:(NSString *)value mode:(NSInteger)mode callback:(LynxCallbackBlock)callback {
  if (![key isKindOfClass:NSString.class] || key.length == 0 || key.length > 512) {
    callback(MizarFailure(@"INVALID_ARGUMENT", @"Storage key must be a non-empty string of at most 512 characters."));
    return;
  }
  if (mode == 1 && ![MizarStorageMigration validJSON:value]) {
    callback(MizarFailure(@"INVALID_ARGUMENT", @"Storage value must be valid JSON."));
    return;
  }
  dispatch_async(MizarStorageQueue(), ^{
    if (self.system.disposed) { callback(MizarFailure(@"CANCELLED", @"Runtime disposed.")); return; }
    callback([MizarMmkvStorage perform:key value:value mode:mode]);
  });
}
- (void)getStorage:(NSString *)key callback:(LynxCallbackBlock)callback { [self storage:key value:nil mode:0 callback:callback]; }
- (void)setStorage:(NSString *)key value:(NSString *)value callback:(LynxCallbackBlock)callback { [self storage:key value:value mode:1 callback:callback]; }
- (void)removeStorage:(NSString *)key callback:(LynxCallbackBlock)callback { [self storage:key value:nil mode:2 callback:callback]; }
@end
