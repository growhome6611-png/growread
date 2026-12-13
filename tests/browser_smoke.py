from playwright.sync_api import sync_playwright
from pathlib import Path
from tempfile import TemporaryDirectory
import zipfile, subprocess, time, wave, io
with TemporaryDirectory() as d:
 p=Path(d)
 with zipfile.ZipFile(p/'sample.docx','w',zipfile.ZIP_DEFLATED) as z:
  z.writestr('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Chương 1</w:t></w:r></w:p><w:p><w:r><w:t>Đây là sách Word.</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Chương 2</w:t></w:r></w:p><w:p><w:r><w:t>Nội dung thứ hai.</w:t></w:r></w:p></w:body></w:document>')
 with zipfile.ZipFile(p/'sample.epub','w',zipfile.ZIP_DEFLATED) as z:
  z.writestr('META-INF/container.xml','<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>')
  z.writestr('OEBPS/content.opf','<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Sách EPUB mẫu</dc:title></metadata><manifest><item id="c1" href="a.xhtml"/><item id="c2" href="b.xhtml"/></manifest><spine><itemref idref="c2"/><itemref idref="c1"/></spine></package>')
  z.writestr('OEBPS/a.xhtml','<html><body><h1>Phần A</h1><p>Văn bản A</p></body></html>');z.writestr('OEBPS/b.xhtml','<html><body><h1>Phần B</h1><p>Văn bản B</p></body></html>')
 proc=subprocess.Popen(['node','server.mjs'],stdout=subprocess.DEVNULL)
 try:
  time.sleep(.4)
  with sync_playwright() as pw:
   browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);ctx=browser.new_context(viewport={'width':390,'height':844},accept_downloads=True);page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept());page.goto('http://127.0.0.1:3000');page.locator('#file').set_input_files([str(p/'sample.docx'),str(p/'sample.epub')]);page.get_by_text('Sách EPUB mẫu',exact=True).wait_for();page.get_by_text('sample',exact=True).click();assert 'Đây là sách Word.' in page.locator('#text').inner_text();assert page.locator('#chapters option').count()==2;page.locator('#back').click();page.get_by_text('Sách EPUB mẫu',exact=True).click();assert 'Văn bản B' in page.locator('#text').inner_text();page.locator('#bookmark').click();page.locator('#note').click();page.locator('#notetext').fill('Ghi chú kiểm thử');page.locator('#notedialog button[value=save]').click();page.locator('#marks').click();assert 'Ghi chú kiểm thử' in page.locator('#marklist').inner_text();page.locator('#markdialog button[value=close]').click();page.locator('#sleep').select_option('15');assert ':' in page.locator('#sleepstatus').inner_text();page.locator('#tablisten').click();buf=io.BytesIO();w=wave.open(buf,'wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(24000);w.writeframes(b'\0\0'*24000);w.close();page.route('**/api/tts',lambda r:r.fulfill(status=200,content_type='audio/wav',body=buf.getvalue()));page.locator('#make').click();page.get_by_text('Hoàn thành 1 đoạn mới.').wait_for();assert '1/1' in page.locator('#audioinfo').inner_text();with_download=page.expect_download();
   with with_download as dload:page.locator('#export').click()
   assert dload.value.suggested_filename.endswith('.wav');page.locator('#back').click();page.reload();page.get_by_text('Sách EPUB mẫu',exact=True).click();page.locator('#tablisten').click();assert '1/1' in page.locator('#audioinfo').inner_text();assert not errors,errors;page.screenshot(path='/mnt/data/growread-preview.png');print('Browser smoke: DOCX, EPUB spine, mocked TTS, WAV export and persistent cache passed.');browser.close()
 finally:proc.terminate();proc.wait()
