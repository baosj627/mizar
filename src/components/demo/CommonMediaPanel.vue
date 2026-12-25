<script setup lang="ts">
import type { AudioContext, RecorderContext, VideoPlayerContext, ManagedFile, DocumentFileType } from '@mizar/core';
import CapabilityIcon from '../CapabilityIcon.vue';
import { videoSample } from './video-sample.ts';
const props = defineProps<{ mode: 'audio' | 'video' | 'document' | 'share' | 'notification' }>();
const headings = { audio: '听一段，录一段', video: '打开一个视频', document: '直接预览文档', share: '分享这段文字', notification: '给自己发个提醒' };
const note = { audio: '选择本地音频，或点击录音留下声音。不上传。', video: '选一个本地视频，试试播放、进度与倍速。不上传。', document: '选择 PDF 或 Office 文档，在系统预览中打开。', share: '交给系统分享面板；由你选择去向并确认。', notification: '点击才申请通知授权。仅发送这一条本机提醒。' };
const busy = ref(false), message = ref(''), fileName = ref(''), recording = ref(false), playing = ref(false), codeOpen = ref(false);
const shareText = ref('发现一个好用的跨端框架：Mizar · 开阳');
const operation = computed(() => ({ audio: 'createAudioContext', video: 'createVideoContext', document: 'openDocument', share: 'share', notification: 'showLocalNotification' })[props.mode]);
const supported = ref(mz.canIUse(operation.value));
const embedded = ref(false), embeddedVisible = ref(false), videoFileId = ref(''), coverPath = ref(''), compressedId = ref(''), videoFacts = ref('');
const embeddedFullscreen = ref(false), standaloneVideo = ref(false);
const networkAddress = ref(videoSample.src), networkSrc = ref('');
const isSample = computed(() => networkSrc.value === videoSample.src);
const embeddedPlayer = ref<{ requestFullscreen(): Promise<void> }>();
const processing = ref({ getVideoInfo: false, getVideoThumbnail: false, compressVideo: false });
const snippets = { audio: "const player = mz.createAudioContext();\nawait player.load({ fileId });\nawait player.play();\n// 结束后 await player.close()", video: "const player = await mz.createVideoContext({ fileId });\n// 使用系统播放界面；结束后 await player.close()", document: "await mz.openDocument({ fileId, fileType: 'pdf' });", share: "await mz.share({ text: '想分享的内容' });", notification: "await mz.showLocalNotification({\n  id: 'hello', title: 'Mizar 提醒', body: '你好！'\n});" };
let audio: AudioContext | undefined, recorder: RecorderContext | undefined, video: VideoPlayerContext | undefined;
let stopAudioEvents: (() => void) | undefined, stopRecorderEvents: (() => void) | undefined;
let retired = false, sequence = 0;
let loadingVideo = false;
const files = new Set<string>();
async function closeAudio() { const current = audio; audio = undefined; stopAudioEvents?.(); stopAudioEvents = undefined; playing.value = false; await current?.close(); }
async function closeRecorder() { const current = recorder; recorder = undefined; stopRecorderEvents?.(); stopRecorderEvents = undefined; recording.value = false; await current?.close(); }
function observeAudio(current: AudioContext) { stopAudioEvents?.(); stopAudioEvents = current.onChange(event => { if (retired || audio !== current) return; playing.value = event.state === 'playing'; if (event.type === 'ended') message.value = '播放结束'; else if (event.type === 'interruption' || event.type === 'routechange') message.value = '播放已暂停'; else if (event.type === 'error') message.value = '播放没有完成，可以重新选择音频'; }); }
async function run(work: () => Promise<void>) { if (busy.value || retired) return; busy.value = true; message.value = ''; try { await work(); } catch (error) { if (!retired) { const value = error as { code?: string }; message.value = value.code === 'CANCELLED' ? '已取消' : value.code === 'UNSUPPORTED' ? '当前平台暂不支持这个功能' : value.code === 'PERMISSION_DENIED' ? '需要你允许对应的系统权限' : '没有完成，请检查文件格式或稍后再试'; } } finally { busy.value = false; } }
async function accept(file: ManagedFile) { if (retired) { await mz.releaseFiles({ ids: [file.id] }); return false; } files.add(file.id); fileName.value = file.name || '已选择本地文件'; return true; }
async function choose() { await run(async () => {
  networkSrc.value = ''; await nextTick();
  await closeAudio(); if (retired) return;
  await video?.close(); video = undefined;
  if (retired) return;
  if (files.size) { await mz.releaseFiles({ ids: [...files] }); files.clear(); }
  fileName.value = ''; videoFileId.value = ''; coverPath.value = ''; compressedId.value = ''; videoFacts.value = ''; embeddedVisible.value = false;
  if (retired) return;
  const extensions = props.mode === 'audio' ? ['mp3', 'm4a', 'aac', 'wav', 'ogg'] : props.mode === 'video' ? ['mp4', 'mov', 'm4v'] : ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'];
  const selected = await mz.chooseFile({ count: 1, extensions }); const file = selected.files[0]; if (!file || !await accept(file)) return;
  if (retired) return;
  if (props.mode === 'audio') { const current = mz.createAudioContext(); audio = current; observeAudio(current); await current.load({ fileId: file.id }); if (!retired) message.value = '已准备好，点击播放'; }
  else if (props.mode === 'video') { videoFileId.value = file.id; if (embedded.value) { embeddedVisible.value = true; message.value = '视频已选择，正在准备播放器'; } else { video = await mz.createVideoContext({ fileId: file.id }); message.value = '已打开视频播放器'; } }
  else { const type = /\.([a-z]+)$/i.exec(file.name || '')?.[1]?.toLowerCase(); if (!type || !extensions.includes(type)) throw new Error('file type'); await mz.openDocument({ fileId: file.id, fileType: type as DocumentFileType }); message.value = '已交给系统预览'; }
}); }
async function loadEmbedded() { if (retired || loadingVideo || !embeddedVisible.value || !videoFileId.value) return; loadingVideo = true; const original = videoFileId.value; try { await video?.close(); video = undefined; const current = await mz.createVideoContext({ videoId: 'common-media-preview', fileId: original }); if (retired || original !== videoFileId.value || !embeddedVisible.value) { await current.close(); return; } video = current; const state = await current.getState(); videoFacts.value = `${Math.round(state.width)} × ${Math.round(state.height)} · ${Math.round(state.duration)} 秒`; message.value = '点击播放器的播放按钮试试看'; } catch (error) { if (!retired) message.value = (error as { code?: string }).code === 'UNSUPPORTED' ? '当前壳暂不支持内嵌播放，请使用全屏查看' : '播放器没有准备好，可以重新选择视频'; } finally { loadingVideo = false; } }
async function fullscreen() { await run(async () => { if (!videoFileId.value) return; if (embeddedFullscreen.value) { await embeddedPlayer.value?.requestFullscreen(); return; } if (!standaloneVideo.value) return; await video?.close(); video = undefined; embeddedVisible.value = false; if (retired) return; video = await mz.createVideoContext({ fileId: videoFileId.value }); message.value = '已打开独立播放器，从头准备当前视频'; }); }
async function openNetwork() { await run(async () => { await video?.close(); video = undefined; embeddedVisible.value = false; networkSrc.value = ''; await nextTick(); networkSrc.value = networkAddress.value.trim(); message.value = '点击视频中的播放按钮开始播放'; }); }
async function restoreEmbedded() { await run(async () => { await video?.close(); video = undefined; if (!retired) embeddedVisible.value = true; }); }
async function cover() { await run(async () => { const result = await mz.getVideoThumbnail({ fileId: videoFileId.value, maxWidth: 512, maxHeight: 512 }); if (await acceptOutput(result)) { coverPath.value = result.path; message.value = '封面来自这个视频的真实画面'; } }); }
async function compress() { await run(async () => { await video?.pause().catch(() => {}); const result = await mz.compressVideo({ fileId: videoFileId.value, quality: 'medium' }); if (await acceptOutput(result)) { compressedId.value = result.id; message.value = `压缩结果 ${(result.size / 1048576).toFixed(1)} MB · ${result.width} × ${result.height}`; } }); }
async function acceptOutput(file: ManagedFile) { if (retired) { await mz.releaseFiles({ ids: [file.id] }); return false; } files.add(file.id); return true; }
const videoSnippet = computed(() => networkSrc.value ? `<MzVideo\n  src="${videoSample.src}"\n  :controls="true"\n  :autoplay="false"\n  object-fit="contain"\n  @error="handleVideoError"\n/>` : embedded.value ? '<MzVideo video-id="preview" />\nconst player = await mz.createVideoContext({\n  videoId: \'preview\', fileId\n});\nawait player.play();' : snippets.video);
async function togglePlay() { await run(async () => { if (!audio) return; if (playing.value) { await audio.pause(); playing.value = false; message.value = '已暂停'; } else { await audio.play(); playing.value = true; message.value = '播放中'; } }); }
async function toggleRecord() { await run(async () => {
  if (!recording.value) { await closeAudio(); await closeRecorder(); if (retired) return; const current = mz.createRecorderContext(); let interrupted = false; recorder = current; stopRecorderEvents = current.onChange(event => { if (retired || recorder !== current) return; if (event.type === 'interruption' || event.type === 'error') { interrupted = true; recording.value = false; message.value = '录音已中断，可以重新录制'; } else if (event.type === 'ended' && !interrupted) { recording.value = true; message.value = '录音结束，点击结束录音保存'; } else if (!interrupted) recording.value = event.state === 'recording' || event.state === 'paused'; }); try { await current.start({ maxDuration: 60 }); if (retired || recorder !== current) { await current.close(); return; } recording.value = true; message.value = '录音中，点击结束'; } catch (error) { await closeRecorder().catch(() => {}); throw error; } }
  else { const current = recorder!; const file = await current.stop(); recording.value = false; await closeRecorder(); if (!await accept(file) || retired) return; const next = mz.createAudioContext(); audio = next; observeAudio(next); await next.load({ fileId: file.id }); if (!retired) message.value = '录音已保存，可以播放'; }
}); }
async function share() { await run(async () => { await mz.share({ text: shareText.value }); message.value = '已交给系统分享，不代表对方已收到'; }); }
async function notify() { await run(async () => { await mz.showLocalNotification({ id: 'mizar-demo-reminder', title: 'Mizar · 开阳', body: '这是你刚刚发送的本机提醒。' }); message.value = '已提交给系统，可查看通知中心'; }); }
function retire() { if (retired) return; retired = true; sequence++; void closeAudio().catch(() => {}); void closeRecorder().catch(() => {}); void video?.close().catch(() => {}); if (files.size) void mz.releaseFiles({ ids: [...files] }).catch(() => {}); files.clear(); }
onMounted(async () => { const current = ++sequence; try { await mz.getWindowInfo(); } catch {} if (!retired && current === sequence) { supported.value = mz.canIUse(operation.value); if (props.mode === 'video') { const videoCapabilities = mz.getVideoCapabilities(); embedded.value = videoCapabilities.embedded; embeddedFullscreen.value = videoCapabilities.embeddedFullscreen; standaloneVideo.value = videoCapabilities.fullScreen; const caps = mz.getCapabilities().videoProcessing; if (caps) processing.value = caps; } } });
onUnload(retire); onUnmounted(retire);
</script>
<template>
  <MzCard class="common-media">
    <MzView class="common-media__stage"><CapabilityIcon :name="mode === 'audio' || mode === 'video' ? 'media' : 'system'" :size="42" /><MzText class="common-media__heading">{{ headings[mode] }}</MzText><MzText class="common-media__note">{{ note[mode] }}</MzText></MzView>
    <MzText v-if="!supported" class="common-media__note">当前平台暂不支持；完整支持情况见开发说明。</MzText>
    <MzInput v-if="mode === 'share'" v-model="shareText" placeholder="写一点想分享的内容" :disabled="busy" />
    <MzButton v-if="mode === 'video' || mode === 'document'" :disabled="busy || !supported" @tap="choose">选择{{ mode === 'video' ? '视频' : '文档' }}并打开</MzButton>
    <MzInput v-if="mode === 'video'" v-model="networkAddress" label="网络视频地址" placeholder="输入 HTTP(S) 视频地址" :disabled="busy" />
    <MzButton v-if="mode === 'video'" variant="outline" :disabled="busy || !supported || !networkAddress.trim()" @tap="openNetwork">播放网络视频</MzButton>
    <MzVideo v-if="mode === 'video' && networkSrc" :src="networkSrc" :title="isSample ? videoSample.title : ''" :autoplay="false" controls-mode="custom" height="420rpx" class="common-media__video" @error="error => { message = error.code === 'UNSUPPORTED' ? '请更新原生基座后使用网络视频' : '视频加载失败，请检查地址与网络'; }" />
    <MzText v-if="mode === 'video' && networkSrc" class="common-media__note">{{ isSample ? videoSample.caption + '。' : '' }}不会自动播放或上传文件。</MzText>
    <MzVideo v-if="mode === 'video' && embedded && embeddedVisible && videoFileId" ref="embeddedPlayer" video-id="common-media-preview" :title="fileName" controls-mode="custom" height="420rpx" class="common-media__video" @ready="loadEmbedded" @fullscreenchange="value => { message = value.fullScreen ? '已进入全屏，继续当前播放' : '已退出全屏，保留当前播放状态'; }" />
    <MzText v-if="mode === 'video' && (networkSrc || embeddedVisible)" class="common-media__note">轻点画面显隐控制栏，拖动进度定位；点击倍速或静音切换。暂停时保留控制栏，微信使用原生控件。</MzText>
    <MzText v-if="mode === 'video' && videoFacts" class="common-media__note">{{ videoFacts }}</MzText>
    <MzView v-if="mode === 'video' && videoFileId && embedded" class="common-media__row common-media__video-actions"><MzButton v-if="!embeddedVisible || embeddedFullscreen || standaloneVideo" variant="outline" size="small" :disabled="busy || loadingVideo" @tap="embeddedVisible ? fullscreen() : restoreEmbedded()">{{ !embeddedVisible ? '回到页面内播放' : embeddedFullscreen ? '全屏查看' : '独立播放' }}</MzButton><MzButton v-if="processing.getVideoThumbnail" variant="outline" size="small" :disabled="busy || loadingVideo" @tap="cover">取一张封面</MzButton><MzButton v-if="processing.compressVideo" variant="outline" size="small" :disabled="busy || loadingVideo" @tap="compress">压缩视频</MzButton></MzView>
    <MzImage v-if="mode === 'video' && coverPath" :src="coverPath" mode="aspectFit" class="common-media__cover" alt="视频真实封面" />
    <MzButton v-if="mode === 'video' && compressedId && mz.canIUse('saveVideoToPhotosAlbum')" variant="text" size="small" :disabled="busy" @tap="run(async () => { await mz.saveVideoToPhotosAlbum({ fileId: compressedId }); message = '已保存压缩视频'; })">把压缩结果保存到相册</MzButton>
    <MzView v-if="mode === 'audio'" class="common-media__row"><MzButton :disabled="busy || recording || !supported" @tap="choose">选择音频</MzButton><MzButton variant="outline" :disabled="busy || !mz.getAudioCapabilities().recording" @tap="toggleRecord">{{ recording ? '结束录音' : '录一段声音' }}</MzButton></MzView>
    <MzButton v-if="mode === 'audio' && fileName" variant="outline" :disabled="busy || recording" @tap="togglePlay">{{ playing ? '暂停' : '播放' }}</MzButton>
    <MzButton v-if="mode === 'share'" :disabled="busy || !supported || !shareText.trim()" @tap="share">打开分享面板</MzButton>
    <MzView v-if="mode === 'notification'" class="common-media__row"><MzButton :disabled="busy || !supported" @tap="notify">发送提醒</MzButton><MzButton variant="outline" :disabled="busy || !supported" @tap="run(async () => { await mz.cancelLocalNotification({ id: 'mizar-demo-reminder' }); message = '提醒已取消'; })">取消提醒</MzButton></MzView>
    <MzText v-if="fileName" class="common-media__note">{{ fileName }}</MzText>
    <MzText v-if="message" class="common-media__status" role="status" aria-live="polite">{{ message }}</MzText>
    <MzButton variant="text" size="small" @tap="codeOpen = !codeOpen">{{ codeOpen ? '收起代码' : '看看 mz 写法' }}</MzButton><MzText v-if="codeOpen" class="common-media__code" :selectable="true">{{ mode === 'video' ? videoSnippet : snippets[mode] }}</MzText>
  </MzCard>
