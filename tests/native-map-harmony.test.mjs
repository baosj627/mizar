import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {randomUUID} from 'node:crypto';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8'),code=value=>error=>error?.code===value;
const input={requestId:'map-test',mode:'choose',key:'OwnPublicTestKey',provider:'tianditu',coordinateSystem:'WGS84',inputCoordinateSystem:'wgs84',projection:'EPSG:4326',version:1,sdkUrl:'https://api.tianditu.gov.cn/api',vectorTileUrl:'https://t0.tianditu.gov.cn/vec_c/wmts',labelTileUrl:'https://t0.tianditu.gov.cn/cva_c/wmts',name:'',address:'',title:'',timeout:2000};
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));
function fixture({ fail, check = () => Promise.resolve(null) } = {}) {
  const close = [], location = [], scripts = [], contents = [], encoded = [], checks = [];
  let promptOptions, opened, rejected;
  const builder = () => { throw new Error('不能在原生服务直接调用全局 Builder'); };
  const uiContext = { getPromptAction: () => prompt };
  class ContentPort {
    constructor(context, wrapped, session) {
      assert.equal(context, uiContext);
      assert.equal(wrapped.builder, builder);
      if (fail === 'content') throw new Error('cannot build content');
      this.session = session;
      this.disposals = 0;
      contents.push(this);
    }
    dispose() { this.disposals++; if (fail === 'dispose') throw new Error('already gone'); }
  }
  const prompt = {
    openCustomDialog(content, options) {
      assert.equal(content, contents.at(-1));
      assert.equal('builder' in options, false);
      assert.equal(options.autoCancel, false);
      promptOptions = options;
      if (fail === 'open') throw new Error('cannot open dialog');
      return new Promise((resolve, reject) => { opened = resolve; rejected = reject; });
    },
    closeCustomDialog(content) {
      close.push(content);
      return fail === 'close' ? Promise.reject(new Error('cannot close dialog')) : Promise.resolve();
    },
  };
  const source=read('hosts/harmony/entry/src/main/ets/module/MizarMapOwner.ets').split('@Component')[0].replace(/^import .*;\s*$/gm,'');const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const module={exports:{}};vm.runInNewContext(compiled,{module,exports:module.exports,AppStorage:{get:()=>({getUIContext:()=>uiContext})},util:{TextEncoder:class{encodeInto(value){encoded.push(value); if (value === '' || fail === 'encoder') return undefined; return new TextEncoder().encode(value);}},generateRandomUUID:()=>randomUUID()},LOCAL_MAP_ENTRY:'https://mizar-local.invalid/local-map/index.html',localMapCoordinate:(lat,lng)=>typeof lat==='number'&&typeof lng==='number'&&Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180,localMapResource:()=>undefined,localMapBrowserResource:()=>false,DialogAlignment:{Center:0},MizarMapBuilder:builder,ComponentContent:ContentPort,wrapBuilder:value=>({builder:value}),setTimeout,clearTimeout});
  const owner = new module.exports.MizarMapOwner({}, (action, args) => {
    if (action === 'checkPermission') {
      checks.push(JSON.parse(JSON.stringify(args)));
      return check();
    }
    location.push({ action, args });
    return action === 'getLocation' ? new Promise(() => {}) : Promise.resolve(null);
  });
  const controller={getUrl:()=> 'https://mizar-local.invalid/local-map/index.html',registerJavaScriptProxy(){},loadUrl(){},runJavaScript(script){scripts.push(script);return Promise.resolve();},deleteJavaScriptRegister(){},stop(){}};
  return {owner,close,location,scripts,contents,encoded,checks,get current(){return owner.current;},invoke:(action,value)=>owner.invoke(action,JSON.stringify(value)),open(){opened();},reject(){rejected(new Error('cannot open dialog'));},dismiss(action){promptOptions.onWillDismiss(action);},message(value){owner.current.bind(controller);owner.current.postMessage(JSON.stringify(value));},disappear(){promptOptions.onDidDisappear();},physical:()=>module.exports.MizarMapOwner.physical};}
test('鸿蒙选点仅已给出精确或粗略授权时自动定位，拒绝或未知时初始化手动选点，不再申请权限', async () => {
  for (const status of ['granted', 'limited', 'prompt', 'denied', 'restricted', 'unsupported', 'error', null]) {
    const f = fixture({ check: async () => {
      if (status === 'error') throw new Error('读取失败');
      return status === null ? null : { name: 'location', status, scope: 'system' };
    } });
    await assert.rejects(f.invoke('chooseLocation', { ...input, locateOnOpen: true }), code('INVALID_ARGUMENT'));
    const cancelled = assert.rejects(f.invoke('chooseLocation', input), code('CANCELLED'));
    f.open();
    f.message({ type: 'map-ready', documentId: 'map1' });
    f.message({ type: 'map-ready', documentId: 'map1' });
    await tick();
    assert.deepEqual(f.checks, [{ name: 'location' }]);
    assert.deepEqual(f.location, []);
    assert.equal(f.scripts.length, 1);
    const init = JSON.parse(f.scripts[0].split('__mizarLocalMapInit(')[1].slice(0, -1));
    assert.equal(init.locateOnOpen, status === 'granted' || status === 'limited');
    f.owner.dispose(); f.disappear(); await cancelled;
  }
});

