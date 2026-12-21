"""Independent five-tube colour check. Point this at the exported study ZIP.
Optionally pass a second, e.g. Android, export of the same JPG, ROIs and colour reference.
Uses the same low-level mask routine as recheck_tubes and Little CMS as an external oracle.
"""
from argparse import ArgumentParser
from itertools import product
from zipfile import ZipFile
import hashlib
import io
import json
from PIL import Image, ImageOps
from recheck_color import convert, LIB
from recheck_tubes import mask, means, same


def compare_pair(study, peer=None):
    with ZipFile(study) as z:
        rows=sorted(json.loads(z.read("project.json"))["records"], key=lambda r:r["tube"])
        assert len(rows)==5
        data=z.read(rows[0]["file"])
    digest=hashlib.sha256(data).hexdigest()
    assert all(r["hash"]==digest and not r["recipe"]["applied"] for r in rows)
    img=ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
    def de(a,b):
        return LIB.cmsCIE2000DeltaE(a,b,1.,1.,1.)
    def calc(row,dx,dy):
        m=means([p for roi in row["rois"] for p in mask(img,roi,dx,dy)])
        return convert([m[k] for k in "rgb"])
    ref=calc(rows[0],0,0)
    sites=[]
    for r in rows:
        readings={}
        samples=r["perturb"]["samples"]
        assert len(samples)==9
        for s in samples:
            pos=s["dx"],s["dy"]
            lab=calc(r,*pos)
            same(de(lab,ref), s["vals"]["de"])
            for j,k in enumerate(("l","a","bb")):
                same(lab[j],s["vals"][k])
            readings[pos]=lab
        assert set(readings)==set(product((-2,0,2), repeat=2))
        sites.append(readings)
        if r["tube"]<3:
            print("Tube",r["tube"],"ranges, fixed anchor")
            for k in ("g","b","gb","de"):
                values=[s["vals"][k] for s in samples]
                print(k, min(values),max(values))
    # Exhaust all 9 x 9 perturbations, without treating them as independent experiments.
    paired=[de(a,b) for a,b in product(sites[0].values(),sites[1].values())]
    print("81 combinations for tubes 1 and 2, Delta E00: ", min(paired),max(paired))
    print("PASS 45 independently recomputed Lab and Delta E00 readings")
    if peer:
        with ZipFile(peer) as z:
            candidates=json.loads(z.read("project.json"))["records"]
            other=sorted((r for r in candidates if r["hash"]==digest),key=lambda r:r["tube"])
            assert len(other)==5 and z.read(other[0]["file"])==data
        diff=[]
        for a,b in zip(rows,other):
            for x,y in zip(a["rois"],b["rois"]):
                for k in ("x","y","w","h","n","r","g","b","Y"):
                    same(x[k],y[k])
            for k,v in a["sig"]["vals"].items():
                w=b["sig"]["vals"][k]
                same(v,w)
                diff.append(abs(v-w))
        assert len(diff)==60
        print("PASS same source, 15 regions and 60 signals across two exports. Max error",max(diff))

if __name__=="__main__":
    ap=ArgumentParser(description=__doc__)
    ap.add_argument("study")
    ap.add_argument("--peer")
    args=ap.parse_args()
    compare_pair(args.study,args.peer)
