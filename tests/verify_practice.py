#!/usr/bin/env python3
"""离线核对荧标六张合成练习图的实验 ZIP。使用 Python 3.9+ 和 openpyxl。
python3 verify_practice.py 导出.zip [--samples 六张练习图所在目录]
按说明单独导出含原图的练习批次，保留默认圆形或矩形选区。
仅核对合成演练，不验证真实样品或检测性能。
"""
import argparse
from collections import defaultdict
from io import BytesIO
import math
from pathlib import Path
import statistics as stats
import sys
from zipfile import ZipFile, BadZipFile

try:
    import openpyxl
except ImportError:
    sys.exit("缺少 openpyxl，请在已安装 openpyxl 的 Python 环境中运行。")

G = (200, 149, 151, 100, 125, 80)
KNOWN = (100, 1000, 1000, 10000)
SHEETS = {"样品结果": 2, "选区读数": 18, "标定点": 4, "曲线版本": 1}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def match(row, **fields):
    for key, expected in fields.items():
        value = row[key]
        if type(expected) in (int, float):
            ok = type(value) in (int, float) and math.isclose(value, expected, rel_tol=1e-10, abs_tol=1e-12)
        else:
            ok = value == expected
        require(ok, f"{row['_位置']} 的「{key}」应为 {expected!r}，实为 {value!r}。")


def get_tables(data):
    raw = BytesIO(data)
    with ZipFile(raw) as package:
        require(sum(i.file_size for i in package.infolist()) < 5_000_000, "工作簿过大，请只导出练习批次。")
    book = openpyxl.load_workbook(raw, read_only=True)
    try:
        require(set(book.sheetnames) == set(SHEETS), "工作表名称不符，请使用 App 直接导出的 ZIP。")
        result = {}
        for title, count in SHEETS.items():
            data = book[title].iter_rows(min_row=3, values_only=True)
            headers = next(data, ())
            require(headers and len(set(headers)) == len(headers), f"{title} 表头缺失或重复。")
            rows = [dict(zip(headers, vals), _位置=f"{title} 第 {i} 行")
                    for i, vals in enumerate(data, 4) if any(v is not None for v in vals)]
            require(len(rows) == count, f"{title} 应有 {count} 条记录，当前有 {len(rows)} 条。请仅导出一次练习。")
            result[title] = rows
        return result
    finally:
        book.close()


