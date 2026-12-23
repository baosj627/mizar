#import "MizarPhysicalSensors.h"
#import "MizarSceneLifecycle.h"
#import <CoreMotion/CoreMotion.h>
#import <CoreLocation/CoreLocation.h>
static NSDictionary *PSError(NSString *code){return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"Physical sensor operation did not complete."}};}
static BOOL PSKeys(NSDictionary *args,NSArray *keys){if(![args isKindOfClass:NSDictionary.class]||args.count!=keys.count)return NO;for(id key in args)if(![keys containsObject:key])return NO;return YES;}
static BOOL PSIdentifier(id value){if(![value isKindOfClass:NSString.class]||![value length]||[value length]>160)return NO;return [value rangeOfCharacterFromSet:[[NSCharacterSet characterSetWithCharactersInString:@"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.:-"] invertedSet]].location==NSNotFound;}
@class PSWatch;
@interface MizarPhysicalSensors()
@property(nonatomic,weak) UIView *view;
@property(nonatomic,copy) BOOL(^foreground)(void);
@property(nonatomic,copy) void(^emit)(NSDictionary *);
@property(nonatomic,strong) NSMutableDictionary<NSString *,PSWatch *> *watches;
@property(nonatomic,strong) NSMutableArray *observers;
@property(nonatomic,assign) BOOL disposed;
- (void)sample:(PSWatch *)watch values:(NSArray *)values timestamp:(double)timestamp accuracy:(id)accuracy;
- (void)failure:(PSWatch *)watch code:(NSString *)code;
@end
@interface PSWatch:NSObject<CLLocationManagerDelegate>
@property(nonatomic,weak) MizarPhysicalSensors *owner;
@property(nonatomic,strong) CMMotionManager *motion;
@property(nonatomic,strong) CLLocationManager *heading;
@property(nonatomic,copy) NSString *identifier,*type;
@property(nonatomic,assign) double interval,last;
@property(nonatomic,assign) NSUInteger sequence;
- (void)stop;
@end
@implementation PSWatch
- (void)stop{[self.motion stopAccelerometerUpdates];[self.motion stopGyroUpdates];[self.motion stopDeviceMotionUpdates];[self.heading stopUpdatingHeading];self.heading.delegate=nil;self.motion=nil;self.heading=nil;}
- (void)locationManager:(CLLocationManager *)manager didUpdateHeading:(CLHeading *)heading{if(manager!=self.heading||heading.headingAccuracy<0||heading.magneticHeading<0)return;[self.owner sample:self values:@[@(heading.magneticHeading)] timestamp:NSProcessInfo.processInfo.systemUptime*1000 accuracy:@(heading.headingAccuracy)];}
- (void)locationManager:(CLLocationManager *)manager didFailWithError:(NSError *)error{if(manager==self.heading)[self.owner failure:self code:error.code==kCLErrorDenied?@"PERMISSION_DENIED":@"SYSTEM_ERROR"];}
- (BOOL)locationManagerShouldDisplayHeadingCalibration:(CLLocationManager *)manager{return NO;}
@end
@implementation MizarPhysicalSensors
+ (BOOL)handles:(NSString *)action{return [@[@"getSensorCapabilities",@"startSensorListener",@"stopSensorListener"] containsObject:action];}
- (instancetype)initWithView:(UIView *)view foreground:(BOOL(^)(void))foreground emit:(void(^)(NSDictionary *))emit{if((self=[super init])){self.view=view;self.foreground=foreground;self.emit=emit;self.watches=[NSMutableDictionary dictionary];self.observers=[NSMutableArray array];__weak typeof(self) weak=self;id observer=[NSNotificationCenter.defaultCenter addObserverForName:UISceneDidEnterBackgroundNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *notification){MizarPhysicalSensors *owner=weak;if(MizarSceneNotificationOwnsView(notification,owner.view))[owner background];}];[self.observers addObject:observer];}return self;}
- (NSDictionary *)capabilities{CMMotionManager *motion=[CMMotionManager new];BOOL declared=[NSBundle.mainBundle.infoDictionary[@"NSMotionUsageDescription"] isKindOfClass:NSString.class]&&[NSBundle.mainBundle.infoDictionary[@"NSMotionUsageDescription"] length]>0;return @{@"source":@"ios-core-motion",@"accelerometer":@(declared&&motion.accelerometerAvailable),@"gyroscope":@(declared&&motion.gyroAvailable),@"compass":@(CLLocationManager.headingAvailable),@"deviceMotion":@(declared&&motion.deviceMotionAvailable&&([CMMotionManager availableAttitudeReferenceFrames]&CMAttitudeReferenceFrameXArbitraryZVertical)),@"minIntervalMs":@20,@"maxIntervalMs":@1000,@"maxSubscriptions":@16,@"coordinateSystem":@"device-fixed",@"accelerationConvention":@"apple-gravity-included"};}
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply{
  if([action isEqual:@"getSensorCapabilities"]){if(!PSKeys(args,@[])){reply(PSError(@"INVALID_ARGUMENT"));return;}reply(@{@"data":[self capabilities]});return;}
  BOOL stop=[action isEqual:@"stopSensorListener"];if(!PSKeys(args,stop?@[@"subscriptionId"]:@[@"subscriptionId",@"type",@"intervalMs"])||!PSIdentifier(args[@"subscriptionId"])){reply(PSError(@"INVALID_ARGUMENT"));return;}NSString *identifier=args[@"subscriptionId"];
  if(stop){PSWatch *watch=self.watches[identifier];[watch stop];[self.watches removeObjectForKey:identifier];reply(@{@"data":NSNull.null});return;}
  NSNumber *interval=args[@"intervalMs"];NSString *type=args[@"type"];if(![action isEqual:@"startSensorListener"]||![@[@"accelerometer",@"gyroscope",@"compass",@"deviceMotion"] containsObject:type]||![interval isKindOfClass:NSNumber.class]||CFGetTypeID((__bridge CFTypeRef)interval)==CFBooleanGetTypeID()||interval.doubleValue!=interval.integerValue||interval.integerValue<20||interval.integerValue>1000){reply(PSError(@"INVALID_ARGUMENT"));return;}
  if(self.disposed||!self.foreground()){reply(PSError(@"CANCELLED"));return;}if(self.watches.count>=16||self.watches[identifier]){reply(PSError(@"RESOURCE_EXHAUSTED"));return;}if(![[self capabilities][type] boolValue]){reply(PSError(@"UNSUPPORTED"));return;}
  PSWatch *watch=[PSWatch new];watch.owner=self;watch.identifier=identifier;watch.type=type;watch.interval=interval.doubleValue;watch.last=-1;self.watches[identifier]=watch;__weak PSWatch *weakWatch=watch;
  @try{if([type isEqual:@"compass"]){watch.heading=[CLLocationManager new];watch.heading.delegate=watch;watch.heading.headingOrientation=CLDeviceOrientationPortrait;watch.heading.headingFilter=kCLHeadingFilterNone;[watch.heading startUpdatingHeading];}
    else{watch.motion=[CMMotionManager new];NSOperationQueue *queue=NSOperationQueue.mainQueue;
      if([type isEqual:@"accelerometer"]){watch.motion.accelerometerUpdateInterval=watch.interval/1000;[watch.motion startAccelerometerUpdatesToQueue:queue withHandler:^(CMAccelerometerData *data,NSError *error){PSWatch *actual=weakWatch;if(error){[actual.owner failure:actual code:error.code==CMErrorMotionActivityNotAuthorized?@"PERMISSION_DENIED":@"SYSTEM_ERROR"];return;}if(data)[actual.owner sample:actual values:@[@(data.acceleration.x*9.80665),@(data.acceleration.y*9.80665),@(data.acceleration.z*9.80665)] timestamp:data.timestamp*1000 accuracy:NSNull.null];}];}
      else if([type isEqual:@"gyroscope"]){watch.motion.gyroUpdateInterval=watch.interval/1000;[watch.motion startGyroUpdatesToQueue:queue withHandler:^(CMGyroData *data,NSError *error){PSWatch *actual=weakWatch;if(error){[actual.owner failure:actual code:error.code==CMErrorMotionActivityNotAuthorized?@"PERMISSION_DENIED":@"SYSTEM_ERROR"];return;}if(data)[actual.owner sample:actual values:@[@(data.rotationRate.x),@(data.rotationRate.y),@(data.rotationRate.z)] timestamp:data.timestamp*1000 accuracy:NSNull.null];}];}
      else{watch.motion.deviceMotionUpdateInterval=watch.interval/1000;[watch.motion startDeviceMotionUpdatesUsingReferenceFrame:CMAttitudeReferenceFrameXArbitraryZVertical toQueue:queue withHandler:^(CMDeviceMotion *data,NSError *error){PSWatch *actual=weakWatch;if(error){[actual.owner failure:actual code:error.code==CMErrorMotionActivityNotAuthorized?@"PERMISSION_DENIED":@"SYSTEM_ERROR"];return;}if(data){CMQuaternion q=data.attitude.quaternion;[actual.owner sample:actual values:@[@(q.x),@(q.y),@(q.z),@(q.w)] timestamp:data.timestamp*1000 accuracy:NSNull.null];}}];}
    }reply(@{@"data":NSNull.null});
  }@catch(__unused NSException *exception){[watch stop];[self.watches removeObjectForKey:identifier];reply(PSError(@"SYSTEM_ERROR"));}
}
- (void)sample:(PSWatch *)watch values:(NSArray *)values timestamp:(double)timestamp accuracy:(id)accuracy{if(!watch||self.disposed||self.watches[watch.identifier]!=watch)return;if(!self.foreground()){[self background];return;}if(!isfinite(timestamp)||timestamp<0||(watch.last>=0&&timestamp-watch.last<watch.interval))return;for(NSNumber *value in values)if(!isfinite(value.doubleValue))return;watch.last=timestamp;NSString *unit=[watch.type isEqual:@"accelerometer"]?@"m/s2":[watch.type isEqual:@"gyroscope"]?@"rad/s":[watch.type isEqual:@"compass"]?@"degrees":@"quaternion",*reference=[watch.type isEqual:@"compass"]?@"magnetic-north":[watch.type isEqual:@"deviceMotion"]?@"ios-arbitrary-z-vertical":@"device",*source=[watch.type isEqual:@"compass"]?@"ios-core-location-heading":@"ios-core-motion";NSDictionary *event=@{@"kind":@"sample",@"type":watch.type,@"source":source,@"sequence":@(++watch.sequence),@"timestamp":@(timestamp),@"coordinateSystem":@"device-fixed",@"unit":unit,@"referenceFrame":reference,@"values":values,@"accuracy":accuracy};@try{self.emit(@{@"subscriptionId":watch.identifier,@"event":event});}@catch(__unused NSException *error){}}
- (void)failure:(PSWatch *)watch code:(NSString *)code{if(!watch||self.watches[watch.identifier]!=watch)return;[watch stop];[self.watches removeObjectForKey:watch.identifier];NSString *source=[watch.type isEqual:@"compass"]?@"ios-core-location-heading":@"ios-core-motion";@try{self.emit(@{@"subscriptionId":watch.identifier,@"event":@{@"kind":@"stopped",@"type":watch.type,@"source":source,@"reason":[code isEqual:@"PERMISSION_DENIED"]?@"permission":[code isEqual:@"CANCELLED"]?@"background":@"system",@"code":code}});}@catch(__unused NSException *error){}}
- (void)background{for(PSWatch *watch in self.watches.allValues)[self failure:watch code:@"CANCELLED"];}
- (void)dispose{if(self.disposed)return;self.disposed=YES;for(PSWatch *watch in self.watches.allValues)[watch stop];[self.watches removeAllObjects];for(id observer in self.observers)[NSNotificationCenter.defaultCenter removeObserver:observer];[self.observers removeAllObjects];}
@end
