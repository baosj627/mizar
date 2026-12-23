'use strict';
const fs=require('node:fs'),path=require('node:path');
const Module=require('node:module');
const maximumConfigurationBytes=65536;
const providerFailure=()=>new Error('Invalid application SDK configuration provider');
function record(value){return !!value&&typeof value==='object'&&!Array.isArray(value)&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);}
/** Read configuration without following a final symlink or allocating an unbounded buffer. */
function ordinaryConfiguration(file){
 const expected=fs.lstatSync(file);
 if(!expected.isFile()||expected.isSymbolicLink()||expected.size>maximumConfigurationBytes)throw providerFailure();
 const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
 try{
  const opened=fs.fstatSync(fd);
  if(!opened.isFile()||opened.dev!==expected.dev||opened.ino!==expected.ino||opened.size>maximumConfigurationBytes)throw providerFailure();
  const bytes=Buffer.alloc(maximumConfigurationBytes+1);let length=0;
  while(length<bytes.length){const size=fs.readSync(fd,bytes,length,bytes.length-length,null);if(!size)break;length+=size;}
  if(length>maximumConfigurationBytes||fs.fstatSync(fd).size>maximumConfigurationBytes)throw providerFailure();
  return bytes.toString('utf8',0,length);
 }finally{fs.closeSync(fd);}
}
/** Optional trusted build hook. Runtime bundles must never import its private output. */
function applicationConfiguration(root,name){
 try{
  const project=fs.realpathSync(root),workspaceFile=path.join(project,'mizar.workspace.json');
  if(!fs.statSync(project).isDirectory())throw providerFailure();
  let workspaceSource;
  try{workspaceSource=ordinaryConfiguration(workspaceFile);}catch(error){if(error.code==='ENOENT')return undefined;throw error;}
  const workspace=JSON.parse(workspaceSource);
  if(!record(workspace))throw providerFailure();
  if(!Object.hasOwn(workspace,'sdkConfigProvider'))return undefined;
  const relative=workspace.sdkConfigProvider;
  if(typeof relative!=='string'||!relative||relative.length>1024||path.isAbsolute(relative)||relative.includes('\\')||/[\u0000-\u001f\u007f-\u009f]/.test(relative)||!relative.endsWith('.cjs'))throw providerFailure();
  const segments=relative.split('/');
  if(segments.some(segment=>!segment||segment==='.'||segment==='..'))throw providerFailure();
  let file=project;
  for(const [index,segment]of segments.entries()){
   file=path.join(file,segment);const info=fs.lstatSync(file);
   if(info.isSymbolicLink()||(index<segments.length-1&&!info.isDirectory()))throw providerFailure();
  }
  const actual=fs.realpathSync(file),inside=path.relative(project,actual);
  if(!inside||path.isAbsolute(inside)||inside==='..'||inside.startsWith('..'+path.sep))throw providerFailure();
  // Compile the already checked bytes without caching the hook or descriptor.
  // The hook must read its own application data afresh instead of require(JSON).
  const source=ordinaryConfiguration(actual),provider=new Module(actual);
  provider.filename=actual;provider.paths=Module._nodeModulePaths(path.dirname(actual));
  provider._compile(source,actual);provider.loaded=true;
  if(typeof provider.exports!=='function')throw providerFailure();
  const value=provider.exports(Object.freeze({root:project,name}));
  if(value===undefined)return undefined;
  if(value&&typeof value.then==='function'){void Promise.resolve(value).catch(()=>{});throw providerFailure();}
  if(!record(value))throw providerFailure();
  return value;
 }catch{throw providerFailure();}
}
function choices(root, platform) {
  const platforms = ['android', 'ios', 'harmony'];
  if (platform !== undefined && !platforms.includes(platform)) throw new Error('Invalid native SDK platform');
  const file = path.join(root, 'mizar.plugins.json');
  let value;
  try {
    value = JSON.parse(ordinaryConfiguration(file));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw new Error('Invalid mizar.plugins.json');
  }
  if (!record(value) || value.schema !== 1 || !record(value.plugins)) throw new Error('Invalid plugin schema');
  return Object.fromEntries(Object.entries(value.plugins).map(([name, entry]) => {
    if (!/^[a-z][a-zA-Z0-9-]{0,63}$/.test(name) || name === 'constructor' || name === 'prototype') {
      throw new Error('Invalid plugin name');
    }
    if (!record(entry) || Object.keys(entry).some(k => !['enabled', 'platforms'].includes(k)) || typeof entry.enabled !== 'boolean') {
      throw new Error(name + ' requires enabled: boolean');
    }
    const targets = entry.platforms;
    if (targets !== undefined && (!Array.isArray(targets) || !targets.length || targets.length > platforms.length ||
        new Set(targets).size !== targets.length || targets.some(target => !platforms.includes(target)))) {
      throw new Error(name + ' platforms must be a nonempty native platform list');
    }
    return [name, entry.enabled && (platform === undefined || targets === undefined || targets.includes(platform))];
  }));
}
function local(root,name){if(typeof name!=='string'||!/^[a-z][a-z0-9-]{0,63}$/.test(name))throw new Error('Invalid SDK configuration name');const provided=applicationConfiguration(root,name);if(provided!==undefined)return provided;const file=path.join(root,'.mizar.'+name+'.local.json');if(!fs.existsSync(file))throw new Error(name+': missing application-local SDK configuration');const stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)throw new Error(name+': invalid application-local SDK configuration');try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{throw new Error(name+': invalid application-local SDK configuration');}}
module.exports={choices,local};
