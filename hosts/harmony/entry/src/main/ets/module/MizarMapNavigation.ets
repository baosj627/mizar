import { common, bundleManager, Want } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { util } from '@kit.ArkTS';
import { window } from '@kit.ArkUI';

interface NavigationInput {
  requestId: string; latitude: number; longitude: number; coordinateSystem: string;
  name: string; address: string; title: string; timeout: number;
}
interface NavigationCancel { requestId: string }
interface NavigationCandidate { provider: string; label: string; browser: boolean }
interface NavigationResult { opened: boolean; provider: string; presentation: string }
interface NavigationCoordinate { latitude: number; longitude: number }
interface NavigationLocation extends NavigationCoordinate { coordinateSystem: string }
interface NavigationLocationArgs { requestId: string; accuracy?: string; timeout?: number }
type NavigationLocationPort = (action: string, args: NavigationLocationArgs) => Promise<Object | null>;

export class MizarMapNavigationError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

function fields(value: Object, allowed: string[]): boolean {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every((key: string): boolean => allowed.includes(key));
}
function requestId(value: string): boolean { return typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,160}$/.test(value); }
function coordinate(latitude: number, longitude: number): boolean {
  return typeof latitude === 'number' && Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
    typeof longitude === 'number' && Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}
function boundedText(value: string, maximum: number): boolean {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f-\u009f]/u.test(value) || new util.TextEncoder().encodeInto(value).byteLength > maximum) return false;
  for (let index: number = 0; index < value.length; index++) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      if (++index >= value.length || value.charCodeAt(index) < 0xdc00 || value.charCodeAt(index) > 0xdfff) return false;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) return false;
  }
  return true;
}
function valid(input: NavigationInput): boolean {
  return fields(input, ['requestId', 'latitude', 'longitude', 'coordinateSystem', 'name', 'address', 'title', 'timeout']) &&
    Object.keys(input).length === 8 && requestId(input.requestId) && coordinate(input.latitude, input.longitude) &&
    (input.coordinateSystem === 'wgs84' || input.coordinateSystem === 'gcj02') &&
    boundedText(input.name, 1000) && boundedText(input.address, 1000) && boundedText(input.title, 80) &&
    Number.isInteger(input.timeout) && input.timeout >= 1 && input.timeout <= 600000;
}

// 仅高德路线与网页回退使用 GCJ02；百度与鸿蒙地图直接传入明确的原始坐标系。
function gcj02(latitude: number, longitude: number): NavigationCoordinate {
  if (longitude < 72.004 || longitude > 137.8347 || latitude < 0.8293 || latitude > 55.8271) return { latitude: latitude, longitude: longitude };
  const x = longitude - 105, y = latitude - 35, pi = Math.PI;
  let dlat = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  dlat += (20 * Math.sin(6 * x * pi) + 20 * Math.sin(2 * x * pi)) * 2 / 3;
  dlat += (20 * Math.sin(y * pi) + 40 * Math.sin(y / 3 * pi)) * 2 / 3;
  dlat += (160 * Math.sin(y / 12 * pi) + 320 * Math.sin(y * pi / 30)) * 2 / 3;
  let dlng = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  dlng += (20 * Math.sin(6 * x * pi) + 20 * Math.sin(2 * x * pi)) * 2 / 3;
  dlng += (20 * Math.sin(x * pi) + 40 * Math.sin(x / 3 * pi)) * 2 / 3;
  dlng += (150 * Math.sin(x / 12 * pi) + 300 * Math.sin(x / 30 * pi)) * 2 / 3;
  const rad = latitude / 180 * pi, sin = Math.sin(rad), magic = 1 - 0.00669342162296594323 * sin * sin, root = Math.sqrt(magic);
  return { latitude: latitude + dlat * 180 / ((6378245 * (1 - 0.00669342162296594323)) / (magic * root) * pi),
    longitude: longitude + dlng * 180 / (6378245 / root * Math.cos(rad) * pi) };
}
function destination(input: NavigationInput): NavigationCoordinate {
  return input.coordinateSystem === 'wgs84' ? gcj02(input.latitude, input.longitude) : { latitude: input.latitude, longitude: input.longitude };
}
function destinationName(input: NavigationInput): string {
  // 供应商会在 URL 解码后再次解析名称内部的分隔符，先全角化以保留“名称”语义。
  return (input.name.trim() || input.address.trim() || '目的地')
    .replace(/\|/g, '｜').replace(/:/g, '：').replace(/,/g, '，').replace(/\(/g, '（').replace(/\)/g, '）');
}

