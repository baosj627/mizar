import { spawn } from 'node:child_process';
import { win32 } from 'node:path';

const controlCharacters = /[\0\r\n]/;
// cmd expands percent variables even inside quotes. Quotes, delayed expansion,
// carets and shell operators also cannot be forwarded as arbitrary batch-file
// arguments without depending on how that batch file later consumes %*.
const unsupportedBatchCharacters = /["%!^&|<>]/;

function checkedText(value, label) {
  if (typeof value !== 'string' || controlCharacters.test(value)) {
    throw new TypeError(`${label} must be a string without NUL or newline characters.`);
  }
  return value;
}

function batchText(value, label) {
  checkedText(value, label);
  if (unsupportedBatchCharacters.test(value)) {
    throw new TypeError(`${label} contains characters that cannot be passed safely to a Windows batch tool (double quote, %, !, ^, &, |, < or >). Use a tool/project path without these characters.`);
  }
  return value;
}

/** Build an argv-only launch description; never asks Node to infer a shell. */
export function createToolCommand(command, args = [], { platform = process.platform, env = process.env } = {}) {
  checkedText(command, 'Tool command');
  if (!command) throw new TypeError('Tool command must not be empty.');
  if (!Array.isArray(args)) throw new TypeError('Tool arguments must be an array of strings.');
  const copiedArgs = args.map((value, index) => checkedText(value, `Tool argument ${index + 1}`));
  if (platform !== 'win32' || !/\.(?:bat|cmd)$/i.test(command)) return { command, args: copiedArgs };

  batchText(command, 'Tool command');
  copiedArgs.forEach((value, index) => batchText(value, `Tool argument ${index + 1}`));
  const comSpec = env.ComSpec || env.COMSPEC || win32.join(env.SystemRoot || env.SYSTEMROOT || env.WINDIR || 'C:\\Windows', 'System32', 'cmd.exe');
  batchText(comSpec, 'ComSpec');
  if (!win32.isAbsolute(comSpec) || win32.basename(comSpec).toLowerCase() !== 'cmd.exe') {
    throw new TypeError('ComSpec must identify an absolute Windows cmd.exe path.');
  }
  // With /s, cmd strips only this outer pair of quotes. Every token inside has
  // its own pair, retaining spaces, empty values, Unicode and parentheses.
  const commandLine = `"${[command, ...copiedArgs].map(value => `"${value}"`).join(' ')}"`;
  return { command: comSpec, args: ['/d', '/s', '/c', commandLine], windowsVerbatimArguments: true };
}

/** Preserve child options while handling Windows .bat/.cmd entry points. */
export function spawnTool(command, args = [], options = {}) {
  if (options.shell) throw new TypeError('spawnTool does not accept shell execution.');
  const launch = createToolCommand(command, args, { env: options.env ?? process.env });
  return spawn(launch.command, launch.args, { ...options, shell: false,
    ...(launch.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}) });
}
