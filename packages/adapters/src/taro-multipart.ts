import {MizarError} from '../../core/src/errors.ts';
import type {ManagedFile,UploadFileOptions,UploadFileResult} from '../../core/src/types.ts';
import type {TaroRuntime} from './taro.ts';
import {sandboxUtf8Bytes} from '../../core/src/sandbox-files.mjs';
/** WeChat uploadFile supports one part only. A bounded binary request preserves
 * repeated file names in one POST instead of silently splitting a transaction. */
export async function uploadTaroMultipart(taro:TaroRuntime,resources:{acquire(id:string):{file:ManagedFile;release():void}},options:UploadFileOptions):Promise<UploadFileResult>{
  const filesystem=taro.getFileSystemManager?.();if(!filesystem?.readFile||!taro.request)throw new MizarError('UNSUPPORTED','Binary multipart requires file reads and request');
  const leases:{file:ManagedFile;release():void}[]=[];let task:{abort():void}|undefined,aborted=false;
  const cancel=()=>{aborted=true;task?.abort();};options.signal?.addEventListener('abort',cancel,{once:true});
  const deadline=Date.now()+(options.timeout??60000);const timer=setTimeout(cancel,options.timeout??60000);
  const active=()=>{if(options.signal?.aborted||aborted)throw new MizarError(Date.now()>=deadline?'TIMEOUT':'CANCELLED','Multipart request cancelled');};
  try{
    active();const parts=[{fileId:options.fileId,name:options.name??'file'},...(options.additionalFiles??[])];
    let size=0;for(const part of parts){const lease=resources.acquire(part.fileId);leases.push(lease);size+=lease.file.size;if(size>10*1024*1024)throw new MizarError('RESOURCE_EXHAUSTED','Mini-program multipart body exceeds 10MiB');}
    const boundary=`Mizar-${Date.now()}-${Math.random().toString(36).slice(2)}`,chunks:Uint8Array[]=[];
    const append=(text:string)=>chunks.push(sandboxUtf8Bytes(text));
    for(const [name,value]of Object.entries(options.formData??{}))append(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
    for(let index=0;index<parts.length;index++){
      active();const file=leases[index]!.file,name=parts[index]!.name;
      const data=await new Promise<ArrayBuffer>((resolve,reject)=>filesystem.readFile({filePath:file.path,success:result=>typeof result.data==='string'?reject(new MizarError('MEDIA_ERROR','Expected binary multipart bytes')):resolve(result.data),fail:reject}));active();
      if(data.byteLength!==file.size)throw new MizarError('MEDIA_ERROR','Multipart source changed during read');
      const fileName=(file.name??`file-${index}`).replace(/[\r\n\0"/\\]/g,'_').slice(0,128);
      append(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${fileName}"\r\nContent-Type: application/octet-stream\r\n\r\n`);chunks.push(new Uint8Array(data));append('\r\n');
    }
    append(`--${boundary}--\r\n`);const body=new Uint8Array(chunks.reduce((sum,value)=>sum+value.length,0));let offset=0;for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.length;}active();
    return await new Promise<UploadFileResult>((resolve,reject)=>{
      const request=taro.request!({url:options.url,method:'POST',data:body.buffer,header:{...options.headers,'content-type':`multipart/form-data; boundary=${boundary}`},timeout:Math.max(1,deadline-Date.now()),dataType:'text',responseType:'text',
        success:response=>{try{active();const data=typeof response.data==='string'?response.data:JSON.stringify(response.data);if(sandboxUtf8Bytes(data).byteLength>4*1024*1024)throw new MizarError('RESOURCE_EXHAUSTED','Upload response exceeds 4MiB');resolve({statusCode:response.statusCode,data,headers:Object.fromEntries(Object.entries(response.header??{}).map(([key,value])=>[key.toLowerCase(),String(value)]))});}catch(error){reject(error);}},fail:error=>reject(aborted?new MizarError(Date.now()>=deadline?'TIMEOUT':'CANCELLED','Multipart request cancelled'):error)});
      task=request;if(aborted)request.abort();if(typeof request.then==='function')void Promise.resolve(request).catch(()=>{});
    });
  }finally{clearTimeout(timer);options.signal?.removeEventListener('abort',cancel);for(const lease of leases)lease.release();}
}
