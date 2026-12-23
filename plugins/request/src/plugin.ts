import {definePlugin} from '@mizar/plugin-sdk';
import {MizarError} from '@mizar/core';
import type {UploadFileOptions} from '@mizar/core';
/** Generic, application-independent multipart transport. Every part is an owned file. */
export const requestPlugin=definePlugin({name:'request',version:'0.1.0',setup(context){return {methods:{
  async uploadMultipart(args:unknown,call){
    const input=args as Omit<UploadFileOptions,'fileId'|'additionalFiles'> & {files:{fileId:string;name:string}[]};
    if(!input||!Array.isArray(input.files)||input.files.length>9)throw new MizarError('INVALID_ARGUMENT','Multipart accepts at most nine owned files');
    // Text-only submissions are valid (e.g. a review with no new images).
    // Preserve the server's multipart contract in one request, not a different
    // JSON/form endpoint and not an artificial empty file attachment.
    if(input.files.length===0){
      const boundary=`Mizar-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      let data='',size=0;
      for(const [name,value] of Object.entries(input.formData??{})){
        if(!/^[a-zA-Z0-9_.-]{1,100}$/.test(name)||typeof value!=='string')throw new MizarError('INVALID_ARGUMENT','Invalid multipart text field');
        size+=(name.length+value.length)*3;if(size>65536)throw new MizarError('INVALID_ARGUMENT','Multipart fields exceed 64KiB');
        data+=`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
      }
      data+=`--${boundary}--\r\n`;
      return context.api.request<string>({url:input.url,method:'POST',effect:'write',data,headers:{...input.headers,'content-type':`multipart/form-data; boundary=${boundary}`},timeout:input.timeout,signal:call?.signal,responseType:'text'});
    }
    const [first,...additionalFiles]=input.files;
    return context.api.uploadFile({...input,fileId:first!.fileId,name:first!.name,additionalFiles,signal:call?.signal});
  }
}};}});
