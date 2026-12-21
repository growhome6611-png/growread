"""Run after npm run build. Uses a local server, test DOCX and synthetic WAVs only."""
import io
import os
import socket
import subprocess
import wave
import zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

LITE = 'gemini-3.8-flash-lite-tts'


def document(length):
    sentence = "Tôi yêu những buổi sáng yên tĩnh. Mỗi ngày, tôi đọc vài trang sách và ghi lại một điều mới. "
    text = (sentence * (length // len(sentence) + 1))[:length-1] + '.'
    data = io.BytesIO()
    with zipfile.ZipFile(data, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('word/document.xml',
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            f'<w:body><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>')
    return text, dict(name='Test.docx', mimeType='application/octet-stream', buffer=data.getvalue())


def sound(i):
    data = io.BytesIO()
    with wave.open(data, 'wb') as f:
        f.setparams((1, 2, 24000, 0, 'NONE', 'not compressed'))
        f.writeframes(bytes([i, 0]) * 24000)
    return data.getvalue()


def run(browser, url, length, mode):
    context = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True,
                                  has_touch=True, service_workers='block', accept_downloads=True)
    page = context.new_page()
    page.set_default_timeout(8000)
    errors, calls, completed = [], [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    page.add_init_script("""localStorage.setItem('growread-device-api-key','mock-local-only');
        localStorage.setItem('growread-import-chunks','800');
        const realNow=Date.now;
        Date.now=()=>realNow()+Number(localStorage.getItem('simTime')||0);""")
    def route(r):
        if not r.request.url.startswith(url+'/'):
            return r.abort()
        if r.request.url != url+'/api/tts':
            return r.continue_()
        body = r.request.post_data_json
        assert body['key'] == 'mock-local-only' and body['model'] == LITE
        text = body['text']
        assert 0 < len(text) <= 6000
        calls.append(text)
        # Simulate enough time for the app's per-minute spacing, inside this
        # isolated page only. The daily cap and all 429 handling remain active.
        page.evaluate("localStorage.simTime=Number(localStorage.simTime||0)+30000")
        if mode == 'quota' and len(calls) == 2:
            return r.fulfill(status=429, json=dict(error='Giới hạn',quotaKind='minute',retryAfterSeconds=65))
        if mode in ('size','timeout') and len(calls) == 1:
            return r.fulfill(status=413 if mode=='size' else 504, json=dict(error='Quá dài'))
        completed.append(text)
        wav = sound(len(completed))
        return r.fulfill(status=200,content_type='audio/wav',body=wav,
                         headers={'X-GrowRead-Wav-Bytes':str(len(wav))})
    page.route("**/*",route)
    text,doc=document(length)
    page.goto(url)
    page.locator('#file').set_input_files(doc)
    def open_tab():
        page.locator('.bookopen').first.click()
        page.locator('#tablisten').click()
        expect(page.locator('#geminilimit')).to_have_value('6000')
        assert page.evaluate("document.body.scrollWidth <= innerWidth")
    open_tab()
    planned=page.locator('.segment').count()
    page.select_option('#geminilimit','single')
    old=page.locator('.segment').count()
    page.select_option('#geminilimit','6000')
    assert 1 < planned < old
    if mode=='legacy':
        # Create one WAV with a V7.0.4 single-chunk key. After a reload the
        # new planner must skip it and combine only the rest of the file.
        page.select_option('#geminilimit','single')
        page.locator('.segment button').first.click()
        expect(page.locator('#status')).to_contain_text('Đã lưu đoạn nghe.')
        page.locator('#audio').evaluate('a=>a.pause()')
        page.select_option('#geminilimit','6000')
        page.reload()
        open_tab()
        assert len(completed)==1 and len(completed[0])<=800
    if mode=='queue':
        page.locator('#queuecurrent').click()
        page.locator('#back').click()
        page.locator('#navqueue').click()
        page.locator('#queuestart').click()
        expect(page.locator('#queuestatus')).to_contain_text('Đã xử lý danh sách')
        assert page.evaluate("JSON.parse(localStorage.getItem('growread-queue'))[0].state")=='complete'
        assert page.evaluate("async()=> (await (await import('./file-store.js')).fileKeys()).some(k=>k.startsWith('final|'))")
    else:
        page.locator('#make').click()
        if mode in ('quota','timeout'):
            expect(page.locator('#status')).to_contain_text('Đã tạm dừng')
            assert len(calls)==(2 if mode=='quota' else 1)
            page.reload()
            open_tab()
            if mode=='quota':
                page.locator('#resumejob').click()
                expect(page.locator('#status')).to_contain_text('đang tạm dừng')
                assert len(calls)==2
                page.evaluate("localStorage.simTime=Number(localStorage.simTime)+70000")
            page.locator('#resumejob').click()
        expect(page.locator('#status')).to_contain_text('Hoàn thành')
        expect(page.locator('#make')).to_be_disabled()
        if mode=='normal':
            assert len(calls)==planned<=10
            page.locator('#nextseg').click()
            expect(page.locator('.segment').nth(1)).to_have_class('segment current')
            page.locator('#prevseg').click()
            expect(page.locator('.segment').first).to_have_class('segment current')
            page.locator('#audio').evaluate('a=>a.pause()')
        page.reload()
        open_tab()
        page.select_option('#geminilimit','3000')
        expect(page.locator('#make')).to_be_disabled()
        expect(page.locator('#geminiestimate')).to_contain_text('Đủ âm thanh')
        page.locator('.exportdetails summary').click()
        with page.expect_download() as ev:
            page.locator('#export').click()
        with wave.open(str(ev.value.path()),'rb') as f:
            assert f.getnframes()==24000*len(completed)
            assert f.readframes(f.getnframes())==b''.join(bytes([i+1,0])*24000 for i in range(len(completed)))
        with page.expect_download() as ev:
            page.locator('#exportmp3').click()
        assert ev.value.path().stat().st_size>2000
        page.locator('#tabcloud').click()
        expect(page.locator('#geminiplan')).to_be_hidden()
        expect(page.locator('#cloudmode')).to_have_value('fast')
        assert page.locator('.segment').count()<old
        page.select_option('#cloudmode','single')
        assert page.locator('.segment').count()==old
        assert page.locator('#cloudprogress').inner_text().startswith('0/')
    assert ''.join(completed)==text
    assert not errors,errors
    print(mode,length,'chars, old/new plans',old,planned,'actual mock calls',len(calls),'saved lengths',list(map(len,completed)),flush=True)
    context.close()


def run_cloud(browser, url, mode):
    context = browser.new_context(viewport={'width':360,'height':779},is_mobile=True,
                                  has_touch=True,service_workers='block')
    page=context.new_page()
    page.set_default_timeout(12000)
    errors, calls, complete=[], [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    page.add_init_script("""localStorage.setItem('growread-device-cloud-tts-key','mock-cloud-only');
        const now=Date.now;
        Date.now=()=>now()+Number(localStorage.getItem('simTime')||0);""")

    def route(r):
        if not r.request.url.startswith(url+'/'):
            return r.abort()
        if r.request.url != url+'/api/tts':
            return r.continue_()
        body=r.request.post_data_json
        assert body['key']=='mock-cloud-only' and body['model']=='google-cloud-tts'
        assert len(body['text'].encode())<=5000
        calls.append(body['text'])
        page.evaluate("localStorage.simTime=Number(localStorage.simTime||0)+1100")
        if mode=='size' and len(calls)==1:
            return r.fulfill(status=413,json={'error':'Quá dài'})
        if mode=='quota' and len(calls)==2:
            return r.fulfill(status=429,json={'error':'Hạn mức','retryAfterSeconds':60})
        complete.append(body['text'])
        return r.fulfill(status=200,content_type='audio/wav',body=sound(len(complete)))

    page.route('**/*',route)
    text,doc=document(15600)
    page.goto(url)
    page.locator('#file').set_input_files(doc)
    page.locator('.bookopen').first.click()
    page.locator('#tabcloud').click()
    expect(page.locator('#cloudmode')).to_have_value('fast')
    expected=page.locator('.segment').count()
    if mode=='serial':
        page.select_option('#cloudmode','serial')
    if mode=='queue':
        page.locator('#queuecurrent').click()
        page.locator('#back').click()
        page.locator('#navqueue').click()
        page.locator('#queuestart').click()
        expect(page.locator('#queuestatus')).to_contain_text('Đã xử lý danh sách',timeout=30000)
        assert page.evaluate("JSON.parse(localStorage.getItem('growread-queue'))[0].state")=='complete'
    else:
        page.locator('#make').click()
        if mode=='quota':
            expect(page.locator('#status')).to_contain_text('Đã tạm dừng')
            page.evaluate("localStorage.simTime=Number(localStorage.simTime)+70000")
            page.reload()
            page.locator('#recentopen').click()
            page.locator('#resumejob').click()
        expect(page.locator('#status')).to_contain_text('Hoàn thành',timeout=30000)
        expect(page.locator('#geminiprogress')).to_contain_text('0/')
        expect(page.locator('#cloudestimate')).to_contain_text('Đủ âm thanh')
        page.select_option('#cloudmode','single')
        expect(page.locator('#make')).to_be_disabled()
    if mode in ('serial','queue'):
        assert len(calls)==expected
    if mode!='queue':
        # A size rejection can cause a later range to be stored first. Check
        # the actual export order, including number of samples in the WAV.
        page.locator('.exportdetails summary').click()
        with page.expect_download() as ev:
            page.locator('#export').click()
        with wave.open(str(ev.value.path()),'rb') as wav:
            assert wav.getnframes()==24000*len(complete)
            indices=[wav.readframes(24000)[0]-1 for _ in complete]
            assert sorted(indices)==list(range(len(complete)))
            assert ''.join(complete[i] for i in indices)==text
    else:
        assert ''.join(complete)==text
    assert not errors,errors
    print('Cloud',mode,len(text),'characters',len(calls),'mock requests',flush=True)
    context.close()


if __name__ == '__main__':
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
    server=subprocess.Popen(['node','scripts/dev-local.mjs'],cwd=Path(__file__).resolve().parents[1],
                            env={**os.environ,'PORT':str(port)},stdout=subprocess.DEVNULL)
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
            for length,mode in [(25000,'normal'),(35000,'normal'),(16000,'quota'),(12500,'size'),
                                (9000,'timeout'),(25000,'queue'),(20000,'legacy')]:
                run(browser,f'http://127.0.0.1:{port}',length,mode)
            for mode in ('quota','size','serial','queue'):
                run_cloud(browser,f'http://127.0.0.1:{port}',mode)
            browser.close()
    finally:
        server.terminate()
        server.wait()
