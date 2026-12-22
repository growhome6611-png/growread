import {geminiLimit,indexSpan,planChapter,planSummary,itemAt} from './tts-plan.js';
import {PROVIDERS,providerFor,providerTitle,profileId,defaultProfiles,providerJob,setProviderJob,cachedProfiles,chooseProviderProfile,savedPosition,storePosition,finalProvider} from './provider-tabs.js';
import {CLOUD_MAX_BYTES,cloudMode,runCloudBatch,CLOUD_MODEL,CLOUD_LANGS,isCloud,voiceLanguage,cloudVoices,cleanCloudVoices,readCloudKey,writeCloudKey,removeCloudKey,cloudRequestState,cloudSample,cloudTextBytes} from './cloud-tts.js';
import {MODELS,chunkSize,normalizedLimits,usageEntry,quotaDecision,reserveUsage,blockUsage,nextReset,quotaError} from './quota-core.js';
import {orderBooks,normalizeQueue,queueMove,reconcileBook,networkAllowed,safeFilename,finalKey} from './workspace-core.js';
import {fileGet,filePut,fileKeys,fileDelete} from './file-store.js';
import {readSavedKey,writeSavedKey,removeSavedKey} from './key-store.js';
import {voiceCatalog,voices,validVoiceId} from './voices.js';
import {naturalFiles,profile,sameProfile} from './import-core.js';
import * as drive from './drive.js';
import {blockSegments,dayKey,periodTotals,remaining} from './features.js';import {exportMp3,firstPart,completeFile,draftStore,holdScreen} from './mp3.js?v=7.0.7';
import {parseBook,chunksFor,splitText} from './parser.js';import {mergeWav,parseWav} from './audio.js?v=7.0.7';
const $=id=>document.getElementById(id), db=await new Promise((resolve,reject)=>{const r=indexedDB.open('growread-v1',1);r.onupgradeneeded=()=>{r.result.createObjectStore('books',{keyPath:'id'});r.result.createObjectStore('audio');};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
function op(store,mode,fn){return new Promise((resolve,reject)=>{const t=db.transaction(store,mode),r=fn(t.objectStore(store));t.oncomplete=()=>resolve(r.result);t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);});}const get=(s,k)=>op(s,'readonly',o=>o.get(k)),put=(s,v,k)=>op(s,'readwrite',o=>k===undefined?o.put(v):o.put(v,k)),keys=s=>op(s,'readonly',o=>o.getAllKeys()),del=(s,k)=>op(s,'readwrite',o=>o.delete(k));
let books=await op('books','readonly',o=>o.getAll()),cached=new Set(await keys('audio')),book=null,ci=0,si=0,busy=false,stop=false,mode='read',url=null,loadedKey='',playing=false,renderVersion=0,toastTimer,scrollTimer;const audio=$('audio');
let selected=0,deadline=0,sleepEnd=false,exporting=false,noteTarget=null,lastInteraction=Date.now(),lastTick=Date.now();let stats={};try{stats=JSON.parse(localStorage.getItem('growread-stats')||'{}')||{};}catch{}
let pref={model:'gemini-3.8-flash-lite-tts',voice:'Kore',style:'natural',font:19,dark:false,speed:1};try{Object.assign(pref,JSON.parse(localStorage.getItem('growread-pref')||'{}'));}catch{}let ttsDefaults=defaultProfiles(readLocal('growread-provider-defaults',{}),pref),audioFilter='gemini',audioRenderVersion=0;let activeCloudKey=readCloudKey(localStorage),cloudCatalog={},cloudVoiceChoice='vi-VN-Standard-A',geminiVoiceChoice='Kore';try{cloudCatalog=JSON.parse(localStorage.getItem('growread-cloud-voices')||'{}')||{};cloudVoiceChoice=localStorage.getItem('growread-cloud-voice')||cloudVoiceChoice;geminiVoiceChoice=localStorage.getItem('growread-gemini-voice')||geminiVoiceChoice;}catch{}let extraVoices=[];try{const stored=JSON.parse(localStorage.getItem('growread-voices')||'[]');if(Array.isArray(stored))extraVoices=stored.filter(v=>v&&validVoiceId(v.id)&&!voices.includes(v.id)&&typeof v.label==='string').slice(0,200);}catch{}
function ensureVoiceOption(id){if(validVoiceId(id)&&![...$('voice').options].some(o=>o.value===id))$('voice').add(new Option(id+' · Voice ID',id));}
function renderVoices(selected=pref.voice,model=pref.model){$('voice').replaceChildren();const cloud=isCloud(model);$('cloudvoicecontrols').hidden=!cloud;$('geministyle').hidden=cloud;$('style').disabled=cloud;$('geminiextra').hidden=cloud;if(cloud){const lang=voiceLanguage(selected)||$('cloudlang').value||'vi-VN';$('cloudlang').value=Object.hasOwn(CLOUD_LANGS,lang)?lang:'vi-VN';const list=cleanCloudVoices(cloudCatalog[$('cloudlang').value],$('cloudlang').value);for(const v of (list.length?list:cloudVoices($('cloudlang').value)))$('voice').add(new Option(v.name+(v.ssmlGender==='FEMALE'?' · Nữ':v.ssmlGender==='MALE'?' · Nam':''),v.name));if(voiceLanguage(selected)===$('cloudlang').value&&![...$('voice').options].some(o=>o.value===selected))$('voice').add(new Option(selected+' · Giọng đã lưu',selected));$('voice').value=selected;if(!$('voice').value)$('voice').selectedIndex=0;$('style').value='natural';return;}const standard=document.createElement('optgroup');standard.label='30 giọng chuẩn Gemini';for(const v of voices)standard.append(new Option(v+' — '+voiceCatalog[v],v));$('voice').append(standard);if(extraVoices.length){const group=document.createElement('optgroup');group.label='Giọng mở rộng đã thêm';for(const v of extraVoices)group.append(new Option(v.label+' · '+v.id,v.id));$('voice').append(group);}ensureVoiceOption(selected);$('voice').value=selected;if(!$('voice').value)$('voice').value='Kore';}
renderVoices();pref.voice=$('voice').value;if(isCloud(pref.model))pref.style='natural';
$('addvoice').onclick=()=>{const id=$('voiceid').value.trim(),label=$('voicelabel').value.trim().slice(0,80)||id;if(!validVoiceId(id)){ $('samplestatus').textContent='Nhập Voice ID thật từ AI Studio (không nhập API key, tên hiển thị có dấu cách hoặc voicekey).';return;}if(!voices.includes(id)){const old=extraVoices.find(v=>v.id===id);if(old)old.label=label;else{if(extraVoices.length>=200){$('samplestatus').textContent='Đã đạt giới hạn 200 giọng bổ sung.';return;}extraVoices.push({id,label});}localStorage.setItem('growread-voices',JSON.stringify(extraVoices));}renderVoices(id);$('voiceid').value='';$('voicelabel').value='';$('samplestatus').textContent='Đã thêm lựa chọn. Hãy bấm Nghe thử để kiểm tra quyền sử dụng giọng.';};for(const k of ['model','voice','style','speed'])$(k).value=pref[k];$('model').onchange=()=>{const m=$('model').value;renderVoices(isCloud(m)?ttsDefaults.cloud.voice:ttsDefaults.gemini.voice,m);$('samplestatus').textContent='';};$('cloudlang').onchange=()=>{renderVoices('',CLOUD_MODEL);};$('voice').onchange=()=>{if(isCloud($('model').value))cloudVoiceChoice=$('voice').value;else geminiVoiceChoice=$('voice').value;};function savePref(){localStorage.setItem('growread-pref',JSON.stringify(pref));document.body.classList.toggle('dark',pref.dark);document.documentElement.style.setProperty('--font',pref.font+'px');audio.playbackRate=Number(pref.speed);}savePref();
let activeKey=readSavedKey(localStorage),activePassword='';
$('key').value=activeKey;
function keyState(message=''){const stored=readSavedKey(localStorage),draft=$('key').value.trim();$('keystate').textContent=stored&&stored===draft?'Đã lưu trên máy':draft?'Chưa lưu key':'Chưa nhập key';$('keystate').classList.toggle('saved',!!stored&&stored===draft);$('keyforget').disabled=!stored&&!draft;$('keymessage').textContent=message||(stored&&stored===draft?'Tự điền khi mở lại trên thiết bị này.':'Chỉ lưu trên thiết bị cá nhân nếu muốn dùng lần sau.');}
function hideKey(){$('key').type='password';$('keyshow').textContent='Hiện';$('keyshow').setAttribute('aria-label','Hiện API key');}
$('key').addEventListener('input',()=>keyState());
$('keyshow').onclick=()=>{const reveal=$('key').type==='password';$('key').type=reveal?'text':'password';$('keyshow').textContent=reveal?'Ẩn':'Hiện';$('keyshow').setAttribute('aria-label',reveal?'Ẩn API key':'Hiện API key');};
$('keysave').onclick=()=>{try{if(!confirm('Lưu API key trên trình duyệt này? Chỉ dùng trên thiết bị cá nhân. Key không được mã hóa như kho mật khẩu của hệ điều hành.'))return;activeKey=writeSavedKey(localStorage,$('key').value);$('key').value=activeKey;hideKey();keyState('Đã lưu. Lần sau mở ứng dụng không cần nhập lại.');}catch(e){keyState('Không lưu được: '+e.message);}};
$('keyforget').onclick=()=>{if(!confirm('Quên API key trên thiết bị này? Sách và âm thanh vẫn được giữ nguyên.'))return;try{removeSavedKey(localStorage);activeKey='';$('key').value='';hideKey();keyState('Đã xóa key khỏi bộ nhớ ứng dụng.');}catch(e){keyState('Không xóa được key: '+e.message);}};
keyState();
$('cloudkey').value=activeCloudKey;
function cloudKeyState(message=''){const saved=readCloudKey(localStorage),draft=$('cloudkey').value.trim();$('cloudkeystate').textContent=saved&&saved===draft?'Đã lưu trên máy':draft?'Chưa lưu key':'Chưa nhập key';$('cloudkeymessage').textContent=message||'Key riêng, không đồng bộ Drive. Google Cloud cần bật API và billing.';$('cloudkeyforget').disabled=!saved&&!draft;}
function hideCloudKey(){$('cloudkey').type='password';$('cloudkeyshow').textContent='Hiện';}
$('cloudkey').oninput=()=>cloudKeyState();$('cloudkeyshow').onclick=()=>{const show=$('cloudkey').type==='password';$('cloudkey').type=show?'text':'password';$('cloudkeyshow').textContent=show?'Ẩn':'Hiện';};
$('cloudkeysave').onclick=()=>{try{if(!confirm('Lưu Google Cloud TTS API key trên trình duyệt cá nhân? Key lưu cục bộ, không mã hóa như kho mật khẩu hệ điều hành.'))return;activeCloudKey=writeCloudKey(localStorage,$('cloudkey').value);$('cloudkey').value=activeCloudKey;hideCloudKey();cloudKeyState('Đã lưu key riêng.');}catch(e){cloudKeyState(e.message);}};
$('cloudkeyforget').onclick=()=>{if(!confirm('Quên key Google Cloud TTS? Audio đã tạo vẫn được giữ.'))return;removeCloudKey(localStorage);activeCloudKey='';$('cloudkey').value='';hideCloudKey();cloudKeyState('Đã xóa key trên thiết bị.');};
cloudKeyState();
function hasCredential(p){return isCloud(p.model)?!!activeCloudKey:!!(activeKey||activePassword);}
act('cloudloadvoices',async()=>{const key=$('cloudkey').value.trim();if(!key)throw Error('Nhập Google Cloud TTS API key trước.');const lang=$('cloudlang').value,selected=$('voice').value;$('cloudloadvoices').disabled=true;$('samplestatus').textContent='Đang kiểm tra key và tải danh sách giọng…';try{const r=await fetch('/api/tts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'cloud-voices',language:lang,key})});const j=await r.json();if(!r.ok)throw Error(j.error||'Không tải được danh sách giọng.');const list=cleanCloudVoices(j.voices,lang);if(!list.length)throw Error('Không có giọng phù hợp trong danh sách trả về.');cloudCatalog[lang]=list;localStorage.setItem('growread-cloud-voices',JSON.stringify(cloudCatalog));if($('config').open&&isCloud($('model').value)&&$('cloudlang').value===lang)renderVoices(selected,CLOUD_MODEL);$('samplestatus').textContent='Đã tải '+list.length+' giọng. Hãy nghe thử để xác nhận tạo audio.';}catch(e){$('samplestatus').textContent=e.message;}finally{$('cloudloadvoices').disabled=false;}});
function toast(s){$('toast').textContent=s;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4200);}function report(e){toast(e.message||String(e));}function act(id,fn){$(id).addEventListener('click',()=>Promise.resolve().then(fn).catch(report));}function status(s){$('status').textContent=s;}
const audioCache={keys:cached,spans:new Map(),retry:new Set()};
for(const key of cached) indexSpan(audioCache.spans,key);
const mp3Drafts=new Set();
for(const key of await fileKeys().catch(()=>[])) {
  if(typeof key==='string'&&key.startsWith('mp3-part-v1|')&&key.endsWith('|0')) mp3Drafts.add(key);
  if (typeof key==='string' && key.startsWith('tts-retry|')) audioCache.retry.add(key.slice(10));
}
const partsCache=new WeakMap();
function parts(b=book,c=ci) {
  const chapter=b.chapters[c];
  if (!partsCache.has(chapter)) partsCache.set(chapter,chunksFor(chapter));
  return partsCache.get(chapter);
}
const cloudModeKey='growread-cloud-transfer';
let transferMode=cloudMode(localStorage.getItem(cloudModeKey));
const limitKey='growread-gemini-request-max';
let requestMax=geminiLimit(localStorage.getItem(limitKey));
const reducedLimits=new Map();
function requestLimit(b,p) {
  const cloud=isCloud(p.model);
  if((cloud?transferMode:requestMax)==='single') return 0;
  return Math.min(cloud?CLOUD_MAX_BYTES:Number(requestMax),reducedLimits.get(b.id+'|'+profileId(p))||Infinity);
}
function plan(b=book,c=ci,p=pref) {
  return planChapter(b,c,p,parts(b,c),audioCache,requestLimit(b,p)||'single');
}
function cacheAudio(key) {
  cached.add(key);
  indexSpan(audioCache.spans,key);
}
function countFor(b,indices,p=pref) {
  return planSummary(indices.map(c=>[c,plan(b,c,p)]));
}
const number=n=>n.toLocaleString('vi-VN');
const range=item=>item.start+1===item.end?String(item.end):(item.start+1)+'–'+item.end;
function syncLimits() {
  for(const id of ['importgemini','geminilimit']) $(id).value=requestMax;
}
syncLimits();
$('cloudmode').value=transferMode;
$('cloudmode').onchange=()=>{
  transferMode=cloudMode($('cloudmode').value);
  localStorage.setItem(cloudModeKey,transferMode);
  if(book) {
    reducedLimits.delete(book.id+'|'+profileId(pref));
    renderSegments();
  }
};
for(const id of ['importgemini','geminilimit']) $(id).onchange=()=>{
  requestMax=geminiLimit($(id).value);
  localStorage.setItem(limitKey,requestMax);
  for(const key of reducedLimits.keys()) if(!key.includes(CLOUD_MODEL)) reducedLimits.delete(key);
  syncLimits();
  if(book) renderSegments();
  else renderLibrary();
};
async function saveBook(b=book){if(!b)return;b.updatedAt=Date.now();await put('books',b);markDirty();}
let recentTarget=null;function renderRecent(){const candidates=books.filter(b=>!b.deleted).flatMap(b=>PROVIDERS.map(p=>({b,j:providerJob(b,p)}))).filter(x=>x.j&&x.j.state!=='complete').sort((a,b)=>(b.j.updated||0)-(a.j.updated||0));recentTarget=null;for(const {b,j} of candidates){const indices=j.whole?b.chapters.map((_,i)=>i):[j.chapter];if(indices.some(i=>!b.chapters[i]))continue;const n=countFor(b,indices,j.profile);if(!n.missing)continue;recentTarget={b,j};$('recenttitle').textContent=b.title;$('recentprogress').max=n.total;$('recentprogress').value=n.ready;$('recentdetail').textContent=n.ready+'/'+n.total+' đoạn · '+Math.floor(100*n.ready/Math.max(1,n.total))+'%';$('recentlabel').textContent=providerTitle(providerFor(j.profile.model))+' · '+(j.state==='quota'?'Tạm dừng do hạn mức':'Chuyển đổi chưa xong');break;}$('recentjob').hidden=!recentTarget;}function renderLibrary(){renderRecent();renderGroups();const q=$('search').value.toLocaleLowerCase(),filter=$('groupfilter').value;const list=archiveView?books.filter(b=>b.deleted):orderBooks(books,$('librarysort').value);$('books').replaceChildren();$('bookcount').textContent=books.filter(b=>!b.deleted).length+' tài liệu';let group=null;for(const b of list.filter(x=>(x.title+' '+(x.author||'')+' '+(x.collection||'')).toLocaleLowerCase().includes(q)&&(archiveView||filter==='*'||(x.collection||'')===filter))){const collection=b.collection||'';if(group!==collection){group=collection;const head=document.createElement('div');head.className='grouphead';head.textContent=collection||'Chưa phân nhóm';$('books').append(head);}const row=document.createElement('div');row.className='book';const cover=document.createElement('span');cover.className='cover';cover.textContent=b.title.charAt(0).toUpperCase();const open=document.createElement('button');open.className='bookopen';const name=document.createElement('b');name.textContent=b.title;const sub=document.createElement('small');const all=b.chapters.map((_,i)=>i),counts=PROVIDERS.map(p=>{const n=countFor(b,all,bookProfile(b,p));return providerTitle(p)+' '+n.ready+'/'+n.total;});sub.textContent=(b.author?b.author+' · ':'')+counts.join(' · ');open.append(name,sub);open.disabled=!!b.deleted||queueRunning||syncing||importing;open.onclick=()=>openBook(b);const menu=document.createElement('button');menu.className='ghost bookmenu';menu.textContent=b.deleted?'↶':'⋯';menu.setAttribute('aria-label',(b.deleted?'Khôi phục ':'Tùy chọn ')+b.title);menu.disabled=queueRunning||syncing||importing;menu.onclick=async()=>{if(b.deleted){b.deleted=false;await saveBook(b);renderLibrary();}else showBookMenu(b);};row.append(cover,open,menu);$('books').append(row);}if(!$('books').children.length){const p=document.createElement('p');p.className='muted';p.textContent=archiveView?'Chưa có sách lưu trữ.':'Chưa có sách phù hợp.';$('books').append(p);}}
$('importchunks').value=String(chunkSize(localStorage.getItem('growread-import-chunks'),800));$('importchunks').onchange=()=>localStorage.setItem('growread-import-chunks',$('importchunks').value);$('importmode').value=localStorage.getItem('growread-import-mode')==='auto'?'auto':'single';$('importmode').onchange=()=>localStorage.setItem('growread-import-mode',$('importmode').value);$('librarysort').value=localStorage.getItem('growread-library-sort')==='recent'?'recent':'name';$('librarysort').onchange=()=>{localStorage.setItem('growread-library-sort',$('librarysort').value);renderLibrary();};$('statsjump').onclick=()=>navigate('learn');$('recentopen').onclick=()=>{if(recentTarget&&!syncing){const {b,j}=recentTarget;openBook(b,j.profile);switchTab(providerFor(j.profile.model));}};$('search').oninput=renderLibrary;$('file').onchange=async e=>{if(importing||syncing||queueRunning)return;const importMode=$('importmode').value,collection=$('importgroup').value;importing=true;updateLocks();try{for(const f of naturalFiles(e.target.files)){try{toast('Đang mở '+f.name);const b=await parseBook(f,importMode);b.collection=collection;const max=chunkSize($('importchunks').value,800);for(const c of b.chapters)c.chunkMax=max;await saveBook(b);books.push(b);try{const record={key:'source|'+b.id,bookId:b.id,kind:'source',name:f.name,blob:f};await filePut(record);await autoVisibleRecord(record,b);}catch(err){toast('Đã nhập nội dung, nhưng không lưu được file gốc: '+err.message);}renderLibrary();toast('Đã thêm '+b.title);}catch(err){report(err);}}}finally{e.target.value='';importing=false;updateLocks();renderLibrary();}};act('demo',async()=>{const b={id:crypto.randomUUID(),title:'Một ngày đọc sách',author:'GrowRead · Nội dung mẫu',created:Date.now(),position:{chapter:0,chunk:0,time:0,scroll:0},chapters:[{title:'Chương 1 — Khởi đầu',blocks:[{heading:true,text:'Chương 1 — Khởi đầu'},{text:'Mỗi ngày dành một khoảng thời gian nhỏ để đọc sách là một cách nuôi dưỡng sự tò mò. Một ý tưởng hữu ích có thể thay đổi cách chúng ta nhìn nhận công việc và cuộc sống.'},{text:'Hãy chọn một cuốn sách mình yêu thích, đọc chậm rãi và ghi nhớ điều có thể áp dụng ngay hôm nay.'}]},{title:'Chương 2 — Thói quen',blocks:[{heading:true,text:'Chương 2 — Thói quen'},{text:'Một thói quen nhỏ, được lặp lại đều đặn, sẽ trở thành nền tảng cho những thay đổi lớn. Đọc và nghe sách là hai cách để tiếp tục học hỏi.'}]}]};await saveBook(b);books.push(b);renderLibrary();openBook(b);});
function clearAudio(){audio.pause();playing=false;audio.removeAttribute('src');audio.load();if(url)URL.revokeObjectURL(url);url=null;loadedKey='';$('play').textContent='▶ Nghe';highlight(false);}
function openBook(b,requested=null){if(syncing||queueRunning||importing||busy||exporting||visibleBusy||b.deleted)return;stopFinal();const legacy=bookProfile(b);if(!b.ttsPositions&&b.position&&b.conversion?.profile)storePosition(b,b.conversion.profile,b.position);else if(!b.ttsPositions&&b.position&&cachedProfiles(b.id,cached,providerFor(legacy.model)).length)storePosition(b,legacy,b.position);useProfile(requested||legacy);showPage('reader');status('');book=b;const pos=requested?savedPosition(b,pref)||b.position:b.position;ci=Math.max(0,Math.min(pos.chapter||0,b.chapters.length-1));si=Math.max(0,Math.min(pos.chunk||0,parts().length-1));if(requested){book.position={...pos,chapter:ci,chunk:si,time:savedPosition(b,pref)?.time||0};}selected=si;$('library').hidden=true;$('reader').hidden=false;$('title').textContent=b.title;$('chapters').replaceChildren(...b.chapters.map((c,i)=>new Option((i+1)+'. '+c.title,i)));mode='read';switchTab('read');renderChapter();window.scrollTo(0,b.position.scroll||0);}
function showReaderTabs(){
  $('reader').classList.toggle('listening',mode==='listen');
  $('reader').classList.toggle('onechapter',book?.chapters.length===1);
  const p=providerFor(pref.model);for(const [id,on] of [['tabread',mode==='read'],['tablisten',mode==='listen'&&p==='gemini'],['tabcloud',mode==='listen'&&p==='cloud']]){$(id).classList.toggle('active',on);$(id).setAttribute('aria-pressed',String(on));}$('text').hidden=mode!=='read';$('listen').hidden=mode!=='listen';$('ttsheading').textContent=p==='cloud'?'SÁCH NÓI · GOOGLE CLOUD TTS':'SÁCH NÓI · GEMINI';$('ttsprovider').textContent=providerTitle(p);if(book){for(const [id,k] of [['geminiprogress','gemini'],['cloudprogress','cloud']]){const n=countFor(book,[ci],bookProfile(book,k));$(id).textContent=n.ready+'/'+n.total;}}}
function activateProfile(p){if(!book||sameProfile(p,pref))return;clearDownload();const oldPos=loadedKey?audio.currentTime:savedPosition(book,pref)?.time||0;if(mode==='listen'||loadedKey)position(oldPos);clearAudio();useProfile(p);const pos=savedPosition(book,pref);si=pos?.chapter===ci?Math.min(pos.chunk,parts().length-1):0;selected=si;book.position={chapter:ci,chunk:si,time:pos?.chapter===ci?pos.time:0,scroll:book.position.scroll||0};status('');}
function switchTab(m){if(busy||exporting||syncing||queueRunning||visibleBusy){toast('Tạm dừng công việc trước khi đổi tab.');return;}if(m==='gemini'||m==='cloud'){activateProfile(bookProfile(book,m));mode='listen';book.ttsLastProvider=m;book.ttsProfiles={...book.ttsProfiles,[m]:profile(pref)};saveBook().catch(report);}else mode=m==='read'?'read':'listen';showReaderTabs();if(mode==='listen')renderSegments();else highlight(false);}
$('moretools').onclick=()=>{
  const expanded=$('reader').classList.toggle('toolsopen');
  $('moretools').setAttribute('aria-expanded',String(expanded));
};
act('tabread',()=>switchTab('read'));act('tablisten',()=>switchTab('gemini'));act('tabcloud',()=>switchTab('cloud'));act('ttssettings',()=>$('settings').click());
function renderChapter(){if(!book)return;$('chapters').value=ci;$('prevch').disabled=ci===0||busy;$('nextch').disabled=ci===book.chapters.length-1||busy;$('ctitle').textContent=book.chapters[ci].title;$('text').replaceChildren(...blockSegments(book.chapters[ci]).map(b=>{const e=document.createElement(b.heading?'h3':'p');for(const piece of b.pieces){const span=document.createElement('span');span.className='chunk';span.dataset.chunk=piece.index;span.textContent=piece.text;span.onclick=()=>{selected=piece.index;highlight(false);};e.append(span);}return e;}));$('nowtext').textContent=`Phần ${ci+1} · Đoạn ${si+1}/${parts().length}`;renderSegments();highlight(false);renderTranslations();}

function showEstimate(summary) {
  const cloud=isCloud(pref.model);
  $('geminiplan').hidden=cloud;
  $('cloudplan').hidden=!cloud;
  const limit=requestLimit(book,pref);
  if(cloud) {
    const size=limit?'Tối đa '+number(limit)+' byte/lượt':'Từng đoạn gốc';
    $('cloudestimate').textContent=summary.requests?
      (book.chapters.length>1?'Cả sách · ':'')+summary.missing+' đoạn còn lại · '+
      number(summary.chars)+' ký tự · dự kiến '+summary.requests+' lượt. '+size+'.':
      'Đủ âm thanh · không cần gọi thêm Cloud TTS';
    return;
  }
  const d=quotaDecision(usage,quotaSettings,pref.model);
  const left=d.limit.rpd?Math.max(0,d.limit.rpd-d.u.calls):null;
  const detail=$('geminiestimate');
  let info=summary.requests
    ? (book.chapters.length>1?'Cả sách · ':'')+number(summary.chars)+' ký tự còn lại · dự kiến '+summary.requests+' lượt'
    : 'Đủ âm thanh · không cần gọi thêm Gemini';
  if(summary.requests && left!==null) info+=' · hạn mức trên máy còn '+left+' lượt hôm nay';
  if(summary.requests && !d.ok && d.kind!=='wait') info+=' · đợi đến '+formatReset(d.until);
  if(summary.requests && limit && limit<Number(requestMax)) info+=' · đã giảm xuống '+number(limit)+' ký tự/lượt cho sách này';
  detail.textContent=info;
  detail.classList.toggle('lowquota',left!==null && left<summary.requests);
}
function renderConversion() {
  if(!book)return;
  const all=book.chapters.map((_,i)=>i),single=all.length===1;
  const summary=countFor(book,all);
  const job=providerJob(book,providerFor(pref.model));
  const active=job?.profile && (job.whole||book.chapters[job.chapter]) ?
    countFor(book,job.whole?all:[job.chapter],job.profile) : null;
  const resumable=!!active?.missing && !busy;
  const sameVoice=resumable && sameProfile(job.profile,pref);
  $('resumejob').hidden=!resumable;
  $('resumejob').disabled=busy||exporting;
  $('exportallmp3').disabled=$('exportallwav').disabled=busy||exporting||!!summary.missing;
  $('exportallmp3').hidden=$('exportallwav').hidden=single;
  $('all').hidden=single||busy;
  $('make').hidden=busy||(single&&sameVoice);
  $('queuecurrent').hidden=busy;
  $('make').textContent=single?(summary.ready&&summary.missing?'Tạo phần còn lại':'Tạo cả tệp'):'Tạo chương này';
  $('exportmp3').textContent=mp3Drafts.has(firstPart(finalKey(book.id,ci,pref)))?
    (single?'▶ Tiếp tục xuất MP3':'▶ Tiếp tục xuất MP3 chương'):(single?'↓ Xuất một file MP3':'↓ Xuất MP3 chương');
  $('exportallmp3').textContent=mp3Drafts.has(firstPart(finalKey(book.id,'all',pref)))?
    '▶ Tiếp tục xuất MP3 cả sách':'↓ Xuất toàn bộ thành 1 MP3';
  $('export').textContent=single?'↓ Xuất một file WAV':'↓ Xuất WAV chương';
  const lines=[];
  if(!single) lines.push('Cả sách đã lưu '+summary.ready+'/'+summary.total+' đoạn.');
  if(resumable) {
    const reason=job.state==='quota'?'Tạm dừng do hạn mức.':job.state==='error'?'Tạm dừng do lỗi.':'Chưa hoàn thành.';
    lines.push(reason+' Tiếp tục từ '+(single?'':'phần '+(active.next.chapter+1)+', ')+'đoạn '+(active.next.chunk+1)+'.');
    if(!sameVoice) lines.push('Tiếp tục sẽ dùng lại '+job.profile.voice+' · '+modelLabel(job.profile.model)+'.');
  }
  if(isCloud(pref.model)) lines.push(quotaDescription(pref.model));
  showEstimate(summary);
  $('conversioninfo').textContent=lines.join(' ');
}
const segmentTags=new Map();
function renderSegments(savedItem=null){
  if(!book)return;
  showReaderTabs();
  renderConversion();
  const items=plan(),chunks=parts();
  const current=itemAt(items,si);
  const {ready:count}=planSummary([[ci,items]]);
  $('nowtext').textContent='Phần '+(ci+1)+' · Đoạn '+(current?range(current):si+1)+'/'+chunks.length;
  $('audioinfo').textContent=pref.voice+(isCloud(pref.model)?'':' · '+modelLabel(pref.model))+' · '+count+'/'+chunks.length+' đoạn';
  $('progress').max=chunks.length;
  $('progress').value=count;
  $('export').disabled=$('exportmp3').disabled=$('make').disabled=busy||exporting;
  if(count!==chunks.length) $('export').disabled=$('exportmp3').disabled=true;
  else $('make').disabled=true;
  $('all').disabled=busy||exporting;
  // Avoid recreating hundreds of rows for each completed request.
  if(savedItem && busy){
    const tag=segmentTags.get(savedItem.key);
    if(tag){tag.className='ready';tag.textContent='✓';}
    return;
  }
  segmentTags.clear();
  $('segments').replaceChildren();
  for(const item of items){
    const row=document.createElement('div');
    row.className='segment'+(item===current?' current':'');
    const tag=document.createElement('span');
    segmentTags.set(item.key,tag);
    tag.className=item.ready?'ready':'';
    tag.textContent=item.ready?'✓':'○';
    const btn=document.createElement('button');
    btn.disabled=busy||exporting;
    const label=document.createElement('strong');
    label.textContent='Đoạn '+range(item)+' · '+number(item.text.length)+' ký tự';
    btn.append(label,document.createTextNode(item.text.slice(0,95)+(item.text.length>95?'…':'')));
    btn.onclick=()=>loadPlay(item.start,true).catch(report);
    row.append(tag,btn);
    $('segments').append(row);
  }
}
function position(time=0){if(!book)return;book.position={chapter:ci,chunk:si,time,scroll:mode==='read'?window.scrollY:book.position.scroll||0};if(mode==='listen'||loadedKey){storePosition(book,pref,book.position);book.ttsLastProvider=providerFor(pref.model);}saveBook().catch(report);}
function chapter(i,keep=false){if(busy||exporting||!book||i<0||i>=book.chapters.length)return;clearDownload();clearAudio();ci=i;si=0;selected=0;book.position={chapter:ci,chunk:0,time:0,scroll:0};saveBook().catch(report);renderChapter();if(!keep)window.scrollTo(0,0);status('');}
$('chapters').onchange=()=>{if(busy||exporting){$('chapters').value=ci;return;}chapter(Number($('chapters').value));};act('prevch',()=>chapter(ci-1));act('nextch',()=>chapter(ci+1));act('back',async()=>{await navigate('library');});window.addEventListener('scroll',()=>{if(book&&mode==='read'){clearTimeout(scrollTimer);scrollTimer=setTimeout(()=>{if(book&&mode==='read')position(audio.currentTime||book.position.time||0);},250);}});
act('theme',()=>{pref.dark=!pref.dark;savePref();});act('smaller',()=>{pref.font=Math.max(14,pref.font-1);savePref();});act('bigger',()=>{pref.font=Math.min(32,pref.font+1);savePref();});$('speed').onchange=()=>{pref.speed=Number($('speed').value);savePref();};act('settings',()=>{if(busy||exporting||queueRunning||syncing||importing||visibleBusy){toast('Tạm dừng công việc trước khi đổi cài đặt.');return;}$('key').value=activeKey;$('password').value=activePassword;$('cloudkey').value=activeCloudKey;hideKey();hideCloudKey();keyState();cloudKeyState();$('model').value=pref.model;renderVoices(pref.voice,pref.model);$('style').value=isCloud(pref.model)?'natural':pref.style;fillQuotaSettings();$('config').returnValue='';$('config').showModal();});$('config').addEventListener('close',()=>{hideKey();hideCloudKey();$('sampleaudio').pause();if($('config').returnValue!=='save'){$('key').value=activeKey;$('password').value=activePassword;$('cloudkey').value=activeCloudKey;return;}activeCloudKey=$('cloudkey').value.trim();activeKey=$('key').value.trim();activePassword=$('password').value;saveQuotaSettings();const p={model:$('model').value,voice:$('voice').value,style:isCloud($('model').value)?'natural':$('style').value};const provider=providerFor(p.model);if(!provider)return;ttsDefaults={...ttsDefaults,[provider]:p};localStorage.setItem('growread-provider-defaults',JSON.stringify(ttsDefaults));if(isCloud(p.model)){cloudVoiceChoice=p.voice;localStorage.setItem('growread-cloud-voice',p.voice);}else{geminiVoiceChoice=p.voice;localStorage.setItem('growread-gemini-voice',p.voice);}if(book){activateProfile(p);book.ttsProfiles={...book.ttsProfiles,[provider]:profile(pref)};book.ttsLastProvider=provider;saveBook().catch(report);showReaderTabs();renderSegments();}else useProfile(p);});
// Serialize just the quota reservations so two workers cannot race the next
// slot. Downloads and synthesis can still overlap.
let cloudTurn=Promise.resolve();
function waitForTurn(model,text,preview,shouldStop) {
  if(!isCloud(model)) return waitQuota(model,text,preview,shouldStop);
  const turn=cloudTurn.then(()=>waitQuota(model,text,preview,shouldStop));
  cloudTurn=turn.catch(()=>{});
  return turn;
}
async function request(text,p=pref,preview=false,shouldStop=()=>false){const cloud=isCloud(p.model);const key=cloud?(preview?$('cloudkey').value.trim():activeCloudKey):(preview?$('key').value.trim():activeKey),password=cloud?'':preview?$('password').value:activePassword;if(!key&&!password)throw Error(cloud?'Nhập Google Cloud TTS API key trong Cài đặt.':'Nhập Gemini API key hoặc mật khẩu ứng dụng trong Cài đặt.');await waitForTurn(p.model,text,preview,shouldStop);const response=await fetch('/api/tts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,model:p.model,voice:p.voice,style:p.style,key,password})});if(!response.ok){let msg='Không thể tạo âm thanh (HTTP '+response.status+')',body={};try{body=await response.json();msg=body.error||msg;}catch{}if(response.status===429){const kind=!cloud&&body.quotaKind==='daily'?'daily':'remote';const until=await rememberQuotaBlock(p.model,kind,body.retryAfterSeconds);throw quotaError(msg+' Có thể thử lại sau '+formatReset(until)+'.',until,kind);}const err=Error(msg);err.status=response.status;throw err;}let b=await response.blob();if((response.headers.get('Content-Type')||'').includes('application/x-growread-wav-gzip')){if(!globalThis.DecompressionStream)throw Error('Trình duyệt không hỗ trợ giải nén audio dài.');const buf=await new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();if(Number(response.headers.get('X-GrowRead-Wav-Bytes'))!==buf.byteLength)throw Error('Audio tải về chưa đầy đủ.');b=new Blob([buf],{type:'audio/wav'});}const expected=Number(response.headers.get('X-GrowRead-Wav-Bytes'));
if(expected && b.size!==expected) throw Error('Tải âm thanh chưa đầy đủ. Hãy kiểm tra mạng và tiếp tục.');
const wav=parseWav(await b.arrayBuffer());
if(!wav.data.byteLength || wav.data.byteLength%(wav.fmt.channels*2)) throw Error('Âm thanh bị thiếu dữ liệu.');
return b;}
let sampleUrl;act('sample',async()=>{$('sample').disabled=true;$('samplestatus').textContent='Đang tạo giọng mẫu…';$('sampleaudio').pause();$('sampleaudio').hidden=true;try{const p={model:$('model').value,voice:$('voice').value,style:$('style').value};if(isCloud(p.model)&&!confirm('Nghe thử bằng Google Cloud TTS? Có thể phát sinh phí theo giọng và dự án.'))return;const b=await request(isCloud(p.model)?cloudSample(voiceLanguage(p.voice)):'Xin chào! Chúc bạn có những phút giây đọc sách và học hỏi thật bổ ích.',p,true,()=>!$('config').open);if(sampleUrl)URL.revokeObjectURL(sampleUrl);sampleUrl=URL.createObjectURL(b);$('sampleaudio').src=sampleUrl;$('sampleaudio').hidden=false;$('samplestatus').textContent='Đã tạo giọng mẫu.';await $('sampleaudio').play().catch(()=>{});}catch(e){$('samplestatus').textContent=e.message;}finally{$('sample').disabled=false;}});
function pausedError(){const e=Error('Đã tạm dừng trước lượt gọi tiếp theo.');e.paused=true;return e;}
// Keep completed WAVs intact. Shorten a rejected range along the original
// reading boundaries; interrupted single-chunk fallback uses the V7.0.4 keys.
let lastCloudBackup=Promise.resolve();
async function ensure(b,c,item,p,shouldStop,inCloudBatch=false) {
  if (shouldStop()) throw pausedError();
  const {key:k,text}=item;
  const saved=await get('audio',k);
  if(saved) {cacheAudio(k);return {blob:saved,item};}
  const retryKey='tts-retry|'+k;
  const cloud=isCloud(p.model);
  const recover=text.length>800 && audioCache.retry.has(k);
  let blob;
  const temporary=[];
  if(!recover && !(cloud && cloudTextBytes(text)>CLOUD_MAX_BYTES)){
    try {
      blob=await request(text,p,false,shouldStop);
    } catch(e) {
      // Do not auto-retry quota, credential, network or ambiguous server errors.
      if(text.length<=800 || ![413,504].includes(e.status)) throw e;
      await filePut({key:retryKey,bookId:b.id,kind:'tts-retry'});
      audioCache.retry.add(k);
      if(item.end>item.start+1) {
        const smaller=Math.max(800,Math.floor((cloud?cloudTextBytes(text):text.length)/2));
        reducedLimits.set(b.id+'|'+profileId(p),Math.min(requestLimit(b,p),smaller));
      }
      if(e.status===504) throw Error(e.message+' Bấm Tiếp tục để dùng lượt ngắn hơn.');
      quotaStatus('Đoạn quá dài, đang chia nhỏ phần chưa tạo…',false);
      if(item.end>item.start+1) {
        // Wait for the other request to settle before changing range boundaries.
        if(inCloudBatch) return {replan:true};
        const smaller=itemAt(plan(b,c,p),item.start);
        if(!smaller || smaller.end>=item.end) throw e;
        return ensure(b,c,smaller,p,shouldStop);
      }
    }
  }
  if(!blob) {
    const pieces=splitText(text,800),blobs=[];
    for(let j=0;j<pieces.length;j++){
      if(shouldStop())throw pausedError();
      const partKey='tts-part|'+k+'|'+j;
      let r=await fileGet(partKey);
      if(!r?.blob){
        quotaStatus('Đang tạo phần '+(j+1)+'/'+pieces.length,false);
        const piece=await request(pieces[j],p,false,shouldStop);
        r={key:partKey,bookId:b.id,kind:'tts-part',blob:piece};
        await filePut(r);
      }
      temporary.push(partKey);
      blobs.push(r.blob);
    }
    blob=await mergeWav(blobs);
  }
  await put('audio',blob,k);
  cacheAudio(k);
  markDirty();
  if(temporary.length) {
    audioCache.retry.delete(k);
    await Promise.all([...temporary,retryKey].map(key=>fileDelete(key).catch(()=>{})));
  }
  if(inCloudBatch) {
    // Drive writes share an index. Serialize those while generation overlaps.
    const backup=()=>backupCheckpoint(b,k);
    lastCloudBackup=lastCloudBackup.then(backup,backup);
    await lastCloudBackup;
  } else await backupCheckpoint(b,k);
  return {blob,item};
}
async function convertChapter(b,c,p,shouldStop,update) {
  const chunks=parts(b,c);
  let items=plan(b,c,p),done=0;
  if(isCloud(p.model)) {
    while(!shouldStop()){
      const pass=await runCloudBatch(items,transferMode,shouldStop,
        (item,halted)=>ensure(b,c,item,p,halted,true),update);
      done+=pass.done;
      if(!pass.replan || shouldStop()) break;
      items=plan(b,c,p);
      update();
    }
    return done;
  }
  for(let i=0;i<items.length;i++) {
    if(shouldStop()) break;
    const item=items[i];
    if(item.ready) continue;
    quotaStatus('Phần '+(c+1)+' · đoạn '+range(item)+'/'+chunks.length,false);
    const result=await ensure(b,c,item,p,shouldStop);
    done+=result.item.end-result.item.start;
    update();
    if(result.item.end!==item.end) {
      items=plan(b,c,p);
      i=-1;
    }
  }
  return done;
}
function exportItems(b,indices,p) {
  const items=indices.flatMap(c=>plan(b,c,p));
  if(!items.length||items.some(x=>!x.ready)) throw Error('Cần tạo đủ âm thanh trước khi xuất.');
  return items;
}
const readSource=item=>get('audio',item.key);
async function* sources(items) {
  for(const item of items) yield await readSource(item);
}
function lock(on){busy=on;updateLocks();$('stop').hidden=!on;$('chapters').disabled=on;$('settings').disabled=on;$('back').disabled=on;$('prevch').disabled=on||ci===0;$('nextch').disabled=on||ci===book.chapters.length-1;for(const k of ['play','prevseg','nextseg'])$(k).disabled=on;renderSegments();}
async function batch(whole,resume=false){if(busy||exporting||!book)return;const b=book,old=resume?providerJob(b,providerFor(pref.model)):null;const p=old?.profile?{...old.profile}:profile(pref);whole=old?old.whole:whole;const target=old?old.chapter:ci,indices=whole?b.chapters.map((_,i)=>i):[target];const initial=countFor(b,indices,p);if(!initial.missing){toast('Âm thanh đã được tạo đầy đủ.');return;}if(!hasCredential(p)){toast('Nhập key cho '+modelLabel(p.model)+' trong Cài đặt.');return;}const detail=' Dự kiến '+initial.requests+' lượt '+(isCloud(p.model)?'Cloud TTS':'Gemini')+' cho '+number(initial.chars)+' ký tự.'+
  (isCloud(p.model)&&transferMode==='fast'&&initial.requests>1?' Tối đa 2 lượt cùng lúc.':'')+' Đoạn quá dài có thể cần thêm lượt.';
if(!confirm('Tạo sách nói bằng '+modelLabel(p.model)+'?'+detail+(initial.ready?' Dùng lại '+initial.ready+' đoạn đã có.':'')+' Có thể phát sinh phí. Giữ ứng dụng mở khi chuyển đổi.'))return;if(!sameProfile(p,pref)){activateProfile(p);b.ttsProfiles={...b.ttsProfiles,[providerFor(p.model)]:profile(p)};}stop=false;lock(true);let done=0;const job={whole,chapter:target,profile:p,state:'running',updated:Date.now()};setProviderJob(b,job);try{await saveBook(b);for(const c of indices){
  done+=await convertChapter(b,c,p,()=>stop,renderSegments);
  if(stop) break;
}if(stop && !countFor(b,indices,p).missing) stop=false;job.state=stop?'paused':'complete';status(stop?'Đã tạm dừng. Đã lưu '+done+' đoạn mới. Bấm Tiếp tục chuyển đổi để làm phần còn thiếu.':'Hoàn thành '+done+' đoạn mới. Có thể xuất file audio.');}catch(e){job.state=e.paused?'paused':e.status===429?'quota':'error';job.retryAt=e.until||0;status('Đã tạm dừng: '+e.message+' Các đoạn đã lưu vẫn được giữ nguyên. Bấm Tiếp tục khi sẵn sàng.');}finally{job.updated=Date.now();try{await saveBook(b);await backupCheckpoint(b,null,true);}catch(e){report(e);}lock(false);}}
act('make',()=>batch(false));act('all',()=>batch(true));act('resumejob',()=>batch(false,true));act('stop',()=>{stop=true;status('Đang chờ các lượt đã gửi hoàn tất…');});
function stepIndex(direction) {
  const current=itemAt(plan(),si);
  return direction>0?(current?.end??si+1):(current?.start??si)-1;
}
async function loadPlay(i,create) {
  if(busy||exporting||!book||i<0||i>=parts().length) return;
  const b=book,c=ci,p=profile(pref);
  let item=itemAt(plan(b,c,p),i);
  if(!item) return;
  if(loadedKey===item.key && audio.src) {await audio.play();return;}
  const pos=savedPosition(b,p)||b.position;
  const resume=pos.chapter===c && pos.chunk===item.start?pos.time:0;
  clearAudio();
  let blob=await get('audio',item.key);
  if(book!==b || ci!==c || !sameProfile(p,pref) || busy || exporting) return;
  if(!blob && create) {
    if(!confirm('Tạo giọng cho đoạn '+range(item)+' ('+number(item.text.length)+' ký tự) bằng '+modelLabel(p.model)+'? Có thể phát sinh phí.'))return;
    stop=false;
    lock(true);
    status('Đang tạo đoạn nghe…');
    try {
      ({blob,item}=await ensure(b,c,item,p,()=>stop));
      status('Đã lưu đoạn nghe.');
    } finally {lock(false);}
  }
  if(!blob) {toast('Chưa có âm thanh. Hãy tạo sách nói cho phần này.');return;}
  si=item.start;selected=si;
  url=URL.createObjectURL(blob);audio.src=url;loadedKey=item.key;audio.playbackRate=pref.speed;
  if(resume) audio.addEventListener('loadedmetadata',()=>{
    if(loadedKey===item.key)audio.currentTime=Math.min(resume,Math.max(0,audio.duration-.1));
  },{once:true});
  position(resume);
  try {await audio.play();} catch {toast('Chạm Nghe để phát âm thanh.');}
  renderSegments();
}
act('play',()=>audio.src&&!audio.paused?audio.pause():loadPlay(si,true));act('prevseg',()=>loadPlay(stepIndex(-1),true));act('nextseg',()=>loadPlay(stepIndex(1),true));act('rewind',()=>{audio.currentTime=Math.max(0,audio.currentTime-15);});act('forward',()=>{if(Number.isFinite(audio.duration))audio.currentTime=Math.min(audio.duration,audio.currentTime+30);});audio.onplay=()=>{$('play').textContent='Ⅱ Dừng';highlight(true);if('mediaSession'in navigator&&book){try{navigator.mediaSession.metadata=new MediaMetadata({title:book.chapters[ci].title,artist:book.title,artwork:[{src:'/icon-512.png',sizes:'512x512',type:'image/png'}]});}catch{}}};audio.onpause=()=>{$('play').textContent='▶ Nghe';highlight(false);if(loadedKey&&book)position(audio.currentTime||0);};let savedAt=0;audio.ontimeupdate=()=>{if(loadedKey&&book&&Date.now()-savedAt>2500){savedAt=Date.now();position(audio.currentTime);}};audio.onended=async()=>{if(busy||exporting||!book)return;position(0);if(sleepEnd&&stepIndex(1)>=parts().length){setSleep('0');toast('Đã hết chương. Dừng theo hẹn giờ.');return;}if(checkSleep())return;try{if(stepIndex(1)<parts().length)await loadPlay(stepIndex(1),false);else if($('autonext').checked&&ci+1<book.chapters.length&&plan(book,ci+1)[0]?.ready){chapter(ci+1,true);await loadPlay(0,false);}else if($('autonext').checked&&ci===book.chapters.length-1&&book.collection){const provider=providerFor(pref.model),next=nextGroupedBook(book);if(next){const p=bookProfile(next,provider);await leaveReader();openBook(next,p);switchTab(provider);await loadPlay(0,false);}else toast('Đã nghe hết sách hoặc chương sau chưa có audio.');}else toast('Đã nghe hết chương hoặc chương sau chưa được tạo.');}catch(e){report(e);}};
let pauseExport=false;
const downloadLink=$('exportdownload');
function clearDownload() {
  if(downloadLink.hasAttribute('href')) URL.revokeObjectURL(downloadLink.href);
  downloadLink.removeAttribute('href');
  downloadLink.hidden=true;
}
function offerDownload(blob,name) {
  clearDownload();
  downloadLink.href=URL.createObjectURL(blob);
  downloadLink.download=name;
  downloadLink.textContent='↓ Tải lại '+name.slice(-3).toUpperCase()+' · '+(blob.size/1048576).toFixed(1)+' MB';
  downloadLink.hidden=false;
  downloadLink.click();
}
function outputName(b,c,p,format) {
  const title=c==='all'||b.chapters.length===1?b.title:b.title+' - '+(c+1)+' - '+b.chapters[c].title;
  return safeFilename(title).slice(0,115)+' - '+providerTitle(providerFor(p.model))+' - '+safeFilename(p.voice).slice(0,36)+'.'+format;
}
$('mp3pause').onclick=()=>{
  pauseExport=true;
  $('mp3pause').disabled=true;
  $('mp3phase').textContent='Đang lưu sau tệp này…';
};
function showMp3Progress({value,total,file,files,saved,persist}) {
  const percent=Math.floor(value*100/total)+'%';
  if(queueRunning) {
    $('queuestatus').textContent='Ghép MP3 · '+percent+' · Tệp '+file+'/'+files+' · Đã lưu '+saved+'/'+total+' đoạn';
    return;
  }
  $('mp3percent').textContent=percent;
  $('mp3progress').max=total;
  $('mp3progress').value=value;
  $('mp3detail').textContent='Tệp âm thanh '+file+'/'+files+' · Đã lưu '+saved+'/'+total+' đoạn';
  $('mp3hint').textContent=persist?'Giữ GrowRead mở khi ghép. Có thể tạm dừng và tiếp tục trên máy này.':
    'Không lưu được tiến độ mới. Hãy giữ trang mở cho đến khi tải xong.';
  if(value===total) {
    $('mp3phase').textContent='Đang tạo tệp MP3…';
    $('mp3pause').disabled=true;
  } else if(!pauseExport) $('mp3phase').textContent='Đang ghép MP3';
}
// Both queue and reader use the same identity, persistent parts and final
// file. Clear only this job's scratch data, and only after a successful save.
async function makeFinal(b,c,p,items,paused) {
  const key=finalKey(b.id,c,p),name=outputName(b,c,p,'mp3');
  const old=await fileGet(key).catch(()=>null);
  if(completeFile(old,items)||(queueRunning&&old?.blob?.size&&!old.sources))
    return {record:{...old,name},reused:true};
  const release=holdScreen();
  let blob;
  try {
    blob=await exportMp3({items,key,read:readSource,paused,onProgress:progress=>{
      if(progress.saved) mp3Drafts.add(firstPart(key));
      showMp3Progress(progress);
    }});
  } finally { release(); }
  const record={key,bookId:b.id,kind:'audio',name,blob,created:Date.now(),sources:items.map(x=>x.key)};
  try {
    await filePut(record);
  } catch {
    if(queueRunning) throw Error('Không lưu được MP3. Hãy kiểm tra dung lượng trống và tiếp tục ghép.');
    return {record,unsaved:true};
  }
  mp3Drafts.delete(firstPart(key));
  await draftStore.clear(key).catch(()=>{});
  markDirty();
  return {record};
}
async function exportChapter(format,whole=false) {
  if(!book||busy||exporting)return;
  exporting=true;
  pauseExport=false;
  const mp3=format==='mp3',b=book,c=whole&&b.chapters.length>1?'all':ci,p=profile(pref);
  clearDownload();
  updateLocks();
  renderSegments();
  status('');
  $('mp3job').hidden=!mp3;
  $('reader').classList.toggle('writing',mp3);
  if(mp3) {
    $('mp3pause').disabled=false;
    $('mp3phase').textContent='Kiểm tra bản đã lưu…';
    $('mp3percent').textContent='0%';
    $('mp3progress').value=0;
    $('mp3detail').textContent=$('mp3hint').textContent='';
    $('mp3job').scrollIntoView({block:'nearest'});
  }
  try {
    const items=exportItems(b,whole?b.chapters.map((_,i)=>i):[ci],p);
    if(!mp3) {
      const out=await mergeWav(sources(items),n=>status('Đang ghép WAV · Tệp '+n+'/'+items.length));
      offerDownload(out,outputName(b,c,p,'wav'));
      status('Đã chuẩn bị tệp WAV.');
      return;
    }
    const {record,reused,unsaved}=await makeFinal(b,c,p,items,()=>pauseExport);
    offerDownload(record.blob,record.name);
    $('mp3job').hidden=true;
    $('reader').classList.remove('writing');
    status(unsaved?'Đã ghép MP3. Không lưu được vào thư viện. Hãy tải về trước khi đóng trang.':
      reused?'Đã có MP3 hoàn chỉnh trên máy.':'Đã ghép xong và lưu một tệp MP3 trong Sách nói.');
    if(!unsaved&&!reused) await autoVisibleRecord(record,b);
  } catch(e) {
    status(e.message);
    if(!e.paused) report(e);
  } finally {
    exporting=false;
    $('reader').classList.remove('writing');
    $('mp3job').hidden=true;
    updateLocks();
    renderSegments();
  }
}
act('export',()=>exportChapter('wav'));act('exportmp3',()=>exportChapter('mp3'));act('exportallmp3',()=>exportChapter('mp3',true));act('exportallwav',()=>exportChapter('wav',true));
function highlight(scroll){if(!book)return;const end=loadedKey?stepIndex(1):si+1;let first;for(const e of $('text').querySelectorAll('.chunk')){const i=Number(e.dataset.chunk);e.classList.toggle('selected',i===selected);e.classList.toggle('speaking',i>=si&&i<end&&!!loadedKey&&!audio.paused);if(i===si&&!first)first=e;}if(scroll&&mode==='read'&&$('follow').checked&&first)first.scrollIntoView({block:'center',behavior:'smooth'});}
function currentMark(){return {chapter:ci,chunk:selected,quote:parts()[selected]||'',time:Date.now()};}
function marks(){return book.marks??=[];}
act('bookmark',async()=>{if(!book||busy)return;const m=currentMark(),list=marks();const old=list.findIndex(x=>x.kind==='bookmark'&&x.chapter===m.chapter&&x.chunk===m.chunk);if(old>=0){list.splice(old,1);toast('Đã bỏ đánh dấu.');}else{list.push({...m,id:crypto.randomUUID(),kind:'bookmark'});toast('Đã đánh dấu đoạn sách.');}await saveBook();});
function openNote(m){noteTarget=m;$('notequote').textContent=m.quote;$('notetext').value=m.note||'';$('notedialog').returnValue='';$('notedialog').showModal();}
act('note',()=>{if(!book||busy)return;openNote({...currentMark(),kind:'note',id:crypto.randomUUID()});});
$('notedialog').addEventListener('close',async()=>{if(!book||!noteTarget||$('notedialog').returnValue!=='save')return;const text=$('notetext').value.trim();if(!text){toast('Chưa nhập ghi chú.');return;}const list=marks(),i=list.findIndex(m=>m.id===noteTarget.id),m={...noteTarget,note:text};if(i<0)list.push(m);else list[i]=m;await saveBook();toast('Đã lưu ghi chú.');});
function showMarks(){if(!book)return;const box=$('marklist');box.replaceChildren();for(const m of [...marks()].sort((a,b)=>a.chapter-b.chapter||a.chunk-b.chunk)){const row=document.createElement('div');row.className='markrow';const title=document.createElement('b');title.textContent=(m.kind==='note'?'Ghi chú':'Đánh dấu')+' · Chương '+(m.chapter+1)+' · Đoạn '+(m.chunk+1);const p=document.createElement('p');p.textContent=m.quote.slice(0,160)+(m.quote.length>160?'…':'');row.append(title,p);if(m.note){const n=document.createElement('p');n.textContent=m.note;row.append(n);}const go=document.createElement('button');go.type='button';go.textContent='Mở đoạn';go.onclick=()=>{if(busy||exporting)return;$('markdialog').close();chapter(m.chapter);selected=m.chunk;switchTab('read');highlight(false);$('text').querySelector('[data-chunk="'+selected+'"]')?.scrollIntoView({block:'center'});};const remove=document.createElement('button');remove.type='button';remove.textContent='Xóa';remove.onclick=async()=>{book.marks=marks().filter(x=>x.id!==m.id);await saveBook();showMarks();};row.append(go);if(m.kind==='note'){const edit=document.createElement('button');edit.type='button';edit.textContent='Sửa';edit.onclick=()=>{$('markdialog').close();openNote(m);};row.append(edit);}row.append(remove);box.append(row);}if(!box.children.length)box.textContent='Chưa có đánh dấu hoặc ghi chú.';}
act('marks',()=>{if(!book||busy)return;showMarks();$('markdialog').showModal();});
function setSleep(v){deadline=v!=='0'&&v!=='end'?Date.now()+Number(v)*60000:0;sleepEnd=v==='end';$('sleep').value=v;updateSleep();}
function updateSleep(){const seconds=deadline?remaining(deadline):0;$('sleepstatus').textContent=sleepEnd?'Dừng cuối chương':deadline?Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):' ';}
function checkSleep(){if(deadline&&Date.now()>=deadline){audio.pause();setSleep('0');toast('Đã dừng nghe theo hẹn giờ.');return true;}updateSleep();return false;}
$('sleep').onchange=()=>setSleep($('sleep').value);setInterval(checkSleep,1000);document.addEventListener('visibilitychange',checkSleep);audio.addEventListener('timeupdate',checkSleep);
function renderStats(){const t=periodTotals(stats,Number($('statsdays').value));$('stats').replaceChildren(...[['Đọc sách',t.read],['Nghe sách',t.listen]].map(([label,sec])=>{const div=document.createElement('div');div.className='stat';const small=document.createElement('small');small.textContent=label;const strong=document.createElement('strong');strong.textContent=Math.floor(sec/60)+' phút '+Math.floor(sec%60)+'s';div.append(small,strong);return div;}));}
$('statsdays').onchange=renderStats;renderStats();for(const event of ['pointerdown','scroll','keydown','touchstart'])window.addEventListener(event,()=>lastInteraction=Date.now(),{passive:true});
setInterval(()=>{const now=Date.now(),elapsed=Math.min(5,Math.max(0,(now-lastTick)/1000));lastTick=now;if(!book)return;const kind=loadedKey&&!audio.paused&&!audio.ended&&audio.readyState>=2?'listen':mode==='read'&&!document.hidden&&now-lastInteraction<120000?'read':null;if(!kind)return;const key=dayKey();stats[key]??={read:0,listen:0};stats[key][kind]+=elapsed;try{localStorage.setItem('growread-stats',JSON.stringify(stats));}catch{}},5000);
if('mediaSession'in navigator){for(const [action,fn] of [['play',()=>loadPlay(si,true)],['pause',()=>audio.pause()],['seekbackward',()=>audio.currentTime=Math.max(0,audio.currentTime-15)],['seekforward',()=>{if(Number.isFinite(audio.duration))audio.currentTime=Math.min(audio.duration,audio.currentTime+30);}],['previoustrack',()=>loadPlay(stepIndex(-1),false)],['nexttrack',()=>loadPlay(stepIndex(1),false)]])try{navigator.mediaSession.setActionHandler(action,()=>Promise.resolve().then(fn).catch(report));}catch{}}
if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js?v=7.0.7',{updateViaCache:'none'}).catch(()=>{});if(navigator.storage?.persist)navigator.storage.persist().catch(()=>{});
// V3–V6: private cloud sync, bilingual reading and study tools.
let syncing=false,studyBusy=false,bilingual=false,studyAnswer='',studySource='',studyContext='',flashIndex=0,flashCurrent=null;
let cards=[];try{cards=JSON.parse(localStorage.getItem('growread-flashcards')||'[]');if(!Array.isArray(cards))cards=[];}catch{}
function saveCards(){localStorage.setItem('growread-flashcards',JSON.stringify(cards));markDirty();}
$('driveid').value=localStorage.getItem('growread-driveid')||'';$('studymodel').value=localStorage.getItem('growread-studymodel')||'gemini-3.8-flash';
function driveStatus(s){$('drivestatus').textContent=s;$('cloudlabel').textContent=syncing?'Đang đồng bộ':drive.connected()?(account?'Drive đã kết nối':'Đang xác minh'):'Drive chưa kết nối';}
window.addEventListener('drive-state',async e=>{driveStatus(e.detail);if(!drive.connected())return;const revision=drive.sessionId();try{const user=await drive.identity();if(revision!==drive.sessionId())return;const pin=readLocal('growread-drive-account',null),client=$('driveid').value.trim();if(pin&&(pin.id!==user.permissionId||pin.client!==client)){drive.disconnect();account=null;driveStatus('Tài khoản hoặc Client ID khác lần đồng bộ trước. Hãy kết nối lại đúng tài khoản để bảo vệ thư viện.');return;}account={id:user.permissionId,client,email:user.emailAddress||user.displayName||'tài khoản Google'};driveStatus('Đã kết nối: '+account.email+(drive.visibleAllowed()?' · Có quyền lưu file hiển thị':''));if(pin)markDirty();if($('drivevisible').checked&&drive.visibleAllowed()){try{await setupVisible();}catch(e){driveStatus('Đã kết nối nhưng chưa tạo thư mục: '+e.message);}}}catch(err){if(revision!==drive.sessionId())return;drive.disconnect();account=null;driveStatus(err.message);}});
act('drivepanel',()=>{driveStatus(drive.connected()&&account?'Đã kết nối: '+account.email:'Chưa kết nối hoặc phiên đã hết hạn.');showLastSync();showVisibleLink();$('drivedialog').showModal();});
$('driveconnect').onclick=()=>{if(syncing||queueRunning||importing||visibleBusy)return;try{const id=$('driveid').value.trim();account=null;visibleTree=null;showVisibleLink();localStorage.setItem('growread-driveid',id);drive.connect(id,$('drivevisible').checked);}catch(e){driveStatus(e.message);}};
act('drivedisconnect',()=>{if(syncing||queueRunning||visibleBusy)return;drive.disconnect();account=null;visibleTree=null;showVisibleLink();driveStatus('Đã ngắt kết nối trên thiết bị này.');});
act('drivesync',()=>syncNow(false));
async function syncNow(auto=false,checkpoint=false){if(syncing||busy||exporting||importing||book||visibleBusy||(!checkpoint&&queueRunning))return false;if(!drive.connected()||!account){driveStatus('Kết nối lại Google Drive để đồng bộ.');return false;}if(auto&&(!navigator.onLine||document.hidden||!networkAllowed($('drivewifi').checked,navigator.connection)))return false;const pin=readLocal('growread-drive-account',null);if(pin&&(pin.id!==account.id||pin.client!==account.client))throw Error('Tài khoản Drive không khớp.');if(!pin){if(auto)return false;if(!confirm('Đồng bộ thư viện riêng với '+account.email+'? Dữ liệu được lưu vào Drive của tài khoản này.'))return false;localStorage.setItem('growread-drive-account',JSON.stringify({id:account.id,client:account.client}));}else if(!auto&&!confirm('Đồng bộ với '+account.email+'?'))return false;
syncing=true;checkpointIndex=null;updateLocks();driveStatus('Đang kiểm tra thư viện…');let success=false;try{const index=drive.fileIndex(await drive.list()),local=new Map(books.map(b=>[b.id,b]));let n=0;for(const [name,f] of index){if(!name.startsWith('growread-book-')||!name.endsWith('.json'))continue;const remote=JSON.parse(await(await drive.download(f.id)).text());if(!remote?.id||!Array.isArray(remote.chapters)||!remote.chapters.length||!remote.position||name!==drive.bookName(remote.id))continue;const r=reconcileBook(local.get(remote.id),remote);if(r.action==='pull'){await put('books',r.book);local.set(remote.id,r.book);}else if(r.action==='push'){await drive.upload(name,new Blob([JSON.stringify(r.book)],{type:'application/json'}),f.id);}driveStatus('Đang kiểm tra sách '+(++n));}
for(const b of local.values()){const name=drive.bookName(b.id);if(!index.has(name))await drive.upload(name,new Blob([JSON.stringify(b)],{type:'application/json'}));}books=[...local.values()];const ids=new Set(books.map(b=>b.id));n=0;for(const [name,f] of index){if(!name.startsWith('growread-audio-'))continue;const key=name.slice('growread-audio-'.length);if(!ids.has(key.split('|')[0])||cached.has(key))continue;driveStatus('Tải âm thanh '+(++n));const blob=await drive.download(f.id);parseWav(await blob.arrayBuffer());await put('audio',blob,key);cacheAudio(key);}
for(const key of cached){if(!ids.has(key.split('|')[0])||index.has(drive.audioName(key)))continue;driveStatus('Sao lưu âm thanh '+(++n));const blob=await get('audio',key);if(blob)await drive.upload(drive.audioName(key),blob);}
const cf=index.get('growread-flashcards.json');const before=JSON.stringify(cards);if(cf){const incoming=JSON.parse(await(await drive.download(cf.id)).text());if(Array.isArray(incoming)){const map=new Map(cards.map(c=>[c.id,c]));for(const c of incoming){if(c?.id&&(!map.has(c.id)||(c.updatedAt||0)>(map.get(c.id).updatedAt||0)))map.set(c.id,c);}cards=[...map.values()];localStorage.setItem('growread-flashcards',JSON.stringify(cards));if(JSON.stringify(incoming)!==JSON.stringify(cards))await drive.upload('growread-flashcards.json',new Blob([JSON.stringify(cards)],{type:'application/json'}),cf.id);}}else if(cards.length)await drive.upload('growread-flashcards.json',new Blob([before],{type:'application/json'}));
if($('drivevisible').checked){if(!drive.visibleAllowed())throw Error('Đã sao lưu dữ liệu riêng. Cần kết nối lại với quyền drive.file để lưu MP3 hiển thị.');await syncVisibleLibrary();}
success=true;dirty=false;lastSync=Date.now();localStorage.setItem('growread-last-sync',String(lastSync));showLastSync();driveStatus('Đồng bộ hoàn tất: '+books.filter(b=>!b.deleted).length+' tài liệu, '+cached.size+' đoạn âm thanh.');return true;}catch(e){books=await op('books','readonly',o=>o.getAll());driveStatus(e.message+' — dữ liệu trên máy vẫn còn.');return false;}finally{syncing=false;resetVisibleProgress();updateLocks();renderLibrary();if(page==='audio')renderAudio().catch(report);if(page==='queue')renderQueue();if(!success)dirty=true;}}
async function studyRequest(task,text,context=''){const model=$('studymodel').value.trim();localStorage.setItem('growread-studymodel',model);const r=await fetch('/api/study',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({task,text,context,model,key:activeKey,password:activePassword})});const j=await r.json();if(!r.ok)throw Error(j.error||'Lỗi Gemini');return j.text;}
function renderTranslations(){if(!book)return;for(const node of $('text').querySelectorAll('.translation'))node.remove();if(!bilingual)return;const map=book.translations?.[ci]||{};for(const [i,text] of Object.entries(map)){const nodes=$('text').querySelectorAll('.chunk[data-chunk="'+Number(i)+'"]');if(!nodes.length)continue;const t=document.createElement('span');t.className='translation';t.textContent=text;nodes[nodes.length-1].after(t);}}
act('bilingual',()=>{bilingual=!bilingual;$('bilingual').textContent='Song ngữ: '+(bilingual?'bật':'tắt');renderTranslations();});
act('translate',async()=>{if(!book||busy||studyBusy||exporting)return;const b=book,c=ci,segments=parts(),map=(b.translations??={})[c]??={};const missing=segments.map((t,i)=>[t,i]).filter(([t,i])=>!map[i]);if(!missing.length){bilingual=true;$('bilingual').textContent='Song ngữ: bật';renderTranslations();return;}if(!confirm('Dịch '+missing.length+' đoạn của chương sang tiếng Việt bằng Gemini? Có thể phát sinh phí.'))return;studyBusy=true;stop=false;lock(true);$('translate').disabled=true;bilingual=true;$('bilingual').textContent='Song ngữ: bật';try{let n=0;for(const [t,i] of missing){if(stop)break;map[i]=await studyRequest('translate',t);await saveBook(b);renderTranslations();toast('Đã dịch '+(++n)+'/'+missing.length+' đoạn');}}finally{studyBusy=false;lock(false);$('translate').disabled=false;stop=false;}});
act('study',()=>{if(!book||busy)return;studyContext=parts()[selected]||'';const selection=window.getSelection()?.toString().trim();$('studytext').value=(selection||studyContext).slice(0,2000);studyAnswer='';studySource='';$('studyresult').textContent='Chọn Tra từ hoặc Phân tích câu.';$('studydialog').showModal();});
async function doStudy(task){if(studyBusy)return;const text=$('studytext').value.trim();if(!text)throw Error('Nhập từ hoặc câu.');studyBusy=true;studyAnswer='';studySource='';$('studyresult').textContent='Đang phân tích bằng Gemini…';$('lookup').disabled=true;$('analyze').disabled=true;try{studyAnswer=await studyRequest(task,text,studyContext);studySource=text;$('studyresult').textContent=studyAnswer;}catch(e){$('studyresult').textContent=e.message;}finally{studyBusy=false;$('lookup').disabled=false;$('analyze').disabled=false;}}
act('lookup',()=>doStudy('lookup'));act('analyze',()=>doStudy('analyze'));
act('addflash',()=>{if(!studyAnswer||!studySource)throw Error('Tra từ hoặc phân tích câu trước.');if(cards.some(c=>!c.deleted&&c.front===studySource&&c.back===studyAnswer)){toast('Thẻ đã có.');return;}cards.push({id:crypto.randomUUID(),front:studySource,back:studyAnswer,due:Date.now(),level:0,updatedAt:Date.now()});saveCards();toast('Đã lưu Flashcard.');});
function showFlash(){const due=cards.filter(c=>!c.deleted&&c.due<=Date.now()).sort((a,b)=>a.due-b.due);flashCurrent=due[0]||null;$('flashcount').textContent=due.length+' thẻ đến hạn / '+cards.filter(c=>!c.deleted).length+' thẻ';$('flashfront').textContent=flashCurrent?.front||'Đã ôn hết thẻ đến hạn.';$('flashback').textContent=flashCurrent?.back||'';$('flashback').hidden=true;for(const id of ['flashreveal','flashagain','flashgood','flashdelete'])$(id).disabled=!flashCurrent;}
act('flashpanel',()=>{showFlash();$('flashdialog').showModal();});act('flashreveal',()=>{$('flashback').hidden=false;});function grade(good){if(!flashCurrent)return;flashCurrent.level=good?Math.min(5,(flashCurrent.level||0)+1):0;flashCurrent.due=Date.now()+(good?[0,1,3,7,14,30][flashCurrent.level]*86400000:600000);flashCurrent.updatedAt=Date.now();saveCards();showFlash();}act('flashagain',()=>grade(false));act('flashgood',()=>grade(true));act('flashdelete',()=>{if(!flashCurrent)return;flashCurrent.deleted=true;flashCurrent.updatedAt=Date.now();saveCards();showFlash();});

// V7 workspace. Book IDs, chapter indices and cache keys are unchanged.
function readLocal(key,fallback){try{return JSON.parse(localStorage.getItem(key)||'null')??fallback;}catch{return fallback;}}
let finalRecord=null,finalSaveAt=0;
let visibleBusy=false,visibleTask=null,visibleTree=null,visibleTreeSession=-1;
let checkpointIndex=null,checkpointSession=-1,checkpointAt=0,checkpointFailUntil=0;
let page='library',archiveView=false,groupNames=readLocal('growread-groups',[]),queue=normalizeQueue(readLocal('growread-queue',[])),queueRunning=false,queueStop=false,importing=false,dirty=false,account=null,lastSync=Number(localStorage.getItem('growread-last-sync')||0),lastAttempt=0,finalUrl='',menuBook=null,usage=readLocal('growread-api-usage-v702',{}),quotaSettings=normalizedLimits(readLocal('growread-quota-settings',{}));
if(!Array.isArray(groupNames))groupNames=[];
if(!usage||typeof usage!=='object'||Array.isArray(usage))usage={};
const usageKey='growread-api-usage-v702';
function formatReset(t){return new Date(t).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit',year:'numeric',hour12:false})+' (VN)';}
function modelLabel(m){return isCloud(m)?'Google Cloud TTS':m.includes('lite')?'Gemini Flash-Lite':'Gemini Flash TTS';}
function refreshUsage(){const x=readLocal(usageKey,{});usage=x&&typeof x==='object'&&!Array.isArray(x)?x:{};}
function quotaDescription(model){if(isCloud(model)){const u=usageEntry(usage,model);return 'Google Cloud TTS: '+u.calls+' lượt · '+u.chars.toLocaleString('vi')+' ký tự (cục bộ)'+(u.blockedUntil>Date.now()?' · tạm dừng đến '+formatReset(u.blockedUntil):'');}const u=usageEntry(usage,model),d=quotaDecision(usage,quotaSettings,model);return modelLabel(model)+': '+u.calls+'/'+(d.limit.rpd||'∞')+' lượt ngày'+(!d.ok&&d.kind!=='wait'?' · tạm dừng đến '+formatReset(d.until):'');}
function renderUsage(){refreshUsage();const lines=MODELS.map(m=>{const u=usageEntry(usage,m),d=quotaDecision(usage,quotaSettings,m);return quotaDescription(m)+' · '+u.chars.toLocaleString('vi')+' ký tự · '+d.limit.rpm+' lượt/phút';});lines.push(quotaDescription(CLOUD_MODEL));const t=lines.join('\n')+'\nĐặt lại hạn mức ngày Gemini: '+formatReset(nextReset())+'\nThống kê cục bộ (ngày theo giờ Thái Bình Dương, gồm nghe thử/lỗi), không phải hạn mức hoặc hóa đơn thực tế. Cloud TTS dùng quota và bảng giá riêng.';$('queueusage').textContent=t;$('quotainfo').textContent=t;}
function fillQuotaSettings(){$('quotamode').value=quotaSettings.mode;for(const [i,m] of MODELS.entries()){const x=quotaSettings.models[m];$('qrpm'+i).value=x.rpm;$('qrpd'+i).value=x.rpd;}showQuotaMode();renderUsage();}
function showQuotaMode(){$('quotacustom').hidden=$('quotamode').value!=='custom';}
$('quotamode').onchange=showQuotaMode;
function saveQuotaSettings(){const raw={mode:$('quotamode').value,models:{}};for(const [i,m] of MODELS.entries())raw.models[m]={rpm:$('qrpm'+i).value,rpd:$('qrpd'+i).value};quotaSettings=normalizedLimits(raw);localStorage.setItem('growread-quota-settings',JSON.stringify(quotaSettings));renderUsage();}
function quotaStatus(message,preview){if(preview)$('samplestatus').textContent=message;else if(queueRunning)$('queuestatus').textContent=message;else status(message);}
async function quotaLock(fn){return navigator.locks?.request?navigator.locks.request('growread-tts-quota-v702',fn):fn();}
async function waitQuota(model,text,preview,shouldStop){while(true){if(shouldStop())throw pausedError();if(!navigator.onLine)throw Error('Mất kết nối mạng. Hãy tiếp tục khi có mạng.');const d=await quotaLock(()=>{refreshUsage();quotaSettings=normalizedLimits(readLocal('growread-quota-settings',quotaSettings));if(shouldStop())throw pausedError();const cloud=isCloud(model),cr=cloud?cloudRequestState(usage,text):null,r=cloud?{decision:cr,state:cr.state}:reserveUsage(usage,quotaSettings,model,text);if(r.decision.ok){localStorage.setItem(usageKey,JSON.stringify(r.state));usage=r.state;}return r.decision;});renderUsage();if(d.ok){quotaStatus('Đang gửi '+number(String(text).length)+' ký tự'+(isCloud(model)?' ('+number(cloudTextBytes(text))+' byte)':'')+' tới '+modelLabel(model)+'…',preview);return;}if(d.kind==='daily'||d.kind==='remote')throw quotaError((d.kind==='daily'?'Đã đạt hạn mức ngày đã cấu hình.':'Google đã báo giới hạn, đang tạm dừng.')+' Có thể thử lại '+formatReset(d.until)+'.',d.until,d.kind);quotaStatus('Tiết kiệm API · chờ '+Math.max(1,Math.ceil((d.until-Date.now())/1000))+' giây trước lượt tiếp theo…',preview);await new Promise(resolve=>setTimeout(resolve,Math.max(50,Math.min(1000,d.until-Date.now()))));}}
async function rememberQuotaBlock(model,kind,seconds){return quotaLock(()=>{refreshUsage();usage=blockUsage(usage,model,kind,seconds);localStorage.setItem(usageKey,JSON.stringify(usage));renderUsage();return usage[model].blockedUntil;});}
setInterval(renderUsage,15000);
function markDirty(){dirty=true;}
async function backupCheckpoint(b,key=null,force=false){if(!$('driveauto').checked||!drive.connected()||!account||!navigator.onLine||document.hidden||!networkAllowed($('drivewifi').checked,navigator.connection)||syncing)return;const pin=readLocal('growread-drive-account',null);if(!pin||pin.id!==account.id||pin.client!==account.client)return;if(Date.now()<checkpointFailUntil&&!force)return;const session=drive.sessionId();try{if(!checkpointIndex||checkpointSession!==session||Date.now()-checkpointAt>60000){checkpointIndex=drive.fileIndex(await drive.list());checkpointSession=session;checkpointAt=Date.now();}if(session!==drive.sessionId())return;const name=drive.bookName(b.id),existing=checkpointIndex.get(name);if(!existing||force){let push=!existing;if(existing){const remote=JSON.parse(await(await drive.download(existing.id)).text());if(remote.id===b.id)push=reconcileBook(b,remote).action==='push';}if(session!==drive.sessionId())return;if(push){const saved=await drive.upload(name,new Blob([JSON.stringify(b)],{type:'application/json'}),existing?.id);checkpointIndex.set(name,{...saved,id:saved.id||existing?.id,name});}}
if(key){const n=drive.audioName(key);if(!checkpointIndex.has(n)){const blob=await get('audio',key);if(blob&&session===drive.sessionId()){const saved=await drive.upload(n,blob);checkpointIndex.set(n,{...saved,name:n});}}}checkpointFailUntil=0;$('cloudlabel').textContent='Đã sao lưu đoạn';}catch(e){checkpointIndex=null;checkpointFailUntil=Date.now()+60000;driveStatus('Sao lưu tự động tạm dừng: '+e.message+'; audio vẫn ở trên máy.');}}

function showLastSync(){$('drivelast').textContent=lastSync?'Đồng bộ gần nhất: '+new Date(lastSync).toLocaleString('vi-VN'):'Chưa ghi nhận lần đồng bộ hoàn tất trên máy này.';}
for(const id of ['driveauto','drivewifi','drivevisible','autonext']){const el=$(id);el.checked=readLocal('growread-opt-'+id,id==='autonext');el.onchange=()=>{localStorage.setItem('growread-opt-'+id,JSON.stringify(el.checked));if(id==='drivevisible'){showVisibleLink();if(el.checked){if(drive.visibleAllowed()&&account)setupVisible().catch(e=>driveStatus(e.message));else driveStatus('Kết nối lại để cấp thêm drive.file.');}}if(id.startsWith('drive'))markDirty();};}
function updateLocks(){const locked=busy||exporting||syncing||queueRunning||importing||visibleBusy;for(const id of ['navlibrary','navaudio','navlearn','navsettings','settings','tabread','tablisten','tabcloud','ttssettings','audiogemini','audiocloud','file','demo','recentopen','newgroup','archivepanel','queueadd','queueexport','geminilimit','cloudmode','importgemini','importchunks','importmode','driveconnect','drivedisconnect','drivesync','flashpanel','learnflash','mergepanel','audiomerge','statsjump'])$(id).disabled=locked;$('navqueue').disabled=busy||exporting||syncing||importing||visibleBusy;$('queuepause').disabled=!queueRunning;$('queuestart').disabled=locked;$('books').inert=locked;$('queuepick').inert=locked;$('queuecurrent').disabled=locked;$('driveid').disabled=locked;$('drivefolders').disabled=locked||!account||!drive.visibleAllowed()||!$('drivevisible').checked;for(const id of ['driveauto','drivewifi','drivevisible'])$(id).disabled=locked;}
function groups(){return [...new Set([...groupNames,...books.map(b=>b.collection).filter(Boolean)])].filter(x=>typeof x==='string'&&x.trim()).sort((a,b)=>a.localeCompare(b,'vi',{numeric:true}));}
function renderGroups(){const gs=groups();for(const [id,first,label] of [['importgroup','','Chưa phân nhóm'],['groupfilter','*','Tất cả nhóm']]){const select=$(id),v=select.value;select.replaceChildren(new Option(label,first));if(id==='groupfilter')select.add(new Option('Chưa phân nhóm',''));for(const g of gs)select.add(new Option(g,g));select.value=[...select.options].some(o=>o.value===v)?v:first;}}
act('newgroup',()=>{const name=prompt('Tên sách hoặc nhóm sách mới:')?.trim().slice(0,100);if(!name||name==='*')return;if(!groups().includes(name)){groupNames.push(name);localStorage.setItem('growread-groups',JSON.stringify(groupNames));}renderGroups();$('importgroup').value=name;$('groupfilter').value=name;archiveView=false;$('archivepanel').textContent='Lưu trữ';renderLibrary();});
$('groupfilter').onchange=()=>{archiveView=false;$('archivepanel').textContent='Lưu trữ';renderLibrary();};
act('archivepanel',()=>{archiveView=!archiveView;$('archivepanel').textContent=archiveView?'← Thư viện':'Lưu trữ';renderLibrary();});
function bookProfile(b,p=null){const provider=p||b.ttsLastProvider||providerFor(b.conversion?.profile?.model)||providerFor(pref.model)||'gemini';return chooseProviderProfile(b,provider,cached,ttsDefaults);}
function useProfile(p){if(!p)return;Object.assign(pref,p);$('model').value=pref.model;renderVoices(pref.voice,pref.model);pref.voice=$('voice').value;if(isCloud(pref.model))pref.style='natural';$('style').value=pref.style;savePref();}
function nextGroupedBook(b){const seq=orderBooks(books).filter(x=>x.collection===b.collection);const n=seq[seq.findIndex(x=>x.id===b.id)+1],provider=providerFor(pref.model);return n&&plan(n,0,bookProfile(n,provider))[0]?.ready?n:null;}
function showBookMenu(b){menuBook=b;$('menutitle').textContent=b.title;$('menuname').value=b.title;$('menugroup').replaceChildren(new Option('Chưa phân nhóm',''),...groups().map(g=>new Option(g,g)));$('menugroup').value=b.collection||'';$('menuorder').value=Number.isFinite(b.order)?b.order:'';$('bookdialog').showModal();}
act('menusave',async()=>{if(!menuBook)return;const title=$('menuname').value.trim();if(!title)throw Error('Nhập tên tài liệu.');menuBook.title=title;menuBook.collection=$('menugroup').value;const n=$('menuorder').value.trim();if(n&&(!Number.isFinite(Number(n))||Number(n)<0))throw Error('Thứ tự không hợp lệ.');if(n)menuBook.order=Number(n);else delete menuBook.order;await saveBook(menuBook);$('bookdialog').close();renderLibrary();});
act('menuarchive',async()=>{if(!menuBook||!confirm('Đưa sách vào Lưu trữ? Nội dung và audio vẫn được giữ, có thể khôi phục.'))return;menuBook.deleted=true;await saveBook(menuBook);$('bookdialog').close();renderLibrary();});
function rememberFinal(){const el=$('finalplayer');if(!finalRecord||!Number.isFinite(el.currentTime))return;try{const p=readLocal('growread-final-positions',{});p[finalRecord]=el.ended?0:el.currentTime;localStorage.setItem('growread-final-positions',JSON.stringify(p));}catch{}}
$('finalplayer').addEventListener('timeupdate',()=>{if(Date.now()-finalSaveAt>=2500){finalSaveAt=Date.now();rememberFinal();}});$('finalplayer').addEventListener('pause',rememberFinal);$('finalplayer').addEventListener('ended',rememberFinal);
function stopFinal(){const el=$('finalplayer');rememberFinal();el.pause();el.removeAttribute('src');el.load();el.hidden=true;if(finalUrl)URL.revokeObjectURL(finalUrl);finalUrl='';finalRecord=null;}
function showPage(p){page=p;for(const [id,visible] of [['library',p==='library'||p==='learn'],['reader',p==='reader'],['audiopanel',p==='audio'],['queuepanel',p==='queue']])$(id).hidden=!visible;$('learnpanel').hidden=p!=='learn';for(const el of $('library').children){if(el.id!=='learnpanel')el.hidden=p==='learn';}if(p==='library'){$('recentjob').hidden=true;renderRecent();}for(const [id,target] of [['navlibrary','library'],['navaudio','audio'],['navqueue','queue'],['navlearn','learn']])$(id).classList.toggle('active',p===target||(p==='reader'&&target==='library'));window.scrollTo(0,0);}
async function leaveReader(){if(!book)return;clearDownload();const b=book;const time=loadedKey?audio.currentTime:b.position.time;position(time||0);clearAudio();setSleep('0');book=null;await saveBook(b);}
async function navigate(p){if(busy||exporting||syncing||importing||visibleBusy||(queueRunning&&p!=='queue')){toast('Hãy tạm dừng công việc đang chạy.');return;}if(p==='queue'&&page==='queue'){renderQueue();return;}await leaveReader();stopFinal();showPage(p);if(p==='library')renderLibrary();if(p==='audio'){audioFilter=providerFor(pref.model)||'gemini';await renderAudio();}if(p==='queue')renderQueue();if(p==='learn'){renderStats();renderNotes();}}
for(const [id,p] of [['navlibrary','library'],['navaudio','audio'],['navqueue','queue'],['navlearn','learn']])act(id,()=>navigate(p));
act('navsettings',()=>$('settings').click());act('learnflash',()=>$('flashpanel').click());act('audiomerge',()=>$('mergepanel').click());
function button(label,fn,disabled=false){const x=document.createElement('button');x.type='button';x.textContent=label;x.disabled=disabled;x.onclick=()=>Promise.resolve().then(fn).catch(report);return x;}
function cardRow(title,sub){const row=document.createElement('div');row.className='jobrow';const h=document.createElement('h3');h.textContent=title;const p=document.createElement('p');p.className='muted';p.textContent=sub;const buttons=document.createElement('div');buttons.className='jobbuttons';row.append(h,p,buttons);return {row,buttons};}
function renderNotes(){const el=$('learningnotes');el.replaceChildren();for(const b of orderBooks(books)){for(const m of b.marks||[]){const {row,buttons}=cardRow(b.title+' · '+(m.kind==='note'?'Ghi chú':'Đánh dấu'),(m.note||m.quote||'').slice(0,500));buttons.append(button('Mở đoạn',()=>{openBook(b);chapter(m.chapter);selected=m.chunk;highlight(false);$('text').querySelector('[data-chunk="'+Number(m.chunk)+'"]')?.scrollIntoView({block:'center'});}));el.append(row);}}if(!el.children.length)el.textContent='Chưa có ghi chú hoặc đánh dấu.';}
async function renderAudio(){const revision=++audioRenderVersion,provider=audioFilter;for(const [id,p] of [['audiogemini','gemini'],['audiocloud','cloud']]){$(id).classList.toggle('active',p===provider);$(id).setAttribute('aria-pressed',String(p===provider));}$('audioprovider').textContent=providerTitle(provider);const el=$('audioitems');el.replaceChildren();for(const b of orderBooks(books)){for(const p of cachedProfiles(b.id,cached,provider)){const n=countFor(b,b.chapters.map((_,i)=>i),p);if(!n.ready)continue;const {row,buttons}=cardRow((b.collection?b.collection+' / ':'')+b.title,n.ready+'/'+n.total+' đoạn · '+p.voice+' · '+modelLabel(p.model));buttons.append(button('▶ Nghe / đọc',()=>{stopFinal();b.ttsProfiles={...b.ttsProfiles,[provider]:p};openBook(b,p);switchTab(provider);}));el.append(row);}}if(!el.children.length)el.textContent='Chưa có audio từ '+providerTitle(provider)+'.';const f=$('finalitems');f.replaceChildren();for(const k of await fileKeys()){if(revision!==audioRenderVersion||page!=='audio')return;if(finalProvider(k)!==provider)continue;const r=await fileGet(k);if(revision!==audioRenderVersion||page!=='audio')return;const b=books.find(x=>x.id===r?.bookId&&!x.deleted);if(!r||!b)continue;const {row,buttons}=cardRow(r.name,(r.blob.size/1048576).toFixed(1)+' MB'+(r.visibleId?' · Đã lưu Drive':' · Trên máy'));buttons.append(button('▶ Nghe',async()=>{stopFinal();finalRecord=r.key;const el=$('finalplayer'),resume=readLocal('growread-final-positions',{})[r.key]||0;finalUrl=URL.createObjectURL(r.blob);el.addEventListener('loadedmetadata',()=>{if(finalRecord===r.key&&Number.isFinite(el.duration))el.currentTime=Math.min(resume,Math.max(0,el.duration-.1));},{once:true});el.src=finalUrl;el.hidden=false;el.playbackRate=pref.speed;await el.play().catch(()=>{});}),button('↓ Tải',()=>{const u=URL.createObjectURL(r.blob),a=document.createElement('a');a.href=u;a.download=r.name;a.click();setTimeout(()=>URL.revokeObjectURL(u),60000);}));f.append(row);}if(!f.children.length)f.textContent='Chưa có MP3 hoàn chỉnh của '+providerTitle(provider)+' trên máy.';}
for(const [id,p] of [['audiogemini','gemini'],['audiocloud','cloud']])act(id,()=>{stopFinal();audioFilter=p;return renderAudio();});
function persistQueue(){localStorage.setItem('growread-queue',JSON.stringify(queue));}
function addQueue(b,chapterIndex=null){if(!b||b.deleted)return;const p=profile(pref);if(queue.some(j=>j.bookId===b.id&&j.chapter===chapterIndex&&sameProfile(j.profile,p)&&j.state!=='complete'))return;queue.push({id:crypto.randomUUID(),bookId:b.id,chapter:chapterIndex,profile:p,state:'queued',autoExport:$('queueexport').checked});persistQueue();}
function jobIndices(b,j){return j.chapter===null||j.chapter===undefined?b.chapters.map((_,i)=>i):[j.chapter].filter(i=>b.chapters[i]);}
function renderQueue(){renderUsage();const pick=$('queuepick'),checked=new Set([...pick.querySelectorAll('input:checked')].map(x=>x.value));pick.replaceChildren();for(const b of orderBooks(books)){const label=document.createElement('label');label.className='queuepickrow';const input=document.createElement('input');input.type='checkbox';input.value=b.id;input.checked=checked.has(b.id);label.append(input,document.createTextNode((b.collection?b.collection+' / ':'')+b.title));pick.append(label);}const el=$('queueitems');el.replaceChildren();$('queuecount').textContent=queue.filter(j=>j.state!=='complete').length+' chờ';for(const [i,j] of queue.entries()){const b=books.find(x=>x.id===j.bookId&&!x.deleted);const n=b?countFor(b,jobIndices(b,j),j.profile):{ready:0,total:0};const states={queued:'Đang chờ',running:'Đang chuyển đổi',paused:'Tạm dừng',quota:'Tạm dừng: hạn mức',error:'Có lỗi',complete:'Hoàn thành',export:'Đã tạo audio; lỗi ghép MP3'};const {row,buttons}=cardRow(b?(b.collection?b.collection+' / ':'')+b.title:'Sách không có trên máy',(states[j.state]||j.state)+' · '+n.ready+'/'+n.total+' đoạn '+(n.requests?'· ~'+n.requests+' lượt ':'')+'· '+modelLabel(j.profile.model)+' · '+j.profile.voice+(j.error?' · '+j.error:'')+(j.retryAt&&j.retryAt>Date.now()?' · Thử lại '+formatReset(j.retryAt):''));const progress=document.createElement('progress');progress.max=Math.max(1,n.total);progress.value=n.ready;row.insertBefore(progress,buttons);buttons.append(button('↑',()=>{queueMove(queue,i,-1);persistQueue();renderQueue();},queueRunning||i===0),button('↓',()=>{queueMove(queue,i,1);persistQueue();renderQueue();},queueRunning||i===queue.length-1),button('Bỏ',()=>{queue.splice(i,1);persistQueue();renderQueue();},queueRunning));el.append(row);}if(!el.children.length)el.textContent='Chưa có công việc. Chọn tài liệu ở trên.';updateLocks();}
act('queueadd',()=>{const selectedIds=[...$('queuepick').querySelectorAll('input:checked')].map(x=>x.value);for(const id of selectedIds)addQueue(books.find(b=>b.id===id));renderQueue();});
act('queuecurrent',()=>{if(book){addQueue(book,ci);toast('Đã thêm chương vào hàng đợi.');}});
async function buildFinal(b,c,p) {
  const {record,reused}=await makeFinal(b,c,p,exportItems(b,[c],p),()=>queueStop);
  if(!reused) await autoVisibleRecord(record,b);
}
async function runQueue(){if(queueRunning||busy||syncing||book||importing||visibleBusy)return;const jobs=queue.filter(j=>j.state!=='complete');if(!jobs.length){toast('Không có việc đang chờ.');return;}const pendingJobs=jobs.filter(j=>{const b=books.find(x=>x.id===j.bookId&&!x.deleted);return b&&countFor(b,jobIndices(b,j),j.profile).missing>0;});const missingKey=pendingJobs.find(j=>!hasCredential(j.profile));if(missingKey){toast('Nhập key cho '+modelLabel(missingKey.profile.model)+' trong Cài đặt.');return;}if(!confirm(pendingJobs.length?'Chuyển đổi '+jobs.length+' công việc bằng '+[...new Set(pendingJobs.map(j=>modelLabel(j.profile.model)))].join(', ')+'? Chỉ gọi API cho đoạn còn thiếu.'+(transferMode==='fast'&&pendingJobs.some(job=>isCloud(job.profile.model))?' Cloud TTS chạy tối đa 2 lượt cùng lúc.':'')+' Có thể phát sinh phí.':'Ghép lại các đoạn đã lưu? Không cần gọi API.'))return;queueRunning=true;queueStop=false;updateLocks();renderQueue();try{for(const j of jobs){if(queueStop)break;const b=books.find(x=>x.id===j.bookId&&!x.deleted),indices=b?jobIndices(b,j):[];if(!b||!indices.length){j.state='error';j.error='Không tìm thấy sách/chương.';persistQueue();continue;}j.state='running';delete j.error;const p=j.profile;const job=setProviderJob(b,{whole:j.chapter==null,chapter:j.chapter??0,profile:p,state:'running',updated:Date.now()});await saveBook(b);persistQueue();renderQueue();try{for(const c of indices){await convertChapter(b,c,p,()=>queueStop,renderQueue);if(queueStop)break;if(j.autoExport){try{await buildFinal(b,c,p);}catch(e){j.state=e.paused?'paused':'export';j.error=e.message;throw e;}}}j.state=queueStop?'paused':'complete';}catch(e){if(j.state!=='export')j.state=e.paused?'paused':e.status===429?'quota':'error';j.retryAt=e.until||0;j.error=e.message;queueStop=true;}finally{job.state=j.state==='export'?'complete':j.state;job.updated=Date.now();await saveBook(b);persistQueue();renderQueue();await backupCheckpoint(b,null,true);}if($('driveauto').checked&&drive.connected()&&account&&readLocal('growread-drive-account',null))await syncNow(true,true);if(queueStop)break;}}catch(e){$('queuestatus').textContent=e.message;queueStop=true;}finally{for(const j of queue)if(j.state==='running')j.state='paused';persistQueue();queueRunning=false;renderQueue();$('queuestatus').textContent=queueStop?'Đã dừng. Các đoạn lưu thành công được giữ lại. Bấm tiếp tục khi sẵn sàng.':'Đã xử lý danh sách.';markDirty();}}
act('queuestart',runQueue);act('queuepause',()=>{queueStop=true;$('queuestatus').textContent='Sẽ dừng sau đoạn đang xử lý.';});
setInterval(()=>{if(!$('driveauto').checked||!dirty||syncing||queueRunning||book||busy||exporting||importing||visibleBusy||document.hidden||document.querySelector('dialog[open]')||Date.now()-lastAttempt<45000)return;if(!drive.connected()||!account){driveStatus('Chưa kết nối hoặc phiên đã hết hạn.');return;}if(!readLocal('growread-drive-account',null)||!networkAllowed($('drivewifi').checked,navigator.connection)||!navigator.onLine)return;lastAttempt=Date.now();syncNow(true).catch(report);},12000);
window.addEventListener('online',markDirty);document.addEventListener('visibilitychange',()=>{if(!document.hidden)markDirty();});

function showVisibleLink(){const link=$('driveopenfolder');const verified=visibleTree&&visibleTreeSession===drive.sessionId()&&drive.visibleAllowed()&&!!account&&$('drivevisible').checked;link.hidden=!verified;if(verified)link.href=visibleTree.url;else link.removeAttribute('href');$('drivefolders').disabled=visibleBusy||syncing||busy||exporting||queueRunning||importing||!account||!drive.visibleAllowed()||!$('drivevisible').checked;}
function visibleProgress(done,total,message){const p=$('driveuploadprogress');p.hidden=false;p.max=Math.max(1,total);p.value=done;$('driveuploadlabel').textContent=message+' · '+done+'/'+total;}
function resetVisibleProgress(){$('driveuploadprogress').hidden=true;}
async function setupVisible(refresh=false){if(!account||!drive.visibleAllowed()||!$('drivevisible').checked)throw Error('Kết nối Drive và cấp quyền drive.file trước.');if(visibleTask)return visibleTask;const revision=drive.sessionId();visibleBusy=true;updateLocks();visibleTask=(async()=>{try{visibleProgress(0,5,'Tạo / kiểm tra thư mục');const tree=await drive.ensureVisibleFolders((n,total,name)=>visibleProgress(n,total,'Đã kiểm tra '+name),refresh);if(revision!==drive.sessionId())throw Error('Phiên Drive đã thay đổi.');visibleTree=tree;visibleTreeSession=revision;driveStatus('Đã sẵn sàng thư mục GrowRead.');showVisibleLink();return tree;}finally{visibleBusy=false;visibleTask=null;updateLocks();showVisibleLink();resetVisibleProgress();}})();return visibleTask;}
act('drivefolders',()=>setupVisible(true));
function visibleAutoAllowed(){const pin=readLocal('growread-drive-account',null);return !!(pin&&account&&pin.id===account.id&&pin.client===account.client&&$('driveauto').checked&&$('drivevisible').checked&&drive.visibleAllowed()&&navigator.onLine&&!document.hidden&&networkAllowed($('drivewifi').checked,navigator.connection));}
async function saveVisibleRecord(record,b,progress=()=>{}){const saved=await drive.uploadVisible(record,b?.collection||b?.title||'',progress);if(!saved.id)throw Error('Drive chưa trả ID tệp.');if(record.kind==='source'||record.kind==='audio')await filePut({...record,visibleAccount:account.id,visibleId:saved.id,visibleLink:saved.webViewLink||'',visibleName:saved.name||record.name});return saved;}
async function autoVisibleRecord(record,b){if(!visibleAutoAllowed())return;try{await setupVisible();visibleBusy=true;updateLocks();visibleProgress(0,1,'Đang lưu '+record.name);await saveVisibleRecord(record,b,t=>visibleProgress(0,1,t+' '+record.name));visibleProgress(1,1,'Đã lưu '+record.name);toast('Đã lưu '+record.name+' vào Drive.');}catch(e){markDirty();toast('File đã lưu trên máy; Drive chưa tải xong: '+e.message);}finally{visibleBusy=false;updateLocks();showVisibleLink();resetVisibleProgress();}}
async function syncVisibleLibrary(){await setupVisible();const byId=new Map(books.map(b=>[b.id,b]));const records=[];for(const key of await fileKeys()){if(String(key).startsWith('mp3-part-v1|'))continue;const record=await fileGet(key),b=byId.get(record?.bookId);if(!record||!b||b.deleted||!['source','audio'].includes(record.kind))continue;records.push({record,b});}
const sorted=books.slice().sort((a,b)=>a.id.localeCompare(b.id));const notes=sorted.filter(b=>!b.deleted).flatMap(b=>(b.marks||[]).map(m=>({bookId:b.id,title:b.title,chapter:m.chapter,chunk:m.chunk,kind:m.kind,quote:m.quote,note:m.note,time:m.time})));
const noteText=notes.map(n=>[n.title,'Phần '+(Number(n.chapter)+1)+' · Đoạn '+(Number(n.chunk)+1),n.quote||'',n.note||''].join('\n')).join('\n\n--------------------\n\n')||'Chưa có ghi chú hoặc đánh dấu.';
records.push({record:{key:'visible-notes-v701',kind:'notes',name:'Ghi chú và trích dẫn.txt',blob:new Blob([noteText],{type:'text/plain;charset=utf-8'})}});
records.push({record:{key:'visible-library-v701',kind:'backup',name:'GrowRead - thư viện.json',blob:new Blob([JSON.stringify({format:'growread-library-v1',books:sorted,cards:cards.slice().sort((a,b)=>String(a.id).localeCompare(String(b.id)))},null,2)],{type:'application/json'})}});
let done=0;for(const {record,b} of records){visibleProgress(done,records.length,'Đang kiểm tra '+record.name);await saveVisibleRecord(record,b,t=>visibleProgress(done,records.length,t+' '+record.name));visibleProgress(++done,records.length,'Đã kiểm tra '+record.name);}resetVisibleProgress();}
renderLibrary();renderUsage();showLastSync();driveStatus('Chưa kết nối.');showVisibleLink();updateLocks();