test('鸿蒙选点权限查询迟到不会初始化已关闭的旧地图，查看位置不查询授权', async () => {
  let resolve;
  const f = fixture({ check: () => new Promise(done => { resolve = done; }) });
  const cancelled = assert.rejects(f.invoke('chooseLocation', input), code('CANCELLED'));
  f.open();
  f.message({ type: 'map-ready', documentId: 'old' });
  await tick();
  f.owner.background(); f.disappear(); await cancelled;
  const opened = f.invoke('openLocation', { ...input, mode: 'open', latitude: 34, longitude: 112 });
  f.open(); f.message({ type: 'map-ready', documentId: 'new' });
  resolve({ name: 'location', status: 'granted' });
  await tick();
  assert.equal(f.checks.length, 1);
  assert.equal(f.scripts.length, 1);
  assert.doesNotMatch(f.scripts[0], /locateOnOpen/);
  assert.match(f.scripts[0], /"mode":"open"/);
  f.current.closeNormally(); f.disappear(); await opened;
  f.owner.dispose();
});

test('鸿蒙位置选择：有无定位中心均跳过空串编码，空名称或地址的回执也能安全返回', async () => {
  for (const center of [{}, { latitude: 36, longitude: 118 }]) {
    const f = fixture();
    const pending = f.invoke('chooseLocation', { ...input, ...center, title: '选择目标位置' });
    assert.equal(f.contents.length, 1);
    assert.equal(f.contents[0].session, f.current);
    assert.deepEqual(f.encoded, ['选择目标位置']);
    f.open();
    await tick();
    const documentId = 'meeting-page';
    f.message({ type: 'map-ready', documentId });
    await tick();
    f.message({ type: 'success', documentId, requestId: input.requestId, payload: {
      latitude: 31, longitude: 120, name: '', address: '', coordinateSystem: 'WGS84',
      projection: 'EPSG:4326', provider: 'tianditu',
    } });
    await tick();
    assert.equal(f.encoded.includes(''), false);
    assert.equal(f.close[0], f.contents[0]);
    assert.equal(f.contents[0].disposals, 0);
    f.disappear();
    assert.equal((await pending).latitude, 31);
    assert.equal(f.contents[0].disposals, 1);
    assert.equal(f.physical(), undefined);
    f.owner.dispose();
  }
});

test('鸿蒙地址选点：仅有详情地址和标题，空名称不能中断开图或选点回执', async () => {
  const f = fixture();
  const address = '示例路一号二层', title = '选择目标地址';
  const pending = f.invoke('chooseLocation', { ...input, address, title });
  assert.equal(f.contents.length, 1);
  assert.deepEqual(f.encoded, [address, title]);
  f.open();
  const documentId = 'store-page';
  f.message({ type: 'map-ready', documentId });
  await tick();
  const init = JSON.parse(f.scripts[0].split('__mizarLocalMapInit(')[1].slice(0, -1));
  assert.equal(init.name, '');
  assert.equal(init.address, address);
  assert.equal(init.title, title);
  f.message({ type: 'success', documentId, requestId: input.requestId, payload: {
    latitude: 34, longitude: 112, name: '', address, coordinateSystem: 'WGS84',
    projection: 'EPSG:4326', provider: 'tianditu',
  } });
  await tick();
  assert.equal(f.close[0], f.contents[0]);
  assert.equal(f.encoded.includes(''), false);
  f.disappear();
  assert.equal((await pending).address, address);
  assert.equal(f.physical(), undefined);
  f.owner.dispose();
});

test('鸿蒙选点保留 UTF-8 字节上限，编码器异常不穿透桥接层', async () => {
  for (const fail of ['encoder', undefined]) {
    const f = fixture({ fail });
    await assert.rejects(f.invoke('chooseLocation', { ...input, title: fail ? '选点' : '点'.repeat(27) }), code('INVALID_ARGUMENT'));
    assert.equal(f.contents.length, 0);
    assert.equal(f.physical(), undefined);
    f.owner.dispose();
  }
});

test('鸿蒙选点构建或打开失败只回收本次内容和占用，不遗留全局锁', async () => {
  for (const fail of ['content', 'open', 'reject']) {
    const f = fixture({ fail });
    const result = assert.rejects(f.invoke('chooseLocation', input), code('SYSTEM_ERROR'));
    if (fail === 'reject') f.reject();
    await result;
    assert.equal(f.current, undefined);
    assert.equal(f.physical(), undefined);
    assert.deepEqual(f.contents.map(content => content.disposals), fail === 'content' ? [] : [1]);
    f.owner.dispose();
  }
});

