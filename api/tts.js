import { timingSafeEqual } from 'node:crypto';
export const models = ['gemini-3.8-flash-lite-tts','gemini-3.8-flash-tts'];
import {voices,validVoiceId} from '../public/voices.js';
export {voices};
const styles = {natural:'Natural, clear audiobook narration, steady pace, faithful verbatim reading.',calm:'Calm and warm audiobook narration, relaxed pace.',expressive:'Expressive but natural audiobook narration, clear articulation.',formal:'Professional, neutral, clear narration.'};
function equal(a,b){const x=Buffer.from(a||''),y=Buffer.from(b||'');return x.length===y.length&&timingSafeEqual(x,y)}
export function makePayload(text,model,voice,style){return {model,input:[{type:'user_input',content:[{type:'text',text,annotations:[{type:'speech_metadata',style:styles[style]}]}]}],response_format:{type:'audio'},generation_config:{speech_config:[{voice}]},store:false};}
export function getAudio(json){const a=(json.steps||[]).filter(s=>s.type==='model_output').flatMap(s=>s.content||[]).filter(c=>c.type==='audio'&&c.data).at(-1);if(!a)throw Error('Gemini không trả về âm thanh. Hãy thử lại đoạn này.');const b=Buffer.from(a.data,'base64');if(b.length<44||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WAVE')throw Error('Định dạng âm thanh không phải WAV như dự kiến.');return b;}
export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store');const fail=(n,error)=>res.status(n).json({error});
  if(req.method!=='POST')return fail(405,'Chỉ hỗ trợ POST.');
  let b;try{b=typeof req.body==='string'?JSON.parse(req.body):req.body||{};}catch{return fail(400,'Dữ liệu không hợp lệ.');}
  const {text,model,voice,style}=b;
  if(typeof text!=='string'||!text.trim()||text.length>1000||!models.includes(model)||!validVoiceId(voice)||!Object.hasOwn(styles,style))return fail(400,'Thông số hoặc độ dài đoạn không hợp lệ.');
  let key=typeof b.key==='string'?b.key.trim():'';
  if(!key){if(!process.env.GEMINI_API_KEY||!process.env.APP_PASSWORD)return fail(401,'Nhập Gemini API key của bạn hoặc cấu hình khóa máy chủ và mật khẩu ứng dụng.');if(typeof b.password!=='string'||!equal(b.password,process.env.APP_PASSWORD))return fail(401,'Mật khẩu ứng dụng không đúng.');key=process.env.GEMINI_API_KEY;}
  if(key.length>300)return fail(400,'API key không hợp lệ.');
  try{
    const response=await fetch('https://generativelanguage.googleapis.com/v1beta/interactions',{method:'POST',headers:{'x-goog-api-key':key,'Content-Type':'application/json'},body:JSON.stringify(makePayload(text,model,voice,style)),signal:AbortSignal.timeout(55000)});
    if(!response.ok){const status=response.status;return fail([400,401,403,404,429].includes(status)?status:502,status===429?'Đã chạm giới hạn Gemini API. Hãy thử lại sau.':status===401||status===403?'API key không hợp lệ hoặc không có quyền sử dụng mô hình.':status===404?'Mô hình hoặc Voice ID không khả dụng với tài khoản này.':status===400?'Gemini từ chối thông số. Kiểm tra mô hình, Voice ID và quyền sử dụng giọng.':`Gemini trả lỗi HTTP ${status}. Kiểm tra mô hình, tài khoản và hạn mức.`);}
    const json=await response.json();if(json.status&&json.status!=='completed')return fail(502,'Gemini chưa tạo xong âm thanh hoặc yêu cầu thất bại.');const wav=getAudio(json);if(wav.length>4_300_000)return fail(413,'Âm thanh vượt giới hạn máy chủ. Hãy giảm độ dài đoạn trong bản cấu hình.');res.setHeader('Content-Type','audio/wav');return res.status(200).send(wav);
  }catch(e){return fail(502,e.name==='TimeoutError'?'Gemini phản hồi quá thời gian. Hãy thử lại đoạn này.':e.message?.startsWith('Gemini')||e.message?.startsWith('Định dạng')?e.message:'Không kết nối được Gemini. Hãy thử lại.');}
}