class NavigationSession {
  owner: MizarMapNavigation; input: NavigationInput; candidates: NavigationCandidate[];
  dialog: number = -1; dialogPending: boolean = false; dialogGone: boolean = false; closing: boolean = false;
  selected: NavigationCandidate | undefined = undefined; settled: boolean = false; retired: boolean = false;
  nativePending: boolean = false; handingOff: boolean = false; locationId: string = '';
  private timer: number; private started: number = Date.now();
  private closeDialog: ((id: number) => void) | undefined = undefined;
  private resolve: (result: Object | null) => void; private reject: (error: Error) => void;

  constructor(owner: MizarMapNavigation, input: NavigationInput, candidates: NavigationCandidate[],
    resolve: (result: Object | null) => void, reject: (error: Error) => void) {
    this.owner = owner; this.input = input; this.candidates = candidates; this.resolve = resolve; this.reject = reject;
    this.timer = setTimeout((): void => this.cancel('TIMEOUT', '地图路线规划超时。'), input.timeout);
  }
  remaining(): number { return Math.max(0, this.input.timeout - (Date.now() - this.started)); }
  active(): boolean { return !this.settled && !this.retired && MizarMapNavigation.physical === this && this.owner.foreground(); }
  bindDialog(close: (id: number) => void): void { this.closeDialog = close; this.dialogPending = true; }
  opened(id: number): void {
    this.dialogPending = false;
    // 极快关闭时消失回调可能先于 openCustomDialog 的 Promise，不能复活已消失的窗口。
    if (this.dialogGone) { this.releaseIfIdle(); return; }
    this.dialog = id; if (this.closing || this.settled) this.closeDialog?.(id);
  }
  choose(candidate: NavigationCandidate): void {
    if (!this.active() || this.closing) return;
    this.selected = candidate; this.closing = true;
    if (this.dialog >= 0) this.closeDialog?.(this.dialog);
  }
  dismissed(): void { if (!this.selected) this.cancel('CANCELLED', '已取消选择地图。'); }
  disappeared(): void {
    if (this.dialogGone || this.retired) return;
    this.dialogGone = true; this.dialog = -1; this.dialogPending = false;
    if (this.settled) { this.releaseIfIdle(); return; }
    if (this.selected && this.active()) this.owner.launch(this, this.selected);
    else this.cancel('CANCELLED', '地图选择所属页面已离开前台。');
  }
  failedDialog(): void {
    this.dialogGone = true; this.dialog = -1; this.dialogPending = false;
    this.cancel('SYSTEM_ERROR', '无法显示地图选择面板。');
    this.releaseIfIdle();
  }
  cancel(code: string, message: string): void {
    if (this.settled) return;
    this.settled = true; this.closing = true; clearTimeout(this.timer);
    this.owner.cancelLocation(this);
    this.reject(new MizarMapNavigationError(code, message) as Error);
    if (this.dialog >= 0) this.closeDialog?.(this.dialog);
    this.releaseIfIdle();
  }
  accepted(candidate: NavigationCandidate): void {
    if (!this.settled) {
      this.settled = true; clearTimeout(this.timer);
      const result: NavigationResult = { opened: true, provider: candidate.provider, presentation: candidate.browser ? 'browser' : 'external' };
      this.resolve(result);
    }
  }
  releaseIfIdle(): void {
    // 逻辑取消不等于原生弹窗消失或系统调用结束，保留物理互斥直到真实回执。
    if (this.retired || this.dialogPending || this.dialog >= 0 || this.nativePending) return;
    this.retired = true;
    if (MizarMapNavigation.physical === this) MizarMapNavigation.physical = undefined;
    this.owner.retire(this);
  }
}

