"""Offline end-to-end checks: in-app simulated card, matched background,
multiple images, reference transfer, spectral QA guard rails and workbook parity.
Includes no user data. Run python tests/color_flow.py --out ./checks
"""
from pathlib import Path
from math import isclose
import argparse
import colorsys
from studio_flow import ROOT, studio, wait, act, save, curve, dump, shot

def go(p,action,key=None):
    query=f'[data-ct="{action}"]'
    if key is not None:
        query+=f'[data-id="{key}"]'
    p.locator(query+':visible').first.click()
    wait(p)

def spot(p,x,y):
    go(p,'fit')
    p.locator('#ct-cv').scroll_into_view_if_needed()
    p.wait_for_timeout(80)
    rect=p.locator('#ct-cv').bounding_box()
    scale=min(rect['width']/960,rect['height']/620)
    px=rect['x']+rect['width']/2+(x+0.5-480)*scale
    py=rect['y']+rect['height']/2+(y+0.5-310)*scale
    p.mouse.click(px,py)
    return p.inner_text('#ct-spot')

def center(p,q):
    p.locator(q).evaluate("e=>e.scrollIntoView({block:'center'})")
    p.wait_for_timeout(120)

def check(p,msg):
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),msg
    assert p.evaluate("""()=>Array.from(document.querySelectorAll('#ct-sheet,.ct-dialog')).every(e=>e.scrollWidth<=e.clientWidth+2)"""),msg

def rows(wb,title):
    return [r for r in wb[title].iter_rows(min_row=4,values_only=True) if r[0]]

