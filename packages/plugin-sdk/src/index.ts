import { MizarError, normalizeMizarError } from '@mizar/core';
import type { Mizar, MizarCapabilities, MizarTarget, PluginDefinition } from '@mizar/core';
import { validatePluginContract, assertPluginRequirements, assertPluginNativeCatalog, permissionScopeForTarget } from '../../core/plugin-contract.mjs';
import type { PluginContract, NativeModuleCatalog } from '../../core/plugin-contract.mjs';
import { createCancellationController } from '../../core/src/cancellation.ts';
export type { PluginContract, NativeModuleCatalog } from '../../core/plugin-contract.mjs';

export type PluginMethods = Record<string,(args?:unknown,context?:PluginCallContext)=>unknown>;
export type PluginCleanup = () => void | Promise<void>;
export interface PluginResourceOptions { key:string;id:string;bytes?:number;/** Must be an exact, idempotent native release ACK, not a scheduled cleanup. */release():boolean|Promise<boolean> }
export interface PluginResourceLease { readonly released:boolean;release():Promise<boolean> }
export interface PluginCallContext { readonly signal:AbortSignal;readonly deadline:number;onCancel(cancel:PluginCleanup):void;trackResource(resource:PluginResourceOptions):PluginResourceLease }
/** Internal core-to-SDK deadline bridge; never read from business arguments. */
interface PluginDispatchContext { readonly signal:AbortSignal;readonly deadline:number }

export interface PluginContext {
  readonly api: Mizar;
  readonly appId: string;
  readonly environment: string;
  readonly target: MizarTarget;
  /** Intent metadata only, not an OS grant or an untrusted-JS sandbox. */
  readonly contract?:PluginContract;
  trackResource(resource:PluginResourceOptions):PluginResourceLease;
  /** Register resources as soon as they are acquired, before awaiting more work. */
  onDispose(cleanup: PluginCleanup): void;
}

export interface PluginImplementation<Methods extends PluginMethods = PluginMethods> {
  methods: Methods;
  dispose?: PluginCleanup;
}

export interface MizarPlugin<Methods extends PluginMethods = PluginMethods> {
  readonly name: string;
  readonly version: string;
  /** Omitted means the implementation accepts every framework target. */
  readonly targets?: readonly MizarTarget[];
  readonly contract?:PluginContract;
  setup(context: PluginContext): PluginImplementation<Methods> | Promise<PluginImplementation<Methods>>;
}

export interface PluginInstallation {
  readonly names: readonly string[];
  /** Idempotent; waits for cleanup and rejects PLUGIN_ERROR if cleanup failed. */
  dispose(): Promise<void>;
}

