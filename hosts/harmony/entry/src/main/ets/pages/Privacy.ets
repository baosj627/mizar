import { common } from '@kit.AbilityKit';
import { MizarPrivacyGate } from '../module/MizarPrivacyGate';
import { PrivacyContentPart, PrivacyPromptConfig, privacyPromptDefaults } from '../module/MizarPrivacyPolicy';

/** 中性原生页面承载不可外点关闭的提示；未同意时从不创建 Index/Lynx 视图。 */
@Entry
@Component
struct Privacy {
  @State private viewportWidth: number = 360;
  @State private viewportHeight: number = 640;
  @State private fontScale: number = 1;
  @State private busy: boolean = false;
  @State private message: string = '';
  @State private allowAccept: boolean = false;
  private visible: boolean = false;
  private owner: MizarPrivacyGate | undefined = undefined;
  private config: PrivacyPromptConfig = privacyPromptDefaults();

  aboutToAppear(): void {
    this.visible = true; this.owner = MizarPrivacyGate.current();
    this.config = this.owner?.config ?? privacyPromptDefaults();
    this.allowAccept = this.owner?.canAccept() === true;
    this.message = this.owner?.message || (!this.owner ? '隐私提示所属的启动任务已结束，请退出后重试。' : '');
    this.refreshFontScale();
  }
  aboutToDisappear(): void { this.visible = false; }
  onPageShow(): void { this.refreshFontScale(); }
  onBackPress(): boolean { void this.refuse(); return true; }
  private refreshFontScale(): void {
    try {
      const value = (this.getUIContext().getHostContext() as common.UIAbilityContext).config.fontSizeScale;
      if (typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 10) this.fontScale = value;
    } catch (_) { /* 保留上一次实际字号；正文和操作区始终可以滚动。 */ }
  }
  private current(): boolean { return this.visible && this.owner?.active() === true && MizarPrivacyGate.current() === this.owner; }
  private agreementTitle(id: string): string { return this.config.agreements.find((item): boolean => item.id === id)?.title ?? ''; }
  private async accept(): Promise<void> {
    if (!this.current() || this.busy || !this.allowAccept) return;
    this.busy = true;
    await this.owner?.accept();
    if (!this.current()) return;
    this.message = this.owner?.message ?? ''; this.allowAccept = this.owner?.canAccept() === true; this.busy = false;
  }
  private async refuse(): Promise<void> {
    if (!this.current()) return;
    this.allowAccept = false;
    await this.owner?.refuse();
    if (this.current()) this.message = this.owner?.message ?? '';
  }
  private async openAgreement(id: string): Promise<void> {
    if (!this.current() || this.busy) return;
    this.busy = true; await this.owner?.openAgreement(id);
    if (!this.current()) return;
    this.message = this.owner?.message ?? ''; this.busy = false;
  }
  build() {
    Stack() {
      // 背景不绑定退出/同意事件，外点不能绕过门禁。
      Column().width('100%').height('100%').backgroundColor('#F5F6F8')
      Column().width('100%').height('100%').backgroundColor('#660F1725')
      Scroll() {
        Column({ space: 18 }) {
          Text(this.config.enabled ? this.config.title : '隐私提示暂不可用').width('100%').fontSize(this.config.style.titleFontSize)
            .fontWeight(FontWeight.Bold).fontColor(this.config.style.titleColor).textAlign(TextAlign.Start)
          if (this.config.enabled) {
            Text() {
              ForEach(this.config.content, (part: PrivacyContentPart): void => {
                if (part.text !== undefined) {
                  Span(part.text).fontColor(this.config.style.textColor)
                } else {
                  Span(this.agreementTitle(part.link!)).fontColor(this.config.style.linkColor)
                    .decoration({ type: TextDecorationType.Underline, color: this.config.style.linkColor })
                    .onClick((): void => { void this.openAgreement(part.link!); })
                }
              })
            }.width('100%').fontSize(this.config.style.textFontSize).lineHeight((this.config.style.textFontSize * 1.65) + 'fp')
          }
          if (this.message) {
            Text(this.message).width('100%').fontSize(this.config.style.textFontSize).fontColor('#B84450')
              .accessibilityText(this.message)
          }
          Column({ space: 10 }) {
            if (this.allowAccept) {
              Button({ type: ButtonType.Normal }) {
                Text(this.busy ? '正在处理…' : this.config.acceptText).fontSize(this.config.style.buttonFontSize)
                  .fontWeight(FontWeight.Medium).fontColor(this.config.style.acceptTextColor).textAlign(TextAlign.Center).maxLines(2)
              }.width('100%').height(Math.max(52, this.config.style.buttonFontSize * this.fontScale * 2 + 24))
                .padding(12).borderRadius(12).backgroundColor(this.config.style.acceptBackgroundColor).enabled(!this.busy)
                .accessibilityText(this.config.acceptText).onClick((): void => { void this.accept(); })
            }
            Button({ type: ButtonType.Normal }) {
              Text(this.allowAccept ? this.config.refuseText : '退出应用').fontSize(this.config.style.buttonFontSize)
                .fontColor(this.config.style.refuseTextColor).textAlign(TextAlign.Center).maxLines(2)
            }.width('100%').height(Math.max(52, this.config.style.buttonFontSize * this.fontScale * 2 + 24))
              .padding(12).borderRadius(12).backgroundColor(this.config.style.refuseBackgroundColor)
              .onClick((): void => { void this.refuse(); })
          }.width('100%')
        }.width('100%').padding(24).backgroundColor(this.config.style.backgroundColor).borderRadius(this.config.style.borderRadius)
      }.width(Math.min(this.config.style.maxWidth, Math.max(0, this.viewportWidth - 40)))
        .constraintSize({ maxHeight: Math.max(80, this.viewportHeight - 48) }).scrollable(ScrollDirection.Vertical).scrollBar(BarState.Auto)
        .borderRadius(this.config.style.borderRadius).clip(true)
    }.width('100%').height('100%').onAreaChange((_old: Area, area: Area): void => {
      const width = Number(area.width), height = Number(area.height);
      if (Number.isFinite(width) && width > 0) this.viewportWidth = width;
      if (Number.isFinite(height) && height > 0) this.viewportHeight = height;
      this.refreshFontScale();
    })
  }
}
