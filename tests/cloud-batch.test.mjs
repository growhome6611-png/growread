import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {CLOUD_MODEL, CLOUD_MAX_BYTES, cloudTextBytes, cloudMode, runCloudBatch} from '../public/cloud-tts.js';
import {audioKey,indexSpan,planChapter,planSummary} from '../public/tts-plan.js';
import {chunksFor} from '../public/parser.js';
import handler,{cloudPayload} from '../api/tts.js';

const voice={model:CLOUD_MODEL,voice:'vi-VN-Wavenet-A',style:'natural'};
function fixture(chunks) {
  const b={id:'book',chapters:[{chunkMax:800}]};
  const cache={keys:new Set(),spans:new Map(),retry:new Set()};
  function key(start,end){return audioKey(b,0,start,voice,end);}
  function save(k){cache.keys.add(k);indexSpan(cache.spans,k);}
  function plan(limit=5000,p=voice){return planChapter(b,0,p,chunks,cache,limit);}
  return {key,save,cache,plan};
}

test('group Cloud by UTF-8 bytes at 5000, not by JS string length',()=>{
  const chunks=['中'.repeat(800),'ệ'.repeat(800),'😀'.repeat(50),'x','Việt Nam'];
  const {plan}=fixture(chunks);
  assert.equal(cloudTextBytes(plan()[0].text),5000);
  assert.equal(plan()[0].end,3);
  assert.equal(plan()[1].start,3);
  assert.equal(plan(6000).length,2);
  assert.equal(plan('single').length,5);
  assert.equal(cloudMode(null),'fast');
  assert.equal(cloudMode('serial'),'serial');
  assert.equal(cloudMode('single'),'single');
  assert.ok(cloudPayload(plan()[0].text,voice.voice));
  assert.throws(()=>cloudPayload(plan()[0].text+'x',voice.voice));
});

test('a 612-chunk cached prefix stays untouched and retrieved ranges resume in source order',()=>{
  const chunks=Array.from({length:663},(_,i)=>('Đoạn '+i+' '+('đọc sách '.repeat(90))).slice(0,750));
  const {plan,key,save}=fixture(chunks);
  for(let i=0;i<612;i++) save(key(i));
  const items=plan(),missing=items.filter(item=>!item.ready);
  const summary=planSummary([[0,items]]);
  assert.deepEqual(summary.next,{chapter:0,chunk:612});
  assert.equal(summary.ready,612);
  assert.equal(summary.missing,51);
  assert.ok(summary.requests<=13);
  assert.equal(missing.map(x=>x.text).join(''),chunks.slice(612).join(''));
  assert.ok(missing.every(x=>cloudTextBytes(x.text)<=CLOUD_MAX_BYTES));
  save(missing[1].key);
  assert.equal(plan().find(x=>!x.ready).start,612);
  save(missing[0].key);
  assert.equal(plan('single').find(x=>!x.ready).start,missing[1].end);
  for(const item of missing.slice(2)) save(item.key);
  assert.equal(planSummary([[0,plan()]]).ready,663);
  assert.equal(plan().map(x=>x.text).join(''),chunks.join(''));
  assert.ok(plan(5000,{...voice,voice:'vi-VN-Wavenet-B'}).every(x=>!x.ready));
  assert.ok(plan(6000,{model:'gemini-3.8-flash-lite-tts',voice:'Kore',style:'natural'}).every(x=>!x.ready));
});

test('preserve bytes under mixed scripts, scattered saved audio and size retries',()=>{
  const text='Chào buổi sáng. 入口，先读这一段。 日本語を読む。 😀 e\u0301. '.repeat(3800);
  for(const chunkMax of [420,800,1500]){
    const chunks=chunksFor({blocks:[{text}],chunkMax}),{plan,cache,key,save}=fixture(chunks);
    for(let i=1;i<chunks.length;i+=13) save(key(i));
    const first=plan().find(t=>!t.ready&&t.end-t.start>1);
    if(first) cache.retry.add(first.key);
    cache.retry.add(key(2));
    const result=plan();
    assert.equal(result.map(t=>t.text).join(''),text);
    assert.ok(result.every(t=>cloudTextBytes(t.text)<=5000 && t.text.isWellFormed()));
    assert.equal(result.find(t=>t.start===2).end,3);
    if(first) assert.ok(!result.some(t=>t.key===first.key));
  }
  const legacy=fixture(['中'.repeat(3000),'末尾']).plan();
  assert.equal(legacy.length,2);
  assert.equal(legacy[0].requests,4);
  assert.equal(planSummary([[0,legacy]]).requests,5);
});

const items=Array.from({length:6},(_,i)=>({start:i,end:i+1,ready:i===2}));
test('bounded concurrency and serial fallback skip the cache',async()=>{
  for(const mode of ['fast','serial','single']){
    const results=[];
    let active=0,peak=0;
    const r=await runCloudBatch(items,mode,()=>false,async item=>{
      active++;
      peak=Math.max(active,peak);
      await sleep(item.start===0?15:2);
      active--;
      return {item};
    },item=>results.push(item.start));
    assert.equal(peak,mode==='fast'?2:1);
    assert.equal(results[0],mode==='fast'?1:0);
    assert.deepEqual(results.sort(),[0,1,3,4,5]);
    assert.deepEqual(r,{done:5,replan:false});
  }
});
test('on quota errors wait for an outstanding response and start no new work',async()=>{
  const starts=[],saved=[];
  await assert.rejects(runCloudBatch(items,'fast',()=>false,async item=>{
    starts.push(item.start);
    if(item.start===1)throw Object.assign(Error('quota'),{status:429});
    await sleep(15);
    return {item};
  },item=>saved.push(item.start)),e=>e.status===429);
  assert.deepEqual(starts,[0,1]);
  assert.deepEqual(saved,[0]);
});
test('a pause or size rejection lets only in-flight work finish',async()=>{
  for(const mode of ['paused','split']){
    const starts=[],saved=[];
    let stopped=false;
    const r=await runCloudBatch(items,'fast',()=>stopped,async item=>{
      starts.push(item.start);
      if(item.start===0){
        await sleep(1);
        if(mode==='split')return {replan:true};
        stopped=true;
      } else await sleep(10);
      return {item};
    },item=>saved.push(item.start));
    assert.deepEqual(starts,[0,1]);
    assert.equal(r.replan,mode==='split');
    assert.equal(r.done,saved.length);
    assert.equal(r.done,mode==='split'?1:2);
  }
});
test('server only requests a shorter Cloud range for length errors',async t=>{
  let message='This request contains sentences that are too long.';
  const res={setHeader(){},status(code){this.code=code;return this;},json(value){this.data=value;}};
  t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({error:{message}}),{status:400}));
  const run=()=>handler({method:'POST',body:{...voice,text:'Kiểm thử.',key:'mock-local'}},res);
  await run();assert.equal(res.code,413);assert.ok(res.data.split);
  message='Voice is not available';await run();assert.equal(res.code,400);
  assert.ok(!res.data.split);
});