</template>
<style lang="scss">.common-media__video { margin-top: 32rpx; }.common-media__video-actions { flex-wrap: wrap; margin-top: 24rpx; }.common-media__video-actions > .mz-button { flex-basis: 210rpx; }.common-media__cover { display: flex; width: 100%; height: 320rpx; margin-top: 28rpx; border-radius: 24rpx; }</style>
<style lang="scss">@use '@mizar/ui/theme' as theme;.common-media { margin-top: 36rpx; }.common-media__stage { display: flex; flex-direction: column; align-items: center; padding: 44rpx 24rpx; border-radius: 36rpx; background-color: #fff6f3; color: theme.$color-primary; margin-bottom: 36rpx; }.common-media__heading { color: theme.$color-text; font-size: 36rpx; line-height: 56rpx; font-weight: 600; margin-top: 24rpx; }.common-media__note { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 42rpx; margin-top: 18rpx; }.common-media__row { display: flex; flex-direction: row; gap: 20rpx; }.common-media__row > .mz-button { flex: 1; min-width: 0; }.common-media > .mz-button { margin-top: 24rpx; }.common-media__status { color: theme.$color-primary; font-size: 26rpx; line-height: 44rpx; margin-top: 32rpx; }.common-media__code { color: theme.$color-text-secondary; font-family: monospace; font-size: 22rpx; line-height: 40rpx; white-space: pre-wrap; word-break: break-all; margin-top: 16rpx; }</style>
