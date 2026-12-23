// @ts-nocheck
// svgaplayer-weapp c87c35d896998c589a9b99ba91caa77bfd9e80b5, ISC; preserved ellipse entity.
import { BezierPath } from "./bezier_path.ts";

export class EllipsePath extends BezierPath {
  _x;
  _y;
  _radiusX;
  _radiusY;
  _transform;
  _styles;

  constructor(x: number, y: number, radiusX: number, radiusY: number, transform: any, styles: any) {
    super('', transform, styles);
    this._x = x;
    this._y = y;
    this._radiusX = radiusX;
    this._radiusY = radiusY;
    this._transform = transform;
    this._styles = styles;
  }
}
