// @ts-nocheck
// svgaplayer-weapp c87c35d896998c589a9b99ba91caa77bfd9e80b5, ISC; preserved rectangle entity.
import { BezierPath } from "./bezier_path.ts";

export class RectPath extends BezierPath {
  _x;
  _y;
  _width;
  _height;
  _cornerRadius;
  _transform;
  _styles;

  constructor(
    x: number,
    y: number,
    width: number,
    height: number,
    cornerRadius: number,
    transform: any,
    styles: any
  ) {
    super("", transform, styles);
    this._x = x;
    this._y = y;
    this._width = width;
    this._height = height;
    this._cornerRadius = cornerRadius;
    this._transform = transform;
    this._styles = styles;
  }
}
