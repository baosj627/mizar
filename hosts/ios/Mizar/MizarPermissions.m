// Public CN/EK/SF/ATT/PH branches migrated from original MizarAppRuntimeModule; no user-data enumeration.
#import "MizarPermissions.h"
#import "MizarPermissionPolicy.h"
#import "MizarCaptureService.h"
@import UIKit;
@import AVFoundation;
@import Photos;
@import CoreLocation;
@import UserNotifications;
@import Contacts;
@import EventKit;
@import Speech;
@import AppTrackingTransparency;
@import CoreBluetooth;

static NSDictionary *PermissionFailure(NSString *code, NSString *message) { return @{@"error":@{@"code":code, @"message":message}}; }
@interface MizarPermissions () <CLLocationManagerDelegate, CBCentralManagerDelegate>
@property(nonatomic) BOOL disposed;
@property(nonatomic) BOOL inFlight;
@property(nonatomic) NSUInteger generation;
@property(nonatomic, copy) NSString *name;
@property(nonatomic, copy) void (^reply)(NSDictionary *);
@property(nonatomic, strong) CLLocationManager *location;
@property(nonatomic, strong) CBCentralManager *bluetooth;
@property(nonatomic, strong) EKEventStore *events;
@property(nonatomic, strong) CNContactStore *contacts;
@end

