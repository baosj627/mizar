#import <Foundation/Foundation.h>
@interface MizarPermissionPolicy : NSObject
+ (NSArray<NSString *> *)names;
+ (BOOL)supported:(NSString *)name major:(NSInteger)major;
+ (NSString *)usageKey:(NSString *)name major:(NSInteger)major;
+ (BOOL)requestSupported:(NSString *)name major:(NSInteger)major info:(NSDictionary *)info;
+ (NSDictionary *)permissionInfo:(NSString *)name status:(NSString *)status major:(NSInteger)major info:(NSDictionary *)info;
+ (NSString *)status:(NSString *)name authorization:(NSInteger)value major:(NSInteger)major reducedAccuracy:(BOOL)reduced;
+ (BOOL)bluetoothShouldEndForState:(NSInteger)state authorization:(NSInteger)authorization;
@end
