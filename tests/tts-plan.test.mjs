import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {audioKey, geminiLimit, indexSpan, planChapter, planSummary, itemAt, GEMINI_MAX} from '../public/tts-plan.js';
import {chunksFor} from '../public/parser.js';
import {defaultProfiles} from '../public/provider-tabs.js';
import handler, {sendAudio} from '../api/tts.js';
import {parseWav} from '../public/audio.js';

const {gemini,cloud}=defaultProfiles();
const sample=n=>('Mỗi buổi sáng, tôi dành ít phút đọc một trang sách. Thói quen nhỏ ấy đã giúp tôi nhìn rõ hơn những gì mình muốn làm.\n').repeat(Math.ceil(n/100)).slice(0,n);
function fixture(n=35000,size=800) {
  const text=sample(n), book={id:'book',chapters:[{blocks:[{text}],chunkMax:size}]};
  const chunks=chunksFor(book.chapters[0]);
  const cache={keys:new Set(),spans:new Map(),retry:new Set()};
  const key=(start,end)=>audioKey(book,0,start,gemini,end);
  const save=k=>{cache.keys.add(k); indexSpan(cache.spans,k);};
  const plan=(limit=6000,p=gemini)=>planChapter(book,0,p,chunks,cache,limit);
  return {text,chunks,cache,key,save,plan};
}
test('long Vietnamese files fit within ten scheduled requests with no transcript edits',()=>{
  for(const n of [25000,30000,35000]) for(const size of [420,800,1500,3000]){
    const {text,chunks,plan}=fixture(n,size);
    assert.equal(text.length,n);
    assert.equal(plan('single').length,chunks.length);
    assert.ok(plan().length<=10);
    for(const limit of [3000,4000,6000]){
      const items=plan(limit);
      assert.equal(items.map(i=>i.text).join(''),text);
      assert.ok(items.every(i=>i.text.length<=limit));
      assert.equal(planSummary([[0,items]]).chars,n);
      assert.equal(itemAt(items,items[0].end-1),items[0]);
      assert.equal(itemAt(items,items[0].end),items[1]);
    }
  }
});
test('presets, legacy coordinates and independent Cloud requests',()=>{
  assert.equal(geminiLimit(null),'6000');
  assert.equal(geminiLimit(35000),'6000');
  assert.equal(geminiLimit('single'),'single');
  assert.ok(fixture().key(0).endsWith('|len800'));
  const {key,save,plan,chunks}=fixture(25000,420);
  assert.equal(key(0),'book|0|0|'+gemini.model+'|Kore|natural');
  save(plan()[0].key);
  assert.ok(plan()[0].ready);
  assert.equal(plan('single',cloud).length,chunks.length);
  assert.ok(plan(5000,cloud).length<chunks.length);
  assert.ok(plan(6000,cloud).every(i=>!i.ready));
  assert.ok(plan(6000,{...gemini,voice:'Puck'}).every(i=>!i.ready));
});
test('cached prefix, hole and old single are reused across changes in request length',()=>{
  const {plan,text,key,save,chunks}=fixture();
  save(key(0));save(key(1));save(key(9));save(key(23));
  const first=plan().find(i=>!i.ready);
  assert.equal(first.start,2);
  assert.ok(first.end<=9);
  save(first.key);
  const items=plan(3000);
  const counts=planSummary([[0,items]]);
  assert.equal(counts.ready,4+first.end-first.start);
  assert.equal(counts.next.chunk,first.end===9?10:first.end);
  assert.equal(items.map(i=>i.text).join(''),text);
  assert.equal(items.filter(i=>!i.ready).map(i=>i.text).join(''),
    chunks.filter((_,i)=>!(i<first.end || i===9 || i===23)).join(''));
  for(const item of items) save(item.key);
  assert.equal(planSummary([[0,plan()]]).missing,0);
  assert.equal(plan('single').map(i=>i.text).join(''),text);
});
test('overlapping sync results are never played twice and a complete cover wins',()=>{
  const {plan,key,save,text,chunks}=fixture(9000);
  for(const [a,b] of [[0,3],[0,6],[3,7],[7,chunks.length]]) save(key(a,b));
  const items=plan();
  assert.equal(items.map(i=>i.text).join(''),text);
  assert.ok(items.every(i=>i.ready));
  assert.deepEqual(items.map(i=>i.start),[0,3,7]);
});
test('rejected ranges shrink and old retry markers isolate partial work',()=>{
  const {plan,cache,key}=fixture();
  const first=plan()[0];cache.retry.add(first.key);
  assert.ok(plan()[0].end<first.end);
  cache.retry.add(key(2));
  assert.equal(itemAt(plan(),2).end,3);
  assert.equal(itemAt(plan(),2).start,2);
});
function wav(n) {
  const data=Buffer.alloc(n+44);
  data.write('RIFF');data.writeUInt32LE(36+n,4);data.write('WAVEfmt ',8);
  data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);
  data.writeUInt32LE(24000,24);data.writeUInt32LE(48000,28);data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);
  data.write('data',36);data.writeUInt32LE(n,40);
  data[n+43]=128;
  return data;
}
test('large PCM payload streams through Node with all bytes in order',async()=>{
  const expected=wav(26_000_000);
  const server=createServer((req,res)=>{
    res.status=n=>{res.statusCode=n;return res;};
    return sendAudio(res,expected);
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try {
    const r=await fetch('http://127.0.0.1:'+server.address().port);
    assert.equal(r.status,200);
    assert.equal(r.headers.get('transfer-encoding'),'chunked');
    assert.equal(Number(r.headers.get('x-growread-wav-bytes')),expected.length);
    const body=await r.arrayBuffer();
    assert.equal(parseWav(body).data.byteLength,26000000);
    assert.ok(Buffer.from(body).equals(expected));
  } finally {server.close();}
});
test('Gemini handler accepts 6000 characters, detects length errors and preserves 429',async t=>{
  const res={setHeader(){},status(code){this.code=code;return this;},json(value){this.data=value;},send(value){this.data=value;}};
  const run=(length)=>handler({method:'POST',body:{...gemini,text:sample(length),key:'mock-gemini'}},res);
  let calls=0,code=200,body={status:'completed',steps:[{type:'model_output',content:[{type:'audio',data:wav(100).toString('base64')}]}]};
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    calls++;
    assert.equal(JSON.parse(opts.body).input[0].content[0].text,sample(GEMINI_MAX));
    return new Response(JSON.stringify(body),{status:code});
  });
  await run(6001);assert.equal(res.code,400);assert.equal(calls,0);
  await run(6000);assert.equal(res.code,200);assert.equal(calls,1);
  body={status:'incomplete',incomplete_details:{reason:'max_tokens'}};
  await run(6000);assert.equal(res.code,413);
  code=400;body={error:{message:'Input token count exceeds the maximum allowed length'}};
  await run(6000);assert.equal(res.code,413);
  body={error:{message:'Invalid voice ID'}};
  await run(6000);assert.equal(res.code,400);
  code=429;body={error:{details:[{violations:[{quotaId:'requestsPerDay'}]}]}};
  await run(6000);assert.equal(res.code,429);assert.equal(res.data.quotaKind,'daily');
  assert.equal(calls,5);
});
