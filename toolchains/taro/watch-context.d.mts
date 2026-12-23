export interface WechatWatchCompilation {
  contextDependencies: Iterable<string> & { add(path:string):unknown;delete(path:string):boolean;has?(path:string):boolean };
  fileDependencies: { add(path:string):unknown };
}
export interface WechatWatchContextResult { filesReclassified:number;parentDirectoriesAdded:number }
export interface WechatWatchOptions {
  stat?:(path:string)=>{isFile():boolean;isDirectory():boolean};
  pathAPI?:{isAbsolute(path:string):boolean;dirname(path:string):string};
}
export function normalizeWechatWatchContexts(compilation:WechatWatchCompilation,options?:WechatWatchOptions):WechatWatchContextResult;
export interface WechatWatchInputResult extends WechatWatchContextResult { files:Set<string>;directories:Set<string>;missing:Set<string>;blockedMissingRetargeted:number }
export function normalizeWechatWatchInputs(files:Iterable<string>,directories:Iterable<string>,missing:Iterable<string>,options?:WechatWatchOptions):WechatWatchInputResult;
export class WechatWatchContextPlugin { apply(compiler:unknown):void }
