import { common } from '@kit.AbilityKit';
import { worker, MessageEvents, ThreadWorkerGlobalScope } from '@kit.ArkTS';
import { executeWorkerTask } from '../module/MizarTaskDatabase';
import { executeNativeDigestTask } from '../module/MizarTaskDigest';
import { MizarWorkerTask } from '../module/MizarTaskContext';
import { validateNativeTask, MizarNativeTaskError } from '../module/MizarTaskPolicy';

interface WorkerCommand { action: string; json: string; taskId: string; deadline: number; context: common.UIAbilityContext; code?: string }
interface WorkerReply { taskId: string; data: Object | null; error?: string }
const port: ThreadWorkerGlobalScope = worker.workerPort;
let active: MizarWorkerTask | null = null;
let stopping = false;
// This entrypoint deliberately exports nothing: ArkTS Worker module exports can
// cause jscrash. Testable production policy/engine are separate imported modules.
port.onmessage = (event: MessageEvents): void => {
  const command = event.data as WorkerCommand;
  if (command.action === 'shutdown') { stopping = true; if (!active) port.close(); else active.cancelled = 'CANCELLED'; return; }
  if (command.action === 'cancel') {
    if (active && active.args.taskId === command.taskId) active.cancelled = command.code === 'TIMEOUT' ? 'TIMEOUT' : 'CANCELLED'; return;
  }
  if (stopping) return;
  if (active) { const reply: WorkerReply = { taskId: command.taskId, data: null, error: 'RESOURCE_EXHAUSTED' }; port.postMessage(reply); return; }
  let task: MizarWorkerTask;
  try { task = new MizarWorkerTask(validateNativeTask(command.action, command.json), command.deadline); }
  catch (error) { const reply: WorkerReply = { taskId: command.taskId, data: null, error: error instanceof MizarNativeTaskError ? error.code : 'INVALID_ARGUMENT' }; port.postMessage(reply); return; }
  active = task;
  const work = command.action === 'runNativeTask' ? executeNativeDigestTask(command.action, command.json, task) : executeWorkerTask(command.action, command.json, command.context, task);
  work.then((data: Object): void => {
    const reply: WorkerReply = { taskId: task.args.taskId, data: data }; port.postMessage(reply);
  }, (error: Error): void => {
    const reply: WorkerReply = { taskId: task.args.taskId, data: null, error: error instanceof MizarNativeTaskError ? error.code : 'STORAGE_ERROR' }; port.postMessage(reply);
  }).finally((): void => { active = null; if (stopping) port.close(); });
};
