"""After npm run build: python tests/mp3_smoke.py. No key or live TTS.
Use SECONDS_PER_SEGMENT=48 for a multi-hour stress run. Requires ffprobe.
"""
import os
import socket
import tempfile
import subprocess
import time
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

SECONDS = int(os.environ.get('SECONDS_PER_SEGMENT', '1'))
SEED = """async per=>{
  const db=await new Promise(r=>{const x=indexedDB.open('growread-v1'); x.onsuccess=()=>r(x.result)});
  const b=await new Promise(r=>{const x=db.transaction('books').objectStore('books').getAll();x.onsuccess=()=>r(x.result[0])});
  const {audioKey}=await import('./tts-plan.js');
  const {wavHeader}=await import('./merge-core.js');
  const {chunksFor}=await import('./parser.js');
  const p={model:'google-cloud-tts',style:'natural',voice:'vi-VN-Wavenet-A'};
  b.title='Kiểm tra xuất MP3';
  b.ttsProfiles={cloud:p}; b.ttsLastProvider='cloud';
  const count=chunksFor(b.chapters[0]).length;
  if(count!==663) throw Error('Unexpected segment count '+count);
  const spans=[...Array(612).fill(1),...Array(10).fill(5),1];
  let start=0;
  for(let i=0;i<spans.length;i+=10){
    await new Promise((resolve,reject)=>{
      const t=db.transaction(['audio','books'],'readwrite');
      t.oncomplete=resolve;t.onabort=()=>reject(t.error);
      if(!i)t.objectStore('books').put(b);
      for(let j=i;j<Math.min(i+10,spans.length);j++){
        const f=320+(j%19)*40;
        const tone=Int16Array.from({length:24000},(_,k)=>Math.round(
          8000*Math.sin(k*Math.PI*f/12000)+2400*Math.sin(k*Math.PI*f/6000)));
        const secs=per*spans[j];
        const wav=new Blob([wavHeader(secs*tone.byteLength),...Array(secs).fill(tone)],{type:'audio/wav'});
        t.objectStore('audio').put(wav,audioKey(b,0,start,p,start+spans[j]));
        start+=spans[j];
      }
    });
  }
  db.close();
  return start;
}"""
INSPECT = """async()=>{
 const {fileKeys,fileGet}=await import('./file-store.js');
 const keys=await fileKeys();
 const parts=keys.filter(x=>x.startsWith('mp3-part-'));
 const drafts=await Promise.all(parts.map(fileGet));
 const final=keys.find(x=>x.startsWith('final|'));
 const record=final&&await fileGet(final);
 return {parts:parts.length,done:drafts.reduce((n,x)=>n+x.sources.length,0),
    bytes:record?.blob.size||0,sources:record?.sources.length||0,reads:window.wavReads,
    engines:window.engines,ticks:window.ticks,largest:window.largest};
}"""