/** 固定三种地图的路线规划入口，不开放任意 scheme / Want；不依赖付费地图 SDK。 */
export class MizarMapNavigation {
  static operations: string[] = ['navigateToLocation', 'cancelMapNavigation'];
  static physical: NavigationSession | undefined = undefined;
  private context: common.UIAbilityContext; private isForeground: () => boolean; private location: NavigationLocationPort;
  private current: NavigationSession | undefined = undefined; private disposed: boolean = false;
  constructor(context: common.UIAbilityContext, foreground: () => boolean, location: NavigationLocationPort) {
    this.context = context; this.isForeground = foreground; this.location = location;
  }
  static handles(action: string): boolean { return MizarMapNavigation.operations.includes(action); }
  foreground(): boolean { return !this.disposed && this.isForeground(); }
  retire(session: NavigationSession): void { if (this.current === session) this.current = undefined; }
  private available(link: string): boolean {
    if (!canIUse('SystemCapability.BundleManager.BundleFramework.Core')) throw new MizarMapNavigationError('UNSUPPORTED', '当前系统不支持查询地图应用的处理能力。');
    try { return bundleManager.canOpenLink(link); }
    catch (error) {
      const code = (error as BusinessError).code;
      // 未声明 scheme、权限不足或查询失败都不是“未安装”，不得触发网页降级。
      throw new MizarMapNavigationError(code === 201 ? 'PERMISSION_DENIED' : 'SYSTEM_ERROR',
        code === 17700056 ? '地图查询声明缺失，请重新制作鸿蒙基座。' : '无法确认已安装的地图应用。');
    }
  }
  invoke(action: string, json: string): Promise<Object | null> {
    let input: NavigationInput;
    try { if (json.length > 8192) throw new Error('请求过长。'); input = JSON.parse(json) as NavigationInput; }
    catch (_) { return Promise.reject(new MizarMapNavigationError('INVALID_ARGUMENT', '地图导航参数无效。')); }
    if (action === 'cancelMapNavigation') {
      const cancel = input as NavigationCancel;
      if (!fields(cancel, ['requestId']) || Object.keys(cancel).length !== 1 || !requestId(cancel.requestId)) return Promise.reject(new MizarMapNavigationError('INVALID_ARGUMENT', '地图取消请求无效。'));
      if (this.current?.input.requestId === cancel.requestId) this.current.cancel('CANCELLED', '已取消地图路线规划。');
      return Promise.resolve(null);
    }
    if (action !== 'navigateToLocation' || !valid(input)) return Promise.reject(new MizarMapNavigationError('INVALID_ARGUMENT', '地图导航参数无效。'));
    if (!this.foreground()) return Promise.reject(new MizarMapNavigationError('CANCELLED', '只能在有效的前台页面发起导航。'));
    if (MizarMapNavigation.physical) return Promise.reject(new MizarMapNavigationError('RESOURCE_EXHAUSTED', '另一个地图导航操作尚未结束。'));
    const candidates: NavigationCandidate[] = [];
    try {
      // maps 是系统导航能力探测，不是包身份认证；真正打开只接受 Petal 官方验证域的 App Linking。
      if (this.available('maps://navigation')) candidates.push({ provider: 'harmony', label: '鸿蒙地图', browser: false });
      if (this.available('baidumap://map/direction')) candidates.push({ provider: 'baidu', label: '百度地图', browser: false });
      if (this.available('amapuri://com.amap.hmapp/open')) candidates.push({ provider: 'amap', label: '高德地图', browser: false });
    } catch (error) { return Promise.reject(error as Error); }
    if (!this.foreground()) return Promise.reject(new MizarMapNavigationError('CANCELLED', '地图导航所属页面已离开前台。'));
    // 三项查询均明确为 false 才允许固定高德网页路线；未知和打开失败均不走此分支。
    if (!candidates.length) candidates.push({ provider: 'amap', label: '高德地图网页版', browser: true });
    return new Promise<Object | null>((resolve: (result: Object | null) => void, reject: (error: Error) => void): void => {
      const session = new NavigationSession(this, input, candidates, resolve, reject);
      this.current = session; MizarMapNavigation.physical = session;
      if (candidates.length === 1) { this.launch(session, candidates[0]); return; }
      this.showChooser(session);
    });
  }
  private showChooser(session: NavigationSession): void {
    try {
      const host = AppStorage.get<window.Window>('mizarMainWindow');
      if (!host) { session.cancel('UNSUPPORTED', '当前页面没有可用的地图选择窗口。'); return; }
      const uiContext = host.getUIContext(), prompt = uiContext.getPromptAction();
      const bounds = host.getWindowProperties().windowRect;
      const sheetWidth = Math.min(520, Math.max(0, uiContext.px2vp(bounds.width) - 24));
      let bottomInset: number = 0, topInset: number = 0;
      try {
        bottomInset = Math.max(0, uiContext.px2vp(host.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR).bottomRect.height));
        topInset = Math.max(0, uiContext.px2vp(host.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM).topRect.height));
      } catch (_) { /* 系统未提供底部避让区时保留面板自身的基础留白。 */ }
      const listMaximumHeight = Math.max(76, uiContext.px2vp(bounds.height) - topInset - bottomInset - 216);
      session.bindDialog((id: number): void => { try { prompt.closeCustomDialog(id); } catch (_) { /* 物理窗口由 onDidDisappear 释放。 */ } });
      prompt.openCustomDialog({ builder: (): void => { MapNavigationBuilder(session, bottomInset, listMaximumHeight); }, width: sheetWidth, autoCancel: true,
        alignment: DialogAlignment.Bottom, cornerRadius: 24, backgroundColor: '#F6F7FA', maskColor: '#660B1220',
        onWillDismiss: (action: DismissDialogAction): void => { session.dismissed(); action.dismiss(); },
        onDidDisappear: (): void => session.disappeared()
      }).then((id: number): void => session.opened(id), (): void => session.failedDialog());
    } catch (_) { session.failedDialog(); }
  }
  cancelLocation(session: NavigationSession): void {
    const id = session.locationId; session.locationId = '';
    if (id) this.location('cancelLocationRequest', { requestId: id }).catch((): void => {});
  }
  launch(session: NavigationSession, candidate: NavigationCandidate): void {
    if (!session.active() || session.nativePending) { session.cancel('CANCELLED', '地图导航所属页面已结束。'); return; }
    session.nativePending = true;
    this.handoff(session, candidate).then((): void => session.accepted(candidate), (error: Error): void => {
      const typed = error instanceof MizarMapNavigationError ? error : new MizarMapNavigationError('SYSTEM_ERROR', '地图应用未能打开路线规划。');
      session.cancel(typed.code, typed.message);
    }).finally((): void => { session.nativePending = false; session.releaseIfIdle(); });
  }
  private async handoff(session: NavigationSession, candidate: NavigationCandidate): Promise<void> {
    const input = session.input, name = destinationName(input), target = destination(input), source = encodeURIComponent('Mizar');
    let link: string;
    if (candidate.browser) {
      link = 'https://uri.amap.com/navigation?to=' + encodeURIComponent(target.longitude + ',' + target.latitude + ',' + name) +
        '&mode=car&coordinate=gaode&src=' + source + '&callnative=0';
    } else if (candidate.provider === 'harmony') {
      link = 'https://www.petalmaps.com/routes/?daddr=' + encodeURIComponent(input.latitude + ',' + input.longitude + '(' + name + ')') +
        '&type=drive&utm_source=' + source + '&coordinateType=' + (input.coordinateSystem === 'wgs84' ? '0' : '1');
    } else if (candidate.provider === 'baidu') {
      link = 'baidumap://map/direction?origin=' + encodeURIComponent('我的位置') + '&destination=' +
        encodeURIComponent('name:' + name + '|latlng:' + input.latitude + ',' + input.longitude) + '&mode=driving&coord_type=' + input.coordinateSystem + '&src=' + source;
    } else {
      // 高德 NEXT 要求真实起点，仅用户选中高德后才复用系统定位授权与采样，绝不伪造 0,0。
      const remaining = session.remaining();
      if (remaining < 1) throw new MizarMapNavigationError('TIMEOUT', '地图路线规划超时。');
      const id = 'map-nav-' + util.generateRandomUUID(false); session.locationId = id;
      let raw: Object | null;
      try { raw = await this.location('getLocation', { requestId: id, accuracy: 'balanced', timeout: Math.min(remaining, 30000) }); }
      catch (error) {
        const status = (error as MizarMapNavigationError).code;
        throw new MizarMapNavigationError(['CANCELLED', 'PERMISSION_DENIED', 'TIMEOUT', 'UNSUPPORTED'].includes(status) ? status : 'SYSTEM_ERROR', '高德路线规划需要当前位置，系统定位未能完成。');
      } finally { if (session.locationId === id) session.locationId = ''; }
      if (!session.active()) throw new MizarMapNavigationError('CANCELLED', '地图导航所属页面已结束。');
      const location = raw as NavigationLocation;
      if (!location || !coordinate(location.latitude, location.longitude) || location.coordinateSystem !== 'wgs84') throw new MizarMapNavigationError('SYSTEM_ERROR', '系统未返回有效的当前位置。');
      const origin = gcj02(location.latitude, location.longitude);
      link = 'amapuri://route/plan/?slat=' + origin.latitude + '&slon=' + origin.longitude + '&sname=' + encodeURIComponent('我的位置') +
        '&dlat=' + target.latitude + '&dlon=' + target.longitude + '&dname=' + encodeURIComponent(name) + '&m=0&t=0&dev=0&sourceApplication=' + source;
    }
    if (!session.active() || session.remaining() < 1) throw new MizarMapNavigationError(session.remaining() < 1 ? 'TIMEOUT' : 'CANCELLED', '地图导航请求已结束。');
    // 从此处开始由系统接管；后台回调不撤回 handoff，取消也不能声称关闭了外部地图。
    session.handingOff = true;
    try {
      if (candidate.provider === 'harmony' && !candidate.browser) await this.context.openLink(link, { appLinkingOnly: true });
      else {
        const want: Want = { action: 'ohos.want.action.viewData', entities: ['entity.system.browsable'], uri: link };
        await this.context.startAbility(want);
      }
    } catch (error) {
      const code = (error as BusinessError).code;
      throw new MizarMapNavigationError(code === 201 || code === 16000004 || code === 16000005 ? 'PERMISSION_DENIED' : 'SYSTEM_ERROR', '地图应用未能打开路线规划，请确认地图版本与系统权限。');
    }
  }
  background(): void { if (!this.current?.handingOff) this.current?.cancel('CANCELLED', '地图导航所属页面已离开前台。'); }
  dispose(): void { if (this.disposed) return; this.disposed = true; this.current?.cancel('CANCELLED', '地图导航所属页面已结束。'); }
}

