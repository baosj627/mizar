# svgaplayer-weapp renderer adaptation

Source: https://github.com/svga/svgaplayer-weapp
Pinned commit: c87c35d896998c589a9b99ba91caa77bfd9e80b5
Upstream package name/version: svgaplayer-weapp 1.0.0
Upstream package license declaration: ISC. The package has no independent LICENSE
file and its author field is blank; do not invent a copyright owner's name.

The copied files are the actual upstream Player, Renderer, ValueAnimator,
VideoEntity, SpriteEntity, FrameEntity and path entities, not a renamed fake
implementation. Mizar modifications are identified in each changed source:
private Taro bridge, bounded parserless scene input, canonical version field,
local KEEP state, zero matrix preservation and matte dictionary repair.
The upstream network/path Parser, embedded pako and protobuf implementation are
not vendored or invoked. Mizar's own bounded decoder lowers the official SVGA2
schema and rejects unsupported data before scene/image construction.

This notice preserves available upstream attribution and metadata; it is not a
statement that an independent legal review or trademark clearance is complete.
