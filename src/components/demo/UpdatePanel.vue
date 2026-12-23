<script setup lang="ts">
import type {ManagedFile,AppInstallCapabilities} from '@mizar/core';
const emit=defineEmits<{result:[value:unknown];failure:[error:unknown]}>();const busy=ref(false),pending=ref(false),file=ref<ManagedFile|null>(null),install=ref<AppInstallCapabilities|null>(null);const tasks=mz.createTaskQueue({concurrency:1});let retired=false;const owned=new Set<string>();
async function confirmUpdate(options: Parameters<typeof mz.showModal>[0]) {
  try { return (await mz.showModal(options)).confirm; }
  catch (error) { if ((error as { code?: string } | null)?.code === 'CANCELLED') return false; throw error; }
}
async function run(action:'state'|'check'|'apply'|'pick'|'verify'|'install'|'settings'){if(busy.value||retired)return;busy.value=true;try{let result:unknown;
  if(action==='state'){install.value=await mz.getAppInstallCapabilities();let bundle:unknown;try{const state=await mz.getBundleUpdateState();pending.value=state.pending;bundle=state;}catch(error){bundle={unavailable:(error as {code?:string}).code};}result={bundle,install:install.value};}
  else if(action==='check'){await mz.checkBundleUpdate();result={accepted:true};}
  else if(action==='apply'){const confirmed=await confirmUpdate({title:'重新加载',content:'新资源就绪后会重新加载。请先保存需要保留的内容。'});if(confirmed&&!retired)result=await mz.applyPendingBundle({});}
  else if(action==='pick'){const selected=await tasks.submit(context=>mz.chooseFile({count:1,signal:context.signal}),{owner:'update-demo'}).result;for(const item of selected.files)owned.add(item.id);if(retired){await mz.releaseFiles({ids:selected.files.map(item=>item.id)});return;}const previous=file.value;file.value=selected.files[0]??null;if(previous){await mz.releaseFiles({ids:[previous.id]});owned.delete(previous.id);}result=selected;}
  else if(action==='verify'&&file.value)result=await tasks.submit(context=>mz.verifyAppPackage({fileId:file.value!.id,signal:context.signal}),{owner:'update-demo'}).result;
  else if(action==='install'&&file.value){const confirmed=await confirmUpdate({title:'交给系统安装',content:'仅接受同应用、合法签名的较新 APK。系统安装界面由你确认，此处不代表安装成功。'});if(confirmed&&!retired)result=await tasks.submit(context=>mz.installAppPackage({fileId:file.value!.id,signal:context.signal}),{owner:'update-demo'}).result;}
  else if(action==='settings')result=await mz.openAppInstallSettings();
  if(!retired&&result!==undefined)emit('result',result);
}catch(error){if(!retired)emit('failure',error);}finally{busy.value=false;}}
function dispose(){if(retired)return;retired=true;tasks.dispose();void mz.releaseFiles({ids:[...owned]}).catch(()=>{});owned.clear();}onUnload(dispose);onUnmounted(dispose);
</script>
<template><MzView class="update-panel"><MzText class="update-panel__title">更新与安装</MzText><MzText class="update-panel__note">App 使用自己配置的可信 HTTPS 清单；空配置只用内置资源。微信由官方更新管理器控制。Android 整包安装默认关闭，需宿主构建显式启用。</MzText><MzView class="update-panel__actions"><MzButton :disabled="busy" @tap="run('state')">读取更新能力</MzButton><MzButton variant="outline" :disabled="busy" @tap="run('check')">检查页面资源</MzButton><MzButton variant="text" :disabled="busy || !pending" @tap="run('apply')">应用已就绪资源</MzButton></MzView><MzView v-if="install?.apkVerification" class="update-panel__actions"><MzButton variant="outline" :disabled="busy" @tap="run('pick')">选择自己的 APK</MzButton><MzButton variant="outline" :disabled="busy || !file" @tap="run('verify')">校验 APK</MzButton><MzButton :disabled="busy || !file || !install.apkInstallation" @tap="run('install')">交给系统安装</MzButton><MzButton variant="text" :disabled="busy || !install.apkInstallation" @tap="run('settings')">安装授权设置</MzButton></MzView></MzView></template>
<style lang="scss">@use '@mizar/ui/theme' as theme;.update-panel{display:flex;flex-direction:column;gap:20rpx;margin-top:24rpx;padding-top:32rpx;border-top:2rpx solid theme.$color-border;}.update-panel__title{font-size:32rpx;font-weight:600;color:theme.$color-text;}.update-panel__note{font-size:24rpx;line-height:38rpx;color:theme.$color-text-secondary;}.update-panel__actions{display:flex;flex-direction:row;flex-wrap:wrap;gap:16rpx;}</style>
