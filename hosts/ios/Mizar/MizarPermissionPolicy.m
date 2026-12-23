// Status/access-level policy derived from original MizarAppRuntimeModule's public Apple permission branches.
#import "MizarPermissionPolicy.h"
@implementation MizarPermissionPolicy
+ (NSArray<NSString *> *)names {
  return @[@"camera", @"microphone", @"photos", @"location", @"notifications", @"videos", @"photos-add-only", @"location-when-in-use", @"contacts", @"calendar", @"calendar-write-only", @"calendar-full-access", @"reminders", @"speech", @"app-tracking-transparency", @"bluetooth", @"bluetooth-scan", @"bluetooth-connect", @"bluetooth-advertise"];
}
+ (BOOL)supported:(NSString *)name major:(NSInteger)major {
  if (![self.names containsObject:name]) return NO;
  if ([name isEqual:@"calendar-write-only"]) return major >= 17;
  // Apple provides one Bluetooth privacy authorization, not Android's granular scopes.
  return ![@[@"bluetooth-scan", @"bluetooth-connect", @"bluetooth-advertise"] containsObject:name];
}
+ (NSString *)usageKey:(NSString *)name major:(NSInteger)major {
  if ([name isEqual:@"camera"]) return @"NSCameraUsageDescription";
  if ([name isEqual:@"microphone"]) return @"NSMicrophoneUsageDescription";
  if ([@[@"photos", @"videos"] containsObject:name]) return @"NSPhotoLibraryUsageDescription";
  if ([name isEqual:@"photos-add-only"]) return @"NSPhotoLibraryAddUsageDescription";
  if ([@[@"location", @"location-when-in-use"] containsObject:name]) return @"NSLocationWhenInUseUsageDescription";
  if ([name isEqual:@"contacts"]) return @"NSContactsUsageDescription";
  if ([@[@"calendar", @"calendar-full-access"] containsObject:name]) return major >= 17 ? @"NSCalendarsFullAccessUsageDescription" : @"NSCalendarsUsageDescription";
  if ([name isEqual:@"calendar-write-only"]) return @"NSCalendarsWriteOnlyAccessUsageDescription";
  if ([name isEqual:@"reminders"]) return major >= 17 ? @"NSRemindersFullAccessUsageDescription" : @"NSRemindersUsageDescription";
  if ([name isEqual:@"speech"]) return @"NSSpeechRecognitionUsageDescription";
  if ([name isEqual:@"app-tracking-transparency"]) return @"NSUserTrackingUsageDescription";
  if ([name isEqual:@"bluetooth"]) return @"NSBluetoothAlwaysUsageDescription";
  return nil;
}
+ (BOOL)requestSupported:(NSString *)name major:(NSInteger)major info:(NSDictionary *)info {
  if (![self supported:name major:major]) return NO;
  if ([name isEqual:@"notifications"]) return YES;
  id value = info[[self usageKey:name major:major]];
  return [value isKindOfClass:NSString.class] && [value stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].length > 0;
}
+ (NSDictionary *)permissionInfo:(NSString *)name status:(NSString *)status major:(NSInteger)major info:(NSDictionary *)info {
  NSDictionary *value = @{@"name":name, @"status":status, @"scope":@"system"};
  if (!([name isEqual:@"location"] || [name isEqual:@"location-when-in-use"]) ||
      !([status isEqual:@"prompt"] || [status isEqual:@"denied"] || [status isEqual:@"restricted"])) return value;
  // CoreLocation can present the foreground authorization prompt only while undetermined.
  NSMutableDictionary *location = value.mutableCopy;
  location[@"canRequest"] = ([status isEqual:@"prompt"] && [self requestSupported:name major:major info:info]) ? @YES : @NO;
  return location;
}
+ (NSString *)status:(NSString *)name authorization:(NSInteger)value major:(NSInteger)major reducedAccuracy:(BOOL)reduced {
  if ([name isEqual:@"notifications"]) return value == 0 ? @"prompt" : value == 1 ? @"denied" : value == 2 ? @"granted" : (value == 3 || value == 4) ? @"limited" : @"unsupported";
  if ([name isEqual:@"speech"]) return value == 0 ? @"prompt" : value == 1 ? @"denied" : value == 2 ? @"restricted" : value == 3 ? @"granted" : @"unsupported";
  if ([@[@"location", @"location-when-in-use"] containsObject:name]) return value == 3 || value == 4 ? (reduced ? @"limited" : @"granted") : value == 0 ? @"prompt" : value == 1 ? @"restricted" : value == 2 ? @"denied" : @"unsupported";
  if ([@[@"photos", @"videos", @"photos-add-only"] containsObject:name] && value == 4) return @"limited";
  if ([name isEqual:@"contacts"] && major >= 18 && value == 4) return @"limited";
  if ([@[@"calendar", @"calendar-full-access", @"calendar-write-only"] containsObject:name] && major >= 17 && value == 4)
    return [name isEqual:@"calendar-write-only"] ? @"granted" : @"limited";
  return value == 0 ? @"prompt" : value == 1 ? @"restricted" : value == 2 ? @"denied" : value == 3 ? @"granted" : @"unsupported";
}
+ (BOOL)bluetoothShouldEndForState:(NSInteger)state authorization:(NSInteger)authorization {
  // Public CoreBluetooth ports: Unsupported=2; NotDetermined=0. A transient
  // radio state (Unknown/Resetting/PoweredOff) alone does not settle a TCC flow.
  return state == 2 || authorization == 1 || authorization == 2 || authorization == 3;
}
@end