def run(context,url):
    page=context.new_page()
    page.set_default_timeout(30000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def handle(route):
        u=route.request.url
        if u.startswith(url+'/api/'):
            errors.append('unexpected API call')
        if not u.startswith(url+'/') or '/api/' in u:
            route.abort()
        else:
            route.continue_()
    page.route('**/*',handle)
    page.add_init_script("""localStorage.setItem('growread-pref',JSON.stringify({dark:true}));
        window.wavReads=0; window.engines=[]; window.ticks=window.largest=0;
        const read=IDBObjectStore.prototype.get;
        IDBObjectStore.prototype.get=function(...args) {
          if(this.name==='audio') window.wavReads++;
          return read.apply(this,args);
        };
        const post=Worker.prototype.postMessage;
        Worker.prototype.postMessage=function(m,...args){
          if(m.stream&&!this.instrumented) {
            this.instrumented=true;
            this.addEventListener('message',({data})=>{
              if(data.engine&&!engines.includes(data.engine)) engines.push(data.engine);
            });
          }
          if(m.type==='chunk'){window.ticks++; window.largest=Math.max(largest,m.buffer.byteLength);}
          return post.call(this,m,...args);
        };""")
    page.goto(url)
    page.locator('#file').set_input_files(dict(name='Stress.txt',mimeType='text/plain',
        buffer=(('a'*799+'.')*663).encode()))
    page.locator('.bookopen:enabled').first.wait_for()
    print('seeding',SECONDS*663,'seconds of audio, 623 WAVs',flush=True)
    print('quota',page.evaluate('navigator.storage.estimate()'),flush=True)
    assert page.evaluate(SEED,SECONDS)==663
    def open_tab():
        page.reload()
        page.locator('.bookopen:enabled').first.click()
        page.locator('#tabcloud').click()
        expect(page.locator('#cloudprogress')).to_have_text('663/663')
        expect(page.locator('#geminiprogress')).to_have_text('0/663')
        assert page.locator('.segment').count()==623
        page.locator('.exportdetails summary').click()
    open_tab()
    start=time.monotonic()
    page.locator('#exportmp3').click()
    page.wait_for_function("document.querySelector('#mp3progress').value>=4")
    assert page.evaluate("document.body.scrollWidth<=innerWidth")
    if os.environ.get('SHOT'):
        page.screenshot(path=os.environ['SHOT'])
    page.locator('#mp3pause').click()
    expect(page.locator('#status')).to_contain_text('Đã tạm dừng')
    draft=page.evaluate(INSPECT)
    assert 0<draft['done']<623 and draft['parts']>=1, draft
    print('paused',draft,flush=True)
    open_tab()
    expect(page.locator('#exportmp3')).to_contain_text('Tiếp tục')
    with page.expect_download(timeout=1200000) as ev:
        page.locator('#exportmp3').click()
        last=-1
        while page.locator('#mp3job').is_visible():
            percent=int(page.locator('#mp3percent').inner_text()[:-1])
            if percent//10!=last:
                last=percent//10
                print(percent,page.locator('#mp3detail').inner_text(),round(time.monotonic()-start,1),flush=True)
            if time.monotonic()-start>1200: raise TimeoutError()
            page.wait_for_timeout(500)
        expect(page.locator('#status')).to_contain_text('Đã ghép xong')
    path=ev.value.path()
    record=page.evaluate(INSPECT)
    print('finished',record,'elapsed',round(time.monotonic()-start,2),flush=True)
    assert record['parts']==0 and record['sources']==623 and record['bytes']==path.stat().st_size
    assert record['reads']==623-draft['done'] and record['largest']<=4*48000
    assert record['engines']==['wasm']
    if os.environ.get('OUTPUT'):ev.value.save_as(os.environ['OUTPUT'])
    duration=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration',
                                    '-of','csv=p=0',str(path)]))
    assert SECONDS*663<=duration<=SECONDS*663+max(3,SECONDS*663/1600),duration
    print('duration',duration,'seconds',flush=True)
    with page.expect_download() as again:
        page.locator('#exportmp3').click()
    assert again.value.path().stat().st_size==record['bytes']
    assert page.evaluate(INSPECT)['reads']==record['reads']
    assert not errors,errors
    print('re-download, all sources and no TTS requests verified',flush=True)


if __name__=='__main__':
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
    server=subprocess.Popen(['node','scripts/dev-local.mjs'],cwd=Path(__file__).resolve().parents[1],
            env={**os.environ,'PORT':str(port)},stdout=subprocess.DEVNULL)
    try:
        with sync_playwright() as pw:
            with tempfile.TemporaryDirectory() as profile:
                context=pw.chromium.launch_persistent_context(profile,
                    executable_path=os.getenv('CHROMIUM_PATH'),viewport={'width':360,'height':779},
                    is_mobile=True,has_touch=True,service_workers='block',accept_downloads=True)
                try:
                    run(context,f'http://127.0.0.1:{port}')
                finally:
                    context.close()
    finally:
        server.terminate()
        server.wait()
