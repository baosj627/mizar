export const SANDBOX_DIRECTORY_COUNT:number;
export function sandboxDirectoryRecord(input:unknown):{path:string;size:0;lastModified:number;data:''};
export function sandboxDirectoryListing(files:any[],directories:any[],path?:string):any;
export function sandboxDirectoryEmpty(files:any[],directories:any[],path:string):void;
export function sandboxDirectoryResult(operation:string,input:unknown,path?:string):any;
