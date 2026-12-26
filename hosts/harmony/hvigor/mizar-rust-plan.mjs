import { buildRustPlugins, rustPluginPlan } from '../../../scripts/rust-plugins.mjs';

const [root, command, ...abis] = process.argv.slice(2);
if (command === 'plan') {
  process.stdout.write(JSON.stringify(rustPluginPlan(root, 'harmony')));
} else if (command === 'build') {
  buildRustPlugins(root, 'harmony', { abis });
} else {
  throw new Error('未知的鸿蒙 Rust 构建操作');
}