const targets: readonly MizarTarget[] = ['web', 'lynx', 'taro', 'unknown'];
const reservations = new WeakMap<Mizar, Set<string>>();
const installationResources=new Map<string,Map<string,PluginResourceLease>>();
const runtimeResources=new WeakMap<Mizar,Map<string,Map<string,PluginResourceLease>>>();
const resourceSize=new WeakMap<PluginResourceLease,number>();
const physicalCalls=new Set<object>();
type NativeCatalogAPI=Mizar&{getNativeModuleCatalog?():Promise<NativeModuleCatalog>};
function contractError(error:unknown):never{const d=error&&typeof error==='object'?Object.getOwnPropertyDescriptor(error,'code'):undefined;const code=d&&'value'in d&&['INVALID_ARGUMENT','UNSUPPORTED','RESOURCE_EXHAUSTED','SYSTEM_ERROR'].includes(d.value)?d.value:'INVALID_ARGUMENT';throw new MizarError(code,'Plugin contract validation failed');}
async function requirements(api:Mizar,contract:PluginContract|undefined,method?:string){if(!contract)return;try{assertPluginRequirements(contract,{canIUse:name=>api.canIUse(name),plugins:api.getCapabilities().plugins},method);if(contract.native){const reader=(api as NativeCatalogAPI).getNativeModuleCatalog;if(typeof reader!=='function')throw new MizarError('UNSUPPORTED','Actual registered native metadata is absent');assertPluginNativeCatalog(contract,await reader.call(api));}}catch(error){if(error instanceof MizarError)throw error;contractError(error);}}
async function preflightContracts(api:Mizar,plugins:readonly MizarPlugin[],capabilities:MizarCapabilities){
  const versions:Record<string,string>=Object.create(null);
  for(const name of Object.keys(capabilities.plugins))versions[name]=capabilities.plugins[name];
  let catalog:NativeModuleCatalog|undefined;
  try{
    for(const plugin of plugins){
      const contract=plugin.contract;
      if(contract){
        // Only preceding registrations can satisfy dependencies. This is a
        // plan check; the actual live registry is checked again before setup.
        assertPluginRequirements(contract,{canIUse:name=>api.canIUse(name),plugins:versions});
        if(contract.native){
          if(catalog===undefined){const reader=(api as NativeCatalogAPI).getNativeModuleCatalog;if(typeof reader!=='function')throw new MizarError('UNSUPPORTED','Actual registered native metadata is absent');catalog=await reader.call(api);}
          assertPluginNativeCatalog(contract,catalog);
        }
      }
      versions[plugin.name]=plugin.version;
    }
  }catch(error){if(error instanceof MizarError)throw error;contractError(error);}
}

function invalid(message: string): never {
  throw new MizarError('INVALID_ARGUMENT', message, { operation: 'installPlugins' });
}

function ownData(value:unknown,key:string):unknown {
  if(!value||typeof value!=='object')return undefined;
  const descriptor=Object.getOwnPropertyDescriptor(value,key);
  if(descriptor&&!('value'in descriptor))invalid('Plugin declarations and resources cannot contain accessors');
  return descriptor?.value;
}
function snapshotPlugin<Methods extends PluginMethods>(plugin:MizarPlugin<Methods>):MizarPlugin<Methods> {
  const name=ownData(plugin,'name'),version=ownData(plugin,'version'),setup=ownData(plugin,'setup');
  if (typeof name !== 'string' || !name.trim() || name.length>256
      || typeof version !== 'string' || !version.trim() || version.length>256
      || typeof setup !== 'function') {
    invalid('A plugin requires a non-empty name, version and setup function');
  }
  const inputTargets=ownData(plugin,'targets');let selected:readonly MizarTarget[]|undefined;
  if(inputTargets!==undefined){
    if(!Array.isArray(inputTargets)||Object.getPrototypeOf(inputTargets)!==Array.prototype||inputTargets.length>targets.length)invalid(`Plugin ${name} has invalid targets`);
    const list:MizarTarget[]=[];
    for(let index=0;index<inputTargets.length;index++){
      const value=ownData(inputTargets,String(index));
      if(!targets.includes(value as MizarTarget)||list.includes(value as MizarTarget))invalid(`Plugin ${name} has invalid targets`);
      list.push(value as MizarTarget);
    }
    if(Reflect.ownKeys(inputTargets).some(key=>typeof key!=='string'||key!=='length'&&!/^(0|[1-9][0-9]*)$/.test(key)))invalid(`Plugin ${name} has invalid targets`);
    selected=Object.freeze(list);
  }
  let contract:PluginContract|undefined;
  try{contract=validatePluginContract(ownData(plugin,'contract'));}catch(error){if(error instanceof MizarError)throw error;contractError(error);}
  return Object.freeze({name,version,setup:setup as MizarPlugin<Methods>['setup'],...(selected===undefined?{}:{targets:selected}),...(contract===undefined?{}:{contract})});
}

/** A framework plugin definition, not evidence that any native SDK is available. */
export function definePlugin<Methods extends PluginMethods>(plugin: MizarPlugin<Methods>): MizarPlugin<Methods> {
  return snapshotPlugin(plugin);
}

