#import <UIKit/UIKit.h>
@interface MizarScreenReaderEvents:NSObject
+ (NSArray<NSString *> *)operations;
- (instancetype)initWithEmit:(void(^)(NSDictionary *))emit;
- (BOOL)available;
- (void)invoke:(NSString *)action arguments:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
@end
