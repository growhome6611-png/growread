import {Mp3Stream,holdScreen} from './mp3.js?v=7.0.7';
import {wavSource} from './audio.js?v=7.0.7';
import {trimPcm} from './workspace-core.js';
import {move,pcm16,wavHeader,sortedName,safeName} from './merge-core.js';
const $=id=>document.getElementById(id), D=$('mergedialog'), list=$('mergelist'), input=$('mergefiles'), status=$('mergestatus'), prog=$('mergeprogress'), preview=$('mergepreview'), output=$('mergeoutput'), result=$('mergeresult');
let items=[],busy=false,cancel=false,previewUrl='',outUrl='',outFile=null;
function say(t){status.textContent=t;}
function stopPreview(){preview.pause();preview.removeAttribute('src');preview.hidden=true;if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl='';}
function clearResult(){output.pause();output.removeAttribute('src');if(outUrl)URL.revokeObjectURL(outUrl);outUrl='';outFile=null;result.hidden=true;}
function btn(text,title,fn,disabled=false){const b=document.createElement('button');b.type='button';b.textContent=text;b.setAttribute('aria-label',title);b.title=title;b.disabled=disabled||busy;b.onclick=fn;return b;}
function render(){list.replaceChildren();$('mergecount').textContent=items.length+' file · '+(items.reduce((s,x)=>s+x.file.size,0)/1048576).toFixed(1)+' MB nguồn';items.forEach((x,i)=>{const li=document.createElement('li'),name=document.createElement('div'),controls=document.createElement('div');name.className='mergename';name.textContent=(i+1)+'. '+x.file.name;controls.className='mergecontrols';controls.append(btn('▶','Nghe thử '+x.file.name,()=>{stopPreview();previewUrl=URL.createObjectURL(x.file);preview.src=previewUrl;preview.hidden=false;preview.play().catch(()=>say('Bấm phát trên trình nghe thử.'));}),btn('↑','Đưa lên trước',()=>{move(items,i,i-1);clearResult();render();},i===0),btn('↓','Đưa xuống sau',()=>{move(items,i,i+1);clearResult();render();},i===items.length-1),btn('✕','Bỏ khỏi danh sách',()=>{items.splice(i,1);stopPreview();clearResult();render();}));li.append(name,controls);list.append(li);});$('mergego').disabled=busy||items.length<1;for(const id of ['mergefiles','mergesort','mergereverse','mergeclear','mergename','mergeformat','mergetrimstart','mergetrimend','mergenormalize','mergetrimsilence','mergegap'])$(id).disabled=busy;$('mergecancel').hidden=!busy;}
$('mergepanel').onclick=()=>{render();D.showModal();};
$('mergeclose').onclick=()=>{if(!busy)D.close();else say('Hãy bấm Dừng trước khi đóng.');};
D.addEventListener('cancel',e=>{if(busy)e.preventDefault();});D.addEventListener('close',stopPreview);
input.onchange=()=>{if(busy)return;for(const f of input.files){if(!items.some(x=>x.file.name===f.name&&x.file.size===f.size&&x.file.lastModified===f.lastModified))items.push({file:f});}input.value='';sortedName(items);clearResult();render();say('');};
$('mergesort').onclick=()=>{sortedName(items);clearResult();render();};$('mergereverse').onclick=()=>{sortedName(items,true);clearResult();render();};$('mergeclear').onclick=()=>{items=[];stopPreview();clearResult();render();say('');};$('mergecancel').onclick=()=>{cancel=true;say('Đang dừng sau file hiện tại…');};
for(const id of ['mergetrimstart','mergetrimend','mergenormalize','mergetrimsilence','mergegap'])$(id).onchange=clearResult;$('mergeformat').onchange=clearResult;$('mergename').oninput=clearResult;
function check(){if(cancel)throw Error('Đã dừng. File gốc vẫn nguyên vẹn.');}
const RATE=24000, MAX_PCM=256*1024*1024, MAX_INPUT=100*1024*1024;
async function decode(ctx,file){if(file.size>MAX_INPUT)throw Error('File quá 100 MB: '+file.name);let decoded;try{decoded=await ctx.decodeAudioData(await file.arrayBuffer());}catch{throw Error('Không đọc được '+file.name+'; thử chuyển sang MP3/WAV trước.');}check();if(decoded.sampleRate!==RATE){const C=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext;if(!C)throw Error('Trình duyệt không hỗ trợ đổi tần số âm thanh.');const off=new C(decoded.numberOfChannels,Math.max(1,Math.ceil(decoded.duration*RATE)),RATE);const src=off.createBufferSource();src.buffer=decoded;src.connect(off.destination);src.start();decoded=await off.startRendering();}if(decoded.length*2>MAX_PCM)throw Error('File âm thanh quá dài; hãy chia thành các phần nhỏ hơn.');return pcm16(Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i)));}
// Compatible PCM can be streamed even if it is too large to decode in RAM.
async function sourcePcm(ctx,file) {
  const from=Number($('mergetrimstart').value),to=Number($('mergetrimend').value);
  const normalize=$('mergenormalize').checked,trim=$('mergetrimsilence').checked;
  if(!normalize&&!trim) {
    const source=await wavSource(file).catch(()=>null);
    if(source?.fmt.rate===RATE&&source.fmt.channels===1) {
      const start=Math.max(0,Math.floor(from*RATE))*2;
      const end=to>0?Math.ceil(to*RATE)*2:source.data.size;
      const pcm=source.data.slice(start,end);
      if(!pcm.size) throw Error('Khoảng cắt không hợp lệ.');
      return pcm;
    }
  }
  return new Blob([trimPcm(await decode(ctx,file),RATE,from,to,normalize,trim)]);
}
$('mergego').onclick=async()=>{
  if(busy||!items.length)return;
  busy=true;
  cancel=false;
  clearResult();
  stopPreview();
  render();
  prog.hidden=false;
  prog.max=items.length;
  prog.value=0;
  let ctx,stream,bytes=0;
  const parts=[],format=$('mergeformat').value,filename=safeName($('mergename').value)+'.'+format;
  const release=holdScreen();
  try {
    const AC=globalThis.AudioContext||globalThis.webkitAudioContext;
    if(!AC) throw Error('Trình duyệt không hỗ trợ xử lý âm thanh.');
    try{ctx=new AC({sampleRate:RATE});}catch{ctx=new AC();}
    if(format==='mp3') {
      stream=new Mp3Stream();
      await stream.start({channels:1,rate:RATE,bits:16,format:1});
    }
    const gap=Math.max(0,Math.min(10,Number($('mergegap').value)||0));
    for(let i=0;i<items.length;i++) {
      check();
      say('Đang xử lý '+(i+1)+'/'+items.length+' · '+items[i].file.name);
      let pcm=await sourcePcm(ctx,items[i].file);
      if(i+1<items.length&&gap) pcm=new Blob([pcm,new Int16Array(Math.round(RATE*gap))]);
      check();
      if(stream) await stream.write(pcm,part=>{check();prog.value=i+part;});
      else {
        bytes+=pcm.size;
        if(bytes>0xffffffff-36) throw Error('Quá dung lượng WAV. Hãy gộp ở định dạng MP3.');
        parts.push(pcm);
      }
      prog.value=i+1;
    }
    check();
    say('Đang hoàn thiện tệp…');
    const blob=stream?await stream.finish():new Blob([wavHeader(bytes,RATE),...parts],{type:'audio/wav'});
    check();
    outFile=new File([blob],filename,{type:blob.type});
    outUrl=URL.createObjectURL(outFile);
    output.src=outUrl;
    $('mergedownload').href=outUrl;
    $('mergedownload').download=filename;
    $('mergeshare').hidden=!(navigator.canShare?.({files:[outFile]}));
    result.hidden=false;
    say('Đã gộp '+filename+' · '+(blob.size/1048576).toFixed(1)+' MB.');
  } catch(e) {
    say(e.message||'Không gộp được audio.');
  } finally {
    release();
    stream?.close();
    if(ctx) await ctx.close().catch(()=>{});
    busy=false;
    prog.hidden=true;
    render();
  }
};
$('mergeshare').onclick=async()=>{if(!outFile)return;try{await navigator.share({files:[outFile],title:outFile.name});}catch(e){if(e.name!=='AbortError')say('Không chia sẻ được. Hãy tải file về máy.');}};
