import { StringDecoder } from 'node:string_decoder';
import { stripVTControlCharacters } from 'node:util';

// 只选错误行，不转发日志、命令行、环境、源码摘录或 Node 的异常对象。
const sensitive = /password|passwd|passphrase|secret|token|credential|authorization|bearer|cookie|keyalias|(?:key|store)[_-]?(?:pwd|pass)|keystore|storefile|certpath|(?:private|api|access|app|client)[_ .-]?key|signingconfigs?|device[_-]?id|udid|serialnumber|\.(?:p12|p7b|jks|pem|cer|pfx|mobileprovision)\b|\b(?:CN|OU|O|pwd|key|alias|session|team|issuer|subject|license|serial)\s*["']?\s*[:=]|密钥|密码|私钥|证书主体/i;
const commands = /(?:^|[\s"'])--?[\w.-]+[=\s]\S|-----BEGIN|command failed|["']?\w+["']?\s*=[^=>]|\{\s*["']/i;
const source = /(?:^|[\s("'=])((?:[\w.-]+\/)*[\w.-]+\.(?:[cm]?[jt]sx?|vue|ets|swift|kt|java|mm?|cpp|h|json5?|s?css|less)(?::|\()\d{1,7}(?:[:,]\d{1,7})?\)?)/i;

function clean(line, ids) {
  for (const id of ids) if (id) line = line.replaceAll(id, '[设备]');
  // 临时工程只保留相对位置，绝不把用户目录或签名文件名带到可复制的控制台。
  return line.replace(/\\/g, '/')
    .replace(/file:\/{1,3}([A-Za-z]:)?\/?/gi, '$1/')
    .replace(/\b[a-z][\w+.-]*:\/\/\S+|(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?|\b[\w.+-]+@[\w.-]+\.\w+|\[[\da-f:]+\](?::\d+)?|\blocalhost:\d+/gi, '[地址]')
    .replace(/(^|[\s("'=:：，；、（「『“‘【《])(?:[A-Za-z]:)?\/[^"'<>:;,]*/g, (path, before) => {
      const file = path.match(/\/((?:hosts\/harmony\/|\.generated\/mizar-entry\/|(?:hosts|packages|plugins|src|scripts)\/)[\w./-]+|[\w.-]+)\.(?:[cm]?[jt]sx?|vue|ets|swift|kt|java|mm?|cpp|h|json5?|s?css|less)$/i);
      return before + (file ? file[0].slice(1).replace(/^\.generated\/mizar-entry\//, 'hosts/harmony/.generated/mizar-entry/') : '[路径]');
    })
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{16,}\b|[\w=-]{40,}/gi, '[已隐藏]')
    .replace(/\s+/g, ' ').trim();
}

// 通用进程封装仅保留每个流末尾的 256 KiB。按流拼接 UTF-8 字节并提前挑出首条错误，
// 防止大段警告冲掉根因；超长行整体跳过，不从中间截出可能含敏感信息的片段。
function lineReader(accept) {
  const decoder = new StringDecoder('utf8');
  let partial = '', received = false;
  function read(chunk) {
    received = true;
    const lines = (chunk == null ? decoder.end() : decoder.write(Buffer.from(chunk))).split(/[\r\n]/);
    for (const [index, part] of lines.entries()) {
      if (partial !== null) partial = partial.length + part.length > 4096 ? null : partial + part;
      if (index < lines.length - 1 || chunk == null) {
        if (partial) accept(partial);
        partial = '';
      }
    }
  }
  return {
    read,
    finish(tail) {
      if (!received && tail) read(tail);
      read();
    },
  };
}

// 签名工具可能在同一行带出证书主体、配置或完整参数。此类错误只输出已知原因。
function signingReason(line) {
  if (/未配置|missing .*signing|no profiles for|requires a provisioning profile/i.test(line)) return '缺少产品签名配置或描述文件';
  if (/expired|not active|validity|过期/i.test(line)) return '证书或描述文件已过期、未生效或缺少有效期';
  if (/does not match|mismatch|不匹配/i.test(line)) return '签名或描述文件与所选产品不匹配';
  if (/not include|doesn.t include|未覆盖/i.test(line)) return '描述文件未覆盖所选设备或能力';
  if (/could not be verified|verify-app|not verified/i.test(line)) return '签名或描述文件验签失败';
  if (/JDK 21/i.test(line)) return '签名需要可用的 JDK 21 或更高版本';
  if (/signer.*unavailable|sign.tool.*unavailable/i.test(line)) return '找不到 Harmony SDK 签名工具';
  if (/password|密码|keystore|pwd/i.test(line)) return '密钥库、密码或解密材料无效';
  return '请检查该产品的本机签名配置、证书和描述文件';
}

export function createBuildDiagnostics(ids = []) {
  let stage, code, log, reason, hint, location, phase;
  function inspect(raw) {
    const line = stripVTControlCharacters(raw).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').trim();
    if (!line || /^(?:at (?!file:\s)|file:\/|throw |if \(|\/\/|(?:\d+ )?WARN\b|[>❯]?\s*(?:\d+\s*)?[|│])/i.test(line)) return;
    const file = line.match(/Harmony native command failed .+; diagnostics: .*?(\.cache[\\/]native-logs[\\/]harmony[\\/](?:app|explorer)-(?:debug|release)-[a-f0-9]{16}-\d{13}\.log)$/);
    if (file) { log = file[1].replaceAll('\\', '/'); return; }
    if (/^\[Mizar\] native /.test(line)) { phase = '原生构建准备'; return; }
    if (/^\[Mizar\] build /.test(line)) { phase = '前端编译'; return; }
    if (/^\[Mizar\] staged /.test(line)) { phase = '原生打包'; return; }

    const busy = line.match(/(原生共享构建输出|目标 (?:app|h5|mp-(?:weixin|alipay)|(?:android|ios|harmony)-run|rust-build|release-all) 的构建输出)已被 PID (\d{1,10}|未知) 占用/);
    if (busy) { reason = busy[0] + '，请先停止对应任务后重试。'; return; }
    if (/MIZAR_BUILD_LOCKED|already running|lock is held|构建.*占用/i.test(line)) hint ??= '构建目录被占用，请先停止对应任务后重试。';
    if (/16\s*KiB|source rebuild|source-built|release gate/i.test(line)) hint ??= '请检查 Android 上游重建与 16 KiB 审计结果。';
    if (/MODULE_NOT_FOUND|Cannot find module|dependencies are missing/i.test(line)) hint ??= '请检查项目依赖是否完整。';

    const task = line.match(/(?:hvigor ERROR: Failed |Execution failed for task ')(:[\w:@.-]+)/i);
    if (task) {
      if (!sensitive.test(task[1])) stage ??= clean(task[1], ids).replace(/\.+$/, '').slice(0, 90);
      return;
    }
    const harmony = line.match(/^(?:> hvigor ERROR: |(?:\d+ )?ERROR: )(?:Error Code: )?(\d{6,10})\b/i);
    if (harmony) code ??= harmony[1];
    if (/^(?:> hvigor ERROR: )?(?:BUILD FAILED|Tools execution failed|ArkTS Compiler Error|Error: Exceptions happened while executing)/i.test(line)
        || /^Error: (?:Release build failed:|.* failed \((?:\d+|SIG[A-Z]+)\)$)/.test(line)) return;

    // pnpm 递归任务的外层错误可能带出完整命令；Taro 的错误标题后才是具体原因。
    const wrapper = line.match(/^ERR_PNPM_(?:RECURSIVE_)?(?:RUN|EXEC)_(?:FIRST_)?FAIL(?:ED)?\b/);
    if (wrapper) { hint ??= wrapper[0] + '：请检查子任务编译错误。'; return; }
    if (/^(?:[×✖]\s*)?(?:Errors?\s*[:：]?$|编译失败|Failed to compile|Compilation failed)/i.test(line)) return;
    const diagnostic = /^(?:> hvigor ERROR:|ohpm ERROR|\[ERROR\]|\[Mizar\] |(?:\w*Error|Error Message|Caused by|fatal error):|error\b|fatal:|ERR_PNPM_|Module not found|[×✖]|> Could not |CMake Error|e: |Cannot find |Could not resolve |Type .+ is not assignable)|:\s*(?:fatal )?error[: ]|:\d+:\d+ - error TS\d+:/i.test(line);
    if (!diagnostic && !/^(?:At File|File):/i.test(line)) return;
    if (/\bsigning\b|signature|provisioning|codesign|certificate|签名|描述文件|keystore|SignHap|key password|store password/i.test(line)
        || (stage?.endsWith('@SignHap') && /^Error Message:/i.test(line))) {
      hint = signingReason(line);
      return;
    }
    if (sensitive.test(line) || commands.test(line) || /^(?:\[Mizar\] (?!.*(?:错误|无效|失败|异常|缺少|未找到|不支持|[Ee]rror))|error:?\s*(?:build failed|compilation failed|failed to build))/i.test(line)) return;
    const text = clean(line, ids);
    const position = text.match(source)?.[1];
    if (position && !location && (!reason || !diagnostic)) location = position.slice(-180);
    if (!diagnostic || /^(?:Error Message: )?(?:At )?File:/i.test(text)) return;
    if (harmony || /^CMake Error at |^Error: (?:Harmony native command failed|.* exited with code)|^ERROR in /i.test(text)) hint ??= text.slice(0, 280);
    else if (text) reason ??= text.slice(0, 280);
  }

  const out = lineReader(inspect), err = lineReader(inspect);
  function describe(error) {
    err.finish(error?.stderr);
    out.finish(error?.stdout);
    if (!reason && error?.message) lineReader(inspect).finish(error.message);
    const status = /^SIG[A-Z]{2,8}$/.test(error?.exitSignal) ? '进程信号 ' + error.exitSignal
      : Number.isInteger(error?.exitCode) ? '退出码 ' + error.exitCode
      : /^(?:ENOENT|EACCES|ENOSPC|EPERM|MIZAR_PROCESS_TIMEOUT)$/.test(error?.code) ? error.code : '';
    const context = [stage || phase, code, status].filter(Boolean).join(' · ');
    const detail = reason || hint || (log ? '工具未返回可安全显示的错误详情，请查看本次原生日志。'
      : '未取得可安全显示的错误详情，请在项目根目录单独运行对应构建命令，查看首条错误。');
    return (context ? '（' + context + '）' : '') + '原因：' + detail +
      (location && !detail.includes(location) ? ' 位置： ' + location : '') +
      (log ? '\n[Mizar] 本次原生日志：' + log : '');
  }
  return { streams: { onStdout: out.read, onStderr: err.read }, describe };
}
