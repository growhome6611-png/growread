import {wavSource,sameFormat} from './audio.js?v=7.0.7';
import {fileGet,filePut,fileDelete} from './file-store.js';

// An in-flight message contains at most four seconds of interleaved PCM.
// A sleeping tab never counts towards the unresponsive-worker watchdog.
const SLICE_SECONDS=4;
function exchange(worker,message,transfer=[]) {
  return new Promise((resolve,reject)=>{
    let timer;
    function observe() {
      clearTimeout(timer);
      if(!document.hidden) timer=setTimeout(()=>{
        if(document.hidden) return;
        const e=Error('Bộ mã hóa không phản hồi. Bấm xuất MP3 để tiếp tục từ phần đã lưu.');
        e.stalled=true;
        end(reject,e);
      },90000);
    }
    function end(fn,result) {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange',observe);
      worker.onmessage=worker.onerror=worker.onmessageerror=null;
      fn(result);
    }
    worker.onmessage=({data})=>data.type==='error'?end(reject,Error(data.message)):end(resolve,data);
    worker.onerror=worker.onmessageerror=()=>end(reject,Error('Không chạy được bộ mã hóa. Hãy tải lại GrowRead khi có mạng.'));
    document.addEventListener('visibilitychange',observe);
    observe();
    try { worker.postMessage(message,transfer); } catch(e) { end(reject,e); }
  });
}

// PCM is released after each acknowledgement. Compact output into Blob
// references so even the external merge tool doesn't hold a book of arrays.
export class Mp3Stream {
  constructor() { this.worker=new Worker('/mp3-worker.js?v=7.0.7'); }
  async start(format) {
    this.parts=[];
    this.pending=[];
    this.size=0;
    this.stride=SLICE_SECONDS*format.rate*format.channels*2;
    const reply=await exchange(this.worker,{type:'start',format,stream:true});
    if(reply.type!=='ready') throw Error('Hãy mở lại GrowRead để cập nhật bộ mã hóa.');
    return reply.engine;
  }
  add(bytes) {
    if(bytes.length) {
      this.pending.push(bytes);
      this.size+=bytes.length;
    }
    if(this.size>=524288) {
      this.parts.push(new Blob(this.pending));
      this.pending=[];
      this.size=0;
    }
  }
  async write(pcm,onSlice=()=>{}) {
    for(let offset=0;offset<pcm.size;offset+=this.stride) {
      const buffer=await pcm.slice(offset,offset+this.stride).arrayBuffer();
      const end=offset+buffer.byteLength;
      const reply=await exchange(this.worker,{type:'chunk',buffer},[buffer]);
      this.add(reply.bytes);
      onSlice(end/pcm.size);
    }
  }
  async finish() {
    this.add((await exchange(this.worker,{type:'finish'})).bytes);
    const output=new Blob([...this.parts,...this.pending],{type:'audio/mpeg'});
    this.parts=this.pending=null;
    if(!output.size) throw Error('Bộ mã hóa trả về tệp trống.');
    return output;
  }
  close() { this.worker.terminate(); }
}

export function holdScreen() {
  let lock,ended=false,waiting=false;
  async function acquire() {
    if(ended||document.hidden||waiting||(lock&&!lock.released)) return;
    waiting=true;
    try {
      lock=await navigator.wakeLock?.request('screen');
      if(ended) await lock?.release();
    } catch {} finally { waiting=false; }
  }
  document.addEventListener('visibilitychange',acquire);
  acquire();
  return ()=>{
    ended=true;
    document.removeEventListener('visibilitychange',acquire);
    lock?.release().catch(()=>{});
  };
}

