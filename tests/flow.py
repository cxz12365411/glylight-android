"""End-to-end browser integration of bundled offline assets and a synthetic calibration.
Usage: python tests/flow.py [output directory]; requires playwright, a local Chrome and openpyxl.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os, tempfile, sys, json, zipfile, io, math, shutil
import openpyxl
ROOT=Path(__file__).resolve().parents[1]
samples=ROOT/'tests'/'samples'
out=Path(sys.argv[1]) if len(sys.argv)>1 else Path(tempfile.mkdtemp())
out.mkdir(exist_ok=True,parents=True)
def check():
 with sync_playwright() as p:
  exe=os.environ.get('CHROME_PATH') or shutil.which('google-chrome') or shutil.which('chromium') or '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  browser=p.chromium.launch(executable_path=exe, headless=True)
  pg=browser.new_page(viewport={'width':393,'height':852},device_scale_factor=1.5,is_mobile=True,has_touch=True,accept_downloads=True)
  pg.set_default_timeout(5500)
  errors=[]
  pg.on('pageerror',lambda e:errors.append(str(e)))
  def click(a): pg.locator('button[data-a="'+a+'"]').first.click()
  def go(page):pg.wait_for_function("name=>document.querySelector('#app') && window.eval===eval && document.getElementById('wait').hidden && page===name",arg=page)
  def shot(n):
   pg.wait_for_timeout(80)
   assert pg.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"),n
   pg.screenshot(path=str(out/(n+'.png')))
  def photo(i,standard=False):
   if standard:click('addStd')
   with pg.expect_file_chooser() as fc:click('importStd' if standard else 'album')
   fc.value.set_files(str(next(samples.glob(f'{i:02d}_*.png'))))
   go('edit');pg.locator('#zones button').first.wait_for()
   return pg.evaluate('measurement().g')
  try:
   pg.goto((ROOT/'app/src/main/assets/index.html').as_uri())
   pg.locator('button[data-u=classic]').first.click();go('home');shot('home')
   click('demo');click('simulate');go('edit')
   assert pg.evaluate('measurement().g')==145
   shot('demo');click('rect');click('saveRead');go('detail')
   click('home');click('lab');go('home')
   click('cal');go('cal')
   for i,k,g in [(1,100,200),(2,1000,149),(3,1000,151),(4,10000,100)]:
    assert photo(i,True)==g
    pg.locator('#known').fill(str(k))
    if i==3:
     pg.locator('#sample').fill('STD02');pg.locator('#repeat').fill('2')
    pg.locator('#attest').check();click('saveRead');go('cal')
   shot('fit')
   click('saveCurve');click('commitCurve');go('home')
   c=pg.evaluate('current()')
   assert c['a']==-50 and c['b']==300 and c['r2']==1 and c['points'][1]['n']==2,c
   print('curve',c['a'],c['b'],c['r2'],c['points'])
   assert photo(5)==125;shot('sample')
   assert math.isclose(pg.evaluate("measurement().concentration"),10**3.5)
   pg.locator('#attest').check();click('saveRead');go('detail');shot('result')
   click('home');go('home')
   assert photo(5)==125
   pg.locator('#sample').fill('S01');pg.locator('#repeat').fill('2')
   pg.locator('#attest').check();click('saveRead')
   pg.locator('#toast').filter(has_text='同一原图').wait_for(state='visible')
   assert pg.evaluate("records.length")==6
   click('back');click('discard');go('home')
   print('PASS: duplicate image is ineligible as an independent replicate')
   assert photo(6)==80
   assert pg.evaluate("measurement().status")=='above' and pg.evaluate('measurement().concentration') is None
   pg.locator('#attest').check();click('saveRead');go('detail')
   click('home');pg.reload();go('home')
   assert pg.evaluate("records.length")==7
   assert pg.evaluate("current().id")==c['id']
   # Export the single-version dataset before testing that history keeps both versions.
   click('hist');go('hist');click('export')
   with pg.expect_download(timeout=15000) as first: click('zip')
   first.value.save_as(str(out/'single.zip'))
   click('home');go('home')
   click('cal');click('saveCurve');click('commitCurve');go('home')
   assert pg.evaluate('curves.length')==2
   assert pg.evaluate('current().id')!=c['id']
   click('hist');go('hist');shot('history')
   for mode in ['xlsx','zip']:
    click('export')
    with pg.expect_download(timeout=15000) as down: click(mode)
    down.value.save_as(str(out/('test.'+mode)))
   with zipfile.ZipFile(out/'test.zip') as z:
    assert not z.testzip()
    assert len(z.namelist())==7,z.namelist()
    assert {z.read(k) for k in z.namelist() if k.startswith('photos/')}=={k.read_bytes() for k in samples.glob('*.png')}
    wb=openpyxl.load_workbook(io.BytesIO(z.read('GlyLight.xlsx')),data_only=True)
   wb2=openpyxl.load_workbook(out/'test.xlsx',data_only=True)
   assert len(wb2.worksheets)==len(wb.worksheets)==4
   rows=lambda i:[r for r in list(wb.worksheets[i].values)[3:] if r[0] is not None]
   assert len(rows(0))==2 and len(rows(1))==18 and len(rows(3))==2
   s=next(r for r in rows(0) if r[0]=='S01')
   assert s[3]==125 and math.isclose(s[4],10**3.5,rel_tol=1e-10) and s[7]==c['id'],s
   assert next(r for r in rows(0) if r[0]=='S02')[4] is None
   for w in [320,360,430,600]:
    pg.set_viewport_size({'width':w,'height':760})
    click('home');shot('w'+str(w))
   print('PASS: demo isolation, 4 standards, 2 samples, 2 curve versions, export with original images, history after reload, narrow/wide screens.')
   assert not errors,errors
  except Exception:
   print(errors,pg.locator('body').inner_text()[-650:])
   pg.screenshot(path=str(out/'failure.png'))
   raise
  finally: browser.close()
if __name__=='__main__':check()

