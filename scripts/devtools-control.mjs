/**
 * Windows 的进程终止不保证触发 SIGTERM。IDE 独占此管道，关闭写端即请求停止；
 * 普通终端或重定向输入不启用该协议。只监听 EOF，不把输入作为命令。
 */
export function bindIDEControl(stop, { environment = process.env, input } = {}) {
  if (environment.MIZAR_IDE_CONTROL !== '1') return () => {};
  input ??= process.stdin;
  let active = true;
  const release = () => {
    if (!active) return;
    active = false;
    input.off('end', cancel);
    input.off('close', cancel);
    input.off('error', cancel);
    input.pause();
    input.unref?.();
  };
  const cancel = () => {
    if (!active) return;
    release();
    stop();
  };
  if (input.readableEnded || input.destroyed || input.closed) cancel();
  else {
    input.once('end', cancel);
    input.once('close', cancel);
    input.once('error', cancel);
    input.resume();
  }
  return release;
}
