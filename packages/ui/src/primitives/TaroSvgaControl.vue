<script setup lang="ts">
import { useRpxRenderer as __mizarUseRpxRenderer } from "../use-rpx-renderer.ts";
const { attrs: __mizarRpxAttrs } = __mizarUseRpxRenderer();

import { onMounted, onUnmounted } from '@mizar/vue';
import Taro from '@tarojs/taro';
import { MizarError } from '@mizar/core';
import type { SvgaAudioFilePort, SvgaViewPort } from '../../../core/src/svga.ts';
import { preflightSvga } from '../../../adapters/src/svga-preflight.mjs';
import { svgaBytes, svgaBase64 } from '../../../adapters/src/svga-codec.mjs';
import { inspectImage } from '../../../adapters/src/image-codec.mjs';
import { Player } from '../vendor/svga-weapp/player.ts';
import { VideoEntity } from '../vendor/svga-weapp/video_entity.ts';
import { prepareMiniSvgaAudio } from './svga-mini-audio.ts';
import { acquireMiniSvgaLease, miniSvgaLeases } from './svga-mini-budget.ts';
import { createSvgaAudioTimeline } from '../../../adapters/src/svga-audio-timeline.mjs';
import { createSvgaMatteRenderer } from '../../../adapters/src/svga-matte.mjs';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ viewId: string }>();
const emit = defineEmits<{ ready: [value: SvgaViewPort]; state: [value: unknown] }>();
const page = Taro.getCurrentInstance().page;
type MiniImage = {src:string;onload?:null|(()=>void);onerror?:null|((error:unknown)=>void)};
type Lease = {busy:boolean;retired:boolean;player?:Player;audio?:ReturnType<typeof createSvgaAudioTimeline>;matte?:ReturnType<typeof createSvgaMatteRenderer>;images:Set<MiniImage>;cleaning?:Promise<void>};
let disposed = false, generation = 0, revision = 0, receipt=0, active:Lease|undefined;
const owned = new Set<Lease>();
let audioFiles: SvgaAudioFilePort | undefined;
async function cleanup(lease:Lease):Promise<void> { if(lease.busy)return; if(lease.cleaning)return lease.cleaning;const task=(async()=>{const errors:unknown[]=[];if(lease.audio)try{await lease.audio.dispose();lease.audio=undefined;}catch(error){errors.push(error);}if(lease.player)try{lease.player.stopAnimation(true);await lease.player.setVideoItem(undefined);lease.player=undefined;}catch(error){errors.push(error);}if(!lease.player){for(const image of [...lease.images])try{image.onload=image.onerror=null;image.src='';lease.images.delete(image);}catch(error){errors.push(error);}if(lease.matte)try{lease.matte.dispose();lease.matte=undefined;}catch(error){errors.push(error);}}if(!lease.audio&&!lease.player&&!lease.images.size&&!lease.matte){owned.delete(lease);miniSvgaLeases.delete(lease);}if(errors.length)throw new MizarError('MEDIA_ERROR','Mini SVGA release failed; actual owner lease retained',{cause:errors});})();lease.cleaning=task;try{await task;}finally{if(lease.cleaning===task)lease.cleaning=undefined;} }
async function retire(){revision++;active=undefined;const results=await Promise.all([...owned].map(lease=>{lease.retired=true;lease.player?.stopAnimation(true);lease.audio?.pause();return cleanup(lease).then(value=>({status:'fulfilled' as const,value}),reason=>({status:'rejected' as const,reason}));}));const error=results.find(result=>result.status==='rejected');if(error?.status==='rejected')throw error.reason;}
function queryCanvas() {
  return new Promise<{ node: Taro.Canvas; width: number; height: number }>((resolve, reject) => {
    if (!page || !Taro.createSelectorQuery) { reject(new MizarError('UNSUPPORTED', 'Ready page 2D canvas query is required')); return; }
    let settled = false; const timer = setTimeout(() => { if (!settled) { settled = true; reject(new MizarError('TIMEOUT', 'SVGA canvas query timed out')); } }, 1500);
    Taro.nextTick(() => { Taro.createSelectorQuery().in(page).select('#' + props.viewId).fields({ node: true, size: true }, result => {
      if (settled) return; settled = true; clearTimeout(timer);
      const value = result as { node?: Taro.Canvas; width?: number; height?: number };
      if (disposed || !value?.node || !value.width || !value.height || value.width > 2048 || value.height > 2048 || !value.node.createImage || !value.node.requestAnimationFrame) { reject(new MizarError(disposed ? 'CANCELLED' : 'UNSUPPORTED', 'Bounded native canvas is unavailable')); return; }
      resolve({ node: value.node, width: Math.ceil(value.width), height: Math.ceil(value.height) });
    }).exec(); });
  });
}
const port: SvgaViewPort = {
  setAudioFiles(files) { if(audioFiles&&audioFiles!==files)throw new MizarError('INVALID_ARGUMENT','SVGA audio file owner is already bound');audioFiles=files; },
  async command(payload) {
    const next=payload.generation as number;if(disposed||!Number.isInteger(next)||next<generation)throw new MizarError('CANCELLED','Stale SVGA command');generation=next;const commandReceipt=++receipt;
    if(payload.action==='stop'){if([...owned].some(lease=>lease.busy||lease.retired))await retire();else{active?.player?.stopAnimation(payload.clear!==false);active?.audio?.pause();}return;}
    if(payload.action!=='load'){
      const lease=active,candidate=lease?.player;if(!lease||!candidate?._videoItem)throw new MizarError('INVALID_ARGUMENT','Load SVGA before playback');
      const currentCommand=()=>!disposed&&active===lease&&!lease.retired&&receipt===commandReceipt;
      if(payload.action==='play'){await lease.audio?.start(payload.reverse===true?candidate._videoItem.frames-1:0,payload.reverse===true);if(!currentCommand())throw new MizarError('CANCELLED','Late SVGA audio play acknowledgement');candidate.startAnimation(payload.reverse===true);}
      else if(payload.action==='pause'){candidate.pauseAnimation();lease.audio?.pause();}
      else if(payload.action==='seek'){const frame=payload.frame as number;if(!Number.isInteger(frame)||frame<0||frame>=candidate._videoItem.frames)throw new MizarError('INVALID_ARGUMENT','Invalid SVGA frame');candidate.pauseAnimation();lease.audio?.pause();candidate.stepToFrame(frame,false);if(payload.play===true){await lease.audio?.start(frame);if(!currentCommand())throw new MizarError('CANCELLED','Late SVGA audio seek acknowledgement');candidate.stepToFrame(frame,true);}emit('state',{frame,generation});}
      else if(payload.action==='audio'){if(payload.muted!==undefined&&typeof payload.muted!=='boolean'||payload.volume!==undefined&&(typeof payload.volume!=='number'||!Number.isFinite(payload.volume)||payload.volume<0||payload.volume>1))throw new MizarError('INVALID_ARGUMENT','Invalid SVGA sound configuration');await lease.audio?.configure(payload as {muted?:boolean;volume?:number},candidate._currentFrame);}
      else throw new MizarError('UNSUPPORTED','Unknown SVGA action');if(!currentCommand())throw new MizarError('CANCELLED','Late SVGA command acknowledgement');return;
    }
    if([...owned].some(lease=>lease.busy))throw new MizarError('RESOURCE_EXHAUSTED','This native canvas still owns pending SVGA decode work');
    const prepared=preflightSvga(svgaBytes(payload.base64), 'movie'),retiring=retire(),request=revision,ticket=generation;await retiring;
    if(disposed||request!==revision||ticket!==generation)throw new MizarError('CANCELLED','SVGA load replaced before submission');
    const lease=acquireMiniSvgaLease<Lease>({busy:true,retired:false,images:new Set()});owned.add(lease);
    const current=()=>!disposed&&receipt===commandReceipt&&request===revision&&ticket===generation&&!lease.retired,visible=()=>!disposed&&active===lease&&!lease.retired;
    let committed=false;
    try{
      const {node,width,height}=await queryCanvas();if(!current())throw new MizarError('CANCELLED','SVGA canvas load replaced');node.width=width;node.height=height;
      const candidate=new Player();lease.player=candidate;candidate.canvas=node;candidate.ctx=node.getContext('2d');candidate.loops=payload.loops as number;candidate.clearsAfterStop=false;if(!candidate.ctx)throw new MizarError('UNSUPPORTED','Native 2D canvas unavailable');
      candidate.loadWXImage=(data:Uint8Array|string)=>new Promise((resolve,reject)=>{
        const source=node.createImage();lease.images.add(source);let settled=false;const done=(error?:unknown)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(source);};const timer=setTimeout(()=>done(new MizarError('TIMEOUT','SVGA image decoder timed out')),10000);
        source.onload=()=>{if(!current())done(new MizarError('CANCELLED','Late SVGA bitmap retired'));else if(!source.width||!source.height||source.width>2048||source.height>2048)done(new MizarError('MEDIA_ERROR','Invalid decoded SVGA bitmap dimensions'));else done();};source.onerror=()=>done(new MizarError('MEDIA_ERROR','SVGA bitmap decode failed'));
        if(typeof data==='string')source.src=data;else source.src=`data:${inspectImage(data).info.mimeType};base64,${svgaBase64(data)}`;
      });
      const audioError=(error:Error&{code?:string})=>{if(visible()){candidate.pauseAnimation();emit('state',{state:'error',generation,code:error.code??'MEDIA_ERROR',message:error.message});}};
      candidate.onFinished(()=>{lease.audio?.pause();if(visible())emit('state',{state:'finished',generation});});candidate.onFrame((frame:number)=>{if(visible()){lease.audio?.frame(frame);emit('state',{frame,generation});}});
      const entity=new VideoEntity(prepared.movie);await candidate.setVideoItem(entity);if(!current())throw new MizarError('CANCELLED','Late SVGA scene retired');
      if(Object.keys(entity.decodedImages).length!==Object.keys(prepared.movie.images).length||Object.values(entity.decodedImages).some(value=>!value))throw new MizarError('MEDIA_ERROR','SVGA scene bitmap decoding failed');
      if(prepared.movie.sprites.some(sprite=>sprite.matteKey)){
        if(!Taro.createOffscreenCanvas||!candidate._renderer)throw new MizarError('UNSUPPORTED','Actual offscreen canvas is required for SVGA alpha masks');
        const renderer=candidate._renderer as unknown as {ctx:unknown;canvas:unknown;drawSprite(sprite:unknown,frame:number):void;drawFrame(frame:number):void};
        lease.matte=createSvgaMatteRenderer(prepared.movie.sprites,width,height,()=>Taro.createOffscreenCanvas({type:'2d',width,height}),(indices,target,frame)=>{const originalContext=renderer.ctx,originalCanvas=renderer.canvas;const surface=target as {getContext(type:string):{clearRect(x:number,y:number,width:number,height:number):void}};try{renderer.ctx=surface.getContext('2d');renderer.canvas=target;surface.getContext('2d').clearRect(0,0,width,height);for(const index of indices)renderer.drawSprite(entity.sprites[index],frame);}finally{renderer.ctx=originalContext;renderer.canvas=originalCanvas;}});
        renderer.drawFrame=frame=>lease.matte!.draw(frame,node);
      }
      await prepareMiniSvgaAudio(prepared.audio,prepared.info.fps,current,audioError,timeline=>{lease.audio=timeline;},audioFiles);await lease.audio!.configure({muted:payload.muted===true,volume:typeof payload.volume==='number'?payload.volume:1},0);if(!current())throw new MizarError('CANCELLED','Late SVGA sound retired');
      active=lease;if(payload.autoPlay!==false){await lease.audio!.start(0);if(!current())throw new MizarError('CANCELLED','Late SVGA playback acknowledgement');candidate.startAnimation();}else candidate.stepToFrame(0,false);committed=true;return prepared.info;
    }finally{lease.busy=false;if(!committed||!current()){lease.retired=true;if(active===lease)active=undefined;await cleanup(lease);}}
  },
  dispose(){if(disposed)return;disposed=true;generation++;void retire().catch(error=>emit('state',{state:'error',generation,code:'MEDIA_ERROR',message:String(error),cleanupPending:true}));},
};
onMounted(() => emit('ready', port)); onUnmounted(port.dispose);
</script>
<template><canvas v-bind="__mizarRpxAttrs($attrs)" :id="viewId" type="2d" /></template>
