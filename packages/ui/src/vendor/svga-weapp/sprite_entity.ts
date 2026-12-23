// @ts-nocheck
// svgaplayer-weapp c87c35d896998c589a9b99ba91caa77bfd9e80b5, ISC.
// Mizar modification: previous shapes scoped to one sprite only.
import { FrameEntity } from "./frame_entity.ts";

export class SpriteEntity {
  matteKey?: string;

  imageKey?: string;

  frames: any[];

  constructor(spec: any) {
    this.matteKey = spec.matteKey;
    this.imageKey = spec.imageKey;
    let previousShapes: any[] = [];
    this.frames =
      spec.frames?.map((obj: any) => {
        const frame = new FrameEntity(obj, previousShapes); previousShapes = frame.shapes; return frame;
      }) ?? [];
  }
}
