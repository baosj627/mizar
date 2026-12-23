import {sandboxPath,sandboxFields,sandboxFailure} from './sandbox-files.mjs';
export const SANDBOX_DIRECTORY_COUNT=128;
export function sandboxDirectoryRecord(value) {
  try {const path=sandboxPath(value.path);if(value.size!==0||value.data!==''||!Number.isSafeInteger(value.lastModified)||value.lastModified<0)throw Error();return {path,size:0,lastModified:value.lastModified,data:''};}
  catch {throw sandboxFailure('STORAGE_ERROR','Invalid sandbox directory marker');}
}
export function sandboxDirectoryListing(files,directories,path='') {
  const prefix=path ? path+'/' : '', result=new Map();
  const add=(record,kind,explicit)=>{
    if(!record.path.startsWith(prefix))return;
    const suffix=record.path.slice(prefix.length),part=suffix.split('/')[0];if(!part)return;
    const entryPath=prefix+part, nested=suffix.includes('/'),entryKind=nested?'directory':kind,key=entryKind+':'+entryPath;
    const old=result.get(key);
    if(!old||!nested&&explicit)result.set(key,{path:entryPath,kind:entryKind,size:entryKind==='file'?record.size:null,lastModified:nested?null:record.lastModified,explicit:!nested&&explicit});
  };
  for(const file of files)add(file,'file',true);for(const directory of directories)add(directory,'directory',true);
  if(path&&!directories.some(directory=>directory.path===path)&&result.size===0)throw sandboxFailure('STORAGE_ERROR','Sandbox directory does not exist');
  return {entries:[...result.values()].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:a.kind<b.kind?-1:a.kind>b.kind?1:0)};
}
export function sandboxDirectoryEmpty(files,directories,path) {
  const prefix=path+'/';if(files.some(record=>record.path.startsWith(prefix))||directories.some(record=>record.path.startsWith(prefix)))throw sandboxFailure('STORAGE_ERROR','Only empty sandbox directories can be removed');
}
export function sandboxDirectoryResult(operation,input,path) {
  try {
    if(operation==='createDirectory'){const value=sandboxFields(input,['path','created']);if(value.path!==path||typeof value.created!=='boolean')throw Error();return {path:value.path,created:value.created};}
    if(operation==='removeDirectory'){const value=sandboxFields(input,['removed']);if(typeof value.removed!=='boolean')throw Error();return {removed:value.removed};}
    const value=sandboxFields(input,['entries']);if(!Array.isArray(value.entries)||value.entries.length>1024)throw Error();
    const prefix=path?path+'/':'', seen=new Set();
    const entries=value.entries.map(raw=>{const item=sandboxFields(raw,['path','kind','size','lastModified','explicit']);const itemPath=sandboxPath(item.path);if(!itemPath.startsWith(prefix)||itemPath.slice(prefix.length).includes('/')||!['file','directory'].includes(item.kind)||typeof item.explicit!=='boolean'||seen.has(item.kind+':'+itemPath))throw Error();seen.add(item.kind+':'+itemPath);if(item.kind==='file'&&(!item.explicit||!Number.isSafeInteger(item.size)||item.size<0||item.size>2097152||!Number.isSafeInteger(item.lastModified)||item.lastModified<0)||item.kind==='directory'&&(item.size!==null||item.explicit&&(!Number.isSafeInteger(item.lastModified)||item.lastModified<0)||!item.explicit&&item.lastModified!==null))throw Error();return item;});
    return {entries:entries.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:a.kind<b.kind?-1:a.kind>b.kind?1:0)};
  }catch {throw sandboxFailure('STORAGE_ERROR','Invalid sandbox directory receipt');}
}
