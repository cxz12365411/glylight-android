"""Exercise the real studio UI with synthetic data. No school, user accounts or network needed."""
from pathlib import Path
import argparse
import io
import json
import math
import os
import shutil
import tempfile
import zipfile
from contextlib import contextmanager
from PIL import Image
from openpyxl import load_workbook
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


@contextmanager
def studio(app, out):
    with sync_playwright() as manager:
        candidates = [os.environ.get("CHROME_PATH"), shutil.which("google-chrome"), shutil.which("chromium"),
                      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
        executable = next((name for name in candidates if name and Path(name).is_file()), None)
        browser = manager.chromium.launch(executable_path=executable, headless=True)
        page = browser.new_page(viewport={"width": 392, "height": 855}, is_mobile=True, has_touch=True,
                                accept_downloads=True, offline=True)
        page.set_default_timeout(7000)
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.on("console", lambda msg: errors.append(msg.text[:150]) if msg.type == "error" else None)
        try:
            page.goto(app.resolve().as_uri())
            wait(page, "[data-u=classic]")
            yield page
            assert not errors, errors
        except Exception:
            print("Page end", page.locator("body").inner_text()[-580:], "Errors", errors)
            page.screenshot(path=out/'failed.png')
            raise
        finally:
            browser.close()


def wait(pg, selector=""):
    pg.locator("#wait").wait_for(state="hidden")
    if selector:
        pg.locator(selector).first.wait_for()


def act(pg, action, key=None):
    query = ("" if pg.locator("#overlay").is_hidden() else "#overlay ") + f'[data-u="{action}"]'
    if key is not None:
        query += f'[data-key="{key}"]'
    pg.locator(query + ":visible").first.click()
    wait(pg)


def save(pg):
    pg.check("#u-verified")
    act(pg, "save")


def curve(pg, name, key="g-lin"):
    act(pg, "selectFit", key)
    act(pg, "saveFit")
    pg.fill("#u-cname", name)
    pg.check("#u-accept")
    act(pg, "commitFit")
    wait(pg, "[data-u=version]")


def dump(pg, output):
    act(pg, "export")
    with pg.expect_download() as download:
        act(pg, "zip")
    download.value.save_as(output)
    with zipfile.ZipFile(output) as z:
        assert z.testzip() is None
        wb = load_workbook(io.BytesIO(z.read("GlyLight.xlsx")), data_only=True)
        assert len(wb.worksheets) == 12
        assert not any(cell.data_type == 'f' for sheet in wb for r in sheet for cell in r)
        data = json.loads(z.read("project.json"))
        assert {r["file"] for r in data["records"]} == {name for name in z.namelist() if name.startswith("photos/")}
        return data, wb


def picture(pg, folder, name, green, blue=100):
    file = folder/(name+".png")
    Image.new("RGB", (280, 340), (35, green, blue)).save(file)
    with pg.expect_file_chooser() as chooser:
        act(pg, "import")
    chooser.value.set_files(str(file))
    wait(pg, "#u-cv")
    assert pg.input_value("#u-count") == "1"
    pg.fill("[data-field=sample]", name)


def shot(pg, out, name, top=True):
    if top:
        pg.evaluate('window.scrollTo(0,0)')
    pg.wait_for_timeout(120)
    assert pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    pg.screenshot(path=out/(name+".png"), style='#toast{visibility:hidden!important}')


def simulation(app, out):
    with studio(app, out) as pg:
        act(pg, "practice")
        act(pg, "kit", "standard")
        wait(pg, "#u-cv")
        assert [n.input_value() for n in pg.locator("[data-field=known]").all()] == ["0.2","2.5","5","15","20"]
        save(pg)
        wait(pg, "#u-fitcard")
        curve(pg, "基准")
        act(pg, "kit", "qc")
        wait(pg, "#u-cv")
        save(pg)
        wait(pg, "[data-u=export]")
        act(pg, "back")
        for i in range(10):
            act(pg, "cal")
            act(pg, "add", "blank")
            wait(pg, "#u-cv")
            save(pg)
            wait(pg, "#u-fitcard")
        curve(pg, "加空白")
        act(pg, "history")
        study, book = dump(pg, out/"practice.zip")
        assert study["project"]["practice"]
        q = next(r for r in study["records"] if r["kind"] == "qc")
        assert abs(q["result"]["c"]-10)<.08, q["result"]
        f = next(f for f in study["curves"] if f["name"]=="加空白")
        assert q["curveId"] != f["id"]
        assert f["limits"]["n"] == 10 and f["limits"]["lod"] > 0
        pg.reload()
        wait(pg, "[data-u=leavePractice]")
        act(pg, "leavePractice")
        wait(pg, "[data-u=import]")
        act(pg, "history")
        assert '0 张原图' in pg.locator("body").inner_text()
        print("PASS practice: synthetic standards, independent QC flow, blanks, version isolation, ZIP, reload")


def experiment(app, out):
    with studio(app, out) as pg:
        act(pg, "new")
        for field, value in {"prName":"蓝绿标准 · 建档测试","prBatch":"DEV-A","prDevice":"模拟相机",
                             "prLight":"恒定光源，固定曝光","prProtocol":"本项仅以色块测试软件"}.items():
            pg.fill("#"+field,value)
        pg.select_option("#prMetric","g")
        pg.select_option("#prUnit","µg/L")
        pg.select_option("#prLayout","middle")
        shot(pg,out,"new-study",False)
        act(pg,"create")
        wait(pg,"[data-u=import]")
        for c in [1,2,3,4,5]:
            picture(pg,out,"S"+str(c),20+20*c)
            assert pg.input_value("#u-metric")=="g"
            if c==1:
                act(pg,"probe")
                assert "9 / 9" in pg.inner_text("#u-probe")
                act(pg,"move",0)
                assert pg.inner_text("#u-probe")==""
                act(pg,"probe")
            pg.select_option("#u-all","standard")
            pg.fill("[data-field=known]",str(c))
            save(pg)
            wait(pg,"[data-u=stdList]")
            if c<5:
                act(pg,"start")
        pg.select_option("#u-from","4")
        assert not pg.locator("[data-u=saveFit]").count()
        pg.select_option("#u-from","2")
        pg.select_option("#u-to","4")
        wait(pg,"#u-selected")
        curve(pg,"范围二到四")
        shot(pg,out,"study")
        for name,green,kind,b in [("Q-1",80,"qc",102),("=SUM(A1:A9)",75,"sample",110),
                                  ("Low",45,"sample",110),("High",103,"sample",110),("Clip",255,"sample",110)]:
            picture(pg,out,name.replace("/","_"),green,b)
            pg.select_option("#u-all",kind)
            if kind=="qc":
                pg.fill("[data-field=known]","3")
            save(pg)
            wait(pg,"[data-u=export]")
            if kind=="qc":
                shot(pg,out,"qc")
            act(pg,"back")
            wait(pg,"[data-u=import]")
        act(pg,"history")
        pg.select_option("#u-filter","qc")
        assert "Q-1" in pg.inner_text("#u-list") and "High" not in pg.inner_text("#u-list")
        pg.select_option("#u-filter","")
        pg.fill("#u-search","High")
        assert "Q-1" not in pg.inner_text("#u-list")
        pg.fill("#u-search","")
        data, book = dump(pg,out/"study.zip")
        reads={r["sample"]:r for r in data["records"]}
        f=data["curves"][0]
        assert f["min"]==2 and f["max"]==4 and len(f["ids"])==3 and len(reads)==10
        assert data["project"]["unit"]=="µg/L"
        assert f["a"]==20 and f["b"]==20
        assert reads["Q-1"]["result"]["percent"]==100
        expect={"Low":"below","High":"above","Clip":"invalid"}
        assert all(reads[k]["result"]=={"state":state,"c":None} for k,state in expect.items())
        assert math.isclose(reads["=SUM(A1:A9)"]["result"]["c"],2.75)
        assert reads["S1"]["perturb"]["summary"]["g"]["lo"]==40
        assert any(r[0]=="=SUM(A1:A9)" for r in book["逐管读数"].values)
        assert all(r[3] is None for r in book["逐管读数"].values if r[0] in expect)
        pg.reload()
        wait(pg,"[data-u=version]")
        act(pg,"projects")
        act(pg,"copy")
        assert pg.input_value("#prName")==data["project"]["name"]
        pg.fill("#prBatch","DEV-B")
        act(pg,"create")
        wait(pg,"[data-u=import]")
        assert not pg.locator("[data-u=version]").count()
        act(pg,"history")
        assert "0 张原图" in pg.locator("body").inner_text()
        act(pg,"projects")
        act(pg,"switch",data["project"]["id"])
        wait(pg,"[data-u=version]")
        assert '范围二到四' in pg.locator('body').inner_text()
        print("PASS project: subrange persisted, calibration, 2.75 back calculation, QC, out-of-range, clip, search, batch copy and round trip")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--app",type=Path,default=ROOT/"app/src/main/assets/index.html")
    parser.add_argument("--out",type=Path,default=None)
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as temp:
        out=args.out or Path(temp)
        out.mkdir(parents=True,exist_ok=True)
        experiment(args.app,out)
        simulation(args.app,out)