def verify(archive, directory):
    reference = {}
    for num in range(1, 7):
        files = list(directory.glob(f"{num:02d}_*.png"))
        require(len(files) == 1, f"请在 {directory} 中放入唯一的 {num:02d}_*.png 原图，或指定 --samples。")
        reference[files[0].read_bytes()] = num - 1
    require(len(reference) == 6, "练习图中有重复内容。")
    with ZipFile(archive) as z:
        names = z.namelist()
        require(len(names) == len(set(names)) == 7 and "GlyLight.xlsx" in names,
                "请从实验记录单独导出本次练习批次，选择 Excel 和原图压缩包，应包含 6 张照片和 1 个工作簿。")
        require(sum(i.file_size for i in z.infolist()) < 8_000_000, "导出内容过大，请检查练习批次。")
        tables = get_tables(z.read("GlyLight.xlsx"))
        photos = {}
        for path in names:
            if path != "GlyLight.xlsx":
                index = reference.get(z.read(path))
                require(index is not None, f"{path} 与所附原图字节不同，请勿使用截图或经压缩的图片。")
                photos[path] = index
    require(len(set(photos.values())) == 6, "存在相同照片，请检查缺少的练习图。")
    print("✓ 四张工作表及六张原图通过核对，原图逐字节一致。")

    curve, = tables["曲线版本"]
    cid = curve["曲线版本"]
    require(cid and str(cid).strip().lower() != "demo", "应当使用自建标定曲线。")
    groups = defaultdict(list)
    for region in tables["选区读数"]:
        groups[region["记录 ID"]].append(region)
    by_image = {}
    for row in tables["标定点"] + tables["样品结果"]:
        idx = photos[row["原图相对路径"]]
        require(idx not in by_image, f"照片 {idx+1:02d} 重复关联。")
        by_image[idx] = row
        match(row, 曲线版本=cid)
        expected = {key: row[key] for key in ("记录 ID", "照片 ID", "样品编号", "批次", "独立重复",
                                          "原图相对路径", "记录时间 (ISO 8601)", "拍摄设备", "光照条件")}
        require(row["记录 ID"] and row["照片 ID"], f"照片 {idx+1:02d} 缺少识别码。")
        zones = sorted(groups.pop(row["记录 ID"], []), key=lambda p: p["选区序号"])
        require(len(zones) == 3, f"照片 {idx+1:02d} 需有三个选区。")
        require(len({q["形状"] for q in zones}) == 1, f"照片 {idx+1:02d} 的选区形状不一致。")
        for j, q in enumerate(zones):
            green = G[idx] + (j-1)*2
            circle = q["形状"] == "圆形"
            match(q, **expected, 类型="标准液" if idx < 4 else "未知样",
                  选区序号=j+1, 形状="圆形" if circle else "矩形", 像素数=11304 if circle else 10800,
                  **{"R 均值": round(green*.14), "G 均值": green, "B 均值": round(green*.76+5),
                     "G 饱和占比": 0, "图像宽 (px)": 1600, "图像高 (px)": 1000,
                     "X (px)": 388+352*j, "Y (px)": 440 if circle else 455,
                     "宽 (px)": 120, "高 (px)": 120 if circle else 90})
        observed = stats.mean(q["G 均值"] for q in zones)
        if idx < 4:
            match(row, 类型="标准液", 纳入拟合="已纳入", **{"实测 G": observed, "标准浓度 (nM)": KNOWN[idx],
                                                   "log₁₀(C/nM)": math.log10(KNOWN[idx])})
        else:
            match(row, **{"平均 G": observed})
    require(not groups and len({r["照片 ID"] for r in by_image.values()}) == 6, "记录与照片未一一对应。")
    print("✓ 18 个选区的坐标、像素数、RGB、饱和比例和六组平均 G 一致。")

    points = []
    for level in sorted(set(KNOWN)):
        rows = [by_image[i] for i, c in enumerate(KNOWN) if c == level]
        values = [r["实测 G"] for r in rows]
        mean = stats.mean(values)
        sd = stats.stdev(values) if len(rows) > 1 else None
        cv = sd/mean*100 if sd is not None else None
        summary = [r for r in rows if r["独立测量数"] is not None]
        require(len(summary) == 1, f"{level} nM 统计行缺失或重复。")
        match(summary[0], 独立测量数=len(rows), **{"组均值 G": mean, "样本 SD": sd, "CV (%)": cv})
        points.append((math.log10(level), mean))

    mx, my = map(stats.mean, zip(*points))
    a = sum((x-mx)*(y-my) for x,y in points) / sum((x-mx)**2 for x,y in points)
    b = my - a*mx
    r2 = 1 - sum((y-a*x-b)**2 for x,y in points) / sum((y-my)**2 for _,y in points)
    match(curve, **{"斜率 a": a, "截距 b": b, "R²": r2, "下限 (nM)": min(KNOWN),
                    "上限 (nM)": max(KNOWN), "浓度级数": len(points), "标定记录数": len(KNOWN)})
    print(f"✓ 4 条标准记录、3 个浓度点、SD 和 CV 正确。G = {a:g} × log₁₀(C/nM) + {b:g}，R² = {r2:g}。")
    value = 10**((by_image[4]["平均 G"]-b)/a)
    match(by_image[4], 状态="有效", **{"浓度 (nM)": value, "浓度 (µM)": value/1000})
    match(by_image[5], 状态="高于标定范围", **{"浓度 (nM)": None, "浓度 (µM)": None})
    print(f"✓ 第 5 张为 {value:.5f} nM。第 6 张超出标定上限，两个浓度栏均为空。")
    print("合成练习通过，仅验证软件流程。真实检测性能需要另行验证。")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("archive", type=Path, help="荧标导出的练习 ZIP")
    here = Path(__file__).resolve().parent
    cli.add_argument("--samples", type=Path, default=here/"samples" if (here/"samples").is_dir() else here,
                     help="六张练习 PNG 所在目录，默认使用脚本旁的 samples 目录或当前脚本目录")
    args = cli.parse_args()
    try:
        verify(args.archive, args.samples)
    except (OSError, BadZipFile, KeyError, ValueError, TypeError, RuntimeError) as error:
        sys.exit(f"未通过核对。{error}")
