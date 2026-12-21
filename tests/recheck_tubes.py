"""Reproduce the five-tube example using Pillow, Python's statistics module and openpyxl.
This script reads the image in the exported ZIP. No application JS is used.
It tests a known reading layout and its G/B curve, not analytical method accuracy.
"""
import argparse
import hashlib
import io
import json
import math
from pathlib import Path
from statistics import fmean, linear_regression, correlation
from zipfile import ZipFile
from PIL import Image, ImageOps
from openpyxl import load_workbook


def same(a, b):
    if not math.isclose(a, b, abs_tol=1e-10, rel_tol=1e-11):
        raise ValueError(f"Mismatch {a} vs {b}")


def linear(code):
    x = code / 255
    return x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055)**2.4


def mask(img, roi, dx, dy):
    w, h = roi['w'], roi['h']
    assert w == h and w % 2 == 1
    x0, y0 = roi['x'] + dx, roi['y'] + dy
    for y in range(h):
        for x in range(w):
            if (x + .5 - w / 2)**2 + (y + .5 - h / 2)**2 <= (w / 2)**2:
                px, py = x0 + x, y0 + y
                assert 0 <= px < img.width and 0 <= py < img.height
                rgb = img.getpixel((px, py))
                r, g, b = map(linear, rgb)
                yield (px, py, *rgb, r, g, b, .2126 * r + .7152 * g + .0722 * b)


def means(pixels):
    r, g, b = [fmean(px[i] for px in pixels) for i in (2, 3, 4)]
    return dict(r=r, g=g, b=b, Y=fmean(px[8] for px in pixels), gb=g/b, bg=b/g)


def workbook_rows(book, name):
    return [r for r in book[name].iter_rows(min_row=4, values_only=True) if r[0] is not None]


def verify(archive, formula=None):
    with ZipFile(archive) as z:
        assert z.testzip() is None
        study = json.loads(z.read("project.json"))
        rows = sorted(study["records"], key=lambda r:r["tube"])
        assert len(rows)==5 and len({r["file"] for r in rows}) == 1
        data = z.read(rows[0]['file'])
        book = load_workbook(io.BytesIO(z.read("GlyLight.xlsx")), data_only=True, read_only=True)
    digest = hashlib.sha256(data).hexdigest()
    assert {r["hash"] for r in rows} == {digest}
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
    print("Image", im.size, digest)
    tabs = {r[16]:r for r in workbook_rows(book,"逐管读数")}
    rois = {(r[1],r[2]):r for r in workbook_rows(book,"选区像素")}
    assert len(rois)==15 and len(tabs)==5 and len(book.sheetnames) in (8,12)
    px_all, signal, xs = [], [], []
    for r in rows:
        rid, k = r["id"], r["tube"]
        assert r["kind"]=="standard" and r["result"]["c"] is None
        assert tabs[rid][3] is None and tabs[rid][2] == r["known"]
        masks = r["rois"]
        assert len(masks)==3
        for j,roi in enumerate(masks,1):
            px=list(mask(im,roi,0,0))
            assert len(px) == roi["n"] == 137
            row=rois[(rid,j)]
            assert row[3:7]==(roi["x"],roi["y"],roi["w"],len(px))
            for idx,key in enumerate(("r","g","b","Y")):
                value=means(px)[key]
                same(value, roi[key])
                same(value, row[7+idx])
                same(value*len(px), row[19+idx])
            px_all.extend((k,j,*p) for p in px)
        values=means([p[2:] for p in px_all if p[0]==k])
        for i,key in enumerate(("gb","g","b","r","Y","bg"),5):
            same(values[key],r["sig"]["vals"][key])
            same(values[key],tabs[rid][i])
        probe=r["perturb"]
        assert {(q["dx"],q["dy"]) for q in probe["samples"]} == {(x,y) for x in (-2,0,2) for y in (-2,0,2)}
        stats=[]
        for q in probe["samples"]:
            calc=means([px for a in masks for px in mask(im,a,q["dx"],q["dy"])])
            for key in calc:
                same(calc[key], q["vals"][key])
            stats.append(calc)
        for key in values:
            bounds=probe["summary"][key]
            assert bounds["n"]==9
            same(bounds["lo"],min(s[key] for s in stats))
            same(bounds["hi"],max(s[key] for s in stats))
        same(probe["summary"]["gb"]["lo"],tabs[rid][25])
        same(probe["summary"]["gb"]["hi"],tabs[rid][26])
        assert tabs[rid][27]==9
        print(f"{k} C={r['known']:5}   G={values['g']:.6f}  B={values['b']:.6f}  Y={values['Y']:.8f}  G/B={values['gb']:.8f}")
        signal.append(values)
        xs.append(r["known"])
    assert len(px_all) == len({(p[2],p[3]) for p in px_all}) == 2055
    ys=[t["gb"] for t in signal]
    f=study["curves"][0]
    assert len(study["curves"])==1 and f["metric"]=="gb" and f["model"]=="lin"
    slope, intercept=linear_regression(xs,ys)
    r2=correlation(xs,ys)**2
    version=workbook_rows(book,"曲线版本")[0]
    for v,k,col in [(slope,'a',3),(intercept,'b',4),(r2,'r2',5)]:
        same(v,f[k])
        same(v,version[col])
    assert f["nImages"]==1 and f["limits"]["loq"] is None
    print(f"G/B = {slope:.9f} * C + {intercept:.9f}, R2={r2:.8f}")
    errors=[]
    residuals=workbook_rows(book,"标定残差")
    for i, p in enumerate(f["points"]):
        same(p['c'],xs[i])
        same(p['residual'],ys[i]-(slope*xs[i]+intercept))
        same(p['residual'],residuals[i][7])
        if 0<i<len(xs)-1:
            a,b=linear_regression(xs[:i]+xs[i+1:],ys[:i]+ys[i+1:])
            estimate=(ys[i]-b)/a
            error=100*(estimate-xs[i])/xs[i]
            same(estimate,p["held"])
            same(error,p["errPct"])
            same(estimate,residuals[i][8])
            same(error/100,residuals[i][9])
            errors.append(abs(error))
            print(f"Held out C={xs[i]} -> {estimate:.6f}, {error:+.3f}%")
    same(fmean(errors),f["validation"]["mape"])
    same(fmean(errors)/100,version[9])
    if formula:
        independent=load_workbook(formula, data_only=True, read_only=True)
        px_sheet=list(independent['原始像素'].iter_rows(min_row=2,max_col=11,values_only=True))
        assert len(px_all)==len(px_sheet)
        for a,b in zip(px_all,px_sheet):
            assert a[:7]==b[:7],(a,b)
            for u,v in zip(a[7:],b[7:]):
                same(u,v)
        for i,row in enumerate(independent['五管复算'].iter_rows(min_row=6,max_row=10,values_only=True)):
            assert row[1]==xs[i] and row[2]==411
            for j,key in enumerate(('r','g','b','gb','Y'),4):
                same(row[j],signal[i][key])
        print('PASS companion workbook: original 2055 pixels, sRGB linearization, Y and channel averages')
    print("PASS 5 tubes, 15 masks, 45 positions, XLSX, project JSON and independent regression")
    return signal


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive",type=Path,help="Single-photo five-tube example ZIP exported by GlyLight")
    parser.add_argument("--formula",type=Path,help="Optional companion workbook with all individual pixels")
    args=parser.parse_args()
    verify(args.archive,args.formula)
