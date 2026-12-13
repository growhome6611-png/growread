importScripts('/vendor/lame.min.js');
// PCM arrives as individual WAV chunks. One encoder preserves continuity.
let encoder,format,blocks=[];
self.onmessage=({data:m})=>{try{if(m.type==='start'){format=m.format;if(![1,2].includes(format.channels)||![16000,22050,24000,32000,44100,48000].includes(format.rate))throw Error('Định dạng âm thanh chưa hỗ trợ MP3.');encoder=new lamejs.Mp3Encoder(format.channels,format.rate,64);blocks=[];}
else if(m.type==='chunk'){const v=new DataView(m.buffer),n=v.byteLength/(format.channels*2);for(let k=0;k<n;k+=1152){const len=Math.min(1152,n-k),l=new Int16Array(len),r=format.channels===2?new Int16Array(len):null;for(let i=0;i<len;i++){l[i]=v.getInt16((k+i)*format.channels*2,true);if(r)r[i]=v.getInt16(((k+i)*2+1)*2,true);}const b=r?encoder.encodeBuffer(l,r):encoder.encodeBuffer(l);if(b.length)blocks.push(new Uint8Array(b));}self.postMessage({type:'ack'});}
else if(m.type==='finish'){const b=encoder.flush();if(b.length)blocks.push(new Uint8Array(b));self.postMessage({type:'done',blob:new Blob(blocks,{type:'audio/mpeg'})});blocks=[];}}catch(e){self.postMessage({type:'error',message:e.message});}};