test('鸿蒙选点系统返回不重复请求关闭；消失后迟到的打开回调不能复活窗口', async () => {
  const f = fixture({ fail: 'dispose' });
  const cancelled = assert.rejects(f.invoke('chooseLocation', input), code('CANCELLED'));
  let dismissals = 0;
  f.dismiss({ dismiss: () => { dismissals++; } });
  assert.equal(dismissals, 1);
  assert.ok(f.physical());
  f.disappear(); f.disappear();
  f.open();
  await cancelled; await tick();
  assert.equal(f.close.length, 0);
  assert.equal(f.contents[0].disposals, 1);
  assert.equal(f.physical(), undefined);
  f.owner.dispose();
});

test('鸿蒙选点关闭请求失败仍等待真实窗口消失后回收', async () => {
  const f = fixture({ fail: 'close' });
  const cancelled = assert.rejects(f.invoke('chooseLocation', input), code('CANCELLED'));
  f.open(); await tick();
  f.owner.background(); await tick();
  assert.equal(f.close[0], f.contents[0]);
  assert.ok(f.physical());
  assert.equal(f.contents[0].disposals, 0);
  f.disappear();
  await cancelled;
  assert.equal(f.contents[0].disposals, 1);
  assert.equal(f.physical(), undefined);
  f.owner.dispose();
});

test('Harmony actual map owner keeps pending/opening UI lease until native dialog disappearance, even after cancel',async()=>{const f=fixture(),pending=f.invoke('chooseLocation',input),cancelled=assert.rejects(pending,code('CANCELLED'));await f.invoke('cancelMap',{requestId:input.requestId});assert.ok(f.physical());assert.equal(f.close.length,0);await assert.rejects(f.invoke('chooseLocation',{...input,requestId:'another'}),code('RESOURCE_EXHAUSTED'));f.open();await tick();assert.equal(f.close.length,1);assert.equal(f.close[0],f.contents[0]);assert.ok(f.physical());f.disappear();await cancelled;assert.equal(f.physical(),undefined);f.owner.dispose();});
test('Harmony document/request matching and current-location cancel reuse real native location port',async()=>{const f=fixture(),pending=f.invoke('chooseLocation',input),cancelled=assert.rejects(pending,code('CANCELLED'));f.open();await tick();f.message({type:'map-ready',documentId:'doc1'});await tick();assert.ok(f.scripts[0].includes('__mizarLocalMapInit'));f.message({type:'locate',documentId:'forged',requestId:input.requestId,queryId:'q1'});await tick();assert.equal(f.location.length,0);f.message({type:'locate',documentId:'doc1',requestId:input.requestId,queryId:'q1'});await tick();assert.equal(f.location[0].action,'getLocation');f.owner.dispose();assert.equal(f.location[1].action,'cancelLocationRequest');assert.equal(f.location[1].args.requestId,f.location[0].args.requestId);assert.ok(f.physical());f.disappear();await cancelled;assert.equal(f.physical(),undefined);});
test('Harmony selection awaits actual close and rejects invalid coordinates/projection without fake receipt',async()=>{const f=fixture(),pending=f.invoke('chooseLocation',input);f.open();await tick();const base={type:'success',documentId:'doc1',requestId:input.requestId,payload:{latitude:23,longitude:113,name:'实际地点',address:'',coordinateSystem:'WGS84',projection:'EPSG:4326',provider:'tianditu'}};f.message({type:'map-ready',documentId:'doc1'});await tick();f.message({...base,payload:{...base.payload,projection:'GCJ'}});await tick();assert.equal(f.close.length,0);f.message(base);await tick();assert.equal(f.close.length,1);assert.ok(f.physical());f.disappear();const result=await pending;assert.equal(result.coordinateSystem,'wgs84');assert.equal(result.address,'');f.owner.dispose();});
test('Harmony map input cannot grant arbitrary URL/provider headers and open mode requires coordinate pair',async()=>{const f=fixture();for(const value of [{...input,sdkUrl:'https://evil.test/api'},{...input,headers:{Authorization:'x'}},{...input,key:''},{...input,coordinateSystem:'gcj02'}])await assert.rejects(f.invoke('chooseLocation',value),code('INVALID_ARGUMENT'));await assert.rejects(f.invoke('openLocation',{...input,mode:'open'}),code('INVALID_ARGUMENT'));assert.equal(f.physical(),undefined);f.owner.dispose();});
test('Harmony late GPS query cancellation cannot abort newer query in same map document',async()=>{const f=fixture(),pending=f.invoke('chooseLocation',input),cancelled=assert.rejects(pending,code('CANCELLED')),base={documentId:'doc1',requestId:input.requestId};f.open();await tick();f.message({...base,type:'map-ready'});await tick();f.message({...base,type:'locate',queryId:'q1'});await tick();f.message({...base,type:'location-cancel',queryId:'q0'});await tick();assert.equal(f.location.length,1);f.message({...base,type:'location-cancel',queryId:'q1'});await tick();assert.equal(f.location[1].action,'cancelLocationRequest');f.message({...base,type:'locate',queryId:'q2'});await tick();f.message({...base,type:'location-cancel',queryId:'q1'});await tick();assert.equal(f.location.length,3);f.owner.dispose();assert.equal(f.location[3].args.requestId,f.location[2].args.requestId);f.disappear();await cancelled;});
