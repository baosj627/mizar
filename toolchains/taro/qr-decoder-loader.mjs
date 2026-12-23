const failure=(code,message,cause)=>Object.assign(new Error(message),{code,...(cause===undefined?{}:{cause})});
function loadFailure(cause){
  const descriptor=cause&&typeof cause==='object'?(Object.getOwnPropertyDescriptor(cause,'errMsg')??Object.getOwnPropertyDescriptor(cause,'message')):undefined;
  const detail=descriptor&&typeof descriptor.value==='string'?descriptor.value.slice(0,512):'';
  return failure('SYSTEM_ERROR','Packaged QR decoder loading failed'+(detail?': '+detail:''),cause);
}
/** Fixed packaged decoder only. No paths, URLs or provider modules supplied
 * by callers. One unknown physical load stays shared until actual settlement.
 */
export function createWechatQrDecoderLoader(getRequire,loadPhysical,inSubpackage=true){
  if(typeof getRequire!=='function'||typeof loadPhysical!=='function'||typeof inSubpackage!=='boolean')throw failure('INVALID_ARGUMENT','QR decoder requires a fixed native-dispatch port and package mode');
  let cached,pending;
  function available(){let loader;try{loader=getRequire();}catch{return false;}return typeof loader==='function'&&(!inSubpackage||typeof loader.async==='function');}
  async function load(check){
    if(typeof check!=='function')throw failure('INVALID_ARGUMENT','QR decoder requires its active image-task gate');
    check();
    if(!available())throw failure('UNSUPPORTED',inSubpackage?'This WeChat runtime does not provide actual native require.async':'This WeChat runtime does not provide actual native require');
    if(cached){check();return cached;}
    if(!pending){
      pending=Promise.resolve().then(()=>loadPhysical()).then(value=>{
        const decoder=typeof value==='function'?value:value&&Object.getOwnPropertyDescriptor(value,'default')?.value;
        if(typeof decoder!=='function')throw failure('SYSTEM_ERROR','Packaged QR decoder did not return an actual function');
        cached=decoder;return decoder;
      },cause=>{throw loadFailure(cause);}).finally(()=>{pending=undefined;});
    }
    const decoder=await pending;check();return decoder;
  }
  return Object.freeze({available,load});
}
