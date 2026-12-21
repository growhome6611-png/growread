import {CLOUD_MAX_BYTES,CLOUD_MODEL,CLOUD_LANGS,voiceLanguage,cleanCloudVoices} from '../public/cloud-tts.js';
import {once} from 'node:events';
import {GEMINI_MAX} from '../public/tts-plan.js';
import { timingSafeEqual } from 'node:crypto';
export const models = ['gemini-3.8-flash-lite-tts','gemini-3.8-flash-tts'];
import {voices,validVoiceId} from '../public/voices.js';
export {voices};
const styles = {natural:'Natural, clear audiobook narration, steady pace, faithful verbatim reading.',calm:'Calm and warm audiobook narration, relaxed pace.',expressive:'Expressive but natural audiobook narration, clear articulation.',formal:'Professional, neutral, clear narration.'};
function equal(a,b){const x=Buffer.from(a||''),y=Buffer.from(b||'');return x.length===y.length&&timingSafeEqual(x,y)}
export function makePayload(text,model,voice,style){return {model,input:[{type:'user_input',content:[{type:'text',text,annotations:[{type:'speech_metadata',style:styles[style]}]}]}],response_format:{type:'audio'},generation_config:{speech_config:[{voice}]},store:false};}
export function getAudio(json){const a=(json.steps||[]).filter(s=>s.type==='model_output').flatMap(s=>s.content||[]).filter(c=>c.type==='audio'&&c.data).at(-1);if(!a)throw Error('Gemini không trả về âm thanh. Hãy thử lại đoạn này.');const b=Buffer.from(a.data,'base64');if(b.length<44||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WAVE')throw Error('Định dạng âm thanh không phải WAV như dự kiến.');return b;}
export function cloudPayload(text,voice){const languageCode=voiceLanguage(voice);if(!languageCode||typeof text!=='string'||!text.trim()||Buffer.byteLength(text,'utf8')>CLOUD_MAX_BYTES)throw Error('Văn bản hoặc giọng Google Cloud TTS không hợp lệ (tối đa 5.000 byte).');return {input:{text},voice:{languageCode,name:voice},audioConfig:{audioEncoding:'LINEAR16',sampleRateHertz:24000}};}
// Large PCM WAVs must be streamed. A buffered Vercel response can fail
// after the provider has already generated and counted the entire reading.
export async function sendAudio(res,wav) {
  if (wav.length>40_000_000) return res.status(413).json({error:'Bản đọc quá dài. Hãy chia nhỏ văn bản.',split:true});
  res.setHeader('Content-Type','audio/wav');
  res.setHeader('X-GrowRead-Wav-Bytes',String(wav.length));
  if (wav.length<=4_000_000) return res.status(200).send(wav);
  res.status(200);
  // No Content-Length, so Node uses streaming. Respect back pressure and stop
  // writing if the browser disconnects before a drain event.
  const abort = new AbortController();
  const onClose = () => abort.abort();
  res.once('close',onClose);
  try {
    for (let i=0; i<wav.length && !res.destroyed; i+=65536) {
      if (!res.write(wav.subarray(i,i+65536))) {
        if (res.destroyed || abort.signal.aborted) return;
        await once(res,'drain',{signal:abort.signal});
      }
    }
    if (!res.destroyed) res.end();
  } catch (e) {
    if (!abort.signal.aborted) res.destroy(e);
  } finally {
    res.off('close',onClose);
  }
}

const tooLong = message => /(?:text|input|transcript|audio|output|token|context|request|content|payload).{0,90}(?:too (?:large|long|many)|exceed|longer than|max(?:imum)? (?:length|token|size)|length limit)|(?:max_(?:output_)?tokens|token_limit|too many (?:input )?tokens)/i.test(String(message||''));
function splitResponse(res) {
  return res.status(413).json({error:'Đoạn vượt giới hạn của Gemini.',split:true});
}
async function cloudHandler(b,res){const fail=(n,error)=>res.status(n).json({error});const key=typeof b.key==='string'?b.key.trim():'';if(!key||key.length>300||/\s/.test(key))return fail(400,'Nhập API key Google Cloud Text-to-Speech riêng.');
const list=b.action==='cloud-voices';let payload,endpoint='https://texttospeech.googleapis.com/v1/';if(list){if(!Object.hasOwn(CLOUD_LANGS,b.language))return fail(400,'Ngôn ngữ chưa hỗ trợ.');endpoint+='voices?languageCode='+encodeURIComponent(b.language);}else{try{payload=cloudPayload(b.text,b.voice);}catch(e){return fail(400,e.message);}endpoint+='text:synthesize';}
try{const r=await fetch(endpoint,{method:list?'GET':'POST',headers:{'x-goog-api-key':key,...(!list?{'Content-Type':'application/json'}:{})},...(!list?{body:JSON.stringify(payload)}:{}),signal:AbortSignal.timeout(list?55000:155000)});if(!r.ok){const n=r.status;if(n===429){const wait=Math.max(60,Math.min(86400,Number(r.headers?.get?.('Retry-After'))||60));return res.status(429).json({error:'Google Cloud TTS đã chạm hạn mức. Kiểm tra quota dự án.',quotaKind:'unknown',retryAfterSeconds:wait});}let reason='',message='';try{const j=await r.json();message=j?.error?.message||'';reason=(j?.error?.details||[]).map(x=>x?.reason||'').join(' ');}catch{}
if(!list && (n===413 || (n===400 && (tooLong(message)||/sentences?.{0,50}too long/i.test(message))))) {
  return res.status(413).json({error:'Đoạn vượt giới hạn của Cloud TTS.',split:true});
}
return fail([400,401,403,404,413,504].includes(n)?n:502,/BILLING/i.test(reason)?'Google Cloud TTS cần bật thanh toán cho dự án.':/SERVICE_DISABLED/i.test(reason)?'Chưa bật Cloud Text-to-Speech API trong Google Cloud.':/API_KEY/i.test(reason)||n===401||n===403?'Google Cloud TTS từ chối key hoặc quyền truy cập. Kiểm tra API, billing, giới hạn key và phương thức xác thực.':n===400?'Google Cloud TTS từ chối giọng hoặc thông số. Hãy tải danh sách giọng và thử lại.':'Google Cloud TTS HTTP '+n+'.');}
const j=await r.json();if(list)return res.status(200).json({voices:cleanCloudVoices(j.voices,b.language)});if(typeof j.audioContent!=='string')return fail(502,'Google Cloud chưa trả âm thanh.');const wav=Buffer.from(j.audioContent,'base64');if(wav.length<44||wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,12)!=='WAVE')return fail(502,'Cloud TTS không trả WAV hợp lệ.');return sendAudio(res,wav);}catch(e){return fail(e.name==='TimeoutError'?504:502,e.name==='TimeoutError'?'Google Cloud TTS phản hồi quá thời gian.':'Không kết nối được Google Cloud TTS.');}}
export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store');const fail=(n,error)=>res.status(n).json({error});
  if(req.method!=='POST')return fail(405,'Chỉ hỗ trợ POST.');
  let b;try{b=typeof req.body==='string'?JSON.parse(req.body):req.body||{};}catch{return fail(400,'Dữ liệu không hợp lệ.');}
  if(!b||typeof b!=='object')return fail(400,'Dữ liệu không hợp lệ.');if(b.model===CLOUD_MODEL||b.action==='cloud-voices')return cloudHandler(b,res);
  const {text,model,voice,style}=b;
  if(typeof text!=='string'||!text.trim()||text.length>GEMINI_MAX||!models.includes(model)||!validVoiceId(voice)||!Object.hasOwn(styles,style))return fail(400,'Thông số hoặc độ dài đoạn không hợp lệ.');
  let key=typeof b.key==='string'?b.key.trim():'';
  if(!key){if(!process.env.GEMINI_API_KEY||!process.env.APP_PASSWORD)return fail(401,'Nhập Gemini API key của bạn hoặc cấu hình khóa máy chủ và mật khẩu ứng dụng.');if(typeof b.password!=='string'||!equal(b.password,process.env.APP_PASSWORD))return fail(401,'Mật khẩu ứng dụng không đúng.');key=process.env.GEMINI_API_KEY;}
  if(key.length>300)return fail(400,'API key không hợp lệ.');
  try{
    const response=await fetch('https://generativelanguage.googleapis.com/v1beta/interactions',{method:'POST',headers:{'x-goog-api-key':key,'Content-Type':'application/json'},body:JSON.stringify(makePayload(text,model,voice,style)),signal:AbortSignal.timeout(265000)});
    if(!response.ok){const status=response.status;
      if (status===413) return splitResponse(res);
      if (status===400) {
        const body=await response.json().catch(()=>({}));
        if (tooLong(body?.error?.message)) return splitResponse(res);
      }
      if(status===429){let body={};try{body=await response.json();}catch{}const details=Array.isArray(body?.error?.details)?body.error.details:[];const ids=details.flatMap(x=>Array.isArray(x.violations)?x.violations.map(v=>String(v.quotaId||'')+' '+String(v.quotaMetric||'')):[]).join(' ');const quotaKind=/perday|per_day|per.day|daily/i.test(ids)?'daily':/perminute|per_minute|per.minute/i.test(ids)?'minute':'unknown';const retry=details.find(x=>String(x['@type']||'').endsWith('RetryInfo'))?.retryDelay;const header=response.headers?.get?.('Retry-After');const seconds=Math.max(60,Math.min(86400,Number.parseFloat(retry)||Number(header)||60));return res.status(429).json({error:'Đã chạm hạn mức Gemini API. Kiểm tra AI Studio.',quotaKind,retryAfterSeconds:seconds});}return fail([400,401,403,404,429].includes(status)?status:502,status===429?'Đã chạm giới hạn Gemini API. Hãy thử lại sau.':status===401||status===403?'API key không hợp lệ hoặc không có quyền sử dụng mô hình.':status===404?'Mô hình hoặc Voice ID không khả dụng với tài khoản này.':status===400?'Gemini từ chối thông số. Kiểm tra mô hình, Voice ID và quyền sử dụng giọng.':`Gemini trả lỗi HTTP ${status}. Kiểm tra mô hình, tài khoản và hạn mức.`);}
    const json=await response.json();
    if (tooLong(json.incomplete_details?.reason) || tooLong(json.error?.message) ||
        (json.steps||[]).some(step=>tooLong(step.finish_reason))) return splitResponse(res);
    if(json.status&&json.status!=='completed')return fail(502,'Gemini chưa tạo xong âm thanh hoặc yêu cầu thất bại.');const wav=getAudio(json);return sendAudio(res,wav);
  }catch(e){
    if (e.name==='TimeoutError') return fail(504,'Gemini phản hồi quá thời gian.');
    return fail(502,e.message?.startsWith('Gemini')||e.message?.startsWith('Định dạng')?e.message:'Không kết nối được Gemini. Hãy thử lại.');}
}