interface PluginState {
  readonly name: string;
  readonly methods: PluginDefinition['methods'];
  readonly cancelled: Promise<never>;
  readonly errors: unknown[];
  unregister?: () => void;
  readonly context: PluginContext;
  assertOpen(): void;
  deferCleanup(after: Promise<void>): void;
  close(): void;
  accept(implementation: PluginImplementation): void;
  settle(): Promise<void>;
}

function createState(api: Mizar, plugin: MizarPlugin, capabilities: MizarCapabilities, release: () => void): PluginState {
  const methods: PluginDefinition['methods'] = Object.create(null);
  const cleanups: PluginCleanup[] = [];
  const seen = new Set<PluginCleanup>();
  const errors: unknown[] = [];
  const resources=new Set<PluginResourceLease>();
  const executing=new Map<string,number>();
  const callStops=new Set<()=>void>();
  let closed = false;
  let cleanupQueue = Promise.resolve();
  let rejectCancelled!: (error: MizarError) => void;
  const cancelled = new Promise<never>((_, reject) => { rejectCancelled = reject; });
  // Core's dispose callback is synchronous. Async cleanup errors are collected,
  // never thrown into core.dispose or left as unhandled Promise rejections.
  void cancelled.catch(() => {});

  function assertOpen() {
    if (closed) throw new MizarError('CANCELLED', `Plugin ${plugin.name} was disposed`, { operation: 'installPlugins' });
  }
  function enqueue(cleanup: PluginCleanup) {
    cleanupQueue = cleanupQueue.then(async () => {
      try { await cleanup(); } catch (error) { errors.push(error); }
    });
  }
  function onDispose(cleanup: PluginCleanup) {
    if (typeof cleanup !== 'function') invalid(`Plugin ${plugin.name} cleanup must be a function`);
    if (seen.has(cleanup)) return;
    seen.add(cleanup);
    if (closed) enqueue(cleanup);
    else cleanups.push(cleanup);
  }
  function trackResource(input:PluginResourceOptions,allowed?:readonly string[]):PluginResourceLease{
    const key=ownData(input,'key'),id=ownData(input,'id'),release=ownData(input,'release'),bytes=ownData(input,'bytes')??0;
    const descriptor=plugin.contract?.resources?.find(item=>item.key===key);if(!descriptor||allowed&&!allowed.includes(descriptor.key))invalid('Resource key is not declared for this plugin operation');
    if(typeof id!=='string'||!/^[A-Za-z0-9_.:-]{1,256}$/.test(id)||typeof release!=='function'||typeof bytes!=='number'||!Number.isSafeInteger(bytes)||bytes<0)invalid('Resource needs a bounded identifier/bytes and an actual release ACK');
    const global=descriptor.scope==='app-installation'||descriptor.scope==='process-cache';
    const scopeKey=JSON.stringify([descriptor.scope,descriptor.scope==='process-cache'?'process':capabilities.appId,plugin.name,descriptor.key]);
    let table=installationResources;
    if(!global){table=runtimeResources.get(api)??new Map();runtimeResources.set(api,table);}
    const ledger=table.get(scopeKey)??new Map<string,PluginResourceLease>();
    let total=0;for(const lease of ledger.values())total+=resourceSize.get(lease)??0;
    if(ledger.size>=descriptor.maxCount||ledger.has(id)||bytes>(descriptor.maxBytes??67108864)-total)throw new MizarError('RESOURCE_EXHAUSTED','Plugin resource quota has not received a physical release ACK');
    let released=false,inflight:Promise<boolean>|undefined;
    const lease:PluginResourceLease=Object.freeze({get released(){return released;},release(){if(released)return Promise.resolve(true);if(inflight)return inflight;inflight=Promise.resolve().then(()=>release.call(input)).then(ack=>{if(ack!==true){if(ack!==false)throw new MizarError('PLUGIN_ERROR','Resource cleanup did not return an exact physical ACK');return false;}released=true;resources.delete(lease);resourceSize.delete(lease);if(ledger.get(id)===lease)ledger.delete(id);if(!ledger.size&&table.get(scopeKey)===ledger)table.delete(scopeKey);return true;}).finally(()=>{inflight=undefined;});return inflight;}});
    resources.add(lease);resourceSize.set(lease,bytes);ledger.set(id,lease);table.set(scopeKey,ledger);
    onDispose(async()=>{if(!await lease.release())throw new MizarError('PLUGIN_ERROR','Plugin resource cleanup is pending; its budget is retained');});return lease;
  }
  async function callDeclared(name:string,method:PluginMethods[string],implementation:PluginImplementation,args:unknown,parent?:PluginDispatchContext):Promise<unknown>{
    assertOpen();const policy=plugin.contract?.methods?.[name],timeout=policy?.timeout??30000,deadline=Math.min(Date.now()+timeout,parent?.deadline??Infinity),controller=createCancellationController();
    if(parent?.signal.aborted)throw parent.signal.reason instanceof MizarError?parent.signal.reason:new MizarError('CANCELLED','Core plugin operation was cancelled');
    if(Date.now()>=deadline)throw new MizarError('TIMEOUT','Plugin deadline expired before SDK dispatch');
    const token={};if(physicalCalls.size>=32||(executing.get(name)??0)>=(policy?.maxConcurrent??8))throw new MizarError('RESOURCE_EXHAUSTED','Unacknowledged plugin work reached its concurrency limit');physicalCalls.add(token);executing.set(name,(executing.get(name)??0)+1);
    const cancellation=new Set<PluginCleanup>(),owned=new Set<PluginResourceLease>();let terminal=false;let timer:ReturnType<typeof setTimeout>|undefined;
    const abort=(error:MizarError,reject:(error:unknown)=>void)=>{if(terminal)return;terminal=true;controller.abort(error);for(const cancel of cancellation)try{Promise.resolve(cancel()).catch(error=>errors.push(error));}catch(error){errors.push(error);}cancellation.clear();reject(error);};
    return new Promise((resolve,reject)=>{
      const stop=()=>abort(new MizarError('CANCELLED','Plugin operation owner was disposed'),reject);callStops.add(stop);timer=setTimeout(()=>abort(new MizarError('TIMEOUT','Plugin operation deadline expired; physical work retains its token'),reject),Math.max(0,deadline-Date.now()));
      const parentStopped=()=>abort(parent?.signal.reason instanceof MizarError?parent.signal.reason:new MizarError(Date.now()>=deadline?'TIMEOUT':'CANCELLED','Core plugin operation was cancelled'),reject);
      parent?.signal.addEventListener('abort',parentStopped,{once:true});
      if(parent?.signal.aborted)parentStopped();
      const context:PluginCallContext=Object.freeze({signal:controller.signal,deadline,onCancel(cancel:PluginCleanup){if(typeof cancel!=='function')invalid('Plugin cancellation must be a function');if(controller.signal.aborted){try{Promise.resolve(cancel()).catch(error=>errors.push(error));}catch(error){errors.push(error);}}else cancellation.add(cancel);},trackResource(resource:PluginResourceOptions){const lease=trackResource(resource,policy?.resources??[]);owned.add(lease);return lease;}});
      const live=()=>{assertOpen();if(controller.signal.aborted)throw controller.signal.reason;if(terminal||Date.now()>=deadline)throw new MizarError('TIMEOUT','Plugin deadline expired before implementation dispatch');};
      const work=Promise.resolve().then(async()=>{live();await requirements(api,plugin.contract,name);live();for(const requested of policy?.permissions??[]){const intent=plugin.contract?.permissions?.find(item=>item.name===requested),expected=permissionScopeForTarget(capabilities.target);if(!intent||!expected||intent.scope!==expected||!api.canIUse('checkPermission'))throw new MizarError('UNSUPPORTED','A declared permission scope has no matching implementation');const result=await api.checkPermission({name:requested});live();if(result.name!==requested||result.scope!==intent.scope||result.status!=='granted'&&!(intent.allowLimited===true&&result.status==='limited'))throw new MizarError(result.status==='unsupported'?'UNSUPPORTED':'PERMISSION_DENIED','Plugin permission has not actually been granted in its declared scope');}live();return method.call(implementation.methods,args,context);});
      void work.then(value=>{if(!terminal){terminal=true;clearTimeout(timer);callStops.delete(stop);resolve(value);}},error=>{if(!terminal){terminal=true;clearTimeout(timer);callStops.delete(stop);reject(error);}}).finally(async()=>{physicalCalls.delete(token);executing.set(name,Math.max(0,(executing.get(name)??1)-1));clearTimeout(timer);callStops.delete(stop);parent?.signal.removeEventListener('abort',parentStopped);cancellation.clear();if(closed||controller.signal.aborted)for(const lease of owned)try{if(!await lease.release())errors.push(new MizarError('PLUGIN_ERROR','Late native resource cleanup is still pending'));}catch(error){errors.push(error);}});
    });
  }

  const state: PluginState = {
    name: plugin.name, methods, cancelled, errors, assertOpen,
    context: Object.freeze({
      api, appId: capabilities.appId, environment: capabilities.environment,
      target: capabilities.target, onDispose,
      ...(plugin.contract===undefined?{}:{contract:plugin.contract}),trackResource,
    }),
    deferCleanup(after) {
      if (!closed) cleanupQueue = cleanupQueue.then(() => after);
    },
    close() {
      if (closed) return;
      closed = true;
      for(const stop of [...callStops])stop();
      rejectCancelled(new MizarError('CANCELLED', `Plugin ${plugin.name} was disposed`, { operation: 'callPlugin' }));
      release();
      while (cleanups.length) enqueue(cleanups.pop()!);
    },
    accept(implementation) {
      if (!implementation || typeof implementation !== 'object') invalid(`Plugin ${plugin.name} setup must return an implementation`);
      const returnedDispose=ownData(implementation,'dispose');
      if(returnedDispose!==undefined){if(typeof returnedDispose!=='function')invalid(`Plugin ${plugin.name} cleanup must be a function`);onDispose(returnedDispose as PluginCleanup);}
      const returnedMethods=ownData(implementation,'methods');
      if (!returnedMethods || typeof returnedMethods !== 'object'||Array.isArray(returnedMethods)) {
        invalid(`Plugin ${plugin.name} methods must be functions`);
      }
      const actual:PluginMethods=Object.create(null);
      for(const name of Object.keys(returnedMethods)){const method=ownData(returnedMethods,name);if(typeof method!=='function')invalid(`Plugin ${plugin.name} methods must be functions`);actual[name]=method as (args?:unknown)=>unknown;}
      for(const name of Object.keys(plugin.contract?.methods??{}))if(!Object.prototype.hasOwnProperty.call(actual,name))invalid('A declared plugin method has no real implementation');
      assertOpen();
      for (const [name, method] of Object.entries(actual)) {
        const invoke = (args?: unknown,parent?:PluginDispatchContext) => {
          assertOpen();
          if(plugin.contract)return callDeclared(name,method,{methods:actual},args,parent);
          return Promise.race([
            Promise.resolve().then(() => { assertOpen(); return method.call(returnedMethods, args); }),
            cancelled,
          ]);
        };
        methods[name]=invoke;
      }
    },
    async settle() {
      // A cleanup may register another cleanup while the queue is running.
      let observed: Promise<void>;
      do { observed = cleanupQueue; await observed; } while (observed !== cleanupQueue);
    },
  };
  return state;
}

