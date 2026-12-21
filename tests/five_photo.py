"""UI replay of the specific five-tube photograph delivered separately.
The photo and reference values are NOT packaged in the Android application.
"""
import sys
from pathlib import Path
import zipfile
import math
from studio_flow import studio, act, wait, shot, curve, save, dump

def replay(app, image, out):
    out.mkdir(parents=True, exist_ok=True)
    with studio(app, out) as pg:
        with pg.expect_file_chooser() as fc:
            act(pg, 'import')
        fc.value.set_files(image)
        wait(pg,'#u-cv')
        assert pg.input_value('#u-count')=='5'
        for i, dx in enumerate([1,1,1,2,0]):
            act(pg, 'focus', i)
            for _ in range(dx):
                act(pg, 'move', '0')
            assert str([68,197,326,439,572][i])+', 306' in pg.inner_text('#u-at')
        act(pg,'focus',0)
        act(pg,'colors')
        pg.click('[data-ct=tube]')
        # Reaffirming the displayed HEX must not strip precision or the provenance of a reference.
        pg.click('[data-ct=setref]')
        pg.click('[data-ct=apply]')
        pg.locator('details.u-math summary').click()
        print(pg.inner_text('#u-at'),pg.inner_text('#u-calc')[:225])
        assert '52456' in pg.inner_text('#u-calc')
        act(pg,'focus',1)
        assert '52604' in pg.inner_text('#u-calc')
        assert '4.878' in pg.inner_text('#u-color')
        shot(pg,out,'real-sample')
        pg.locator('#u-color').evaluate('el=>el.scrollIntoView({block:"center"})')
        shot(pg,out,'real-delta',False)
        for width in [320,360,412,768,1024,392]:
            pg.set_viewport_size({'width':width,'height':853})
            pg.wait_for_timeout(50)
            assert pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),width
        act(pg,'probe')
        wait(pg,'.u-probe-body')
        pg.select_option('#u-all','standard')
        pg.fill('#u-knowns','0.2/2.5/5/15/20')
        act(pg,'applyList')
        pg.fill('#u-note','沿用原图五管下段三圆取样。浓度为用户提供的标称值，非反算。第 1 管仅作比色参照，不是空白。无已知色卡和匹配背景，未作校正。单张合成图，不作方法验证。')
        for j in range(5):
            pg.fill(f'[data-tube="{j}"][data-field="sample"]', f'T0{j+1}')
        save(pg)
        wait(pg,'#u-fitcard')
        act(pg,'selectFit','de-lin')
        assert '未计入留出评分' in pg.inner_text('#u-selected')
        act(pg,'selectFit','gb-lin')
        pg.locator('#u-selected').evaluate('el=>el.scrollIntoView({block:"start"})')
        shot(pg,out,'real-gb',False)
        curve(pg,'五管单图探索 · G/B 线性 · 仅供复核','gb-lin')
        act(pg,'history')
        study,book=dump(pg,out/'five.zip')
        r=sorted(study['records'],key=lambda v:v['tube'])
        assert len(r)==5 and all(v['result']['c'] is None for v in r)
        assert all(v['recipe']['model']=='none' and not v['recipe']['dark'] for v in r)
        assert math.isclose(r[0]['sig']['vals']['de'],0,abs_tol=1e-10)
        assert study['curves'][0]['byPhoto']['n']==0
        for a in r:
            print(a['known'],a['sig']['color'])
        with zipfile.ZipFile(out/'five.zip') as z:
            assert z.read(r[0]['file'])==image.read_bytes()
            (out/'five.xlsx').write_bytes(z.read('GlyLight.xlsx'))
        print('PASS original bytes, anchors, masks, five standards and no false estimates')
if __name__=='__main__':
    if len(sys.argv)!=4:
        sys.exit("python tests/five_photo.py app.html reference.jpg out")
    replay(*map(Path,sys.argv[1:]))
