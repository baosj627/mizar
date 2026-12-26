#import "MizarImageProcessor.h"
#import "../MizarModules.h"
#import <UIKit/UIKit.h>
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <unistd.h>
@import ImageIO;
@import UniformTypeIdentifiers;
#if MIZAR_MODULE_SCAN
@import Vision;
#endif
@import Photos;
@import CoreText;
#if MIZAR_MODULE_IMAGE_PROCESSING && MIZAR_RUST_IMAGE
#import "../../../plugins/image-processing/native/ios/MizarRustImage.h"
#endif

static const unsigned long long MizarProcessedImageLimit = 50ULL * 1024 * 1024;
static BOOL MizarImageSlot = NO; // main queue only; retained until actual worker completion
static NSDictionary *ImageFailure(NSString *code, NSString *message) { return @{@"data":NSNull.null, @"error":@{@"code":code, @"message":message}}; }
static void ImageDeliver(void (^reply)(NSDictionary *), NSDictionary *value) { @try { if (reply) reply(value); } @catch (NSException *exception) {} }
static BOOL ImageInteger(id value, NSInteger minimum, NSInteger maximum) {
  return [value isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)value) != CFBooleanGetTypeID() && isfinite([value doubleValue]) && [value doubleValue] == [value integerValue] && [value integerValue] >= minimum && [value integerValue] <= maximum;
}
static BOOL ImageIdentifier(id value) { return [value isKindOfClass:NSString.class] && [value length] && [value length] <= 256; }
static NSError *ImageError(NSString *code, NSString *message) { return [NSError errorWithDomain:code code:1 userInfo:@{NSLocalizedDescriptionKey:message}]; }
static BOOL ImageDimensions(size_t width, size_t height, NSError **error) {
  if (!width || !height) { *error = ImageError(@"MEDIA_ERROR", @"Invalid image dimensions."); return NO; }
  if (width > 8192 || height > 8192 || width * height > 24000000) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Images are limited to 8192 per edge and 24 MP."); return NO; } return YES;
}
static BOOL ImageKeys(id value, NSArray<NSString *> *allowed) {
  if (![value isKindOfClass:NSDictionary.class]) return NO;
  for (id key in value) if (![allowed containsObject:key]) return NO; return YES;
}
static BOOL ImageCoordinate(id value, double minimum, double maximum) {
  return [value isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)value) != CFBooleanGetTypeID() && isfinite([value doubleValue]) && [value doubleValue] >= minimum && [value doubleValue] <= maximum;
}
#if MIZAR_MODULE_IMAGE_PROCESSING
static BOOL ImageColor(id value) {
  if (![value isKindOfClass:NSString.class] || ([value length] != 7 && [value length] != 9) || ![value hasPrefix:@"#"]) return NO;
  return [[value substringFromIndex:1] rangeOfCharacterFromSet:[NSCharacterSet characterSetWithCharactersInString:@"0123456789abcdefABCDEF"].invertedSet].location == NSNotFound;
}
static void ImageApplyColor(CGContextRef context, NSString *value, BOOL stroke) {
  unsigned long rgba = strtoul(value.UTF8String + 1, NULL, 16); if (value.length == 7) rgba = (rgba << 8) | 255;
  CGFloat r = ((rgba >> 24) & 255) / 255.0, g = ((rgba >> 16) & 255) / 255.0, b = ((rgba >> 8) & 255) / 255.0, a = (rgba & 255) / 255.0;
  if (stroke) CGContextSetRGBStrokeColor(context, r, g, b, a); else CGContextSetRGBFillColor(context, r, g, b, a);
}
#endif
static BOOL ImageCompositionText(id value) {
  if (![value isKindOfClass:NSString.class] || ![value length] || [value length] > 1024 || [value lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > 4096) return NO;
  NSString *text = value;
  for (NSUInteger index = 0; index < text.length; index++) {
    unichar unit = [text characterAtIndex:index];
    if (unit < 32 || (unit >= 127 && unit <= 159) || unit == 0x2028 || unit == 0x2029) return NO;
    if (CFStringIsSurrogateHighCharacter(unit)) { if (++index >= text.length || !CFStringIsSurrogateLowCharacter([text characterAtIndex:index])) return NO; }
    else if (CFStringIsSurrogateLowCharacter(unit)) return NO;
  }
  return YES;
}
#if MIZAR_MODULE_IMAGE_PROCESSING
static BOOL ImageCompositionAffine(id value) {
  if (value == nil) return YES;
  if (![value isKindOfClass:NSArray.class] || [value count] != 6) return NO;
  for (NSUInteger index = 0; index < 6; index++) if (!ImageCoordinate(value[index], index < 4 ? -16 : -8192, index < 4 ? 16 : 8192)) return NO;
  return YES;
}
static NSDictionary *ImageCompositionStroke(id value) {
  if (!ImageKeys(value, @[@"lineCap", @"lineJoin", @"miterLimit", @"lineDash", @"dashOffset"])) return nil;
  NSDictionary *raw = value; NSString *cap = raw[@"lineCap"] ?: @"round", *join = raw[@"lineJoin"] ?: @"round";
  NSNumber *miter = raw[@"miterLimit"] ?: @10, *offset = raw[@"dashOffset"] ?: @0;
  if (![@[@"butt", @"round", @"square"] containsObject:cap] || ![@[@"miter", @"round", @"bevel"] containsObject:join] || !ImageCoordinate(miter, 1, 64) || !ImageCoordinate(offset, -8192, 8192)) return nil;
  NSArray *dash = raw[@"lineDash"] ?: @[]; if (![dash isKindOfClass:NSArray.class] || dash.count > 16) return nil; NSMutableArray *copy = [NSMutableArray array]; BOOL positive = NO;
  for (id entry in dash) { if (!ImageCoordinate(entry, 0, 1024)) return nil; positive = positive || [entry doubleValue] > 0; [copy addObject:entry]; }
  if (dash.count && !positive) return nil;
  return @{@"lineCap":cap, @"lineJoin":join, @"miterLimit":miter, @"lineDash":[copy copy], @"dashOffset":offset};
}
static void ImageApplyStroke(CGContextRef context, NSDictionary *layer) {
  NSDictionary *style = layer[@"strokeStyle"]; NSString *cap = style[@"lineCap"] ?: @"round", *join = style[@"lineJoin"] ?: @"round";
  CGContextSetLineWidth(context, [layer[@"lineWidth"] doubleValue]);
  CGContextSetLineCap(context, [cap isEqual:@"round"] ? kCGLineCapRound : [cap isEqual:@"butt"] ? kCGLineCapButt : kCGLineCapSquare);
  CGContextSetLineJoin(context, [join isEqual:@"round"] ? kCGLineJoinRound : [join isEqual:@"miter"] ? kCGLineJoinMiter : kCGLineJoinBevel);
  if (style) {
    CGContextSetMiterLimit(context, [style[@"miterLimit"] doubleValue]); NSArray *dash = style[@"lineDash"]; CGFloat lengths[32]; NSUInteger count = dash.count % 2 == 0 ? dash.count : dash.count * 2;
    for (NSUInteger index = 0; index < count; index++) lengths[index] = [dash[index % dash.count] doubleValue];
    CGContextSetLineDash(context, [style[@"dashOffset"] doubleValue], count ? lengths : NULL, count);
  }
}
static void ImageDrawText(CGContextRef context, NSDictionary *layer) {
  CGFloat size = [layer[@"fontSize"] doubleValue], x = [layer[@"x"] doubleValue], y = [layer[@"y"] doubleValue], width = [layer[@"width"] doubleValue];
  // UIKit's private .SFUI-* fontName is not a public CoreText font selector.
  // A named lookup can silently substitute Times New Roman on the simulator.
  CTFontRef font = CTFontCreateUIFontForLanguage(kCTFontUIFontSystem, size, NULL);
  if (!font) @throw [NSException exceptionWithName:@"ImageTextFont" reason:@"System font unavailable" userInfo:nil];
  CTLineRef line = NULL;
  @try {
    NSAttributedString *string = [[NSAttributedString alloc] initWithString:layer[@"text"] attributes:@{(__bridge id)kCTFontAttributeName:(__bridge id)font, (__bridge id)kCTForegroundColorFromContextAttributeName:@YES}];
    line = CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)string);
    if (!line) @throw [NSException exceptionWithName:@"ImageTextLine" reason:@"System text unavailable" userInfo:nil];
    CGFloat ascent = 0; double advance = CTLineGetTypographicBounds(line, &ascent, NULL, NULL);
    NSString *align = layer[@"align"]; if ([align isEqual:@"center"]) x += (width - advance) / 2; else if ([align isEqual:@"right"]) x += width - advance;
    CGContextClipToRect(context, CGRectMake([layer[@"x"] doubleValue], y, width, [layer[@"height"] doubleValue]));
    ImageApplyColor(context, layer[@"color"], NO); CGContextSetTextMatrix(context, CGAffineTransformMakeScale(1, -1)); CGContextSetTextPosition(context, x, y + ascent);
    CTLineDraw(line, context);
  } @finally { if (line) CFRelease(line); CFRelease(font); }
}
#endif
static NSDictionary *ImageMeasureText(NSDictionary *args) {
  CGFloat size = [args[@"fontSize"] doubleValue]; CTFontRef font = CTFontCreateUIFontForLanguage(kCTFontUIFontSystem, size, NULL);
  if (!font) @throw [NSException exceptionWithName:@"ImageTextFont" reason:@"System font unavailable" userInfo:nil];
  CTLineRef line = NULL;
  @try {
    NSAttributedString *string = [[NSAttributedString alloc] initWithString:args[@"text"] attributes:@{(__bridge id)kCTFontAttributeName:(__bridge id)font}];
    line = CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)string);
    if (!line) @throw [NSException exceptionWithName:@"ImageTextLine" reason:@"System text unavailable" userInfo:nil];
    CGFloat ascent = 0, descent = 0; double width = CTLineGetTypographicBounds(line, &ascent, &descent, NULL);
    if (!isfinite(width) || width < 0 || width > 1048576 || !isfinite(ascent) || ascent < 0 || ascent > 1048576 || !isfinite(descent) || descent < 0 || descent > 1048576) @throw [NSException exceptionWithName:@"ImageTextMetrics" reason:@"Invalid real text metrics" userInfo:nil];
    return @{@"width":@(width), @"ascent":@(ascent), @"descent":@(descent), @"fontSize":args[@"fontSize"], @"fontFamily":@"system", @"coordinateSpace":@"image-pixels", @"source":@"ios-coretext"};
  } @finally { if (line) CFRelease(line); CFRelease(font); }
}
#if MIZAR_MODULE_IMAGE_PROCESSING
static NSDictionary *ImageComposition(NSDictionary *args, NSError **error) {
  *error = ImageError(@"INVALID_ARGUMENT", @"Invalid composition options.");
  if (!ImageKeys(args, @[@"width", @"height", @"background", @"format", @"quality", @"layers", @"timeout", @"requestId"])) return nil;
  NSNumber *width = args[@"width"], *height = args[@"height"], *quality = args[@"quality"] ?: @80, *timeout = args[@"timeout"] ?: @30000;
  NSString *format = args[@"format"] ?: @"png", *background = args[@"background"] ?: @"#00000000";
  if (!ImageInteger(width, 1, 4096) || !ImageInteger(height, 1, 4096) || !ImageInteger(quality, 1, 100) || !ImageInteger(timeout, 1, 600000) || ![@[@"png", @"jpeg"] containsObject:format] || !ImageColor(background)) return nil;
  if (width.longLongValue * height.longLongValue > 8000000) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Composition exceeds 8 MP."); return nil; }
  NSArray *layers = args[@"layers"]; if (![layers isKindOfClass:NSArray.class] || !layers.count || layers.count > 64) return nil;
  NSMutableArray *normalized = [NSMutableArray array]; NSUInteger images = 0, count = 0, commandCount = 0;
  for (NSDictionary *layer in layers) {
    if (![layer isKindOfClass:NSDictionary.class]) return nil;
    NSString *type = layer[@"type"];
    if (!ImageCompositionAffine(layer[@"transform"])) return nil;
    if (layer[@"opacity"] != nil && !ImageCoordinate(layer[@"opacity"], 0, 1)) return nil;
    NSMutableDictionary *item = nil;
    if ([type isEqual:@"path"]) {
      if (!ImageKeys(layer, @[@"type", @"points", @"color", @"lineWidth", @"transform", @"opacity", @"strokeStyle"]) || !ImageColor(layer[@"color"]) || !ImageCoordinate(layer[@"lineWidth"], 0.5, 64)) return nil;
      NSArray *points = layer[@"points"]; if (![points isKindOfClass:NSArray.class] || !points.count || points.count > 1024) return nil;
      count += points.count; if (count > 4096) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Composition exceeds 4096 points."); return nil; }
      NSMutableArray *copied = [NSMutableArray array];
      for (NSDictionary *point in points) {
        if (!ImageKeys(point, @[@"x", @"y"]) || !ImageCoordinate(point[@"x"], 0, width.doubleValue) || !ImageCoordinate(point[@"y"], 0, height.doubleValue)) return nil;
        [copied addObject:@{@"x":point[@"x"], @"y":point[@"y"]}];
      }
      item = [@{@"type":@"path", @"points":[copied copy], @"color":[layer[@"color"] copy], @"lineWidth":layer[@"lineWidth"]} mutableCopy];
    }
#if MIZAR_RUST_IMAGE
    else if ([type isEqual:@"qrMatrix"]) {
      if (!ImageKeys(layer, @[@"type", @"cells", @"modules", @"size", @"x", @"y"]) ||
          !ImageInteger(layer[@"modules"], 1, 185)) return nil;
      NSInteger modules = [layer[@"modules"] integerValue];
      if (!ImageInteger(layer[@"size"], MAX(16, modules), 1024)) return nil;
      NSInteger size = [layer[@"size"] integerValue];
      NSString *cells = layer[@"cells"];
      if (!ImageInteger(layer[@"x"], 0, width.integerValue - size) ||
          !ImageInteger(layer[@"y"], 0, height.integerValue - size) ||
          ![cells isKindOfClass:NSString.class] || cells.length != (NSUInteger)(modules * modules) ||
          [cells rangeOfCharacterFromSet:[NSCharacterSet characterSetWithCharactersInString:@"01"].invertedSet].location != NSNotFound) return nil;
      if (++images > 8) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Composition exceeds 8 image placements."); return nil; }
      item = [@{@"type":@"qrMatrix", @"cells":[cells copy], @"modules":@(modules), @"size":@(size),
                @"x":layer[@"x"], @"y":layer[@"y"]} mutableCopy];
    }
#endif
    else if ([type isEqual:@"pathCommands"]) {
      if (!ImageKeys(layer, @[@"type", @"commands", @"color", @"lineWidth", @"transform", @"fillRule", @"opacity", @"strokeStyle"]) || !ImageColor(layer[@"color"]) || !ImageCoordinate(layer[@"lineWidth"], 0.5, 64) || (layer[@"fillRule"] != nil && ![@[@"nonzero", @"evenodd"] containsObject:layer[@"fillRule"]])) return nil;
      NSArray *commands = layer[@"commands"]; if (![commands isKindOfClass:NSArray.class] || !commands.count || commands.count > 256) return nil;
      commandCount += commands.count; if (commandCount > 1024) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Composition exceeds 1024 curve commands."); return nil; }
      NSMutableArray *copied = [NSMutableArray array]; NSUInteger index = 0, contours = 0; BOOL closed = NO;
      for (NSDictionary *command in commands) {
        if (![command isKindOfClass:NSDictionary.class]) return nil; NSString *op = command[@"op"]; NSArray *coordinates = nil;
        if ([op isEqual:@"M"] || [op isEqual:@"L"]) coordinates = @[@"x", @"y"];
        else if ([op isEqual:@"Q"]) coordinates = @[@"cpx", @"cpy", @"x", @"y"];
        else if ([op isEqual:@"C"]) coordinates = @[@"cp1x", @"cp1y", @"cp2x", @"cp2y", @"x", @"y"];
        else if ([op isEqual:@"Z"]) coordinates = @[]; else return nil;
        if ((index == 0 && ![op isEqual:@"M"]) || (closed && ![op isEqual:@"M"])) return nil;
        if ([op isEqual:@"M"]) { if (++contours > 16) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Composition exceeds 16 contours per layer."); return nil; } closed = NO; }
        else if ([op isEqual:@"Z"]) closed = YES;
        NSArray *keys = [@[@"op"] arrayByAddingObjectsFromArray:coordinates]; if (!ImageKeys(command, keys)) return nil;
        NSMutableDictionary *entry = [@{@"op":[op copy]} mutableCopy]; NSUInteger coordinateIndex = 0;
        for (NSString *key in coordinates) { if (!ImageCoordinate(command[key], 0, coordinateIndex++ % 2 == 0 ? width.doubleValue : height.doubleValue)) return nil; entry[key] = command[key]; }
        count += coordinates.count / 2; if (count > 4096) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Composition exceeds 4096 anchors and controls."); return nil; }
        [copied addObject:[entry copy]]; index++;
      }
      item = [@{@"type":@"pathCommands", @"commands":[copied copy], @"color":[layer[@"color"] copy], @"lineWidth":layer[@"lineWidth"]} mutableCopy];
      if (layer[@"fillRule"] != nil) item[@"fillRule"] = [layer[@"fillRule"] copy];
    } else if ([type isEqual:@"rect"] || [type isEqual:@"image"] || [type isEqual:@"text"]) {
      BOOL isImage = [type isEqual:@"image"];
      if (!ImageKeys(layer, isImage ? @[@"type", @"x", @"y", @"width", @"height", @"fileId", @"fit", @"transform", @"opacity"] : [type isEqual:@"text"] ? @[@"type", @"text", @"x", @"y", @"width", @"height", @"fontSize", @"color", @"align", @"fontFamily", @"transform", @"opacity"] : @[@"type", @"x", @"y", @"width", @"height", @"color", @"transform", @"opacity"])) return nil;
      if (!ImageCoordinate(layer[@"x"], 0, width.doubleValue) || !ImageCoordinate(layer[@"y"], 0, height.doubleValue) || !ImageCoordinate(layer[@"width"], 0, 4096) || !ImageCoordinate(layer[@"height"], 0, 4096)) return nil;
      double x = [layer[@"x"] doubleValue], y = [layer[@"y"] doubleValue], w = [layer[@"width"] doubleValue], h = [layer[@"height"] doubleValue];
      NSArray *turn = layer[@"transform"];
      BOOL quarterTurn = isImage && [layer[@"fit"] isEqual:@"stretch"] && x == 0 && y == 0 && w == height.doubleValue && h == width.doubleValue && turn &&
        (([turn[0] doubleValue] == 0 && [turn[1] doubleValue] == 1 && [turn[2] doubleValue] == -1 && [turn[3] doubleValue] == 0 && [turn[4] doubleValue] == h && [turn[5] doubleValue] == 0) ||
         ([turn[0] doubleValue] == 0 && [turn[1] doubleValue] == -1 && [turn[2] doubleValue] == 1 && [turn[3] doubleValue] == 0 && [turn[4] doubleValue] == 0 && [turn[5] doubleValue] == w));
      if (w <= 0 || h <= 0 || (!quarterTurn && (x + w > width.doubleValue || y + h > height.doubleValue))) return nil;
      item = [@{@"type":[type copy], @"x":@(x), @"y":@(y), @"width":@(w), @"height":@(h)} mutableCopy];
      if (isImage) {
        if (++images > 8) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Composition exceeds 8 image placements."); return nil; }
        NSString *fit = layer[@"fit"] ?: @"contain";
        if (!ImageIdentifier(layer[@"fileId"]) || ![@[@"contain", @"cover", @"stretch"] containsObject:fit]) return nil;
        item[@"fileId"] = [layer[@"fileId"] copy]; item[@"fit"] = [fit copy];
      } else {
        if (!ImageColor(layer[@"color"])) return nil; item[@"color"] = [layer[@"color"] copy];
        if ([type isEqual:@"text"]) {
          NSString *align = layer[@"align"] ?: @"left", *family = layer[@"fontFamily"] ?: @"system";
          if (!ImageCompositionText(layer[@"text"]) || !ImageCoordinate(layer[@"fontSize"], 1, 256) || ![@[@"left", @"center", @"right"] containsObject:align] || ![family isEqual:@"system"]) return nil;
          item[@"text"] = [layer[@"text"] copy]; item[@"fontSize"] = layer[@"fontSize"]; item[@"align"] = [align copy]; item[@"fontFamily"] = @"system";
        }
      }
    } else return nil;
    if (layer[@"transform"]) item[@"transform"] = [layer[@"transform"] copy];
    if (layer[@"opacity"] != nil) item[@"opacity"] = layer[@"opacity"];
    if (layer[@"strokeStyle"] != nil) { NSDictionary *stroke = ImageCompositionStroke(layer[@"strokeStyle"]); if (!stroke) return nil; item[@"strokeStyle"] = stroke; }
    [normalized addObject:[item copy]];
  }
  *error = nil;
  return @{@"requestId":[args[@"requestId"] copy], @"width":width, @"height":height, @"format":[format copy], @"quality":quality, @"timeout":timeout, @"background":[background copy], @"layers":[normalized copy]};
}
#endif
@interface MizarProcessImageTask : NSObject
@property(nonatomic, strong) id<MizarImageFiles> files;
@property(nonatomic, copy) NSString *identifier;
@property(nonatomic, copy) NSString *sourceId;
@property(nonatomic, copy) NSString *resourceId;
@property(nonatomic, copy) NSString *action;
@property(nonatomic, copy) NSString *cancelCode;
@property(nonatomic, copy) NSDictionary *args;
@property(nonatomic, strong) NSURL *source;
@property(nonatomic, copy) NSDictionary<NSString *, NSURL *> *sources;
@property(nonatomic, assign) NSTimeInterval deadline;
@property(nonatomic, strong) NSURL *output;
@property(nonatomic, strong) NSTimer *timer;
@property(nonatomic, copy) void (^reply)(NSDictionary *);
@property(atomic, assign) BOOL terminal;
@property(nonatomic, assign) BOOL reserved;
@property(nonatomic, copy) BOOL (^externalCancelled)(void);
- (BOOL)check:(NSError **)error;
@end
@implementation MizarProcessImageTask
- (BOOL)check:(NSError **)error {
  if (self.terminal || (self.externalCancelled && self.externalCancelled())) { *error = ImageError(@"CANCELLED", @"Image processing cancelled."); return NO; }
  if (self.deadline && NSProcessInfo.processInfo.systemUptime >= self.deadline) { *error = ImageError(@"TIMEOUT", @"Image processing timed out."); return NO; } return YES;
}
@end

static BOOL ImageRead(FILE *input, unsigned long long offset, void *bytes, size_t count) { return fseeko(input, (off_t)offset, SEEK_SET) == 0 && fread(bytes, 1, count, input) == count; }
static uint32_t ImageU32(const unsigned char *bytes) { return ((uint32_t)bytes[0] << 24) | ((uint32_t)bytes[1] << 16) | ((uint32_t)bytes[2] << 8) | bytes[3]; }
static NSString *ImageContainerAtURL(MizarProcessImageTask *task, NSURL *url, unsigned long long size, NSError **error) {
  FILE *input = fopen(url.fileSystemRepresentation, "rb"); if (!input) { *error = ImageError(@"MEDIA_ERROR", @"Input image is unavailable."); return nil; }
  NSString *mime = nil; unsigned char bytes[8];
  do {
    if (size < 8 || !ImageRead(input, 0, bytes, 8)) break;
    if (ImageU32(bytes) == 0x89504e47 && ImageU32(bytes + 4) == 0x0d0a1a0a) {
      unsigned long long offset = 8; BOOL header = NO, end = NO;
      while (offset + 12 <= size && [task check:error]) {
        if (!ImageRead(input, offset, bytes, 8)) break;
        uint32_t count = ImageU32(bytes), type = ImageU32(bytes + 4);
        if (count > size - offset - 12 || (!header && (type != 0x49484452 || count != 13))) break;
        if (type == 0x6163544c) { *error = ImageError(@"UNSUPPORTED", @"Animated images are unsupported."); break; }
        if (!header) { if (!ImageRead(input, offset + 8, bytes, 8) || !ImageDimensions(ImageU32(bytes), ImageU32(bytes + 4), error)) break; header = YES; }
        offset += count + 12; if (type == 0x49454e44) { end = count == 0; break; }
      }
      if (header && end && !*error) mime = @"image/png";
    } else if (bytes[0] == 255 && bytes[1] == 0xd8) {
      unsigned long long offset = 2; BOOL valid = NO;
      while (offset + 2 <= size && [task check:error]) {
        if (!ImageRead(input, offset, bytes, 2) || bytes[0] != 255) break;
        while (bytes[1] == 255 && offset + 3 <= size) { offset++; if (!ImageRead(input, offset, bytes, 2)) break; }
        unsigned type = bytes[1]; offset += 2;
        if (type == 0xda || type == 0xd9) { valid = YES; break; }
        if (type == 1 || (type >= 0xd0 && type <= 0xd7)) continue;
        if (!ImageRead(input, offset, bytes, 2)) break; unsigned count = ((unsigned)bytes[0] << 8) | bytes[1];
        if (count < 2 || count > size - offset) break;
        if (type == 0xe2 && count >= 6 && ImageRead(input, offset + 2, bytes, 4) && ImageU32(bytes) == 0x4d504600) { *error = ImageError(@"UNSUPPORTED", @"Multi-picture JPEG is unsupported."); break; }
        offset += count;
      }
      if (valid && !*error) mime = @"image/jpeg";
    } else *error = ImageError(@"UNSUPPORTED", @"Only static JPEG and PNG are supported.");
  } while (NO);
  fclose(input); if (!mime && !*error) *error = ImageError(@"MEDIA_ERROR", @"Malformed image container."); return mime;
}
static NSString *ImageContainer(MizarProcessImageTask *task, unsigned long long size, NSError **error) { return ImageContainerAtURL(task, task.source, size, error); }
#if MIZAR_MODULE_IMAGE_PROCESSING
typedef struct {
  FILE *file;
  unsigned long long written;
  BOOL tooLarge, failed;
  void *task; // borrowed while CGImageDestinationFinalize is on the worker stack
} MizarImageWriter;
static size_t ImageWrite(void *info, const void *buffer, size_t count) {
  MizarImageWriter *writer = info; MizarProcessImageTask *task = (__bridge MizarProcessImageTask *)writer->task;
  if (task.terminal || writer->failed || NSProcessInfo.processInfo.systemUptime >= task.deadline) return 0;
  if (count > MizarProcessedImageLimit - writer->written) { writer->tooLarge = YES; return 0; }
  size_t written = fwrite(buffer, 1, count, writer->file); writer->written += written; if (written != count) writer->failed = YES; return written;
}

#endif
@interface MizarImageProcessor ()
@property(nonatomic, weak) id<MizarImageFiles> files;
@property(nonatomic, strong) MizarProcessImageTask *pending;
@property(nonatomic, assign) BOOL disposed;
@end
@implementation MizarImageProcessor
- (instancetype)initWithFiles:(id<MizarImageFiles>)files { if ((self = [super init])) self.files = files; return self; }
#if MIZAR_MODULE_SCAN
+ (BOOL)acquireScannerImageSlot { NSAssert(NSThread.isMainThread, @"Image slot belongs to the main queue"); if (MizarImageSlot) return NO; MizarImageSlot = YES; return YES; }
+ (void)releaseScannerImageSlot { NSAssert(NSThread.isMainThread, @"Image slot belongs to the main queue"); MizarImageSlot = NO; }
+ (NSDictionary *)scanPickerImageURL:(NSURL *)url scanTypes:(NSArray<NSString *> *)scanTypes cancelled:(BOOL (^)(void))cancelled error:(NSError **)error {
  *error = nil;
  if (![url isKindOfClass:NSURL.class] || !url.isFileURL) { *error = ImageError(@"MEDIA_ERROR", @"Selected image is unavailable."); return nil; }
  NSDictionary *attributes = [NSFileManager.defaultManager attributesOfItemAtPath:url.path error:NULL];
  if (![attributes[NSFileType] isEqual:NSFileTypeRegular]) { *error = ImageError(@"MEDIA_ERROR", @"Selected image is not a regular file."); return nil; }
  MizarProcessImageTask *task = [MizarProcessImageTask new]; task.action = @"scanImage"; task.source = url;
  task.args = @{@"scanType":[scanTypes copy]}; task.externalCancelled = [cancelled copy];
  task.deadline = NSProcessInfo.processInfo.systemUptime + 30;
  // The exact existing JPEG/PNG header, 50 MiB, 8192-edge, 24 MP, working
  // memory, EXIF and Vision format checks remain authoritative. No output file.
  @try { return [[MizarImageProcessor new] process:task error:error]; }
  @catch (NSException *exception) { *error = ImageError(@"MEDIA_ERROR", @"Selected image could not be decoded."); return nil; }
}
#endif
+ (BOOL)handles:(NSString *)action {
  NSMutableArray *operations = [@[@"getImageInfo", @"saveImageToPhotosAlbum", @"measureText", @"cancelImageProcess", @"getImageCompositionCapabilities"] mutableCopy];
#if MIZAR_MODULE_IMAGE_PROCESSING
  [operations addObjectsFromArray:@[@"compressImage", @"cropImage", @"composeImage"]];
#endif
#if MIZAR_MODULE_SCAN
  [operations addObject:@"scanImage"];
#endif
  return [operations containsObject:action];
}
- (void)cancel:(MizarProcessImageTask *)task code:(NSString *)code {
  if (!task || task.terminal) return; task.terminal = YES; [task.timer invalidate]; task.timer = nil;
  if ([task.action isEqual:@"measureText"]) { task.cancelCode = code; return; } // actual worker-end reply, not early logical cancellation
  ImageDeliver(task.reply, ImageFailure(code, [code isEqual:@"TIMEOUT"] ? @"Image processing timed out." : @"Image processing cancelled.")); task.reply = nil;
}
- (void)dispose { self.disposed = YES; [self cancel:self.pending code:@"CANCELLED"]; }
- (void)invoke:(NSString *)action args:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  if (![MizarImageProcessor handles:action]) { ImageDeliver(reply, ImageFailure(@"UNSUPPORTED", @"Image operation is not included in this build.")); return; }
  if ([action isEqual:@"getImageCompositionCapabilities"]) {
    if (!ImageKeys(args, @[])) { ImageDeliver(reply, ImageFailure(@"INVALID_ARGUMENT", @"Expected empty capability arguments.")); return; }
    if (self.disposed) { ImageDeliver(reply, ImageFailure(@"CANCELLED", @"Runtime disposed.")); return; }
    // Lynx preserves NSNumber's type: boxing a C comparison produces 1/0,
    // not the boolean receipt required by the shared capability contract.
    NSNumber *composition = MIZAR_MODULE_IMAGE_PROCESSING ? @YES : @NO;
    ImageDeliver(reply, @{@"data":@{@"version":@1, @"rect":composition, @"image":composition, @"path":composition, @"text":composition, @"pathCommands":composition, @"transform":composition, @"pathFill":composition, @"multipleContours":composition, @"evenOddFill":composition, @"measureText":@YES, @"globalAlpha":composition, @"strokeStyle":composition, @"registeredFonts":@NO, @"coordinateSpace":@"image-pixels", @"maxLayers":@64, @"maxTextLength":@1024, @"maxPathCommands":@1024}}); return;
  }
  NSString *identifier = args[@"requestId"], *sourceId = args[@"fileId"];
  if (!ImageIdentifier(identifier)) { ImageDeliver(reply, ImageFailure(@"INVALID_ARGUMENT", @"Invalid image requestId.")); return; }
  if ([action isEqual:@"cancelImageProcess"]) { if ([self.pending.identifier isEqual:identifier]) [self cancel:self.pending code:@"CANCELLED"]; ImageDeliver(reply, @{@"data":NSNull.null}); return; }
#if MIZAR_MODULE_IMAGE_PROCESSING
  if ([action isEqual:@"composeImage"]) { [self invokeComposition:args reply:reply]; return; }
#endif
  if ([action isEqual:@"measureText"]) { [self invokeTextMeasurement:args reply:reply]; return; }
  BOOL scan = NO, save = [action isEqual:@"saveImageToPhotosAlbum"];
#if MIZAR_MODULE_SCAN
  scan = [action isEqual:@"scanImage"];
#endif
  if (scan || save) {
    NSArray *allowed = scan ? @[@"fileId", @"requestId", @"timeout", @"scanType"] : @[@"fileId", @"requestId", @"timeout"];
    for (NSString *key in args) if (![allowed containsObject:key]) { ImageDeliver(reply, ImageFailure(@"INVALID_ARGUMENT", @"Unknown image action argument.")); return; }
    if (scan) {
      NSArray *types = args[@"scanType"] ?: @[@"qrCode", @"barCode"];
      if (![types isKindOfClass:NSArray.class] || !types.count) { ImageDeliver(reply, ImageFailure(@"INVALID_ARGUMENT", @"Invalid scanType.")); return; }
      for (id type in types) if (![@[@"qrCode", @"barCode"] containsObject:type]) { ImageDeliver(reply, ImageFailure(@"INVALID_ARGUMENT", @"Invalid scanType.")); return; }
    }
  }
  NSNumber *timeout = args[@"timeout"] ?: (save ? @120000 : @30000), *quality = args[@"quality"] ?: @80, *maxWidth = args[@"maxWidth"] ?: @8192, *maxHeight = args[@"maxHeight"] ?: @8192;
  NSString *format = args[@"format"] ?: @"jpeg";
  if (!ImageIdentifier(sourceId) || !ImageInteger(timeout, 1, 600000) || !ImageInteger(quality, 1, 100) || !ImageInteger(maxWidth, 1, 8192) || !ImageInteger(maxHeight, 1, 8192) || ![@[@"jpeg", @"png"] containsObject:format]) { ImageDeliver(reply, ImageFailure(@"INVALID_ARGUMENT", @"Invalid image processing options.")); return; }
#if MIZAR_MODULE_IMAGE_PROCESSING
  if ([action isEqual:@"cropImage"]) {
    NSDictionary *rect = args[@"rect"];
    if (![rect isKindOfClass:NSDictionary.class] || !ImageInteger(rect[@"x"], 0, 8192) || !ImageInteger(rect[@"y"], 0, 8192) || !ImageInteger(rect[@"width"], 1, 8192) || !ImageInteger(rect[@"height"], 1, 8192)) { ImageDeliver(reply, ImageFailure(@"INVALID_ARGUMENT", @"Invalid image crop rectangle.")); return; }
  }
#endif
  if (self.disposed) { ImageDeliver(reply, ImageFailure(@"CANCELLED", @"Runtime disposed.")); return; }
  if (MizarImageSlot) { ImageDeliver(reply, ImageFailure(@"RESOURCE_EXHAUSTED", @"Another native image task is still processing.")); return; }
  id<MizarImageFiles> files = self.files; NSURL *source = [files imageAcquireFile:sourceId];
  if (!source) { ImageDeliver(reply, ImageFailure(@"INVALID_ARGUMENT", @"Image file is not owned or was released.")); return; }
  MizarImageSlot = YES;
  MizarProcessImageTask *task = [MizarProcessImageTask new]; task.files = files; task.source = source; task.sourceId = sourceId; task.identifier = identifier; task.action = action; task.args = args; task.reply = reply; task.resourceId = NSUUID.UUID.UUIDString;
  task.sources = @{sourceId:source};
  task.output = [[files ownedMediaDirectory] URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-image-%@.%@", task.resourceId, [format isEqual:@"png"] ? @"png" : @"jpg"]];
  self.pending = task;
  if (![action isEqual:@"getImageInfo"] && !scan && !save) {
    task.reserved = [files imageReserveFile:task.resourceId maximum:MizarProcessedImageLimit];
    if (!task.reserved) { [files imageReleaseFile:sourceId]; self.pending = nil; MizarImageSlot = NO; ImageDeliver(reply, ImageFailure(@"RESOURCE_EXHAUSTED", @"Owned cache quota exhausted (256 MiB / 128 resources).")); return; }
  }
  [self submit:task timeout:timeout.doubleValue];
}
- (void)submit:(MizarProcessImageTask *)task timeout:(double)timeout {
  task.deadline = NSProcessInfo.processInfo.systemUptime + timeout / 1000;
  __weak typeof(self) weakSelf = self; __weak MizarProcessImageTask *weakTask = task;
  task.timer = [NSTimer scheduledTimerWithTimeInterval:timeout / 1000 repeats:NO block:^(NSTimer *timer) { [weakSelf cancel:weakTask code:@"TIMEOUT"]; }];
  static dispatch_queue_t queue; static dispatch_once_t once; dispatch_once(&once, ^{ queue = dispatch_queue_create("org.mizar.image.processing", DISPATCH_QUEUE_SERIAL); });
  dispatch_async(queue, ^{
    @autoreleasepool {
      NSError *error = nil; NSDictionary *result = nil;
      @try { result = [self process:task error:&error]; } @catch (NSException *exception) { error = ImageError(@"MEDIA_ERROR", @"Image processing failed."); }
      dispatch_async(dispatch_get_main_queue(), ^{ [self complete:task result:result error:error]; });
    }
  });
}
- (void)complete:(MizarProcessImageTask *)task result:(NSDictionary *)result error:(NSError *)error {
  if (!task.terminal) [task check:&error];
  [task.timer invalidate]; task.timer = nil; BOOL success = result && !error && !self.disposed && !task.terminal;
  if (success && task.reserved && ![task.files imageRegisterFile:task.resourceId url:task.output]) { success = NO; error = ImageError(@"RESOURCE_EXHAUSTED", @"Output could not be registered."); }
  if (!success && task.reserved) [task.files imageDiscardFile:task.resourceId url:task.output];
  for (NSString *sourceId in task.sources) [task.files imageReleaseFile:sourceId];
  if (self.pending == task) self.pending = nil; MizarImageSlot = NO;
  if ([task.action isEqual:@"measureText"]) {
    NSMutableDictionary *receipt = success ? [result mutableCopy] : [@{@"errorCode":task.cancelCode ?: (error ? error.domain : @"CANCELLED")} mutableCopy];
    receipt[@"physicalEnded"] = @YES; ImageDeliver(task.reply, @{@"data":receipt}); task.terminal = YES; task.reply = nil; task.files = nil; return;
  }
  if (!task.terminal) { task.terminal = YES; ImageDeliver(task.reply, success ? @{@"data":result} : ImageFailure(error ? error.domain : @"CANCELLED", error ? error.localizedDescription : @"Runtime disposed.")); }
  task.reply = nil; task.files = nil;
}
#if MIZAR_MODULE_IMAGE_PROCESSING
- (void)invokeComposition:(NSDictionary *)input reply:(void (^)(NSDictionary *))reply {
  NSError *error = nil; NSDictionary *args = ImageComposition(input, &error);
  if (!args) { ImageDeliver(reply, ImageFailure(error.domain, error.localizedDescription)); return; }
  if (self.disposed) { ImageDeliver(reply, ImageFailure(@"CANCELLED", @"Runtime disposed.")); return; }
  if (MizarImageSlot) { ImageDeliver(reply, ImageFailure(@"RESOURCE_EXHAUSTED", @"Another native image task is still processing.")); return; }
  MizarImageSlot = YES; id<MizarImageFiles> files = self.files;
  NSMutableDictionary<NSString *, NSURL *> *sources = [NSMutableDictionary dictionary];
  MizarProcessImageTask *task = [MizarProcessImageTask new]; task.files = files; task.identifier = args[@"requestId"]; task.action = @"composeImage"; task.args = args; task.reply = reply; task.resourceId = NSUUID.UUID.UUIDString;
  task.output = [[files ownedMediaDirectory] URLByAppendingPathComponent:[NSString stringWithFormat:@"mizar-image-%@.%@", task.resourceId, [args[@"format"] isEqual:@"png"] ? @"png" : @"jpg"]];
  @try {
    for (NSDictionary *layer in args[@"layers"]) if ([layer[@"type"] isEqual:@"image"] && !sources[layer[@"fileId"]]) {
      NSString *identifier = layer[@"fileId"]; NSURL *source = [files imageAcquireFile:identifier];
      if (!source) { error = ImageError(@"INVALID_ARGUMENT", @"Image file is not owned or was released."); break; }
      sources[identifier] = source;
    }
    if (!error) { task.reserved = [files imageReserveFile:task.resourceId maximum:MizarProcessedImageLimit]; if (!task.reserved) error = ImageError(@"RESOURCE_EXHAUSTED", @"Owned cache quota exhausted (256 MiB / 128 resources)."); }
  } @catch (NSException *exception) { error = ImageError(@"MEDIA_ERROR", @"Composition could not acquire its resources."); }
  if (error) {
    for (NSString *identifier in sources) [files imageReleaseFile:identifier];
    if (task.reserved) [files imageDiscardFile:task.resourceId url:task.output]; MizarImageSlot = NO;
    ImageDeliver(reply, ImageFailure(error.domain, error.localizedDescription)); return;
  }
  task.sources = [sources copy]; self.pending = task; [self submit:task timeout:[args[@"timeout"] doubleValue]];
}
#endif
- (void)invokeTextMeasurement:(NSDictionary *)args reply:(void (^)(NSDictionary *))reply {
  if (!ImageKeys(args, @[@"requestId", @"text", @"fontSize", @"fontFamily", @"timeout"]) || !ImageIdentifier(args[@"requestId"]) || !ImageCompositionText(args[@"text"]) || !ImageCoordinate(args[@"fontSize"], 1, 256) || ![args[@"fontFamily"] isEqual:@"system"] || !ImageInteger(args[@"timeout"] ?: @5000, 1, 120000)) { ImageDeliver(reply, ImageFailure(@"INVALID_ARGUMENT", @"Invalid bounded text measurement.")); return; }
  if (self.disposed) { ImageDeliver(reply, ImageFailure(@"CANCELLED", @"Runtime disposed.")); return; }
  if (MizarImageSlot) { ImageDeliver(reply, ImageFailure(@"RESOURCE_EXHAUSTED", @"Another native image task is still processing.")); return; }
  MizarImageSlot = YES; MizarProcessImageTask *task = [MizarProcessImageTask new]; task.identifier = args[@"requestId"]; task.action = @"measureText"; task.args = [args copy]; task.reply = reply; task.sources = @{};
  // Original actual worker/slot, without file owner, bitmap, lease or encoder.
  self.pending = task; [self submit:task timeout:[(args[@"timeout"] ?: @5000) doubleValue]];
}
#if MIZAR_MODULE_IMAGE_PROCESSING
- (BOOL)composeImageLayer:(NSDictionary *)layer task:(MizarProcessImageTask *)task context:(CGContextRef)context error:(NSError **)error {
  if (![task check:error]) return NO; NSURL *url = task.sources[layer[@"fileId"]];
  unsigned long long size = [[NSFileManager.defaultManager attributesOfItemAtPath:url.path error:error] fileSize];
  if (*error) { *error = ImageError(@"MEDIA_ERROR", @"Input image is unavailable."); return NO; }
  if (size > MizarProcessedImageLimit) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Input image exceeds 50 MiB."); return NO; }
  NSString *mime = ImageContainerAtURL(task, url, size, error); if (!mime || ![task check:error]) return NO;
  CGImageSourceRef source = CGImageSourceCreateWithURL((__bridge CFURLRef)url, (__bridge CFDictionaryRef)@{(id)kCGImageSourceShouldCache:@NO});
  if (!source) { *error = ImageError(@"MEDIA_ERROR", @"Image source could not open."); return NO; }
  CGImageRef decoded = NULL;
  @try {
    NSString *uti = (__bridge NSString *)CGImageSourceGetType(source);
    if (!([mime isEqual:@"image/jpeg"] ? [uti isEqual:UTTypeJPEG.identifier] : [uti isEqual:UTTypePNG.identifier])) { *error = ImageError(@"MEDIA_ERROR", @"Image container does not match decoder."); return NO; }
    if (CGImageSourceGetCount(source) != 1) { *error = ImageError(@"UNSUPPORTED", @"Animated or multi-image sources are unsupported."); return NO; }
    NSDictionary *properties = CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source, 0, NULL));
    NSNumber *wv = properties[(id)kCGImagePropertyPixelWidth], *hv = properties[(id)kCGImagePropertyPixelHeight], *ov = properties[(id)kCGImagePropertyOrientation] ?: @1;
    if (!ImageInteger(wv, 1, NSIntegerMax) || !ImageInteger(hv, 1, NSIntegerMax) || !ImageInteger(ov, 1, 8)) { *error = ImageError(@"MEDIA_ERROR", @"Invalid image metadata."); return NO; }
    size_t ew = wv.unsignedIntegerValue, eh = hv.unsignedIntegerValue; if (!ImageDimensions(ew, eh, error) || ![task check:error]) return NO;
    NSUInteger depth = MAX(8, [properties[(id)kCGImagePropertyDepth] unsignedIntegerValue]);
    unsigned long long base = 4ULL * [task.args[@"width"] unsignedIntegerValue] * [task.args[@"height"] unsignedIntegerValue] + 8ULL * 1024 * 1024;
    if (depth > 32 || base + 4ULL * ((depth + 7) / 8) * ew * eh > 220ULL * 1024 * 1024) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Composition requires too much working memory."); return NO; }
    decoded = CGImageSourceCreateImageAtIndex(source, 0, (__bridge CFDictionaryRef)@{(id)kCGImageSourceShouldCacheImmediately:@YES, (id)kCGImageSourceShouldAllowFloat:@NO});
    if (!decoded) { *error = ImageError(@"MEDIA_ERROR", @"Image could not decode."); return NO; }
    if (![task check:error]) return NO;
    if (CGImageGetWidth(decoded) != ew || CGImageGetHeight(decoded) != eh) { *error = ImageError(@"MEDIA_ERROR", @"Decoder returned unexpected image dimensions."); return NO; }
    if (base + (unsigned long long)CGImageGetBytesPerRow(decoded) * eh > 220ULL * 1024 * 1024) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Decoded image exceeds working memory budget."); return NO; }
    NSInteger orientation = ov.integerValue; double sw = orientation >= 5 ? eh : ew, sh = orientation >= 5 ? ew : eh;
#if MIZAR_RUST_IMAGE
    if (orientation == 1 && MizarTryRustBlit(decoded, context, layer, false,
        ^bool{ NSError *failure = nil; return ![task check:&failure]; })) return [task check:error];
    if (![task check:error]) return NO;
#endif
    double x = [layer[@"x"] doubleValue], y = [layer[@"y"] doubleValue], w = [layer[@"width"] doubleValue], h = [layer[@"height"] doubleValue];
    NSString *fit = layer[@"fit"]; double scale = [fit isEqual:@"cover"] ? MAX(w / sw, h / sh) : MIN(w / sw, h / sh);
    double dw = [fit isEqual:@"stretch"] ? w : sw * scale, dh = [fit isEqual:@"stretch"] ? h : sh * scale;
    const UIImageOrientation orientations[] = {UIImageOrientationUp, UIImageOrientationUp, UIImageOrientationUpMirrored, UIImageOrientationDown, UIImageOrientationDownMirrored, UIImageOrientationLeftMirrored, UIImageOrientationRight, UIImageOrientationRightMirrored, UIImageOrientationLeft};
    UIImage *image = [UIImage imageWithCGImage:decoded scale:1 orientation:orientations[orientation]];
    CGContextSaveGState(context); CGContextClipToRect(context, CGRectMake(x, y, w, h)); UIGraphicsPushContext(context);
    @try { [image drawInRect:CGRectMake(x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)]; }
    @finally { UIGraphicsPopContext(); CGContextRestoreGState(context); }
    return [task check:error];
  } @finally { if (decoded) CGImageRelease(decoded); CFRelease(source); }
}
- (NSDictionary *)compose:(MizarProcessImageTask *)task error:(NSError **)error {
  if (![task check:error]) return nil;
  size_t width = [task.args[@"width"] unsignedIntegerValue], height = [task.args[@"height"] unsignedIntegerValue];
  CGColorSpaceRef color = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
  CGContextRef context = color ? CGBitmapContextCreate(NULL, width, height, 8, width * 4, color, kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big) : NULL;
  if (color) CGColorSpaceRelease(color);
  if (!context) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Composition bitmap allocation failed."); return nil; }
  CGImageRef rendered = NULL; CGDataConsumerRef consumer = NULL; CGImageDestinationRef destination = NULL; FILE *output = NULL;
  @try {
    NSString *format = task.args[@"format"];
    CGContextClearRect(context, CGRectMake(0, 0, width, height));
    if ([format isEqual:@"jpeg"]) { CGContextSetRGBFillColor(context, 1, 1, 1, 1); CGContextFillRect(context, CGRectMake(0, 0, width, height)); }
    ImageApplyColor(context, task.args[@"background"], NO); CGContextFillRect(context, CGRectMake(0, 0, width, height));
    CGContextTranslateCTM(context, 0, height); CGContextScaleCTM(context, 1, -1); CGContextSetInterpolationQuality(context, kCGInterpolationHigh);
    CGContextSetAllowsAntialiasing(context, YES); CGContextSetShouldAntialias(context, YES); CGContextSetBlendMode(context, kCGBlendModeNormal);
    for (NSDictionary *layer in task.args[@"layers"]) {
      @autoreleasepool {
        if (![task check:error]) return nil;
        CGContextSaveGState(context);
        @try {
        CGContextSetAlpha(context, layer[@"opacity"] == nil ? 1 : [layer[@"opacity"] doubleValue]);
        NSArray *matrix = layer[@"transform"]; if (matrix) CGContextConcatCTM(context, CGAffineTransformMake([matrix[0] doubleValue], [matrix[1] doubleValue], [matrix[2] doubleValue], [matrix[3] doubleValue], [matrix[4] doubleValue], [matrix[5] doubleValue]));
        if ([layer[@"type"] isEqual:@"image"]) { if (![self composeImageLayer:layer task:task context:context error:error]) return nil; }
#if MIZAR_RUST_IMAGE
        else if ([layer[@"type"] isEqual:@"qrMatrix"]) {
          NSString *cells = layer[@"cells"];
          CGContextFlush(context);
          size_t stride = CGBitmapContextGetBytesPerRow(context);
          if (mizar_image_qr_rgba8((const uint8_t *)cells.UTF8String, cells.length, [layer[@"modules"] unsignedIntValue],
              CGBitmapContextGetData(context), stride * height, (uint32_t)width, (uint32_t)height, stride,
              [layer[@"x"] unsignedIntValue], [layer[@"y"] unsignedIntValue], [layer[@"size"] unsignedIntValue])) {
            *error = ImageError(@"UNSUPPORTED", @"QR rasterizer unavailable."); return nil;
          }
        }
#endif
        else if ([layer[@"type"] isEqual:@"rect"]) {
          ImageApplyColor(context, layer[@"color"], NO); CGContextFillRect(context, CGRectMake([layer[@"x"] doubleValue], [layer[@"y"] doubleValue], [layer[@"width"] doubleValue], [layer[@"height"] doubleValue]));
        } else if ([layer[@"type"] isEqual:@"text"]) ImageDrawText(context, layer);
        else if ([layer[@"type"] isEqual:@"pathCommands"]) {
          CGContextBeginPath(context);
          for (NSDictionary *command in layer[@"commands"]) {
            if (![task check:error]) return nil; NSString *op = command[@"op"];
            if ([op isEqual:@"M"]) CGContextMoveToPoint(context, [command[@"x"] doubleValue], [command[@"y"] doubleValue]);
            else if ([op isEqual:@"L"]) CGContextAddLineToPoint(context, [command[@"x"] doubleValue], [command[@"y"] doubleValue]);
            else if ([op isEqual:@"Q"]) CGContextAddQuadCurveToPoint(context, [command[@"cpx"] doubleValue], [command[@"cpy"] doubleValue], [command[@"x"] doubleValue], [command[@"y"] doubleValue]);
            else if ([op isEqual:@"C"]) CGContextAddCurveToPoint(context, [command[@"cp1x"] doubleValue], [command[@"cp1y"] doubleValue], [command[@"cp2x"] doubleValue], [command[@"cp2y"] doubleValue], [command[@"x"] doubleValue], [command[@"y"] doubleValue]);
            else CGContextClosePath(context);
          }
          if (layer[@"fillRule"] != nil) { ImageApplyColor(context, layer[@"color"], NO); if ([layer[@"fillRule"] isEqual:@"evenodd"]) CGContextEOFillPath(context); else CGContextFillPath(context); }
          else { ImageApplyColor(context, layer[@"color"], YES); ImageApplyStroke(context, layer); CGContextStrokePath(context); }
        } else {
          NSArray *points = layer[@"points"]; NSDictionary *first = points[0]; CGFloat x = [first[@"x"] doubleValue], y = [first[@"y"] doubleValue], lineWidth = [layer[@"lineWidth"] doubleValue]; BOOL dot = YES;
          CGContextBeginPath(context); CGContextMoveToPoint(context, x, y); NSUInteger index = 0;
          for (NSDictionary *point in points) { if (++index % 128 == 0 && ![task check:error]) return nil; CGFloat px = [point[@"x"] doubleValue], py = [point[@"y"] doubleValue]; if (px != x || py != y) dot = NO; CGContextAddLineToPoint(context, px, py); }
          if (dot && layer[@"strokeStyle"] == nil) { CGContextBeginPath(context); ImageApplyColor(context, layer[@"color"], NO); CGContextFillEllipseInRect(context, CGRectMake(x - lineWidth / 2, y - lineWidth / 2, lineWidth, lineWidth)); }
          else { ImageApplyColor(context, layer[@"color"], YES); ImageApplyStroke(context, layer); CGContextStrokePath(context); }
        }
        } @finally { CGContextRestoreGState(context); }
      }
    }
    if (![task check:error]) return nil;
    rendered = CGBitmapContextCreateImage(context); CGContextRelease(context); context = NULL;
    if (!rendered) { *error = ImageError(@"MEDIA_ERROR", @"Output bitmap could not be created."); return nil; }
    output = fopen(task.output.fileSystemRepresentation, "wb"); if (!output) { *error = ImageError(@"MEDIA_ERROR", @"Output file could not be created."); return nil; }
    MizarImageWriter writer = {output, 0, NO, NO, (__bridge void *)task}; CGDataConsumerCallbacks callbacks = {ImageWrite, NULL}; consumer = CGDataConsumerCreate(&writer, &callbacks);
    destination = consumer ? CGImageDestinationCreateWithDataConsumer(consumer, (__bridge CFStringRef)([format isEqual:@"png"] ? UTTypePNG.identifier : UTTypeJPEG.identifier), 1, NULL) : NULL;
    if (!destination) { *error = ImageError(@"MEDIA_ERROR", @"Output encoder is unavailable."); return nil; }
    NSDictionary *options = [format isEqual:@"png"] ? @{} : @{(id)kCGImageDestinationLossyCompressionQuality:@([task.args[@"quality"] doubleValue] / 100)};
    CGImageDestinationAddImage(destination, rendered, (__bridge CFDictionaryRef)options); BOOL encoded = CGImageDestinationFinalize(destination);
    CFRelease(destination); destination = NULL; CGDataConsumerRelease(consumer); consumer = NULL; BOOL flushed = fflush(output) == 0; fclose(output); output = NULL;
    if (![task check:error]) return nil;
    if (!encoded || !flushed || writer.failed || writer.tooLarge || !writer.written) { *error = ImageError(writer.tooLarge ? @"RESOURCE_EXHAUSTED" : @"MEDIA_ERROR", @"Image encoding failed or exceeded 50 MiB."); return nil; }
    return @{@"id":task.resourceId, @"path":task.output.absoluteString, @"size":@(writer.written), @"name":task.output.lastPathComponent, @"mimeType":[format isEqual:@"png"] ? @"image/png" : @"image/jpeg", @"type":@"image", @"width":@(width), @"height":@(height)};
  } @finally {
    if (destination) CFRelease(destination); if (consumer) CGDataConsumerRelease(consumer); if (output) fclose(output); if (rendered) CGImageRelease(rendered); if (context) CGContextRelease(context);
  }
}
#endif
- (NSDictionary *)process:(MizarProcessImageTask *)task error:(NSError **)error {
  if ([task.action isEqual:@"measureText"]) { if (![task check:error]) return nil; NSDictionary *result = ImageMeasureText(task.args); return [task check:error] ? result : nil; }
#if MIZAR_MODULE_IMAGE_PROCESSING
  if ([task.action isEqual:@"composeImage"]) return [self compose:task error:error];
#endif
  if (![task check:error]) return nil;
  unsigned long long size = [[NSFileManager.defaultManager attributesOfItemAtPath:task.source.path error:error] fileSize]; if (*error) { *error = ImageError(@"MEDIA_ERROR", @"Input image is unavailable."); return nil; }
  if (size > MizarProcessedImageLimit) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Input image exceeds 50 MiB."); return nil; }
  NSString *mime = ImageContainer(task, size, error); if (!mime || ![task check:error]) return nil;
  CGImageSourceRef source = CGImageSourceCreateWithURL((__bridge CFURLRef)task.source, (__bridge CFDictionaryRef)@{(id)kCGImageSourceShouldCache:@NO});
  if (!source) { *error = ImageError(@"MEDIA_ERROR", @"Image source could not open."); return nil; }
  CGImageRef decoded = NULL, rendered = NULL; CGContextRef context = NULL; CGColorSpaceRef color = NULL; CGDataConsumerRef consumer = NULL; CGImageDestinationRef destination = NULL; FILE *output = NULL;
  NSDictionary *result = nil;
  @try {
    NSString *uti = (__bridge NSString *)CGImageSourceGetType(source);
    if (!([mime isEqual:@"image/jpeg"] ? [uti isEqual:UTTypeJPEG.identifier] : [uti isEqual:UTTypePNG.identifier])) { *error = ImageError(@"MEDIA_ERROR", @"Image container does not match decoder."); return nil; }
    if (CGImageSourceGetCount(source) != 1) { *error = ImageError(@"UNSUPPORTED", @"Animated or multi-image sources are unsupported."); return nil; }
    NSDictionary *properties = CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source, 0, NULL));
    NSNumber *widthValue = properties[(id)kCGImagePropertyPixelWidth], *heightValue = properties[(id)kCGImagePropertyPixelHeight], *orientationValue = properties[(id)kCGImagePropertyOrientation] ?: @1;
    if (!ImageInteger(widthValue, 1, NSIntegerMax) || !ImageInteger(heightValue, 1, NSIntegerMax) || !ImageInteger(orientationValue, 1, 8)) { *error = ImageError(@"MEDIA_ERROR", @"Invalid image metadata."); return nil; }
    size_t encodedWidth = widthValue.unsignedIntegerValue, encodedHeight = heightValue.unsignedIntegerValue;
    if (!ImageDimensions(encodedWidth, encodedHeight, error) || ![task check:error]) return nil;
    NSInteger orientation = orientationValue.integerValue; BOOL swapped = orientation >= 5; size_t width = swapped ? encodedHeight : encodedWidth, height = swapped ? encodedWidth : encodedHeight;
    if ([task.action isEqual:@"getImageInfo"]) return @{@"width":@(width), @"height":@(height), @"encodedWidth":@(encodedWidth), @"encodedHeight":@(encodedHeight), @"orientation":@(orientation), @"mimeType":mime, @"size":@(size)};
    if ([task.action isEqual:@"saveImageToPhotosAlbum"]) return [self save:task error:error];
