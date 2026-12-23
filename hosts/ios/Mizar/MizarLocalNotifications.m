#import "MizarLocalNotifications.h"
#import <UserNotifications/UserNotifications.h>
@class MizarLocalNotifications;
@interface MizarNotificationDelegate:NSObject<UNUserNotificationCenterDelegate>
@property(nonatomic,strong)NSMapTable<NSString*,MizarLocalNotifications*> *owners;
@property(nonatomic,weak)id<UNUserNotificationCenterDelegate> prior;
@end
@interface MizarLocalNotifications ()
@property(nonatomic,copy)NSString *owner;
@property(nonatomic,strong)NSMutableDictionary<NSString*,NSString*> *records;
@property(nonatomic,strong)NSMutableSet<NSString*> *pendingIds;
@property(nonatomic,strong)NSMutableDictionary<NSString*,NSSet<NSString*>*> *actionIds;
@property(nonatomic,strong)NSMutableDictionary<NSString*,NSString*> *categoryIds;
@property(nonatomic,copy)void(^click)(NSDictionary*);
@property(nonatomic)BOOL disposed;
@end
static MizarNotificationDelegate *MizarNotificationHub;
// Serialize our category read/modify/write operations and preserve categories
// registered by the embedding application. Never replace the whole set blindly.
static NSMutableArray<void(^)(void)> *MizarCategoryQueue;
static BOOL MizarCategoryBusy;
static void MizarRunCategoryQueue(void){if(MizarCategoryBusy||!MizarCategoryQueue.count)return;MizarCategoryBusy=YES;void(^work)(void)=MizarCategoryQueue[0];[MizarCategoryQueue removeObjectAtIndex:0];work();}
static void MizarChangeCategory(NSString *identifier,UNNotificationCategory *category,void(^finished)(void)){if(!identifier){if(finished)finished();return;}if(!MizarCategoryQueue)MizarCategoryQueue=[NSMutableArray new];[MizarCategoryQueue addObject:^{[UNUserNotificationCenter.currentNotificationCenter getNotificationCategoriesWithCompletionHandler:^(NSSet<UNNotificationCategory*> *existing){dispatch_async(dispatch_get_main_queue(),^{NSMutableSet *next=[existing mutableCopy];for(UNNotificationCategory *old in existing)if([old.identifier isEqual:identifier])[next removeObject:old];if(category)[next addObject:category];[UNUserNotificationCenter.currentNotificationCenter setNotificationCategories:next];MizarCategoryBusy=NO;if(finished)finished();MizarRunCategoryQueue();});}];}];MizarRunCategoryQueue();}
static NSDictionary *MizarNotificationFailure(NSString *code){return @{@"error":@{@"code":code,@"message":@"Local notification did not complete."}};}
@implementation MizarNotificationDelegate
- (void)userNotificationCenter:(UNUserNotificationCenter*)center willPresentNotification:(UNNotification*)notification withCompletionHandler:(void(^)(UNNotificationPresentationOptions))completion{NSString *owner=notification.request.content.userInfo[@"mizarLocalOwner"];if([owner isKindOfClass:NSString.class]&&[self.owners objectForKey:owner])completion(UNNotificationPresentationOptionBanner|UNNotificationPresentationOptionList|UNNotificationPresentationOptionSound);else if([self.prior respondsToSelector:_cmd])[self.prior userNotificationCenter:center willPresentNotification:notification withCompletionHandler:completion];else completion(UNNotificationPresentationOptionNone);}
- (void)userNotificationCenter:(UNUserNotificationCenter*)center didReceiveNotificationResponse:(UNNotificationResponse*)response withCompletionHandler:(void(^)(void))completion{NSDictionary *info=response.notification.request.content.userInfo;NSString *owner=info[@"mizarLocalOwner"],*identifier=info[@"mizarLocalId"],*token=info[@"mizarLocalToken"];MizarLocalNotifications *sink=[owner isKindOfClass:NSString.class]?[self.owners objectForKey:owner]:nil;if(sink&&[identifier isKindOfClass:NSString.class]&&[token isKindOfClass:NSString.class]){dispatch_async(dispatch_get_main_queue(),^{BOOL normal=[response.actionIdentifier isEqual:UNNotificationDefaultActionIdentifier],action=[sink.actionIds[identifier]containsObject:response.actionIdentifier];if(!sink.disposed&&[sink.records[identifier]isEqual:token]&&(normal||action)){[sink.records removeObjectForKey:identifier];[sink.actionIds removeObjectForKey:identifier];NSString *category=sink.categoryIds[identifier];[sink.categoryIds removeObjectForKey:identifier];MizarChangeCategory(category,nil,nil);NSMutableDictionary *event=[@{@"id":identifier}mutableCopy];if(action)event[@"actionId"]=response.actionIdentifier;sink.click(event);}completion();});}else if([self.prior respondsToSelector:_cmd])[self.prior userNotificationCenter:center didReceiveNotificationResponse:response withCompletionHandler:completion];else completion();}
@end
@implementation MizarLocalNotifications
- (instancetype)initWithClick:(void(^)(NSDictionary*))click{if((self=[super init])){_click=[click copy];_owner=NSUUID.UUID.UUIDString.lowercaseString;_records=[NSMutableDictionary new];_pendingIds=[NSMutableSet new];_actionIds=[NSMutableDictionary new];_categoryIds=[NSMutableDictionary new];if(!MizarNotificationHub){MizarNotificationHub=[MizarNotificationDelegate new];MizarNotificationHub.owners=[NSMapTable strongToWeakObjectsMapTable];MizarNotificationHub.prior=UNUserNotificationCenter.currentNotificationCenter.delegate;UNUserNotificationCenter.currentNotificationCenter.delegate=MizarNotificationHub;}[MizarNotificationHub.owners setObject:self forKey:_owner];}return self;}
+ (BOOL)handles:(NSString*)action{return [@[@"showLocalNotification",@"cancelLocalNotification",@"createLocalNotificationChannel"]containsObject:action];}
- (NSString*)key:(NSString*)identifier{return [NSString stringWithFormat:@"mz.local.%@.%@",self.owner,identifier];}
- (void)invoke:(NSString*)action args:(NSDictionary*)args reply:(void(^)(NSDictionary*))reply{
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];});return;}
  if([action isEqual:@"createLocalNotificationChannel"]){reply(MizarNotificationFailure(@"UNSUPPORTED"));return;}
  NSArray *allowed=[action isEqual:@"showLocalNotification"]?@[@"id",@"title",@"body",@"actions",@"channelId"]:@[@"id"];NSString *identifier=args[@"id"];
  if(![identifier isKindOfClass:NSString.class]||[identifier rangeOfString:@"^[A-Za-z0-9_.-]{1,64}$" options:NSRegularExpressionSearch].location==NSNotFound){reply(MizarNotificationFailure(@"INVALID_ARGUMENT"));return;}
  for(NSString *field in args)if(![allowed containsObject:field]){reply(MizarNotificationFailure(@"INVALID_ARGUMENT"));return;}
  UNUserNotificationCenter *center=UNUserNotificationCenter.currentNotificationCenter;NSString *key=[self key:identifier];
  if([action isEqual:@"cancelLocalNotification"]){[self.records removeObjectForKey:identifier];[self.actionIds removeObjectForKey:identifier];NSString *category=self.categoryIds[identifier];[self.categoryIds removeObjectForKey:identifier];MizarChangeCategory(category,nil,nil);[center removePendingNotificationRequestsWithIdentifiers:@[key]];[center removeDeliveredNotificationsWithIdentifiers:@[key]];reply(@{@"data":NSNull.null});return;}
  NSString *title=args[@"title"],*body=args[@"body"]?:@"";
  if(self.disposed){reply(MizarNotificationFailure(@"CANCELLED"));return;}
  if(![title isKindOfClass:NSString.class]||!title.length||title.length>100||![body isKindOfClass:NSString.class]||body.length>512){reply(MizarNotificationFailure(@"INVALID_ARGUMENT"));return;}
  if(args[@"channelId"]){reply(MizarNotificationFailure(@"UNSUPPORTED"));return;}
  NSArray *buttons=args[@"actions"]?:@[];if(![buttons isKindOfClass:NSArray.class]||buttons.count>2){reply(MizarNotificationFailure(@"INVALID_ARGUMENT"));return;}NSMutableArray<UNNotificationAction*> *actions=[NSMutableArray new];NSMutableSet *actionIds=[NSMutableSet new];for(NSDictionary *button in buttons){if(![button isKindOfClass:NSDictionary.class]||button.count!=2||![button[@"id"]isKindOfClass:NSString.class]||[button[@"id"]rangeOfString:@"^[A-Za-z0-9_.-]{1,64}$" options:NSRegularExpressionSearch].location==NSNotFound||[actionIds containsObject:button[@"id"]]||![button[@"title"]isKindOfClass:NSString.class]||![button[@"title"]length]||[button[@"title"]length]>40){reply(MizarNotificationFailure(@"INVALID_ARGUMENT"));return;}[actionIds addObject:button[@"id"]];[actions addObject:[UNNotificationAction actionWithIdentifier:button[@"id"] title:button[@"title"] options:UNNotificationActionOptionForeground]];}
  if([self.pendingIds containsObject:identifier]||!self.records[identifier]&&self.records.count>=32){reply(MizarNotificationFailure(@"RESOURCE_EXHAUSTED"));return;}
  NSString *token=NSUUID.UUID.UUIDString;self.records[identifier]=token;self.actionIds[identifier]=actionIds;[self.pendingIds addObject:identifier];NSString *previous=self.categoryIds[identifier];[self.categoryIds removeObjectForKey:identifier];MizarChangeCategory(previous,nil,nil);
  [center getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings){dispatch_async(dispatch_get_main_queue(),^{
    if(self.disposed||![self.records[identifier]isEqual:token]){[self.pendingIds removeObject:identifier];reply(MizarNotificationFailure(@"CANCELLED"));return;}
    if(settings.authorizationStatus!=UNAuthorizationStatusAuthorized&&settings.authorizationStatus!=UNAuthorizationStatusProvisional){[self.pendingIds removeObject:identifier];[self.records removeObjectForKey:identifier];[self.actionIds removeObjectForKey:identifier];reply(MizarNotificationFailure(@"PERMISSION_DENIED"));return;}
    UNMutableNotificationContent *content=[UNMutableNotificationContent new];content.title=title;content.body=body;content.sound=UNNotificationSound.defaultSound;content.userInfo=@{@"mizarLocalOwner":self.owner,@"mizarLocalId":identifier,@"mizarLocalToken":token};
    NSString *category=actions.count?[key stringByAppendingFormat:@".%@",token]:nil;UNNotificationCategory *definition=category?[UNNotificationCategory categoryWithIdentifier:category actions:actions intentIdentifiers:@[] options:UNNotificationCategoryOptionNone]:nil;if(category){content.categoryIdentifier=category;self.categoryIds[identifier]=category;}
    MizarChangeCategory(category,definition,^{
    if(self.disposed||![self.records[identifier]isEqual:token]){[self.pendingIds removeObject:identifier];MizarChangeCategory(category,nil,nil);reply(MizarNotificationFailure(@"CANCELLED"));return;}
    [UNUserNotificationCenter.currentNotificationCenter addNotificationRequest:[UNNotificationRequest requestWithIdentifier:key content:content trigger:nil] withCompletionHandler:^(NSError *error){dispatch_async(dispatch_get_main_queue(),^{
      [self.pendingIds removeObject:identifier];
      if(self.disposed||![self.records[identifier]isEqual:token]){ // Explicit cancel keeps the OS request removed after the original add callback.
        MizarChangeCategory(category,nil,nil);if([self.categoryIds[identifier]isEqual:category])[self.categoryIds removeObjectForKey:identifier];
        if(!self.records[identifier]){[UNUserNotificationCenter.currentNotificationCenter removePendingNotificationRequestsWithIdentifiers:@[key]];[UNUserNotificationCenter.currentNotificationCenter removeDeliveredNotificationsWithIdentifiers:@[key]];}
        reply(MizarNotificationFailure(@"CANCELLED"));return;
      }
      if(error){[self.records removeObjectForKey:identifier];[self.actionIds removeObjectForKey:identifier];MizarChangeCategory(category,nil,nil);[self.categoryIds removeObjectForKey:identifier];reply(MizarNotificationFailure(@"SYSTEM_ERROR"));}else reply(@{@"data":@{@"id":identifier,@"posted":@YES}});
    });}];
    });
  });}];
}
- (void)dispose{self.disposed=YES;[MizarNotificationHub.owners removeObjectForKey:self.owner];NSMutableArray *ids=[NSMutableArray new];for(NSString *identifier in self.records)[ids addObject:[self key:identifier]];[UNUserNotificationCenter.currentNotificationCenter removePendingNotificationRequestsWithIdentifiers:ids];[UNUserNotificationCenter.currentNotificationCenter removeDeliveredNotificationsWithIdentifiers:ids];for(NSString *category in self.categoryIds.allValues)MizarChangeCategory(category,nil,nil);[self.records removeAllObjects];[self.actionIds removeAllObjects];[self.categoryIds removeAllObjects];}
@end
