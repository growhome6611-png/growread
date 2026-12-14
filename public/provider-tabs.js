import {CLOUD_MODEL,voiceLanguage} from './cloud-tts.js';
import {MODELS} from './quota-core.js';
export const PROVIDERS=['gemini','cloud'];
export const providerFor=model=>model===CLOUD_MODEL?'cloud':MODELS.includes(model)?'gemini':null;
export const providerTitle=p=>p==='cloud'?'Text-to-Speech':'Gemini';
export const profileId=p=>JSON.stringify([p.model,p.voice,p.style]);
export function validProviderProfile(p,provider){return !!p&&providerFor(p.model)===provider&&typeof p.voice==='string'&&p.voice.length>0&&typeof p.style==='string'&&(provider!=='cloud'||(!!voiceLanguage(p.voice)&&p.style==='natural'));}
export function defaultProfiles(saved={},current={}){const defaults={gemini:{model:MODELS[0],voice:'Kore',style:'natural'},cloud:{model:CLOUD_MODEL,voice:'vi-VN-Standard-A',style:'natural'}};for(const k of PROVIDERS){const p=validProviderProfile(saved?.[k],k)?saved[k]:validProviderProfile(current,k)?current:null;if(p)defaults[k]={model:p.model,voice:p.voice,style:p.style};}return defaults;}
export function providerJob(book,p){const jobs=[book?.ttsJobs?.[p],book?.conversion].filter(j=>validProviderProfile(j?.profile,p));return jobs.sort((a,b)=>(b.updated||0)-(a.updated||0))[0]||null;}
export function setProviderJob(book,job){const p=providerFor(job?.profile?.model);if(!p)throw Error('Unknown provider');const prior=book.conversion,oldProvider=providerFor(prior?.profile?.model);book.ttsJobs={...book.ttsJobs};if(oldProvider&&(!book.ttsJobs[oldProvider]||(prior.updated||0)>(book.ttsJobs[oldProvider].updated||0)))book.ttsJobs[oldProvider]=prior;book.ttsJobs[p]=job;book.conversion=job;return job;}
export function cachedProfiles(bookId,keys,p){const counts=new Map();for(const key of keys){if(typeof key!=='string'||!key.startsWith(bookId+'|'))continue;const [id,c,i,model,voice,style]=key.split('|');const profile={model,voice,style};if(!validProviderProfile(profile,p))continue;const k=profileId(profile),entry=counts.get(k)||{profile,count:0};entry.count++;counts.set(k,entry);}return [...counts.values()].sort((a,b)=>b.count-a.count).map(x=>x.profile);}
export function chooseProviderProfile(book,p,keys,defaults){const selected=book?.ttsProfiles?.[p];if(validProviderProfile(selected,p))return selected;const job=providerJob(book,p);if(job)return job.profile;return cachedProfiles(book.id,keys,p)[0]||defaults[p];}
export function savedPosition(book,p){const value=book?.ttsPositions?.[profileId(p)];return value&&Number.isInteger(value.chapter)&&Number.isInteger(value.chunk)?value:null;}
export function storePosition(book,p,pos){if(!providerFor(p.model))return;book.ttsPositions={...book.ttsPositions,[profileId(p)]:{chapter:pos.chapter,chunk:pos.chunk,time:Math.max(0,Number(pos.time)||0),scroll:pos.scroll||0}};}
export function finalProvider(key){const bits=String(key).split('|');return bits[0]==='final'?providerFor(bits[3]):null;}
