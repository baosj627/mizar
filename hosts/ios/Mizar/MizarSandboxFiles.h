#import <Foundation/Foundation.h>

@interface MizarSandboxFiles : NSObject
+ (BOOL)validNamespace:(id)value;
+ (BOOL)handles:(NSString *)action;
+ (NSArray<NSString *> *)operations;
+ (void)invoke:(NSString *)action args:(NSDictionary *)args disposed:(BOOL (^)(void))disposed reply:(void (^)(NSDictionary *))reply;
@end
