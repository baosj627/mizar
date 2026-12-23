// 换包期间旧 Lynx 已卸载，原生提示随快照挂载，不参与换包和首帧确认。
@Component
export struct MizarBundleLoadingPill {
  @State private label: string = '';
  private delay: number = -1;
  private slow: number = -1;

  aboutToAppear(): void {
    const delay = setTimeout((): void => {
      if (this.delay === delay) this.label = '正在加载内容';
    }, 180);
    const slow = setTimeout((): void => {
      if (this.slow === slow) this.label = '加载较慢，请稍候';
    }, 5000);
    this.delay = delay;
    this.slow = slow;
  }

  aboutToDisappear(): void {
    clearTimeout(this.delay);
    clearTimeout(this.slow);
    this.delay = -1;
    this.slow = -1;
  }

  build() {
    // 以整个快照为基准居中，不按状态栏或折叠屏侧栏二次偏移。
    Stack({ alignContent: Alignment.Center }) {
      if (this.label.length > 0) {
        Column({ space: 8 }) {
          Row({ space: 6 }) {
            MizarBundleLoadingDot({ delay: 0 })
            MizarBundleLoadingDot({ delay: 160 })
            MizarBundleLoadingDot({ delay: 320 })
          }.height(42)
          Text(this.label).fontSize('14vp').fontWeight(FontWeight.Medium).fontColor(Color.White)
            .height(24).lineHeight('24vp').maxLines(1)
        }.width(152).height(98).justifyContent(FlexAlign.Center)
          .backgroundColor('#F022242A').borderRadius(18)
      }
    }.width('100%').height('100%')
      .backgroundColor(this.label.length > 0 ? '#3D181A1F' : Color.Transparent)
      .hitTestBehavior(HitTestMode.None)
  }
}

// 三个点只在提示实际可见时挂载；交替播放半个周期，不用 JS 定时器逐帧重绘。
@Component
struct MizarBundleLoadingDot {
  delay: number = 0;
  @State private bright: boolean = false;

  build() {
    Circle().width(8).height(8).fill('#ff9ba2')
      .opacity(this.bright ? 1 : 0.35)
      .scale({ x: this.bright ? 1 : 0.72, y: this.bright ? 1 : 0.72 })
      .onAppear((): void => {
        this.getUIContext().animateTo({
          delay: this.delay, duration: 525, curve: Curve.EaseInOut, iterations: -1, playMode: PlayMode.Alternate
        }, (): void => { this.bright = true; });
      })
  }
}
