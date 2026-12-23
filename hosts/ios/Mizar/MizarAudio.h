#import <Foundation/Foundation.h>
#import "MizarImageProcessor.h"

NS_ASSUME_NONNULL_BEGIN
/** Actual AVAudioPlayer/AVAudioRecorder owners; microphone is requested only by recordStart. */
@interface MizarAudio : NSObject
+ (NSArray<NSString *> *)operations;
+ (BOOL)handles:(NSString *)action;
- (instancetype)initWithFiles:(id<MizarImageFiles>)files foreground:(BOOL (^)(void))foreground events:(void (^)(NSDictionary *))events;
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply;
- (void)background;
- (void)dispose;
@end
NS_ASSUME_NONNULL_END