@implementation MizarPermissions
- (NSInteger)major { return NSProcessInfo.processInfo.operatingSystemVersion.majorVersion; }
- (NSDictionary *)result:(NSString *)name status:(NSString *)status {
  return @{@"data":[MizarPermissionPolicy permissionInfo:name status:status major:self.major info:NSBundle.mainBundle.infoDictionary]};
}
- (NSString *)status:(NSString *)name value:(NSInteger)value {
  BOOL reduced = [@[@"location", @"location-when-in-use"] containsObject:name] && self.location && self.location.accuracyAuthorization == CLAccuracyAuthorizationReducedAccuracy;
  return [MizarPermissionPolicy status:name authorization:value major:self.major reducedAccuracy:reduced];
}
- (NSDictionary *)capabilities {
  NSMutableDictionary *values = [NSMutableDictionary new];
  for (NSString *name in MizarPermissionPolicy.names) values[name] = @{@"check":@([MizarPermissionPolicy supported:name major:self.major]),
    @"request":@([MizarPermissionPolicy requestSupported:name major:self.major info:NSBundle.mainBundle.infoDictionary])};
  return @{@"permissions":values};
}
- (void)read:(NSString *)name completion:(void (^)(NSString *))completion {
  if ([@[@"camera", @"microphone"] containsObject:name]) completion([self status:name value:[AVCaptureDevice authorizationStatusForMediaType:[name isEqual:@"camera"] ? AVMediaTypeVideo : AVMediaTypeAudio]]);
  else if ([@[@"photos", @"videos", @"photos-add-only"] containsObject:name]) completion([self status:name value:[PHPhotoLibrary authorizationStatusForAccessLevel:[name isEqual:@"photos-add-only"] ? PHAccessLevelAddOnly : PHAccessLevelReadWrite]]);
  else if ([name isEqual:@"speech"]) completion([self status:name value:SFSpeechRecognizer.authorizationStatus]);
  else if ([name isEqual:@"contacts"]) completion([self status:name value:[CNContactStore authorizationStatusForEntityType:CNEntityTypeContacts]]);
  else if ([@[@"calendar", @"calendar-full-access", @"calendar-write-only", @"reminders"] containsObject:name]) completion([self status:name value:[EKEventStore authorizationStatusForEntityType:[name isEqual:@"reminders"] ? EKEntityTypeReminder : EKEntityTypeEvent]]);
  else if ([name isEqual:@"app-tracking-transparency"]) completion([self status:name value:ATTrackingManager.trackingAuthorizationStatus]);
  else if ([name isEqual:@"bluetooth"]) completion([self status:name value:CBManager.authorization]);
  else if ([@[@"location", @"location-when-in-use"] containsObject:name]) {
    if (!self.location) { self.location = [CLLocationManager new]; self.location.delegate = self; }
    completion([self status:name value:self.location.authorizationStatus]);
  } else if ([name isEqual:@"notifications"]) {
    [UNUserNotificationCenter.currentNotificationCenter getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
      dispatch_async(dispatch_get_main_queue(), ^{ completion([self status:name value:settings.authorizationStatus]); });
    }];
  } else completion(@"unsupported");
}
- (void)finish:(NSDictionary *)result token:(NSUInteger)token {
  if (!NSThread.isMainThread) { dispatch_async(dispatch_get_main_queue(), ^{ [self finish:result token:token]; }); return; }
  if (!self.inFlight || token != self.generation) return;
  void (^callback)(NSDictionary *) = self.reply; self.reply = nil; self.inFlight = NO;
  self.events = nil; self.contacts = nil; self.bluetooth.delegate = nil; self.bluetooth = nil;
  [MizarCaptureService releasePicker:self]; // Real OS callback, not logical cancellation, releases the process lease.
  if (self.disposed) { self.location.delegate = nil; self.location = nil; }
  if (!self.disposed && callback) callback(result);
}
- (void)settled:(NSError *)error token:(NSUInteger)token name:(NSString *)name {
  if (!NSThread.isMainThread) { dispatch_async(dispatch_get_main_queue(), ^{ [self settled:error token:token name:name]; }); return; }
  if (!self.inFlight || token != self.generation) return;
  [self read:name completion:^(NSString *status) {
    [self finish:error && [status isEqual:@"prompt"] ? PermissionFailure(@"SYSTEM_ERROR", @"Permission authorization did not complete.") : [self result:name status:status] token:token];
  }];
}
- (void)permission:(NSString *)name request:(BOOL)request callback:(void (^)(NSDictionary *))callback {
  NSAssert(NSThread.isMainThread, @"Permission owners are UI-thread scoped");
  if (self.disposed) { callback(PermissionFailure(@"CANCELLED", @"Permission owner was disposed.")); return; }
  if (![MizarPermissionPolicy.names containsObject:name]) { callback(PermissionFailure(@"INVALID_ARGUMENT", @"Unknown permission name.")); return; }
  if (![MizarPermissionPolicy supported:name major:self.major]) { callback(request ? PermissionFailure(@"UNSUPPORTED", @"Permission scope is unavailable on iOS.") : [self result:name status:@"unsupported"]); return; }
  if (request && ![MizarPermissionPolicy requestSupported:name major:self.major info:NSBundle.mainBundle.infoDictionary]) { callback(PermissionFailure(@"UNSUPPORTED", @"Permission request requires an explicit host purpose declaration.")); return; }
  [self read:name completion:^(NSString *status) {
    if (self.disposed) { callback(PermissionFailure(@"CANCELLED", @"Permission owner was disposed.")); return; }
    BOOL upgrade = [@[@"calendar", @"calendar-full-access"] containsObject:name] && [status isEqual:@"limited"];
    if (!request || (![status isEqual:@"prompt"] && !upgrade)) { callback([self result:name status:status]); return; }
    if (UIApplication.sharedApplication.applicationState != UIApplicationStateActive) { callback(PermissionFailure(@"CANCELLED", @"Permission requests require a foreground application.")); return; }
    if (self.inFlight || ![MizarCaptureService acquirePicker:self]) { callback(PermissionFailure(@"RESOURCE_EXHAUSTED", @"Another native capture or authorization flow is active.")); return; }
    self.inFlight = YES; self.name = name; self.reply = callback;
    NSUInteger token = ++self.generation;
    @try {
      if ([@[@"camera", @"microphone"] containsObject:name]) [AVCaptureDevice requestAccessForMediaType:[name isEqual:@"camera"] ? AVMediaTypeVideo : AVMediaTypeAudio completionHandler:^(__unused BOOL granted) { [self settled:nil token:token name:name]; }];
      else if ([@[@"photos", @"videos", @"photos-add-only"] containsObject:name]) [PHPhotoLibrary requestAuthorizationForAccessLevel:[name isEqual:@"photos-add-only"] ? PHAccessLevelAddOnly : PHAccessLevelReadWrite handler:^(__unused PHAuthorizationStatus result) { [self settled:nil token:token name:name]; }];
      else if ([name isEqual:@"speech"]) [SFSpeechRecognizer requestAuthorization:^(__unused SFSpeechRecognizerAuthorizationStatus result) { [self settled:nil token:token name:name]; }];
      else if ([name isEqual:@"contacts"]) {
        self.contacts = [CNContactStore new]; [self.contacts requestAccessForEntityType:CNEntityTypeContacts completionHandler:^(__unused BOOL granted, NSError *error) { [self settled:error token:token name:name]; }];
      } else if ([@[@"calendar", @"calendar-full-access", @"calendar-write-only", @"reminders"] containsObject:name]) {
        self.events = [EKEventStore new];
        void (^finished)(BOOL, NSError *) = ^(__unused BOOL granted, NSError *error) { [self settled:error token:token name:name]; };
        if (@available(iOS 17.0, *)) {
          if ([name isEqual:@"reminders"]) [self.events requestFullAccessToRemindersWithCompletion:finished];
          else if ([name isEqual:@"calendar-write-only"]) [self.events requestWriteOnlyAccessToEventsWithCompletion:finished];
          else [self.events requestFullAccessToEventsWithCompletion:finished];
        } else [self.events requestAccessToEntityType:[name isEqual:@"reminders"] ? EKEntityTypeReminder : EKEntityTypeEvent completion:finished];
      } else if ([name isEqual:@"app-tracking-transparency"]) [ATTrackingManager requestTrackingAuthorizationWithCompletionHandler:^(__unused ATTrackingManagerAuthorizationStatus result) { [self settled:nil token:token name:name]; }];
      else if ([name isEqual:@"notifications"]) [UNUserNotificationCenter.currentNotificationCenter requestAuthorizationWithOptions:(UNAuthorizationOptionAlert | UNAuthorizationOptionBadge | UNAuthorizationOptionSound) completionHandler:^(__unused BOOL granted, NSError *error) { [self settled:error token:token name:name]; }];
      else if ([@[@"location", @"location-when-in-use"] containsObject:name]) [self.location requestWhenInUseAuthorization];
      else if ([name isEqual:@"bluetooth"]) self.bluetooth = [[CBCentralManager alloc] initWithDelegate:self queue:dispatch_get_main_queue() options:@{CBCentralManagerOptionShowPowerAlertKey:@NO}];
      else [self finish:PermissionFailure(@"UNSUPPORTED", @"Permission scope cannot request authorization.") token:token];
    } @catch (__unused NSException *failure) { [self finish:PermissionFailure(@"SYSTEM_ERROR", @"Permission authorization could not start.") token:token]; }
  }];
}
- (void)locationManagerDidChangeAuthorization:(CLLocationManager *)manager {
  if (self.inFlight && [@[@"location", @"location-when-in-use"] containsObject:self.name] && manager == self.location && manager.authorizationStatus != kCLAuthorizationStatusNotDetermined)
    [self settled:nil token:self.generation name:self.name];
}
- (void)centralManagerDidUpdateState:(CBCentralManager *)central {
  if (!self.inFlight || ![self.name isEqual:@"bluetooth"] || central != self.bluetooth) return;
  if (![MizarPermissionPolicy bluetoothShouldEndForState:central.state authorization:CBManager.authorization]) return;
  if (central.state == CBManagerStateUnsupported)
    [self finish:PermissionFailure(@"UNSUPPORTED", @"Bluetooth authorization is unavailable on this hardware.") token:self.generation];
  else [self settled:nil token:self.generation name:self.name];
}
- (void)dispose {
  self.disposed = YES; void (^callback)(NSDictionary *) = self.reply; self.reply = nil;
  if (callback) callback(PermissionFailure(@"CANCELLED", @"Permission owner was disposed."));
  // Do not release a pending TCC lease or detach its callback receiver early.
  if (!self.inFlight) { self.location.delegate = nil; self.location = nil; self.bluetooth.delegate = nil; self.bluetooth = nil; self.events = nil; self.contacts = nil; }
}
@end
