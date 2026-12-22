// The stream client waits for "ready" and sends at most a few seconds of
// PCM at a time. Legacy tabs can still use the original start/chunk/finish.
let wasm, encoder, format, stream, legacy;
function checkFormat(f) {
  if(![1,2].includes(f.channels)||![16000,22050,24000,32000,44100,48000].includes(f.rate))
    throw Error('Định dạng âm thanh chưa hỗ trợ MP3.');
}
function startJS(f) {
  importScripts('/vendor/lame.min.js');
  encoder=new lamejs.Mp3Encoder(f.channels,f.rate,64);
}
async function startStream(f) {
  checkFormat(f);
  try {
    if(!wasm) {
      importScripts('/vendor/encoder.js');
      const res=await fetch('/vendor/mp3.wasm');
      if(!res.ok) throw Error('WASM');
      wasm=await WasmMediaEncoder.createEncoder('audio/mpeg',await res.arrayBuffer());
    }
    // Fixed CBR, sample rate and channel count. No per-part ID3/Xing tags.
    wasm.configure({channels:f.channels,sampleRate:f.rate,outputSampleRate:f.rate,bitrate:64});
    encoder=wasm;
  } catch {
    startJS(f);
  }
  self.postMessage({type:'ready',engine:encoder===wasm?'wasm':'js'});
}
function encode(buffer) {
  const samples=new Int16Array(buffer), ch=format.channels;
  if(!samples.length || samples.length%ch) throw Error('Dữ liệu âm thanh không đủ mẫu.');
  const n=samples.length/ch;
  if(encoder===wasm) {
    const channels=Array.from({length:ch},()=>new Float32Array(n));
    for(let c=0;c<ch;c++) {
      const channel=channels[c];
      for(let i=0;i<n;i++) channel[i]=samples[i*ch+c]/32768;
    }
    // The returned view belongs to the WASM heap.
    return wasm.encode(channels).slice();
  }
  if(ch===1) return encoder.encodeBuffer(samples);
  const left=new Int16Array(n),right=new Int16Array(n);
  for(let i=0;i<n;i++){left[i]=samples[2*i];right[i]=samples[2*i+1];}
  return encoder.encodeBuffer(left,right);
}
function reply(bytes,last) {
  if(stream) {
    self.postMessage({type:last?'done':'ack',bytes},[bytes.buffer]);
  } else {
    if(bytes.length) legacy.push(new Blob([bytes]));
    if(last) {
      self.postMessage({type:'done',blob:new Blob(legacy,{type:'audio/mpeg'})});
      legacy=[];
    } else self.postMessage({type:'ack'});
  }
}
function fail(e) {
  self.postMessage({type:'error',message:e.message||'Không mã hóa được MP3.'});
}
self.onmessage=({data:m})=>{
  try {
    if(m.type==='start') {
      format=m.format;
      stream=!!m.stream;
      if(stream) return startStream(format).catch(fail);
      checkFormat(format);
      startJS(format);
      legacy=[];
    } else if(m.type==='chunk') reply(encode(m.buffer),false);
    else if(m.type==='finish') reply(encoder===wasm?wasm.finalize().slice():encoder.flush(),true);
  } catch(e){fail(e);}
};
