import { createHash } from 'node:crypto';
/** Local test receiver only. Accepts the exact public synthetic fixture, never
 * user files. In-memory/expiring, not a production durability/auth example. */
export function createResumableUploadFixture(fixture) {
  const bytes = Buffer.from(fixture), sha256=createHash('sha256').update(bytes).digest('hex');
  const records=new Map();let sequence=0;
  return (request,response) => {
    let parts=[],length=0,rejected=false;
    const fail=status=>{if(rejected)return;rejected=true;parts=[];response.writeHead(status);response.end('{}');};
    if(Number(request.headers['content-length'])>131072){fail(413);request.resume();return;}
    request.on('data',part=>{if(rejected)return;length+=part.length;if(length>131072)fail(413);else parts.push(part);});
    request.on('aborted',()=>{parts=[];});request.on('error',()=>{parts=[];if(!response.writableEnded)response.destroy();});
    request.on('end',()=>{
      if(rejected)return;let p;try{p=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{fail(422);return;}parts=[];
      const base=['protocol','op','bindingId','size','sha256','chunkBytes','uploadId'], allowed=p?.op==='append'?[...base,'offset','base64','chunkSha256']:base;
      if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(key=>!allowed.includes(key))||p.protocol!=='mizar-upload-v1'||!['probe','append','commit'].includes(p.op)||typeof p.bindingId!=='string'||!/^demo:[A-Za-z0-9._:-]{1,100}$/.test(p.bindingId)||p.size!==bytes.length||p.sha256!==sha256||!Number.isInteger(p.chunkBytes)||p.chunkBytes<1||p.chunkBytes>65536){fail(422);return;}
      const now=Date.now();for(const [key,r]of records)if(now-r.created>120000)records.delete(key);
      let r=p.uploadId===null?[...records.values()].find(value=>value.bindingId===p.bindingId):records.get(p.uploadId);
      if(p.op==='probe'&&!r&&p.uploadId===null){if(records.size>=16){fail(429);return;}r={protocol:p.protocol,bindingId:p.bindingId,size:p.size,sha256,chunkBytes:p.chunkBytes,uploadId:`fixture:${++sequence}`,offset:0,committed:false,created:now};records.set(r.uploadId,r);}
      if(!r||r.bindingId!==p.bindingId||r.chunkBytes!==p.chunkBytes){fail(409);return;}
      if(p.op==='append'){
        if(r.committed||p.offset!==r.offset||typeof p.base64!=='string'||p.base64.length>87384){fail(409);return;}
        const chunk=Buffer.from(p.base64,'base64'),expected=bytes.subarray(r.offset,Math.min(bytes.length,r.offset+r.chunkBytes));
        if(chunk.length===0||!chunk.equals(expected)||chunk.toString('base64')!==p.base64||p.chunkSha256!==createHash('sha256').update(chunk).digest('hex')){fail(422);return;}
        // The exact immutable synthetic bytes are known in advance. No body is stored.
        r.offset+=chunk.length;
      }
      if(p.op==='commit'){if(r.offset!==r.size){fail(409);return;}r.committed=true;}
      const {created,...receipt}=r;response.setHeader('Content-Type','application/json; charset=utf-8');response.end(JSON.stringify(receipt));
    });
  };
}
