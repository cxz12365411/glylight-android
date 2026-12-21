"""GlyLight ROI regression suite. Requires Python, Pillow, Playwright and Chrome."""
import base64
import io
import os
from pathlib import Path
import struct

from PIL import Image
from playwright.sync_api import sync_playwright


ASSETS = Path(__file__).resolve().parents[1] / 'app/src/main/assets'


def fixture(fmt='PNG', orientation=1, w=120, h=80, color=None):
    im = Image.new('RGBA' if color is not None and len(color) == 4 else 'RGB', (w, h), color)
    if color is None:
        im.putdata([pixel(x, y) for y in range(h) for x in range(w)])
    exif = Image.Exif()
    exif[274] = orientation
    out = io.BytesIO()
    im.save(out, format=fmt, exif=exif.tobytes(), quality=100, subsampling=0, lossless=True)
    return base64.b64encode(out.getvalue()).decode()


def pixel(x, y):
    return ((x * 2) % 254, 255 if (x + 3 * y) % 11 == 0 else y * 3 % 250, (x + y) % 252)


def expected(roi, orientation, w=120, h=80):
    values = []
    for j in range(roi['h']):
        for i in range(roi['w']):
            d = roi['w']
            if roi['shape'] == 'circle' and (2*i+1-d)**2 + (2*j+1-d)**2 > d**2:
                continue
            a, b = i + roi['x'], j + roi['y']
            x, y = [(a,b), (w-1-a,b), (w-1-a,h-1-b), (a,h-1-b), (b,a), (b,h-1-a),
                    (w-1-b,h-1-a), (w-1-b,a)][orientation-1]
            values.append(pixel(x, y))
    return {'r':sum(v[0] for v in values)/len(values), 'g':sum(v[1] for v in values)/len(values),
            'b':sum(v[2] for v in values)/len(values), 'sat':sum(v[1]==255 for v in values)/len(values),
            'n':len(values)}


def load(page, data, rois=None):
    return page.evaluate("""async ([encoded, rois]) => {
      const file = new Blob([Uint8Array.from(atob(encoded), c=>c.charCodeAt(0))]);
      try { await editor.load(file, rois); return state; }
      catch (e) { return String(e.message); }
    }""", [data, rois])


def check(state, orientation, fmt):
    assert isinstance(state, dict), state
    assert state['orientation'] == orientation, state
    assert (state['width'],state['height']) == ((120,80) if orientation < 5 else (80,120))
    for r in state['rois']:
        for key,v in expected(r, orientation).items():
            if fmt == 'JPEG' and key == 'sat':
                continue
            tol = 1.5 if fmt == 'JPEG' and key != 'n' else 1e-9
            assert abs(r[key]-v) < tol, (fmt,orientation,key,v,r)


def run():
    with sync_playwright() as p:
        executable = os.getenv('GL_CHROME')
        chrome = p.chromium.launch(executable_path=executable, headless=True,
                                   channel=None if executable else 'chrome')
        page = chrome.new_page(viewport={'width':360,'height':440},device_scale_factor=2,has_touch=True)
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.set_content('<body style="margin:0"><div id="target" style="width:360px;height:240px;"></div></body>')
        page.add_script_tag(path=str(ASSETS / 'roi.js'))
        page.evaluate('() => {window.editor = new RoiEditor(document.getElementById("target"), s=>window.state=s)}')
        for fmt in ['PNG','JPEG','WEBP']:
            for orientation in range(1,9):
                state = load(page,fixture(fmt,orientation))
                check(state,orientation,fmt)
                assert not state['transparent'] and not state['overlap']
                check(page.evaluate('()=>{editor.setShape("rect");return state}'),orientation,fmt)
                check(page.evaluate('()=>{editor.setShape("circle");editor.setSize(.19);return state}'),orientation,fmt)
                page.evaluate('()=>editor.setSize(.12)')
            print(fmt, 'EXIF 1..8 + RGB + mask geometry passed')
        data = fixture()
        original = load(page,data)
        page.evaluate('()=>editor.zoomBy(2)')
        assert page.evaluate('()=>state') == original
        page.evaluate('()=>editor.fit()')
        page.mouse.move(100,120)
        page.mouse.down()
        page.mouse.move(135,180,steps=4); page.mouse.up()
        move = page.evaluate('()=>state')
        assert move['rois'][0]['x'] == original['rois'][0]['x']+12, move
        assert move['rois'][0]['y'] == original['rois'][0]['y']+20, move
        check(move,1,'PNG')
        page.mouse.click(2,2)
        assert page.evaluate('()=>state.rois[0].x===0 && state.rois[0].y===0')
        page.mouse.click(260,120)
        assert page.evaluate('()=>state.active') == 2
        page.mouse.click(2,2)
        assert page.evaluate('()=>state.overlap')
        page.evaluate('()=>editor.reset()')
        assert page.evaluate('()=>state') == original
        page.locator('canvas').focus()
        page.keyboard.press('2')
        page.keyboard.press('ArrowDown')
        after = page.evaluate('()=>state')
        assert after['active']==1 and after['rois'][1]['y']==original['rois'][1]['y']+1
        assert load(page,data,after['rois'])['rois'] == after['rois']
        print('drag, tap, pan clamp, overlap, zoom/fit, reset, keyboard and restore passed')
        session=page.context.new_cdp_session(page)
        def touch(t,pts):
            session.send('Input.dispatchTouchEvent', {'type':t,'touchPoints':[dict(x=x,y=y,id=i) for i,(x,y) in enumerate(pts)]})
        touch('touchStart',[(120,120),(240,120)])
        touch('touchMove',[(50,120),(310,120)])
        touch('touchEnd',[])
        assert page.evaluate('()=>editor.zoom>1.8')
        assert page.evaluate('()=>state.rois')==after['rois']
        page.mouse.move(30,15)
        page.mouse.down()
        page.mouse.move(104,61,steps=5)
        page.mouse.up()
        assert page.evaluate('()=>editor.dx>40 && editor.dy>20')
        assert page.evaluate('()=>state.rois')==after['rois']
        print('pinch and pan preserved sampling geometry')
        cam = load(page,fixture('JPEG',6,4032,3024,(27,145,174)))
        assert cam['height']==4032 and cam['width']==3024 and cam['orientation']==6
        assert all(abs(r['g']-145)<=1 and r['n']>100000 for r in cam['rois'])
        print('12 MP EXIF 6 phone-size JPEG passed')
        big=load(page,fixture(w=2200,h=1600,color=(12,255,54)))
        big=page.evaluate('()=>{editor.setSize(.4);return state}')
        assert all(r['n']>300000 and r['sat']==1 and r['g']==255 and r['b']==54 for r in big['rois'])
        page.evaluate('()=>editor.setSize(.12)')
        assert load(page,fixture(color=(0,44,11,170)))['transparent']
        header=bytes.fromhex('89504e470d0a1a0a0000000d49484452')+struct.pack('>II',6000,5000)+bytes(9)
        assert '过大' in load(page,base64.b64encode(header).decode())
        assert '完整' in load(page,'QUJD')
        assert '不匹配' in load(page,data,after['rois'][:1])
        page.evaluate('()=>editor.destroy()')
        assert not page.locator('canvas').count()
        assert not errors,errors
        print('large tiled ROI + saturation + transparency + invalid inputs + cleanup passed')
        chrome.close()


if __name__ == '__main__':
    run()
