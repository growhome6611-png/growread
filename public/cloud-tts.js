import {usageEntry} from './quota-core.js';
export const CLOUD_MODEL='google-cloud-tts', CLOUD_KEY='growread-device-cloud-tts-key';
export const CLOUD_LANGS={'vi-VN':'Tiếng Việt','en-US':'Tiếng Anh (Mỹ)','en-GB':'Tiếng Anh (Anh)','cmn-CN':'Tiếng Trung (Phổ thông)'};
export const isCloud=m=>m===CLOUD_MODEL;
export function voiceLanguage(name){const m=typeof name==='string'&&name.match(/^([a-z]{2,3}-[A-Z]{2})-(?:Standard|Wavenet|Neural2|Chirp3-HD)-[A-Za-z0-9]+$/);return m&&Object.hasOwn(CLOUD_LANGS,m[1])?m[1]:'';}
export function cloudVoices(lang='vi-VN'){const families=lang==='vi-VN'?['Standard-A','Standard-B','Standard-C','Standard-D','Wavenet-A','Wavenet-B','Wavenet-C','Wavenet-D','Neural2-A','Neural2-D','Chirp3-HD-Kore','Chirp3-HD-Charon']:lang==='cmn-CN'?['Standard-A','Standard-B','Standard-C','Standard-D','Wavenet-A','Wavenet-B','Wavenet-C','Wavenet-D','Chirp3-HD-Kore','Chirp3-HD-Charon']:lang==='en-US'?['Standard-A','Standard-C','Wavenet-A','Wavenet-C','Neural2-A','Neural2-C','Chirp3-HD-Kore','Chirp3-HD-Charon']:['Standard-A','Standard-B','Wavenet-A','Wavenet-B','Chirp3-HD-Kore','Chirp3-HD-Charon'];return families.map(n=>({name:lang+'-'+n}));}
export function cleanCloudVoices(items,lang){const map=new Map();for(const v of Array.isArray(items)?items:[]){if(voiceLanguage(v?.name)!==lang)continue;map.set(v.name,{name:v.name,ssmlGender:['MALE','FEMALE','NEUTRAL'].includes(v.ssmlGender)?v.ssmlGender:''});}return [...map.values()].sort((a,b)=>a.name.localeCompare(b.name));}
export function readCloudKey(storage){try{return storage.getItem(CLOUD_KEY)||'';}catch{return '';}}
export function writeCloudKey(storage,key){const v=String(key||'').trim();if(!v||v.length>300||/\s/.test(v))throw Error('Google Cloud API key không hợp lệ.');storage.setItem(CLOUD_KEY,v);return v;}
export function removeCloudKey(storage){storage.removeItem(CLOUD_KEY);}
export function cloudRequestState(state,text,now=Date.now()){const u=usageEntry(state,CLOUD_MODEL,now),until=Math.max(u.blockedUntil,u.last+1000);if(until>now)return {ok:false,kind:u.blockedUntil>now?'remote':'wait',until,state};return {ok:true,kind:'ready',until:now,state:{...state,[CLOUD_MODEL]:{...u,calls:u.calls+1,chars:u.chars+[...String(text)].length,last:now,blockedUntil:0,kind:''}}};}
export function cloudSample(lang){return lang==='cmn-CN'?'你好！祝你阅读愉快，不断学习新的知识。':lang.startsWith('en-')?'Hello! Enjoy your reading, and keep learning something new every day.':'Xin chào! Chúc bạn có những phút giây đọc sách và học hỏi thật bổ ích.';}
export const CLOUD_MAX_BYTES=5000;
const encoder=new TextEncoder();
export const cloudTextBytes=text=>encoder.encode(String(text)).length;
export const cloudMode=value=>['fast','serial','single'].includes(value)?value:'fast';

// All workers share the existing Cloud quota lock. Stop taking new work on
// the first error, but let in-flight WAVs reach IndexedDB before unlocking.
export async function runCloudBatch(items,mode,shouldStop,convert,onSaved) {
  let cursor=0,done=0,failure=null,replan=false;
  const halted=()=>!!failure||replan||shouldStop();
  async function worker(){
    while(!halted() && cursor<items.length) {
      const item=items[cursor++];
      if(item.ready) continue;
      try {
        const result=await convert(item,halted);
        if(result.replan){replan=true;return;}
        done+=item.end-item.start;
        onSaved(item);
      } catch(err) {
        if(err?.paused && halted()) return;
        if(!failure || err?.status===429) failure=err;
        return;
      }
    }
  }
  const workers=mode==='fast'?2:1;
  await Promise.all(Array.from({length:workers},worker));
  if(failure) throw failure;
  return {done,replan};
}
