/** Android / Harmony 原生首次启动门禁；不在页面运行时读取，也不代替系统权限。 */
export interface PrivacyAgreement {
  id: string;
  title: string;
  /** 用户主动点击后交给系统浏览器；只允许 HTTPS。 */
  url: string;
}
export type PrivacyPromptContent = { text: string; link?: never } | { link: string; text?: never };
export interface PrivacyPromptStyle {
  backgroundColor?: string;
  titleColor?: string;
  textColor?: string;
  linkColor?: string;
  acceptBackgroundColor?: string;
  acceptTextColor?: string;
  refuseBackgroundColor?: string;
  refuseTextColor?: string;
  /** 原生逻辑尺寸 dp / vp；字号随系统字体缩放。 */
  borderRadius?: number;
  maxWidth?: number;
  titleFontSize?: number;
  textFontSize?: number;
  buttonFontSize?: number;
}
export interface PrivacyPromptConfiguration {
  /** 不配置或 false 时不启用；启用前须提供应用实际的协议地址。 */
  enabled?: boolean;
  /** 协议有实质更新时显式修改；同版本升级不重复询问。 */
  version?: string;
  title?: string;
  /** 文本与协议 ID 交替组合，换行写 \n，不执行 HTML 或脚本。 */
  content?: readonly PrivacyPromptContent[];
  agreements?: readonly PrivacyAgreement[];
  acceptText?: string;
  refuseText?: string;
  style?: PrivacyPromptStyle;
}
