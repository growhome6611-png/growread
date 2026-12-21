// The reader, translations, notes and saved positions keep their original chunk
// coordinates. A WAV can cover [start, end) without guessing word times.
import {chunkSize} from './quota-core.js';
import {isCloud,cloudTextBytes,CLOUD_MAX_BYTES} from './cloud-tts.js';
import {splitText} from './parser.js';

// The source chunks are immutable and shared between progress renders.
const byteLengths=new WeakMap();
function utf8Sizes(chunks) {
  if(!byteLengths.has(chunks)) byteLengths.set(chunks,chunks.map(cloudTextBytes));
  return byteLengths.get(chunks);
}

export const GEMINI_MAX = 6000;
export function geminiLimit(n) {
  return ['6000','4000','3000','single'].includes(String(n)) ? String(n) : String(GEMINI_MAX);
}

export function audioKey(book, chapter, start, profile, end = start + 1) {
  const size = chunkSize(book.chapters[chapter]?.chunkMax);
  const fields = [book.id,chapter,start,profile.model,profile.voice,profile.style];
  if (size > 420) fields.push('len' + size);
  if (end > start + 1) fields.push('to' + end);
  return fields.join('|');
}

// Rebuildable from IndexedDB and the existing Drive filenames, including when
// only some audio has been downloaded or two devices chose different lengths.
export function indexSpan(index, key) {
  const match = typeof key === 'string' && /\|to(\d+)$/.exec(key);
  if (!match || key.split('|').length < 7) return;
  const base = key.slice(0, match.index);
  if (!index.has(base)) index.set(base, new Set());
  index.get(base).add(Number(match[1]));
}

export function audioPlan(chunks, key, cached, spans, retry, limit, sizes=null) {
  const n = chunks.length;
  const endings = new Array(n);
  const covered = new Array(n+1).fill(0);
  // Maximize existing coverage without overlapping any spoken words. A single
  // old WAV and a range WAV can coexist after a sync from another device.
  for (let i=n-1;i>=0;i--) {
    covered[i]=covered[i+1];
    const base=key(i);
    const use=end=>{
      if (end<=i || end>n) return;
      const score=end-i+covered[end];
      if (score>=covered[i] && (score>covered[i] || end>(endings[i]||i))) {
        endings[i]=end;
        covered[i]=score;
      }
    };
    if (cached.has(base)) use(i+1);
    for (const end of spans.get(base)||[]) use(end);
  }
  const items=[];
  for (let i=0;i<n;) {
    const ready=!!endings[i];
    let end=endings[i] || i+1;
    if (!ready && limit && !retry.has(key(i))) {
      let size=sizes?sizes[i]:chunks[i].length;
      while (end<n && !endings[end] && !retry.has(key(end)) && size+(sizes?sizes[end]:chunks[end].length)<=limit) {
        size+=sizes?sizes[end]:chunks[end].length;
        end++;
      }
      // Retry a timed-out range in shorter pieces, even after a reload.
      while (end>i+1 && retry.has(key(i,end))) end=i+Math.ceil((end-i)/2);
    }
    const item={start:i,end,text:end===i+1?chunks[i]:chunks.slice(i,end).join(''),key:key(i,end),ready};
    // Keep V7.0.5 part keys when resuming a single oversized source chunk.
    if(sizes && !ready && end===i+1 && (sizes[i]>CLOUD_MAX_BYTES || retry.has(item.key))) {
      item.requests=splitText(item.text,800).length;
    }
    items.push(item);
    i=end;
  }
  return items;
}

export function planChapter(book,chapter,profile,chunks,cache,limit) {
  const key=(start,end)=>audioKey(book,chapter,start,profile,end);
  // The user picks a preset; after a size error the job may use a smaller cap.
  const cloud=isCloud(profile.model);
  const ceiling=cloud?CLOUD_MAX_BYTES:GEMINI_MAX;
  const max=limit==='single'?0:Math.min(ceiling,Math.max(800,Number(limit)||ceiling));
  return audioPlan(chunks,key,cache.keys,cache.spans,cache.retry,max,cloud?utf8Sizes(chunks):null);
}

export function planSummary(plans) {
  let total=0,ready=0,next=null,requests=0,chars=0;
  for (const [chapter,items] of plans) {
    for (const item of items) {
      const size=item.end-item.start;
      total+=size;
      if (item.ready) ready+=size;
      else {
        next??={chapter,chunk:item.start};
        requests+=item.requests||1;
        chars+=item.text.length;
      }
    }
  }
  return {total,ready,next,missing:total-ready,requests,chars};
}

export const itemAt=(items,index)=>items.find(item=>item.start<=index && index<item.end);
