import { basename } from 'node:path';
import { projectWebMediaSource } from './web-media-projection.mjs';

// 页面包里的无桥接 Web 适配器与 DOM 运行时副本必须使用同一份能力配置。
export default function webMediaLoader(source) {
  return projectWebMediaSource(basename(this.resourcePath), source, this.getOptions().enabled);
}
