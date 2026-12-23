import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants as flags } from 'node:fs';
import { mkdtemp, open, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { toolEnvironment } from './tool-paths.mjs';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const limit = 256 * 1024;
const request = 'lynx-memory.request', response = 'lynx-memory.json', iosDir = 'Library/Caches/mizar-debug';
const maxWait = 15000, cooldown = 5000;
const metrics = ['totalBytes', 'appBytes', 'elementBytes', 'elementNodeCount', 'viewBytes', 'mainThreadRuntimeBytes', 'backgroundThreadRuntimeBytes'];
const help = `Mizar · Lynx 内存诊断（调试基座，单次或有限采样）
  pnpm debug:lynx-memory android --device <ADB序列号> --label home-idle
  pnpm debug:lynx-memory ios-sim --device <模拟器UDID> --label product-back
  pnpm debug:lynx-memory ios-device --device <设备ID> --label list-idle

--bundle <包名>   默认读取本仓 App 身份；Explorer 请指定对应包名。
--label <标签>    只用简短英文字母和短横线描述场景，不要使用账号、订单或 URL。
--samples <1-6>  默认 1；同一批两次查询之间至少间隔 5 秒。
工具不安装、不启动、不授权，不自行选择设备。标准输出是一行一份 JSON。
退出码 0 表示完整快照；2 表示部分结果/引擎错误；1 表示连接、协议或等待失败。
`;
const validId = v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v);
const failed = msg => { throw new Error(msg); };

export function parseArgs(input) {
  const args = input.filter(x => x !== '--');
  if (args.includes('--help') || args.includes('-h')) return { help: true };
  const [platform, ...rest] = args;
  if (!['android','ios-sim','ios-device'].includes(platform)) failed('请选择 android、ios-sim 或 ios-device；使用 --help 查看用法。');
  const options = {}, keys = ['device','bundle','label','samples'];
  for (let i=0; i<rest.length; i+=2) {
    const key = rest[i].slice(2), value = rest[i+1];
    if (!rest[i].startsWith('--') || !keys.includes(key) || key in options || !value || value.startsWith('--')) failed('未知、重复或缺少取值的参数。');
    options[key] = value;
  }
  const { device, bundle, label = 'manual', samples = '1' } = options;
  if (!device || !/^[a-zA-Z0-9][a-zA-Z0-9_.:\[\]-]{0,127}$/.test(device) || device === 'booted') failed('请用 --device 指定唯一设备 ID。');
  if (bundle !== undefined && !validBundle(bundle, platform)) failed('包名格式无效。');
  if (!/^[a-z][a-z-]{0,47}$/.test(label)) failed('场景标签仅允许小写英文字母和短横线，最多 48 个字符。');
  if (!/^[1-6]$/.test(samples)) failed('每批仅允许采集 1 至 6 次。');
  return { platform, device, bundle, label, samples:Number(samples) };
}
function validBundle(value, platform) {
  const part = platform === 'android' ? '[a-zA-Z][a-zA-Z0-9_]*' : '[a-zA-Z0-9][a-zA-Z0-9-]*';
  return typeof value === 'string' && value.length <= 215 && new RegExp('^'+part+'(?:\\.'+part+')+$').test(value);
}
const metric = v => v === null || v === undefined ? null : Number.isSafeInteger(v) && v >= 0 ? v : failed('诊断回执的数值格式无效。');

// 只投影明确允许的统计量，原始回执即使包含地址或其他字段也不会转发。
export function project(raw, id) {
  if (!raw || raw.requestId !== id) return null;
  if (raw.schema !== 1 || !['completed','timeout','error'].includes(raw.collectionStatus)) failed('诊断回执版本或状态无效。');
  const { collectionStatus } = raw;
  const expectedInstanceCount = metric(raw.expectedInstanceCount), completedInstanceCount = metric(raw.completedInstanceCount);
  if (expectedInstanceCount !== null && completedInstanceCount !== null && completedInstanceCount > expectedInstanceCount) failed('已采集实例数超过预期。');
  const stats = Object.fromEntries(metrics.map(k => [k, metric(raw[k])]));
  const list = raw.instances;
  if (list !== undefined && list !== null && (!Array.isArray(list) || list.length > 1024)) failed('实例列表格式无效或过长。');
  const seen = new Set();
  const instances = list == null ? null : list.map(row => {
    if (!row || !Number.isSafeInteger(row.instanceId) || seen.has(row.instanceId)) failed('实例 ID 无效或重复。');
    seen.add(row.instanceId);
    return Object.fromEntries([['instanceId',row.instanceId],...metrics.filter(k => k !== 'appBytes').map(k => [k,metric(row[k])])]);
  });
  if (instances && completedInstanceCount !== null && instances.length !== completedInstanceCount) failed('实例列表与已采集实例数不符。');
  const complete = collectionStatus === 'completed' && expectedInstanceCount !== null && completedInstanceCount === expectedInstanceCount && instances !== null && stats.totalBytes !== null;
  return { schema:1, requestId:id, collectionStatus, complete, collectionDurationMs:metric(raw.collectionDurationMs),expectedInstanceCount, completedInstanceCount,...stats,instances };
}

async function boundedRead(file) {
  let handle;
  try {
    handle=await open(file,flags.O_RDONLY | (flags.O_NOFOLLOW || 0));
    const stat=await handle.stat();
    if (!stat.isFile() || stat.size > limit) failed('快照文件类型或大小无效。');
    const buffer=Buffer.alloc(Math.min(stat.size+1,limit+1)), result=await handle.read(buffer);
    if (result.bytesRead > limit || result.bytesRead !== stat.size) failed('快照不完整，请重试。');
    return buffer.toString('utf8',0,result.bytesRead);
  } catch(error) { if(error.code === 'ENOENT') return ''; throw error; } finally { await handle?.close(); }
}