#if MIZAR_MODULE_SCAN
    if ([task.action isEqual:@"scanImage"]) {
      NSUInteger scanDepth = MAX(8, [properties[(id)kCGImagePropertyDepth] unsignedIntegerValue]);
      if (scanDepth > 32 || 4ULL * ((scanDepth + 7) / 8) * encodedWidth * encodedHeight + 64ULL * 1024 * 1024 > 200ULL * 1024 * 1024) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Image requires too much working memory."); return nil; }
      decoded = CGImageSourceCreateImageAtIndex(source, 0, (__bridge CFDictionaryRef)@{(id)kCGImageSourceShouldCacheImmediately:@YES, (id)kCGImageSourceShouldAllowFloat:@NO});
      if (!decoded || ![task check:error]) { if (!*error) *error = ImageError(@"MEDIA_ERROR", @"Image could not decode."); return nil; }
      if (CGImageGetWidth(decoded) != encodedWidth || CGImageGetHeight(decoded) != encodedHeight) { *error = ImageError(@"MEDIA_ERROR", @"Decoder returned unexpected image dimensions."); return nil; }
      return [self scan:task image:decoded orientation:(CGImagePropertyOrientation)orientation error:error];
    }
#endif
#if MIZAR_MODULE_IMAGE_PROCESSING
    NSDictionary *rect = [task.action isEqual:@"cropImage"] ? task.args[@"rect"] : @{@"x":@0, @"y":@0, @"width":@(width), @"height":@(height)};
    size_t x = [rect[@"x"] unsignedIntegerValue], y = [rect[@"y"] unsignedIntegerValue], cropWidth = [rect[@"width"] unsignedIntegerValue], cropHeight = [rect[@"height"] unsignedIntegerValue];
    if (x + cropWidth > width || y + cropHeight > height) { *error = ImageError(@"INVALID_ARGUMENT", @"Crop rectangle is outside the oriented image."); return nil; }
    NSNumber *maxWidth = task.args[@"maxWidth"] ?: @8192, *maxHeight = task.args[@"maxHeight"] ?: @8192;
    double fit = MIN(1, MIN(maxWidth.doubleValue / cropWidth, maxHeight.doubleValue / cropHeight));
    size_t outWidth = MAX(1, (size_t)floor(cropWidth * fit)), outHeight = MAX(1, (size_t)floor(cropHeight * fit)); if (!ImageDimensions(outWidth, outHeight, error)) return nil;
    NSUInteger depth = MAX(8, [properties[(id)kCGImagePropertyDepth] unsignedIntegerValue]);
    if (encodedWidth * encodedHeight * 4ULL * ((depth + 7) / 8) + outWidth * outHeight * 4ULL > 220ULL * 1024 * 1024) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Image requires too much working memory."); return nil; }
    color = CGColorSpaceCreateWithName(kCGColorSpaceSRGB); context = CGBitmapContextCreate(NULL, outWidth, outHeight, 8, outWidth * 4, color, kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big);
    if (!context) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Image bitmap allocation failed."); return nil; }
    NSString *format = task.args[@"format"] ?: @"jpeg";
    BOOL resized = NO;
