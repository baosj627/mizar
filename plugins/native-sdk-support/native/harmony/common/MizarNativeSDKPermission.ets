import { common } from '@kit.AbilityKit';
/** Host-created owner for optional SDKs. Never construct from bundle input. */
export class MizarNativeSDKPermission {
 readonly abilityContext:common.UIAbilityContext;
 private active:boolean=true;
 private cleanups:Set<()=>void>=new Set();
 constructor(context:common.UIAbilityContext){this.abilityContext=context;}
 isActive():boolean{return this.active;}
 register(cleanup:()=>void):()=>void {if(!this.active){cleanup();return ():void=>{};}this.cleanups.add(cleanup);return ():void=>{this.cleanups.delete(cleanup);};}
 dispose():void {if(!this.active)return;this.active=false;this.cleanups.forEach((cleanup:()=>void):void=>cleanup());this.cleanups.clear();}
}
export function isMizarNativeSDKAllowed(param?:Object):boolean{return param instanceof MizarNativeSDKPermission && param.isActive();}
export function isMizarNativeSDKOwnerActive(param?:Object):boolean{return isMizarNativeSDKAllowed(param);}
export function mizarNativeSDKContext(param?:Object):common.UIAbilityContext|undefined{return param instanceof MizarNativeSDKPermission && param.isActive()?param.abilityContext:undefined;}
export function registerMizarNativeSDKCleanup(param:Object|undefined,cleanup:()=>void):()=>void{return param instanceof MizarNativeSDKPermission?param.register(cleanup):():void=>{};}