export async function makeTransport(options, {env=toolEnvironment(root), run=async (cmd,args,timeout) => {
  const r=await exec(cmd,args,{ encoding:'utf8',timeout,maxBuffer:limit,env,windowsHide:true,killSignal:'SIGKILL' });
  return r.stdout;
}}={}) {
  const {platform,device,bundle}=options, xcrun=env.MIZAR_XCRUN || 'xcrun';
  if (!validBundle(bundle,platform)) failed('当前产品未声明有效的应用标识。');
  if (platform === 'android') {
    // adb shell 会再次拼接参数；传入 shell 的包名经白名单校验，路径全部固定。
    const cmd = (script,ms) => run(env.MIZAR_ADB || 'adb',['-s',device,'shell',`run-as ${bundle} sh -c '${script}'`],ms);
    const dir='files/mizar-debug';
    return {
      submit:(id,ms)=>{ if(!validId(id)) failed('请求标识无效。'); return cmd(`cd ${dir} && umask 077 && echo ${id} > .request-${id} && mv .request-${id} ${request}`,ms); },
      read:ms=>cmd(`cd ${dir} && if test -f ${response}; then cat ${response}; fi`,ms),
    };
  }
  if (platform === 'ios-sim') {
    const data=(await run(xcrun,['simctl','get_app_container',device,bundle,'data'],5000)).trim();
    if (!isAbsolute(data) || data.includes('\n')) failed('无法确定模拟器 App 私有目录。');
    const dir=join(await realpath(data),iosDir);
    if (await realpath(dir) !== dir) failed('拒绝访问重定向的调试目录。');
    return {
      async submit(id){ if(!validId(id)) failed('请求标识无效。'); const temp=join(dir,'.request-'+id); await writeFile(temp,id+'\n',{flag:'wx',mode:0o600}); try { await rename(temp,join(dir,request)); } finally { await rm(temp,{force:true}); } },
      read:()=>boundedRead(join(dir,response)),
    };
  }
  const scratch=await mkdtemp(join(tmpdir(),'mizar-memory-'));
  const common=['--device',device,'--domain-type','appDataContainer','--domain-identifier',bundle,'--quiet'];
  return {
    async submit(id,ms) { if(!validId(id)) failed('请求标识无效。'); const temp=join(scratch,request); await writeFile(temp,id+'\n',{mode:0o600});
      await run(xcrun,['devicectl','device','copy','to',...common,'--source',temp,'--destination',iosDir+'/'+request],ms); },
    async read(ms) {
      const dest=join(scratch,response);
      try { await run(xcrun,['devicectl','device','copy','from',...common,'--source',iosDir+'/'+response,'--destination',dest],ms); }
      catch(e){ if(/no such file|file doesn.t exist|file not found|未能找到文件/i.test(String(e.stderr||'')+' '+String(e.stdout||''))) return ''; throw e; }
      return boundedRead(dest);
    },
    async close(){ await rm(scratch,{recursive:true,force:true}); },
  };
}

export async function takeSnapshot(channel,{id=randomUUID().replaceAll('-',''),now=()=>performance.now(),wait=sleep,timeout=maxWait}={}) {
  if(!validId(id)) failed('请求标识无效。');
  const until=now()+timeout;
  await channel.submit(id,Math.min(5000,timeout));
  while(now()<until) {
    const value=await channel.read(Math.max(1,Math.ceil(Math.min(3000,until-now()))));
    if(now() >= until) break;
    if(typeof value!=='string' || Buffer.byteLength(value)>limit) failed('原始回执过大或格式无效。');
    if(value.trim()) {
      let raw; try { raw=JSON.parse(value); } catch { failed('原生端返回了无效的 JSON。'); }
      const selected=project(raw,id); if(selected) return selected;
    }
    await wait(Math.max(0,Math.min(450,until-now())));
  }
  failed('等待超时：未收到本次请求对应的快照。确认使用新 Debug 基座且 App 正在运行。');
}

async function main() {
  const options=parseArgs(process.argv.slice(2));
  if(options.help) { process.stdout.write(help); return; }
  if(!options.bundle) { const workspace=JSON.parse(await readFile(join(root,'mizar.workspace.json'),'utf8'));
    const bundles=workspace.profiles?.app?.bundleId; options.bundle=typeof bundles==='string'?bundles:bundles?.[options.platform==='android'?'android':'ios']; }
  let channel;
  try {
    channel=await makeTransport(options);
    for(let i=0;i<options.samples;i++) {
      if(i) await sleep(cooldown);
      const snap=await takeSnapshot(channel);
      process.stdout.write(JSON.stringify({platform:options.platform,label:options.label,capturedAt:new Date().toISOString(),...snap})+'\n');
      if(!snap.complete) process.exitCode=2;
    }
  } catch(e) {
    // 工具 stderr/异常可能含路径、设备标识等，不透传。
    const detail=e.code===undefined && !e.cmd ? e.message : '';
    throw new Error(detail || '无法访问指定设备的调试通道，请检查设备、工具路径以及前台 Debug 基座。');
  } finally { await channel?.close?.(); }
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) main().catch(e=>{process.stderr.write('[Mizar] '+e.message+'\n');process.exitCode=1;});