#if MIZAR_RUST_IMAGE
    if ([task.action isEqual:@"compressImage"] && orientation == 1 && fit < 1 && depth == 8 &&
        [mime isEqual:@"image/jpeg"] && [format isEqual:@"jpeg"]) {
      decoded = MizarCreateRustJPEG(source, encodedWidth, encodedHeight, outWidth, outHeight);
      if (decoded) {
        resized = MizarTryRustResize(decoded, context, ^bool{ NSError *failure = nil; return ![task check:&failure]; });
        CGImageRelease(decoded); decoded = NULL;
      }
      if (![task check:error]) return nil;
    }
#endif
    if (!resized) {
      // Never reuse a subsampled image on fallback: the original dimensions,
      // color conversion and EXIF handling belong to the UIKit path.
      decoded = CGImageSourceCreateImageAtIndex(source, 0, (__bridge CFDictionaryRef)@{(id)kCGImageSourceShouldCacheImmediately:@YES, (id)kCGImageSourceShouldAllowFloat:@NO});
      if (!decoded) { *error = ImageError(@"MEDIA_ERROR", @"Image could not decode."); return nil; } if (![task check:error]) return nil;
      if (CGImageGetWidth(decoded) != encodedWidth || CGImageGetHeight(decoded) != encodedHeight) { *error = ImageError(@"MEDIA_ERROR", @"Decoder returned unexpected image dimensions."); return nil; }
#if MIZAR_RUST_IMAGE
      if ([task.action isEqual:@"cropImage"] && orientation == 1 &&
          (![format isEqual:@"jpeg"] || [mime isEqual:@"image/jpeg"])) {
        resized = MizarTryRustBlit(decoded, context, rect, true,
            ^bool{ NSError *failure = nil; return ![task check:&failure]; });
        if (![task check:error]) return nil;
      }
#endif
      if (!resized) {
      if ([format isEqual:@"jpeg"]) { CGContextSetRGBFillColor(context, 1, 1, 1, 1); CGContextFillRect(context, CGRectMake(0, 0, outWidth, outHeight)); }
      const UIImageOrientation orientations[] = {UIImageOrientationUp, UIImageOrientationUp, UIImageOrientationUpMirrored, UIImageOrientationDown, UIImageOrientationDownMirrored, UIImageOrientationLeftMirrored, UIImageOrientationRight, UIImageOrientationRightMirrored, UIImageOrientationLeft};
      UIImage *image = [UIImage imageWithCGImage:decoded scale:1 orientation:orientations[orientation]];
      CGContextTranslateCTM(context, 0, outHeight); CGContextScaleCTM(context, 1, -1); CGContextSetInterpolationQuality(context, kCGInterpolationHigh);
      UIGraphicsPushContext(context);
      @try { [image drawInRect:CGRectMake(-(double)x * outWidth / cropWidth, -(double)y * outHeight / cropHeight, (double)width * outWidth / cropWidth, (double)height * outHeight / cropHeight)]; }
      @finally { UIGraphicsPopContext(); }
      }
      CGImageRelease(decoded); decoded = NULL;
    }
    CFRelease(source); source = NULL;
    if (![task check:error]) return nil;
    rendered = CGBitmapContextCreateImage(context); CGContextRelease(context); context = NULL;
    if (!rendered) { *error = ImageError(@"MEDIA_ERROR", @"Output bitmap could not be created."); return nil; }
    output = fopen(task.output.fileSystemRepresentation, "wb"); if (!output) { *error = ImageError(@"MEDIA_ERROR", @"Output file could not be created."); return nil; }
    MizarImageWriter writer = {output, 0, NO, NO, (__bridge void *)task}; CGDataConsumerCallbacks callbacks = {ImageWrite, NULL}; consumer = CGDataConsumerCreate(&writer, &callbacks);
    destination = consumer ? CGImageDestinationCreateWithDataConsumer(consumer, (__bridge CFStringRef)([format isEqual:@"png"] ? UTTypePNG.identifier : UTTypeJPEG.identifier), 1, NULL) : NULL;
    if (!destination) { *error = ImageError(@"MEDIA_ERROR", @"Output encoder is unavailable."); return nil; }
    // A rendered CGImage carries pixels only: original EXIF/GPS metadata is never copied.
    NSNumber *quality = task.args[@"quality"] ?: @80;
    NSDictionary *options = [format isEqual:@"png"] ? @{} : @{(id)kCGImageDestinationLossyCompressionQuality:@(quality.doubleValue / 100)};
    CGImageDestinationAddImage(destination, rendered, (__bridge CFDictionaryRef)options); BOOL encoded = CGImageDestinationFinalize(destination);
    CFRelease(destination); destination = NULL; CGDataConsumerRelease(consumer); consumer = NULL;
    BOOL flushed = fflush(output) == 0; fclose(output); output = NULL;
    if (![task check:error]) return nil;
    if (!encoded || !flushed || writer.failed || writer.tooLarge || !writer.written) { *error = ImageError(writer.tooLarge ? @"RESOURCE_EXHAUSTED" : @"MEDIA_ERROR", @"Image encoding failed or exceeded 50 MiB."); return nil; }
    result = @{@"id":task.resourceId, @"path":task.output.absoluteString, @"size":@(writer.written), @"name":task.output.lastPathComponent, @"mimeType":[format isEqual:@"png"] ? @"image/png" : @"image/jpeg", @"type":@"image", @"width":@(outWidth), @"height":@(outHeight)};
