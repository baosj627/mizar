#import <SVGAPlayerFork/SVGAVideoEntity.h>
#import <SVGAPlayerFork/Svga.pbobjc.h>

// 调用前已校验图片、帧和尺寸预算；请在解码队列调用。
// SVGAPlayerFork 的构造方法只读取画布和时序；与其 parser 一样，必须另行解码图层和图片。
static inline SVGAVideoEntity *MizarSvgaMakeVisualEntity(SVGAProtoMovieEntity *proto) {
  SVGAVideoEntity *entity = [[SVGAVideoEntity alloc] initWithProtoObject:proto cacheDir:nil];
  [entity resetImagesWithProtoObject:proto];
  [entity resetSpritesWithProtoObject:proto];
  // 纯矢量场景可以没有位图；已有内容未解出时不可回报加载成功。
  if (!entity.sprites.count || entity.sprites.count != proto.spritesArray_Count ||
      entity.images.count != proto.images.count) return nil;
  return entity;
}
