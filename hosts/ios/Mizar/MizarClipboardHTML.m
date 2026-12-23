#import "MizarClipboardHTML.h"
#import <UIKit/UIKit.h>
#include <math.h>

static NSUInteger CHRunning = 0; // Main-thread-only physical OS calls, across owners.
static NSDictionary *CHError(NSString *code) { return @{@"data":NSNull.null,@"error":@{@"code":code,@"message":@"The OS raw HTML clipboard operation did not complete."}}; }
static void CHReply(void(^reply)(NSDictionary *), NSDictionary *value) { @try { if(reply)reply(value); } @catch(__unused NSException *ignored) {} }
static BOOL CHMaximum(id value) { return [value isKindOfClass:NSNumber.class]&&CFGetTypeID((__bridge CFTypeRef)value)!=CFBooleanGetTypeID()&&isfinite([value doubleValue])&&[value doubleValue]==[value unsignedLongLongValue]&&[value unsignedLongLongValue]>=1&&[value unsignedLongLongValue]<=65536; }
@interface MizarClipboardHTML()
@property(nonatomic,copy) BOOL(^foreground)(void);
@property(nonatomic,assign) BOOL disposed;
@end
@implementation MizarClipboardHTML
+ (BOOL)handles:(NSString *)action { return [@[@"getClipboardHTML",@"setClipboardHTML"] containsObject:action]; }
- (instancetype)initWithForeground:(BOOL(^)(void))foreground { if((self=[super init]))self.foreground=foreground; return self; }
- (BOOL)active { return !self.disposed&&self.foreground&&self.foreground(); }
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void(^)(NSDictionary *))reply {
  if(!NSThread.isMainThread) { dispatch_async(dispatch_get_main_queue(),^{[self invoke:action args:args reply:reply];}); return; }
  BOOL entered=NO; NSDictionary *envelope=nil;
  @try {
    if(![self active]) { CHReply(reply,CHError(@"CANCELLED")); return; }
    if(![MizarClipboardHTML handles:action]) { CHReply(reply,CHError(@"UNSUPPORTED")); return; }
    if(![args isKindOfClass:NSDictionary.class]) { CHReply(reply,CHError(@"INVALID_ARGUMENT")); return; }
    BOOL write=[action isEqual:@"setClipboardHTML"]; NSArray *allowed=write?@[@"html",@"text"]:@[@"maxBytes"];
    for(NSString *key in args)if(![allowed containsObject:key]) { CHReply(reply,CHError(@"INVALID_ARGUMENT")); return; }
    NSUInteger maximum=65536; NSData *html=nil,*text=nil;
    if(write) {
      if(args.count!=2||![args[@"html"] isKindOfClass:NSString.class]||![args[@"text"] isKindOfClass:NSString.class]) { CHReply(reply,CHError(@"INVALID_ARGUMENT")); return; }
      if([args[@"html"] length]>65536||[args[@"text"] length]>65536) { CHReply(reply,CHError(@"RESOURCE_EXHAUSTED")); return; }
      html=[args[@"html"] dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO];text=[args[@"text"] dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO];
      if(!html||!text) { CHReply(reply,CHError(@"INVALID_ARGUMENT")); return; }
      if(html.length+text.length>65536) { CHReply(reply,CHError(@"RESOURCE_EXHAUSTED")); return; }
    } else if(args[@"maxBytes"]) { if(!CHMaximum(args[@"maxBytes"])) { CHReply(reply,CHError(@"INVALID_ARGUMENT")); return; } maximum=[args[@"maxBytes"] unsignedIntegerValue]; }
    if(CHRunning>=4) { CHReply(reply,CHError(@"RESOURCE_EXHAUSTED")); return; } CHRunning++;entered=YES;
    UIPasteboard *board=UIPasteboard.generalPasteboard;
    if(write) {
      // One item and one mutation: plain fallback cannot come from another
      // pasteboard record. Preserve normal OS clipboard/Handoff policy.
      [board setItems:@[@{@"public.html":html,@"public.utf8-plain-text":text}] options:@{}];
      envelope=[self active]?@{@"data":@{@"written":@YES,@"source":@"ios-pasteboard"}}:CHError(@"CANCELLED");
    } else {
      NSIndexSet *first=[NSIndexSet indexSetWithIndex:0];
      if(![board containsPasteboardTypes:@[@"public.html"] inItemSet:first]) envelope=@{@"data":@{@"html":NSNull.null,@"source":@"ios-pasteboard"}};
      else {
        NSArray<NSData *> *values=[board dataForPasteboardType:@"public.html" inItemSet:first];NSData *data=values.count==1?values[0]:nil;
        if(![data isKindOfClass:NSData.class]) envelope=CHError(@"SYSTEM_ERROR");
        else if(data.length>maximum) envelope=CHError(@"RESOURCE_EXHAUSTED");
        else { NSString *value=[[NSString alloc]initWithData:data encoding:NSUTF8StringEncoding];envelope=value?@{@"data":@{@"html":value,@"source":@"ios-pasteboard"}}:CHError(@"SYSTEM_ERROR"); }
      }
      if(![self active])envelope=CHError(@"CANCELLED");
    }
  } @catch(__unused NSException *failure) { envelope=CHError(@"SYSTEM_ERROR"); }
  @finally { if(entered)CHRunning--; } // OS call actually returned; no logical timeout refund.
  CHReply(reply,envelope?:CHError(@"SYSTEM_ERROR"));
}
- (void)dispose { self.disposed=YES; } // Never erase or replay a clip after owner retirement.
@end
