import { MizarPreviewSession } from '../module/MizarSystem';
import { common } from '@kit.AbilityKit';
import { MizarMaterialBackdrop, updateMaterialPreference } from '../component/MizarMaterial';
interface PreviewRouteParams { mizarPreviewSession?:string }

@Entry
@Component
struct MediaPreview {
  private session: MizarPreviewSession | undefined = MizarPreviewSession.current;
  @State index: number = this.session?.index ?? 0;
  @State failed: boolean = false;
  private ownsSession:boolean=false;
  aboutToAppear(): void {
    updateMaterialPreference(getContext(this) as common.UIAbilityContext);
    const session=this.session;if(!session)return;
    const route=this.getUIContext().getRouter(),opened=route.getState();
    const params=route.getParams() as PreviewRouteParams;if(!params||params.mizarPreviewSession!==session.id)return;this.ownsSession=true;
    session.dismiss = ():boolean=>{
      const current=route.getState();
      const currentParams=route.getParams() as PreviewRouteParams;
      if(!this.ownsSession||MizarPreviewSession.current!==session||this.session!==session||!currentParams||currentParams.mizarPreviewSession!==session.id||current.index!==opened.index||current.path!==opened.path||!/(^|\/)MediaPreview(\.js|\.ets)?$/.test(current.path))return false;
      route.back();return true;
    };
    if(session.closing)session.dismiss();
  }
  aboutToDisappear(): void { if (this.ownsSession&&this.session){this.session.dismiss=undefined;this.session.close();} }
  build() {
    Stack({alignContent:Alignment.Bottom}) {
      Swiper() {
        ForEach(this.session?.urls ?? [], (url: string) => {
          Image(url).width('100%').height('100%').objectFit(ImageFit.Contain)
            .onError((): void => { this.failed = true; })
        }, (url: string): string => url)
      }.index(this.index).onChange((index: number): void => { this.index = index; this.failed = false; })
        .height('100%').width('100%').indicator(false).loop(false)
      Row() {
        Text(this.failed ? '图片加载失败，请关闭后重试' : `${this.index + 1} / ${this.session?.urls.length ?? 0}`)
          .fontColor(Color.White).fontSize(14).backgroundColor('#B32A2C30').borderRadius(14).padding({left:12,right:12,top:5,bottom:5})
        Blank()
        Button({type:ButtonType.Circle}) {
          Stack() {
            MizarMaterialBackdrop()
            Path().commands('M 6 6 L 18 18 M 18 6 L 6 18').width(24).height(24)
              .fill(Color.Transparent).stroke(Color.White).strokeWidth(2).strokeLineCap(LineCapStyle.Round)
          }.width('100%').height('100%')
        }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).accessibilityText('关闭预览')
          .onClick((): void => { this.session?.requestClose().catch(():void=>{}); })
      }.width('100%').padding(16).hitTestBehavior(HitTestMode.Transparent)
    }.width('100%').height('100%').backgroundColor(Color.Black)
  }
}
