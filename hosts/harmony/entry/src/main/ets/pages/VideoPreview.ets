import { MizarVideoSession } from '../module/MizarVideoPlayer';
interface VideoRouteParams { mizarVideoSession?:string }
@Entry
@Component
struct VideoPreview {
  private session:MizarVideoSession|undefined=MizarVideoSession.current;
  private surface:XComponentController=new XComponentController();
  private owns:boolean=false;
  @State failed:boolean=false;
  aboutToAppear():void{const session=this.session;if(!session)return;const route=this.getUIContext().getRouter(),params=route.getParams() as VideoRouteParams,opened=route.getState();if(params?.mizarVideoSession!==session.id)return;this.owns=true;session.dismiss=():boolean=>{const current=route.getState(),now=route.getParams() as VideoRouteParams;if(!this.owns||MizarVideoSession.current!==session||now?.mizarVideoSession!==session.id||current.index!==opened.index||current.path!==opened.path)return false;route.back();return true;};if(session.closed)session.dismiss();}
  aboutToDisappear():void{if(this.owns){this.session!.dismiss=undefined;this.session!.finishUI();}}
  private command(command:string,value?:number):void{const session=this.session,p=session?.player;if(!session?.ready||!p)return;let task:Promise<void>=Promise.resolve();if(command==='play')task=p.play();if(command==='pause')task=p.pause();if(command==='seek')p.seek(Math.max(0,Math.min(p.duration,p.currentTime+(value??0))),0);task.catch(():void=>{this.failed=true;});}
  build(){Column(){XComponent({id:'mizar-video-'+(this.session?.id??'missing'),type:'surface',controller:this.surface}).width('100%').layoutWeight(1).onLoad(():void=>{if(this.owns)this.session?.surface(this.surface.getXComponentSurfaceId()).catch(():void=>{this.failed=true;});}).onDestroy(():void=>{this.session?.close().catch(():void=>{});});if(this.failed){Text('视频无法播放').fontColor(Color.White).padding(12)}Row(){Button('播放').onClick(():void=>this.command('play'));Button('暂停').onClick(():void=>this.command('pause'));Button('−10秒').onClick(():void=>this.command('seek',-10000));Button('+10秒').onClick(():void=>this.command('seek',10000));Button('关闭').onClick(():void=>{this.session?.close().catch(():void=>{});});}.width('100%').justifyContent(FlexAlign.SpaceEvenly).padding(12)}.width('100%').height('100%').backgroundColor(Color.Black)}
}