// Keys identify immutable WAVs, including provider, character span and voice.
// Never put unfinished files in the final MP3 library or Drive sync.
const prefix=key=>'mp3-part-v1|'+key+'|';
export const firstPart=key=>prefix(key)+'0';
export const draftStore={
  load:(key,start)=>fileGet(prefix(key)+start),
  save:(key,start,part)=>filePut({...part,key:prefix(key)+start,kind:'mp3-part'}),
  clear:key=>fileDelete(IDBKeyRange.bound(prefix(key),prefix(key)+'\uffff'))
};
export function matchesSources(keys,items,start=0) {
  return Array.isArray(keys)&&keys.length>0&&keys.every((key,i)=>items[start+i]?.key===key);
}
export function completeFile(record,items) {
  return record?.blob?.size>0 && record.sources?.length===items.length &&
    matchesSources(record.sources,items);
}
const span=x=>x.end-x.start;

// Flush only at a WAV boundary, not per chunk. Each saved part is a complete
// sequence of MP3 frames and can be joined without decoding or re-encoding.
// At 64 kbit/s a typical three-minute checkpoint occupies about 1.4 MB.
export async function exportMp3({items,key,read,onProgress=()=>{},paused=()=>false,
    store=draftStore,createStream=()=>new Mp3Stream()}) {
  if(!items.length) throw Error('Không có âm thanh để xuất.');
  const total=items.reduce((n,x)=>n+span(x),0),files=items.length;
  let stream,fmt,done=0,saved=0,i=0,persist=true,stalls=0;
  const output=[];
  function progress(fraction=0) {
    const value=done+(fraction&&i<files?fraction*span(items[i]):0);
    onProgress({value,total,files,file:Math.min(files,i+1),saved,persist});
  }
  function stopIfPaused() {
    if(paused()&&i<files) {
      const e=Error('Đã tạm dừng. Đã lưu '+saved+'/'+total+' đoạn vào bản ghép.'+
        (persist?'':' Bộ nhớ không đủ để lưu phần mới.'));
      e.paused=true;
      throw e;
    }
  }
  try {
    while(i<files) {
      stopIfPaused();
      let part;
      try { part=await store.load(key,i); } catch { persist=false; }
      if(!part?.blob?.size || !part.fmt || !matchesSources(part.sources,items,i)) break;
      if(fmt&&!sameFormat(fmt,part.fmt)) break;
      fmt=part.fmt;
      output.push(part.blob);
      for(let j=0;j<part.sources.length;j++) done+=span(items[i++]);
      saved=done;
      progress();
    }
    while(i<files) {
      stopIfPaused();
      const start=i,previous=done;
      let seconds=0,blob;
      try {
        do {
          progress();
          const item=items[i];
          const source=await wavSource(await read(item));
          if(fmt&&!sameFormat(fmt,source.fmt)) throw Error('Định dạng WAV khác các tệp trước.');
          fmt=source.fmt;
          if(i===start) {
            stream??=createStream();
            await stream.start(fmt);
          }
          await stream.write(source.data,progress);
          seconds+=source.data.size/(fmt.rate*fmt.channels*2);
          done+=span(item);
          i++;
        } while(i<files&&!paused()&&seconds<180&&i-start<32);
        blob=await stream.finish();
      } catch(e) {
        if(e.stalled && stalls++===0) {
          stream?.close();
          stream=null;
          i=start;
          done=previous;
          continue;
        }
        throw Error('Tệp '+Math.min(i+1,files)+'/'+files+' · '+e.message+
          (saved?' Đã lưu '+saved+'/'+total+' đoạn.':''));
      }
      if(persist) {
        try {
          await store.save(key,start,{sources:items.slice(start,i).map(x=>x.key),fmt,blob});
          saved=done;
          // Keep only a handle to the on-disk copy, not the encoded buffers.
          const disk=await store.load(key,start);
          if(disk?.blob?.size===blob.size&&disk.sources?.length===i-start&&matchesSources(disk.sources,items,start))
            blob=disk.blob;
        } catch { persist=false; }
      }
      output.push(blob);
      progress();
    }
    return new Blob(output,{type:'audio/mpeg'});
  } finally { stream?.close(); }
}
