"""Verify fresh exports using a reader independent of the mobile JS writer.
Requires Node and Python with openpyxl. Will not modify any app files.
"""
from io import BytesIO
import json
import math
from pathlib import Path
import subprocess
from zipfile import ZipFile
import xml.etree.ElementTree as ET

from openpyxl import load_workbook

script = Path(__file__).with_name("report.test.js")
binary = subprocess.check_output(["node", script, "--fixture"])
with ZipFile(BytesIO(binary)) as z:
    assert z.testzip() is None
    assert z.read("实验/照片字节.bin") == bytes([0,13,130,255])
    original = json.loads(z.read("实验/对照数据.json"))
    data = z.read("实验/复核表.xlsx")
    template = z.read("实验/空白.xlsx")
for buf in (data,template):
    with ZipFile(BytesIO(buf)) as book:
        assert book.testzip() is None
        for name in book.namelist():
            ET.fromstring(book.read(name))
    wb = load_workbook(BytesIO(buf),data_only=False)
    assert wb.sheetnames == ["样品结果","选区读数","标定点","曲线版本"]
    for ws in wb:
        assert ws.auto_filter.ref.startswith("A3:") and ws.freeze_panes == "C4"
        assert ws.column_dimensions['A'].width >= 18
        assert not any(cell.data_type=="f" for row in ws for cell in row)
        assert all("DUMMY" not in str(c.value) for row in ws for c in row)
        assert len(list(ws.merged_cells.ranges)) == 2
        if buf == template:
            assert "模板" in ws["A1"].value and ws["A2"].value and ws.max_row == 23
            assert all(c.value is None for row in ws.iter_rows(min_row=4) for c in row)
    wb.close()
w = load_workbook(BytesIO(data))
samples, rois, standards, curves = w.worksheets
assert [s.max_row-3 for s in w] == [5,33,9,2]
assert samples["A4"].value == "0001" and samples["B4"].value == "007"
assert samples["O4"].value == '=A1&"安全"<值>\ufffd' and samples["O4"].data_type == "s"
assert samples["O5"].value == "+12" and samples["A8"].value == "@测试"
assert [samples[f"G{i}"].value for i in range(6,9)] == ["低于标定范围","高于标定范围","选区过曝"]
assert all(samples[f"E{i}"].value is None for i in range(6,9))
assert rois["S4"].value == 6 and rois["L4"].value == 12 and rois["K4"].value == "圆形"
assert rois["I4"].value == 0 and rois["J4"].value == 0
for i in [4,5]:
    assert samples[f"E{i}"].data_type == "n"
    sid = samples[f"I{i}"].value
    rows = [r for r in rois.iter_rows(min_row=4,values_only=True) if r[1] == sid]
    assert len(rows) == 3 and all(r[20]==samples[f"N{i}"].value for r in rows)
    g = sum(row[7] for row in rows)/3
    assert g == samples[f"D{i}"].value
    assert samples[f"H{i}"].value == curves[f"A{i}"].value
    a,b = curves[f"C{i}"].value,curves[f"D{i}"].value
    assert a == float(curves[f"P{i}"].value) and b == float(curves[f"Q{i}"].value)
    nm = 10**((g-b)/a)
    assert math.isclose(samples[f"E{i}"].value,nm,rel_tol=1e-12)
    assert math.isclose(samples[f"F{i}"].value,nm*0.001,rel_tol=1e-12)
    assert math.isclose(original["curves"][i-4]["r2"],curves[f"E{i}"].value)
assert standards["J4"].value == 2
assert standards["K4"].value == 220
assert math.isclose(standards["L4"].value,math.sqrt(2))
assert math.isclose(standards["M4"].value,math.sqrt(2)/220 * 100)
assert standards["K5"].value is None and standards["L6"].value is None
assert standards["E11"].value == "已排除"
assert standards["I12"].value == 230 and standards["E12"].value == "空白样"
assert standards["G12"].value is None and standards["H12"].value is None
w.close()
print("通过 ZIP 校验、XML 解析和四表复算。已核对双版本、三选区、SD/CV、空白样、异常、公式型文本与演示隔离。")
