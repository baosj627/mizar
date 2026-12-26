import test from 'node:test';
import assert from 'node:assert/strict';
import {createStorageMirrorFactory} from '../packages/core/src/storage-mirror.ts';
const code = value => error => error.code===value;
test('mirror charges UTF-8 bytes once, including queued writes, nulls and failed refreshes', async () => {
  const f = fixture(), factory = createStorageMirrorFactory(f.port);
  f.values.set('甲', 'x'.repeat(1024 * 1024 - 10)); // keys 4 + quotes 2 + null 4
  const mirror = await factory.create({keys:['甲','z']});
  await assert.rejects(mirror.setStorage('z','😀'),code('RESOURCE_EXHAUSTED'));
  assert.equal(f.values.has('z'),false);
  f.values.set('z','😀');
  await assert.rejects(mirror.refresh(),code('RESOURCE_EXHAUSTED'));
  assert.equal(mirror.getSync('z'),null);
  await Promise.all([mirror.removeStorage('甲'), mirror.setStorage('z','😀')]);
  assert.equal(mirror.getSync('z'),'😀');
  await assert.rejects(mirror.setStorage('甲','x'.repeat(1024*1024-10)),code('RESOURCE_EXHAUSTED'));
  await mirror.setStorage('甲','x'.repeat(1024*1024-12));
  factory.dispose();
});
const flush = async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
function fixture() {const values=new Map([['a',{count:1}],['b','旧']]);let gate,fail=false;return {values,set fail(value){fail=value;},block(){return new Promise(resolve=>{gate=resolve;});},release(){gate?.();},port:{async getStorage(key){return values.get(key)??null;},async setStorage(key,value){if(fail)throw Error('disk');values.set(key,value);},async removeStorage(key){values.delete(key);}}};}
test('warmed mirror is selected-key, cloned, nonoptimistic and refreshes explicitly',async()=>{const f=fixture(),factory=createStorageMirrorFactory(f.port);const mirror=await factory.create({keys:['a','b','missing']});assert.deepEqual(mirror.getSync('a'),{count:1});const copy=mirror.getSync('a');copy.count=9;assert.equal(mirror.getSync('a').count,1);assert.throws(()=>mirror.getSync('foreign'),code('INVALID_ARGUMENT'));f.values.set('a',{count:2});assert.equal(mirror.getSync('a').count,1);await mirror.refresh();assert.equal(mirror.getSync('a').count,2);await mirror.removeStorage('a');assert.equal(mirror.getSync('a'),null);mirror.dispose();assert.throws(()=>mirror.getSync('a'),code('CANCELLED'));factory.dispose();});
test('writes snapshot input and only update after persistence succeeds',async()=>{let complete;const backing={a:1};const factory=createStorageMirrorFactory({getStorage:async key=>backing[key]??null,setStorage:(key,value)=>new Promise(resolve=>{complete=()=>{backing[key]=value;resolve();};}),removeStorage:async()=>{}});const mirror=await factory.create({keys:['a']});const value={x:1};const task=mirror.setStorage('a',value);value.x=9;await flush();assert.equal(mirror.getSync('a'),1);complete();await task;assert.deepEqual(mirror.getSync('a'),{x:1});factory.dispose();});
test('failed writes retain confirmed old values and do not poison the queue',async()=>{const f=fixture(),factory=createStorageMirrorFactory(f.port),mirror=await factory.create({keys:['a']});f.fail=true;await assert.rejects(mirror.setStorage('a',2));assert.deepEqual(mirror.getSync('a'),{count:1});f.fail=false;await mirror.setStorage('a',3);assert.equal(mirror.getSync('a'),3);factory.dispose();});
test('dispose erases hydrated values and a late native write cannot revive mirror',async()=>{let complete;const factory=createStorageMirrorFactory({getStorage:async()=>1,setStorage:()=>new Promise(resolve=>{complete=resolve;}),removeStorage:async()=>{}}),mirror=await factory.create({keys:['a']});const task=mirror.setStorage('a',2);await flush();factory.dispose();complete();await assert.rejects(task,code('CANCELLED'));assert.throws(()=>mirror.getSync('a'),code('CANCELLED'));await assert.rejects(factory.create({keys:['a']}),code('CANCELLED'));});
test('mirror rejects accessor/sparse/duplicate/unbounded keys and data without executing key getters',async()=>{let reads=0;const factory=createStorageMirrorFactory({getStorage:async()=>{reads++;return null;},setStorage:async()=>{},removeStorage:async()=>{}});for(const keys of [[,'a'],['a','a'],[''],['x'.repeat(4097)]])await assert.rejects(factory.create({keys}),code('INVALID_ARGUMENT'));const keys=[];Object.defineProperty(keys,'0',{get(){assert.fail('getter');}});keys.length=1;await assert.rejects(factory.create({keys}),code('INVALID_ARGUMENT'));assert.equal(reads,0);const mirror=await factory.create({keys:['a']});await assert.rejects(mirror.setStorage('a','x'.repeat(1024*1024)),code('RESOURCE_EXHAUSTED'));assert.equal(mirror.getSync('a'),null);factory.dispose();});
