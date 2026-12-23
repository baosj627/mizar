#import <Foundation/Foundation.h>
@interface MizarPermissions : NSObject
- (NSDictionary *)capabilities;
- (void)permission:(NSString *)name request:(BOOL)request callback:(void (^)(NSDictionary *))callback;
- (void)dispose;
@end