def main(app,out):
    out.mkdir(exist_ok=True,parents=True)
    with studio(app,out) as pg:
        act(pg,'practice')
        act(pg,'kit','standard')
        wait(pg,'#u-cv')
        assert pg.input_value('#u-count')=='5'
        pos=pg.inner_text('#u-at')
        act(pg,'colors')
        pg.select_option('#ct-size','1')
        assert '#787D86' in spot(pg,570,32), pg.inner_text('#ct-spot')
        before=pg.inner_text('#ct-xy')
        go(pg,'step','3')
        assert pg.inner_text('#ct-xy')!=before
        go(pg,'pin')
        assert pg.input_value('#ct-refhex')=='#787D86'
        pg.click('#overlay [aria-label="关闭"]')
        assert pos==pg.inner_text('#u-at')
        assert '未固定参照' in pg.inner_text('#u-handling')
        act(pg,'colors')
        go(pg,'section','dark')
        go(pg,'dark')
        assert pg.locator('[data-ct=apply]').is_disabled()
        assert '重叠' in pg.inner_text('#ct-summary')
        go(pg,'undark')
        go(pg,'section','card')
        assert '#787D86' in spot(pg,570,32)
        pg.fill('#ct-target','#808080')
        go(pg,'patch')
        assert '灰卡增益' in pg.inner_text('#ct-summary')
        assert '#C8AD61' in spot(pg,810,32)
        pg.fill('#ct-target','#D5B15C')
        go(pg,'hold')
        assert '1 块仅核验' in pg.inner_text('#ct-summary')
        go(pg,'apply')
        assert '灰卡增益' in pg.inner_text('#u-handling')
        assert '处理后 RGB' in pg.inner_text('#u-color')
        act(pg,'colors')
        go(pg,'clear')
        pg.fill('#ct-refhex','#143650')
        go(pg,'setref')
        go(pg,'section','card')
        go(pg,'demo')
        assert '多色卡矩阵' in pg.inner_text('#ct-summary')
        assert pg.locator('.ct-patch').count()==5
        for w,h in ((320,640),(360,790),(412,890),(820,830),(392,855)):
            pg.set_viewport_size({'width':w,'height':h})
            pg.wait_for_timeout(90)
            check(pg,('card',w,h))
        pg.locator('#ct-sheet').evaluate('el=>el.scrollTop=0')
        shot(pg,out,'demo-card',False)
        pg.locator('#ct-summary summary').click()
        center(pg,'#ct-summary')
        shot(pg,out,'matrix',False)
        go(pg,'section','dark')
        assert '#08121B' in spot(pg,192,315), pg.inner_text('#ct-spot')
        go(pg,'dark')
        assert '扣背景' in pg.inner_text('#ct-summary')
        center(pg,'#ct-dark')
        shot(pg,out,'bg',False)
        go(pg,'apply')
        assert '原图 RGB' in pg.inner_text('#u-color')
        pg.click('.ct-strip-grid button:nth-child(2)')
        assert '2 号' in pg.inner_text('#u-at')
        pg.select_option('#u-metric','de')
        act(pg,'probe')
        assert '9 / 9' in pg.inner_text('#u-probe')
        center(pg,'#u-color')
        shot(pg,out,'color',False)
        save(pg)
        wait(pg,'#u-fitcard')
        assert '至少需要两张' in pg.inner_text('#u-selected')
        act(pg,'start')
        act(pg,'kit','standard')
        wait(pg,'#u-cv')
        assert '校正方式不一致' in pg.inner_text('#u-problem')
        assert pg.locator('[data-u=save]').is_disabled()
        act(pg,'colors')
        go(pg,'restore')
        go(pg,'apply')
        save(pg)
        wait(pg,'#u-fitcard')
        act(pg,'cvMode','byPhoto')
        act(pg,'selectFit','g-lin')
        assert '逐图回算' in pg.inner_text('#u-selected')
        act(pg,'cvMode','inside')
        assert '整图内点 MAPE' in pg.inner_text('#u-selected')
        pg.locator('#u-fitcard').evaluate("el=>el.scrollIntoView({block:'start'})")
        shot(pg,out,'scores',False)
        center(pg,'#u-selected .ct-ranked')
        shot(pg,out,'group',False)
        curve(pg,'多色卡加扣背景 · 模拟练习')
        act(pg,'kit','qc')
        wait(pg,'#u-cv')
        assert pg.locator('[data-u=save]').is_disabled()
        act(pg,'colors')
        go(pg,'restore')
        go(pg,'apply')
        save(pg)
        wait(pg,'[data-u=export]')
        act(pg,'back')
        act(pg,'history')
        data,wb=dump(pg,out/'color.zip')
        assert len(data['records'])==11
        assert data['project']['practice']
        assert not any('shot' in n for n in data['project'])
        assert len(rows(wb,'颜色与色差'))==11
        assert len(rows(wb,'参照与校正'))==18
        assert len(rows(wb,'整图留出'))==10
        assert len(rows(wb,'拍摄条件'))==3
        assert len(rows(wb,'模型比较'))==24
        assert data['curves'][0]['byPhoto']['photos']==2
        assert data['curves'][0]['byPhoto']['n']+data['curves'][0]['byPhoto']['failed']==10
        assert data['curves'][0]['byPhoto']['failed']==2
        assert data['curves'][0]['byPhoto']['mape'] is None
        assert data['curves'][0]['byPhoto']['inside']['n']==6
        assert sum(r[-1]=='是' for r in rows(wb,'整图留出'))==6
        assert isclose(rows(wb,'曲线版本')[0][-3],data['curves'][0]['byPhoto']['inside']['mape']/100,abs_tol=1e-10)
        colors={r[1]:r for r in rows(wb,'颜色与色差')}
        for r in data['records']:
            assert r['recipe']['model']=='matrix'
            assert r['recipe']['dark']['zone']['r']==8
            hold=r['recipe']['patches'][-1]
            assert hold['hold'] and hold['after']<hold['before']
            assert r['sig']['anchor']=='#143650'
            s=r['sig']['vals']
            h,sat,v=colorsys.rgb_to_hsv(*[s[k]/255 for k in 'rgb'])
            c=colors[r['id']]
            for n,y in ((13,h*360),(14,sat*100),(15,v*100),(16,s['l']),(17,s['a']),(18,s['bb']),(20,s['de']),(21,r['sig']['color']['de76'])):
                assert isclose(c[n],y,abs_tol=1e-9),(c[n],y,n)
            assert r['rawSig']['vals']['g']!=s['g']
            if r['kind']=='qc':
                assert abs(r['result']['c']-10)<.2
        print('PASS single pixel, gray card, 4 + 1 matrix, subtraction, group folds, matching QC, 12 sheets.')
        print('Example validation swatch delta E00',hold['before'],hold['after'])
        print('Sheets',wb.sheetnames)
        pg.reload()
        wait(pg,'[data-u=version]')
        act(pg,'history')
        act(pg,'photo')
        wait(pg,'.ct-inspect')
        assert '多色卡矩阵' in pg.inner_text('#app')
        print('PASS restored image and correction metadata after reload.')
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--app',type=Path,default=ROOT/'app/src/main/assets/index.html')
    p.add_argument('--out',type=Path,default=ROOT/'build/color-checks')
    args=p.parse_args()
    main(args.app,args.out)