@Component
struct MapNavigationChooser {
  session: NavigationSession | undefined = undefined;
  bottomInset: number = 0;
  listMaximumHeight: number = 258;
  private accent(provider: string): string {
    return provider === 'harmony' ? '#24A69B' : provider === 'baidu' ? '#ED5B62' : '#3478F6';
  }
  private tint(provider: string): string {
    return provider === 'harmony' ? '#E9F7F5' : provider === 'baidu' ? '#FFF0F1' : '#EEF4FF';
  }
  private destinationDescription(): string {
    const input = this.session?.input, name = input?.name.trim() || input?.address.trim();
    return name ? '目的地：' + name : '选择地图，开始路线规划';
  }
  build() {
    Column() {
      Row() {
        Rect().width(36).height(4).radius(2).fill('#D8DEE7')
      }.width('100%').justifyContent(FlexAlign.Center).margin({ top: 10, bottom: 20 }).accessibilityLevel('no')
      Column({ space: 7 }) {
        Text(this.session?.input.title.trim() || '选择导航地图').width('100%').fontSize(20).fontWeight(FontWeight.Bold)
          .fontColor('#20242B').maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(this.destinationDescription()).width('100%').fontSize(13).fontColor('#87909E').lineHeight(19)
          .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
      }.width('100%').alignItems(HorizontalAlign.Start).margin({ bottom: 18 })
      Scroll() {
        Column() {
          ForEach(this.session?.candidates ?? [], (candidate: NavigationCandidate): void => {
            Button({ type: ButtonType.Normal }) {
              Row({ space: 14 }) {
                Stack() {
                  Path().commands('M 3 11 L 21 3 L 13 21 L 11 13 Z').width(24).height(24)
                    .fill(this.accent(candidate.provider))
                }.width(44).height(44).borderRadius(14).backgroundColor(this.tint(candidate.provider)).accessibilityLevel('no')
                Column({ space: 4 }) {
                  Text(candidate.label).width('100%').fontSize(17).fontWeight(FontWeight.Medium).fontColor('#20242B')
                    .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                  Text('打开 App 规划路线').width('100%').fontSize(12).fontColor('#87909E')
                    .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                Polyline().points([[3, 2], [8, 7], [3, 12]]).width(11).height(14).fill(Color.Transparent)
                  .stroke('#B6BFCD').strokeWidth(1.8).strokeLineCap(LineCapStyle.Round).accessibilityLevel('no')
              }.width('100%').height(76).padding({ left: 16, right: 18 })
            }.width('100%').height(76).padding(0).backgroundColor('#FFFFFF').borderRadius(16)
              .margin({ bottom: 10 }).accessibilityText(candidate.label + '，打开 App 规划路线')
              .onClick((): void => this.session?.choose(candidate))
          }, (candidate: NavigationCandidate): string => candidate.provider)
        }.width('100%')
      }.width('100%').height(Math.min(this.listMaximumHeight, (this.session?.candidates.length ?? 0) * 86))
        .constraintSize({ maxHeight: this.listMaximumHeight }).scrollable(ScrollDirection.Vertical).scrollBar(BarState.Auto)
      Button('取消', { type: ButtonType.Normal }).width('100%').height(52).borderRadius(16)
        .backgroundColor('#FFFFFF').fontColor('#667080').fontSize(16).fontWeight(FontWeight.Medium)
        .margin({ top: 4 }).onClick((): void => this.session?.cancel('CANCELLED', '已取消选择地图。'))
    }.width('100%').padding({ left: 20, right: 20, bottom: 16 + this.bottomInset }).backgroundColor('#F6F7FA').borderRadius(24)
  }
}
@Builder
function MapNavigationBuilder(session: NavigationSession, bottomInset: number, listMaximumHeight: number) {
  MapNavigationChooser({ session: session, bottomInset: bottomInset, listMaximumHeight: listMaximumHeight });
}
