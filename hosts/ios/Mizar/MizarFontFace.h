#import <Foundation/Foundation.h>
@protocol MizarFontFiles <NSObject>
- (NSDictionary *)fontAcquireFile:(NSString *)identifier;
- (BOOL)fontReleaseLease:(NSString *)token;
@end
@interface MizarFontFace:NSObject
- (instancetype)initWithFiles:(id<MizarFontFiles>)files active:(BOOL(^)(void))active;
+ (BOOL)handles:(NSString *)action;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply;
- (void)dispose;
@end
