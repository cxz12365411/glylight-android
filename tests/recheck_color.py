"""Independent HSV and D65 Lab / CIEDE2000 verification with Python and Little CMS 2.
Pass a ZIP exported from the general workspace. stdout includes no folder or photo names.
The companion recheck_tubes.py independently verifies the source pixels of the five-tube photo.
"""
import argparse
import ctypes as c
from ctypes.util import find_library
import colorsys
from pathlib import Path
from zipfile import ZipFile
import io
import math
import json
from PIL import ImageCms
from openpyxl import load_workbook

def engine():
    folder = Path(ImageCms.__file__).resolve().parent
    for p in [*folder.glob('.dylibs/*lcms2*'), *(folder.parent/'pillow.libs').glob('*lcms2*'),
              *folder.glob('_imagingcms*.so'), find_library("lcms2")]:
        if not p:
            continue
        try:
            lib = c.CDLL(str(p))
            lib.cmsXYZ2Lab.argtypes=[c.c_void_p,c.c_void_p,c.c_void_p]
            lib.cmsXYZ2Lab.restype=None
            lib.cmsCIE2000DeltaE.argtypes=[c.c_void_p,c.c_void_p,c.c_double,c.c_double,c.c_double]
            lib.cmsCIE2000DeltaE.restype=c.c_double
            lib.cmsDeltaE.argtypes=[c.c_void_p,c.c_void_p]
            lib.cmsDeltaE.restype=c.c_double
            return lib
        except (OSError,AttributeError):
            pass
    raise SystemExit("Install Little CMS 2 or use a Pillow wheel with a shared Little CMS library.")

V=c.c_double*3
LIB=engine()
def convert(rgb):
    r,g,b=[(u/12.92 if u<=.04045 else ((u+.055)/1.055)**2.4) for u in (a/255 for a in rgb)]
    xyz=V(.4124564*r+.3575761*g+.1804375*b,
          .2126729*r+.7151522*g+.0721750*b,
          .0193339*r+.1191920*g+.9503041*b)
    lab=V()
    LIB.cmsXYZ2Lab(V(.95047,1.0000001,1.08883),lab,xyz)
    return lab

def check(path):
    with ZipFile(path) as z:
        data=json.loads(z.read('project.json'))
        wb=load_workbook(io.BytesIO(z.read('GlyLight.xlsx')),read_only=True,data_only=True)
        table={r[1]:r for r in wb['颜色与色差'].iter_rows(min_row=4,values_only=True) if r[0]}
    errors=[]
    def eq(x,y):
        if x is None and y is None:
            return
        assert x is not None and y is not None and abs(x-y)<1e-7,(x,y)
        errors.append(abs(x-y))
    refs={r['photo']:r for r in data['records'] if r['tube']==1}
    def labof(r):
        return convert([r['sig']['vals'][k] for k in 'rgb'])
    valid=0
    for r in data['records']:
        sig=r['sig']
        if sig['issues']['l']:
            continue
        t=table[r['id']]
        lab=labof(r)
        for i,key in enumerate(('l','a','bb')):
            eq(sig['vals'][key],lab[i])
            eq(t[16+i],lab[i])
        h,s,v=colorsys.rgb_to_hsv(*[sig['vals'][k]/255 for k in 'rgb'])
        eq(t[13],h*360 if s>1e-12 else None)
        eq(t[14],s*100);eq(t[15],v*100)
        if sig.get('anchorRGB'):
            ref=convert(sig['anchorRGB'])
            d=LIB.cmsCIE2000DeltaE(ref,lab,1,1,1)
            eq(sig['vals']['de'],d);eq(t[20],d);eq(t[21],LIB.cmsDeltaE(ref,lab))
        first=refs.get(r['photo'])
        if first and not first['sig']['issues']['l']:
            eq(t[22],LIB.cmsCIE2000DeltaE(labof(first),lab,1,1,1))
        valid+=1
    assert valid>0
    print("PASS Little CMS 2 and colorsys, checked",valid,"rows,",len(errors),
          "numeric comparisons, maximum absolute difference",max(errors))

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archives',nargs='+',type=Path)
    for path in parser.parse_args().archives:
        check(path)

