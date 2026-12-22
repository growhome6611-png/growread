import test from 'node:test';
import assert from 'node:assert/strict';
import {wavHeader} from '../public/merge-core.js';
import {parseWav,wavSource,pcmHeader,mergeWav} from '../public/audio.js';
import {completeFile,exportMp3,firstPart} from '../public/mp3.js';
import {finalKey} from '../public/workspace-core.js';
import {readFileSync} from 'node:fs';

const wav=n=>new Blob([wavHeader(2),new Int16Array([n])]);
function fixture(count=67) {
  const parts=new Map(),reads=[],history=[];
  const task={
    key:'book',
    items:Array.from({length:count},(_,i)=>({start:i,end:i+1,key:'s'+i})),
    onProgress:p=>history.push(p),
    read(item){ reads.push(item.start); return wav(item.start); },
    store:{
      load:(_key,start)=>parts.get(start),
      save:(_key,start,part)=>parts.set(start,part)
    },
    createStream() {
      let codes=[];
      return {
        start(){codes=[];},
        async write(pcm,progress){codes.push(new Int16Array(await pcm.arrayBuffer())[0]); progress(1);},
        finish(){return new Blob([Uint8Array.from(codes)]);},
        close(){}
      };
    }
  };
  return {task,parts,reads,history};
}
const bytes=async blob=>[...new Uint8Array(await blob.arrayBuffer())];

test('pause, close and resume without replay, even when one WAV spans five paragraphs',async()=>{
  const {task,parts,reads,history}=fixture();
  task.items.at(-1).end+=4;
  await assert.rejects(exportMp3({...task,paused:()=>reads.length===35}),e=>e.paused);
  assert.deepEqual([...parts.keys()],[0,32]);
  const result=await exportMp3(task);
  assert.equal(result.type,'audio/mpeg');
  assert.deepEqual(await bytes(result),task.items.map(x=>x.start));
  assert.deepEqual(reads,task.items.map(x=>x.start));
  assert.equal(history.at(-1).saved,71);
  const retry=await exportMp3({...task,createStream(){throw Error('unexpected re-encode');}});
  assert.deepEqual(await bytes(retry),await bytes(result));
});
test('source identity changes invalidate stale parts and completed files',async()=>{
  const {task,reads}=fixture(34);
  const blob=await exportMp3(task);
  const record={blob,sources:task.items.map(x=>x.key)};
  assert.equal(completeFile(record,task.items),true);
  task.items[32].key='replacement';
  assert.equal(completeFile(record,task.items),false);
  await exportMp3(task);
  assert.deepEqual(reads.slice(34),[32,33]);
  assert.equal(completeFile({blob:new Blob(),sources:record.sources},task.items),false);
  const key=(ch,voice)=>firstPart(finalKey('id',ch,{model:'a',voice,style:'b'}));
  assert.notEqual(key(1,'a'),key('all','a'));
  assert.notEqual(key(1,'a'),key(1,'b'));
});
test('worker stops responding once, retry only the unfinished part',async()=>{
  const {task,reads}=fixture(35);
  const normal=task.createStream;
  let stalled=false,closed=0;
  task.createStream=()=>{
    const s=normal();
    return {...s,close:()=>closed++,async write(data,cb){
      if(!stalled&&reads.at(-1)===33){stalled=true;throw Object.assign(Error('hang'),{stalled:true});}
      await s.write(data,cb);
    }};
  };
  assert.deepEqual(await bytes(await exportMp3(task)),task.items.map(x=>x.start));
  assert.deepEqual(reads.slice(32),[32,33,32,33,34]);
  assert.equal(closed,2);
});
test('corrupt WAV reports the offending file and retains completed parts',async()=>{
  const {task,parts,reads}=fixture(35);
  const read=task.read;
  await assert.rejects(exportMp3({...task,read:x=>x.start===33?new Blob(['bad']):read(x)}),/Tệp 34\/35/);
  assert.equal(parts.size,1);
  reads.length=0;
  await exportMp3(task);
  assert.deepEqual(reads,[32,33,34]);
});
test('unsupported format change cannot silently truncate or mix audio',async()=>{
  const {task}=fixture(2);
  await assert.rejects(exportMp3({...task,read:x=>x.start?new Blob([wavHeader(2,16000),new Int16Array(1)]):wav(0)}),/Định dạng WAV/);
});
test('if quota prevents saving the draft, still assemble the complete download',async()=>{
  const {task,history}=fixture(36);
  task.store.save=()=>{throw Error('quota');};
  assert.deepEqual(await bytes(await exportMp3(task)),task.items.map(x=>x.start));
  assert.equal(history.at(-1).persist,false);
  assert.equal(history.at(-1).saved,0);
});
test('RIFF reader skips odd metadata, validates truncation and never buffers a whole long WAV',async()=>{
  const header=new Uint8Array(wavHeader(2));
  const metadata=Uint8Array.from([74,85,78,75,131,0,0,0,...Array(132).fill(0)]);
  const audio=new Blob([header.slice(0,36),metadata,header.slice(36),new Int16Array([42])]);
  audio.arrayBuffer=()=>{throw Error('whole WAV read');};
  assert.deepEqual(await bytes((await wavSource(audio)).data),[42,0]);
  await assert.rejects(wavSource(audio.slice(0,audio.size-1)),/WAV bị cắt/);
  const fmt={channels:1,rate:24000};
  assert.equal(new DataView(pcmHeader(1500000000,fmt)).getUint32(40,true),1500000000);
  assert.throws(()=>pcmHeader(0xffffffff,fmt),/giới hạn/);
  const merged=await mergeWav((async function*(){yield audio;yield wav(9);})());
  assert.deepEqual([...parseWav(await merged.arrayBuffer()).data],[42,0,9,0]);
});
test('PWA caches the same versioned scripts that the reader and offline encoder request',()=>{
  const text=f=>readFileSync(new URL('../public/'+f,import.meta.url),'utf8');
  const version=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;
  const sw=text('sw.js');
  for(const f of ['index.html','app.js','mp3.js','merge.js']) {
    for (const [,src] of text(f).matchAll(/["']\.?\/([a-z0-9.-]*\.(?:js|css)\?v=[\d.]+)["']/g)) {
      // The service worker itself must refresh over the network.
      if(src.startsWith("sw.js?")) assert.ok(!sw.includes("'/"+src+"'"));
      else assert.ok(sw.includes("'/"+src+"'"),src);
      assert.ok(src.endsWith('?v='+version));
    }
  }
  for(const asset of ['/vendor/encoder.js','/vendor/mp3.wasm']) assert.ok(sw.includes(asset));
});
