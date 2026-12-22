function parseHeader(buffer, size, read) {
  const v=new DataView(buffer);
  const str=(o,n)=>String.fromCharCode(...new Uint8Array(buffer,o,n));
  if(size<44||str(0,4)!=='RIFF'||str(8,4)!=='WAVE') throw Error('Tệp WAV không hợp lệ.');
  let fmt,offset,length;
  for(let p=12;p+8<=size;) {
    if(p+8>buffer.byteLength) return read(p+8);
    const name=str(p,4),n=v.getUint32(p+4,true),o=p+8;
    if(o+n>size) throw Error('WAV bị cắt.');
    if(name==='fmt '&&n>=16) {
      if(o+16>buffer.byteLength) return read(o+16);
      fmt={format:v.getUint16(o,true),channels:v.getUint16(o+2,true),
        rate:v.getUint32(o+4,true),bits:v.getUint16(o+14,true)};
    }
    if(name==='data'){offset=o;length=n;}
    if(fmt&&offset) break;
    p=o+n+(n%2);
  }
  if(!fmt||!offset||fmt.format!==1||fmt.bits!==16||!fmt.channels||!fmt.rate)
    throw Error('Chỉ hỗ trợ WAV PCM 16-bit.');
  if(!length||length%(fmt.channels*2)) throw Error('Dữ liệu WAV trống hoặc thiếu mẫu.');
  return {fmt,offset,length};
}
export function parseWav(buffer) {
  const {fmt,offset,length}=parseHeader(buffer,buffer.byteLength);
  return {fmt,data:new Uint8Array(buffer,offset,length)};
}
// Audio from both providers is PCM. Read only the RIFF header, not a full
// 5-10 minute WAV, before handing out a view of its audio bytes.
export async function wavSource(blob) {
  if(!blob?.size) throw Error('Không tìm thấy tệp âm thanh đã lưu.');
  async function read(n) {
    if(n>1024*1024) throw Error('Phần thông tin đầu tệp WAV quá lớn.');
    const buf=await blob.slice(0,n).arrayBuffer();
    return parseHeader(buf,blob.size,need=>read(Math.max(need,n*2)));
  }
  const {fmt,offset,length}=await read(128);
  return {fmt,data:blob.slice(offset,offset+length)};
}
export function sameFormat(a,b) {
  return a.rate===b.rate && a.channels===b.channels && a.bits===b.bits && a.format===b.format;
}
export function pcmHeader(total,fmt) {
  if(!fmt||!total) throw Error('Không có âm thanh.');
  if(total>0xffffffff-36) throw Error('Tệp vượt giới hạn dung lượng WAV. Hãy xuất MP3.');
  const h=new ArrayBuffer(44),v=new DataView(h);
  const s=(o,t)=>[...t].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0)));
  s(0,'RIFF');v.setUint32(4,36+total,true);s(8,'WAVE');s(12,'fmt ');
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,fmt.channels,true);
  v.setUint32(24,fmt.rate,true);v.setUint32(28,fmt.rate*fmt.channels*2,true);
  v.setUint16(32,fmt.channels*2,true);v.setUint16(34,16,true);
  s(36,'data');v.setUint32(40,total,true);
  return h;
}
export async function mergeWav(blobs,onProgress=()=>{}) {
  const parts=[];
  let fmt,total=0;
  for await (const blob of blobs) {
    const p=await wavSource(blob);
    if(fmt&&!sameFormat(fmt,p.fmt)) throw Error('Các đoạn có định dạng WAV khác nhau.');
    fmt=p.fmt;
    parts.push(p.data);
    total+=p.data.size;
    onProgress(parts.length);
  }
  return new Blob([pcmHeader(total,fmt),...parts],{type:'audio/wav'});
}