async function disposeStates(states: readonly PluginState[]): Promise<unknown[]> {
  const errors: unknown[] = [];
  let precedingCleanup = Promise.resolve();
  for (const state of [...states].reverse()) {
    // Remove/cancel every registration synchronously, while retaining strictly
    // ordered async cleanup. A slow last plugin must not leave earlier methods
    // callable during the teardown await.
    state.deferCleanup(precedingCleanup);
    try { state.unregister?.(); } catch (error) { errors.push(error); }
    state.close();
    precedingCleanup = state.settle();
  }
  await precedingCleanup;
  for (const state of [...states].reverse()) errors.push(...state.errors);
  return errors;
}

/**
 * Install a batch atomically against one concrete configureMizar/createMizar
 * instance. Await this Promise before mounting pages that call its plugins.
 */
export async function installPlugins(api: Mizar, plugins: readonly MizarPlugin[]): Promise<PluginInstallation> {
  if (!api || typeof api.getCapabilities !== 'function' || typeof api.registerPlugin !== 'function') {
    invalid('installPlugins requires a Mizar instance');
  }
  if (!Array.isArray(plugins)||Object.getPrototypeOf(plugins)!==Array.prototype) invalid('plugins must be an array');
  const selected:MizarPlugin[]=[];
  for(let index=0;index<plugins.length;index++)selected.push(snapshotPlugin(ownData(plugins,String(index)) as MizarPlugin));
  const capabilities = api.getCapabilities();
  const reserved = reservations.get(api) ?? new Set<string>();
  reservations.set(api, reserved);
  const names = new Set<string>();
  // Validate the whole list before starting setup or reserving any name.
  for (const plugin of selected) {
    if (names.has(plugin.name) || Object.prototype.hasOwnProperty.call(capabilities.plugins, plugin.name) || reserved.has(plugin.name)) {
      invalid(`Plugin ${plugin.name} is already registered or being installed`);
    }
    if (plugin.targets && !plugin.targets.includes(capabilities.target)) {
      throw new MizarError('UNSUPPORTED', `Plugin ${plugin.name} does not support ${capabilities.target}`, { operation: 'installPlugins' });
    }
    names.add(plugin.name);
  }
  for (const name of names) reserved.add(name);
  const states: PluginState[] = [];
  let preflight:Promise<void>|undefined;
  try {
    for (const plugin of selected) {
      const state = createState(api, plugin, capabilities, () => reserved.delete(plugin.name));
      states.push(state);
      // Register an empty method table first to participate in core disposal
      // while setup is pending. No method is callable until setup succeeds.
      const registration:PluginDefinition&{contract?:PluginContract}={
        name: plugin.name, version: plugin.version, methods: state.methods,
        dispose: () => state.close(),
        ...(plugin.contract===undefined?{}:{contract:plugin.contract}),
      };
      state.unregister = api.registerPlugin(registration);
      const setup = Promise.resolve().then(async () => {
        state.assertOpen();
        preflight??=preflightContracts(api,selected,capabilities);
        await preflight;
        state.assertOpen();
        await requirements(api,plugin.contract);
        state.assertOpen();
        return plugin.setup(state.context);
      }).then(implementation => state.accept(implementation));
      await Promise.race([setup, state.cancelled]);
    }
  } catch (error) {
    const cleanupErrors = await disposeStates(states);
    for (const name of names) reserved.delete(name);
    if (cleanupErrors.length) {
      throw new MizarError('PLUGIN_ERROR', 'Plugin installation failed and rollback reported cleanup errors', {
        operation: 'installPlugins', cause: { error, cleanupErrors },
      });
    }
    throw normalizeMizarError(error, 'PLUGIN_ERROR', 'installPlugins');
  }

  let disposal: Promise<void> | undefined;
  return Object.freeze({
    names: Object.freeze([...names]),
    dispose(): Promise<void> {
      disposal ??= disposeStates(states).then(cleanupErrors => {
        if (cleanupErrors.length) throw new MizarError('PLUGIN_ERROR', 'Plugin cleanup failed', {
          operation: 'disposePlugins', cause: { cleanupErrors },
        });
      });
      return disposal;
    },
  });
}