#else
    *error = ImageError(@"UNSUPPORTED", @"Image processing is not included in this build.");
#endif
  } @finally {
    if (destination) CFRelease(destination); if (consumer) CGDataConsumerRelease(consumer); if (output) fclose(output);
    if (decoded) CGImageRelease(decoded); if (rendered) CGImageRelease(rendered); if (context) CGContextRelease(context); if (color) CGColorSpaceRelease(color); if (source) CFRelease(source);
  }
  return result;
}
#if MIZAR_MODULE_SCAN
- (NSDictionary *)scan:(MizarProcessImageTask *)task image:(CGImageRef)image orientation:(CGImagePropertyOrientation)orientation error:(NSError **)error {
  NSDictionary *formats = @{VNBarcodeSymbologyQR:@"qr_code", VNBarcodeSymbologyCode128:@"code_128", VNBarcodeSymbologyCode39:@"code_39", VNBarcodeSymbologyCode39Checksum:@"code_39", VNBarcodeSymbologyCode39FullASCII:@"code_39", VNBarcodeSymbologyCode39FullASCIIChecksum:@"code_39", VNBarcodeSymbologyCode93:@"code_93", VNBarcodeSymbologyCode93i:@"code_93", VNBarcodeSymbologyCodabar:@"codabar", VNBarcodeSymbologyEAN13:@"ean_13", VNBarcodeSymbologyEAN8:@"ean_8", VNBarcodeSymbologyI2of5:@"itf", VNBarcodeSymbologyI2of5Checksum:@"itf", VNBarcodeSymbologyITF14:@"itf", VNBarcodeSymbologyUPCE:@"upc_e"};
  NSArray *types = task.args[@"scanType"] ?: @[@"qrCode", @"barCode"];
  VNDetectBarcodesRequest *request = [VNDetectBarcodesRequest new]; NSError *nativeError = nil;
  NSArray *supported = [request supportedSymbologiesAndReturnError:&nativeError]; NSMutableArray *requested = [NSMutableArray new];
  for (NSString *symbology in supported) if (formats[symbology] && [types containsObject:[symbology isEqual:VNBarcodeSymbologyQR] ? @"qrCode" : @"barCode"]) [requested addObject:symbology];
  if (!requested.count) { *error = ImageError(@"UNSUPPORTED", @"Requested barcode types are unavailable."); return nil; }
  request.symbologies = requested;
  VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithCGImage:image orientation:orientation options:@{}];
  if (![handler performRequests:@[request] error:&nativeError]) { *error = ImageError(@"MEDIA_ERROR", @"Image barcode detection failed."); return nil; }
  if (![task check:error]) return nil;
  for (VNBarcodeObservation *observation in request.results) {
    NSString *value = observation.payloadStringValue, *format = formats[observation.symbology];
    if (!value.length || !format || ![requested containsObject:observation.symbology]) continue;
    if (value.length > 65536) { *error = ImageError(@"RESOURCE_EXHAUSTED", @"Code text exceeds 65536 characters."); return nil; }
    return @{@"result":value, @"format":format, @"scanType":[format isEqual:@"qr_code"] ? @"qrCode" : @"barCode"};
  }
  *error = ImageError(@"MEDIA_ERROR", @"No requested code was detected in the image."); return nil;
}
#endif
- (NSDictionary *)save:(MizarProcessImageTask *)task error:(NSError **)error {
  dispatch_semaphore_t authorization = dispatch_semaphore_create(0); __block PHAuthorizationStatus status = PHAuthorizationStatusNotDetermined;
  dispatch_async(dispatch_get_main_queue(), ^{
    if (task.terminal) { dispatch_semaphore_signal(authorization); return; }
    [PHPhotoLibrary requestAuthorizationForAccessLevel:PHAccessLevelAddOnly handler:^(PHAuthorizationStatus result) { status = result; dispatch_semaphore_signal(authorization); }];
  });
  dispatch_semaphore_wait(authorization, DISPATCH_TIME_FOREVER);
  if (![task check:error]) return nil;
  if (status != PHAuthorizationStatusAuthorized) { *error = ImageError(@"PERMISSION_DENIED", @"Photo-library add permission was denied."); return nil; }
  dispatch_semaphore_t completion = dispatch_semaphore_create(0); __block BOOL saved = NO, created = NO;
  // The source lease remains live until Photos confirms completion. Cancellation
  // after submission cannot promise rollback of a user-visible library asset.
  [PHPhotoLibrary.sharedPhotoLibrary performChanges:^{
    if (!task.terminal) created = [PHAssetChangeRequest creationRequestForAssetFromImageAtFileURL:task.source] != nil;
  } completionHandler:^(BOOL success, NSError *nativeError) { saved = success; dispatch_semaphore_signal(completion); }];
  dispatch_semaphore_wait(completion, DISPATCH_TIME_FOREVER);
  if (![task check:error]) return nil;
  if (!saved || !created) { *error = ImageError(@"MEDIA_ERROR", @"Photo-library save was not confirmed."); return nil; }
  return @{@"saved":@YES};
}
@end
