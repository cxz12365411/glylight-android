"""Generate original GlyLight calibration fixtures, never laboratory data.

Python 3.9+ and Pillow 10.1+. This program needs no network or source photos.
Run 'python3 fixtures.py --check' to verify the included PNGs without writing.
"""
from argparse import ArgumentParser
from functools import lru_cache
from math import hypot, isclose, log10
from pathlib import Path
import statistics

from PIL import Image, ImageDraw, ImageFont, PngImagePlugin

HERE = Path(__file__).resolve().parent
W, H, S = 1600, 1000, 2
CENTERS = (448, 800, 1152)
# filename, concentration (nM) or None, display name, replicate or sample ID, mean G
FIXTURES = (
    ('01_STD_100_R1.png', 100, '100 nM', 'R1', 200),
    ('02_STD_1000_R1.png', 1000, '1000 nM', 'R1', 149),
    ('03_STD_1000_R2.png', 1000, '1000 nM', 'R2', 151),
    ('04_STD_10000_R1.png', 10000, '10000 nM', 'R1', 100),
    ('05_SAMPLE_S01.png', None, 'S01', 'S01', 125),
    ('06_SAMPLE_S02.png', None, 'S02', 'S02', 80),
)


@lru_cache(maxsize=None)
def font(size, bold=True):
    suffix = ' Bold' if bold else ''
    names = [
        '/System/Library/Fonts/Supplemental/Arial' + suffix + '.ttf',
        'DejaVuSans' + ('-Bold' if bold else '') + '.ttf',
        'arialbd.ttf' if bold else 'arial.ttf',
    ]
    for name in names:
        try:
            return ImageFont.truetype(name, size * S)
        except OSError:
            continue
    return ImageFont.load_default(size=size * S)


def rgb(g):
    return (round(g * 0.14), g, round(g * 0.76 + 5))


def draw_fixture(index, entry):
    filename, known, label, repeat, mean = entry
    # Only the outer glass and the scene have gradients. Each gel core is flat.
    scene = Image.new('RGB', (W * S, H * S), '#071b25')
    draw = ImageDraw.Draw(scene, 'RGBA')

    def box(x0, y0, x1, y1):
        return tuple(round(x * S) for x in (x0, y0, x1, y1))

    def line(x0, y0, x1, y1, color, width=1):
        draw.line(box(x0, y0, x1, y1), fill=color, width=round(width * S))

    def rr(x0, y0, x1, y1, r, color, stroke=None, width=1):
        draw.rounded_rectangle(box(x0, y0, x1, y1), radius=r * S, fill=color,
                               outline=stroke, width=width * S)

    def ellipse(x, y, rx, ry, color, stroke=None, width=1):
        draw.ellipse(box(x - rx, y - ry, x + rx, y + ry), fill=color,
                     outline=stroke, width=width * S)

    def text(x, y, value, size, color, anchor='lm', bold=True):
        draw.text((x * S, y * S), value, font=font(size, bold), anchor=anchor, fill=color)

    # Draw a quiet bench and registration marks outside the measuring windows.
    for y in range(H):
        t = max(0, 1 - abs(y - 762) / 680)
        color = (6 + round(4 * t), 21 + round(25 * t), 32 + round(22 * t))
        line(0, y, W, y, color, 1)
    for x in range(80, W, 40):
        for y in range(260, H - 160, 40):
            ellipse(x, y, 1.4, 1.4, (153, 227, 226, 32))
    line(80, 206, W - 80, 206, '#2b4b54', 2)
    line(80, 868, W - 80, 868, '#30535c', 2)
    for x, side in [(80, 1), (1520, -1)]:
        for i in range(-5, 6):
            y = H // 2 + 40 * i
            length = 88 if i == 0 else (42 if i % 2 else 55)
            line(x, y, x + length * side, y, '#8ac4bf' if i == 0 else '#3c696f', 3)
    # Clear visible provenance, even at phone size.
    white, mint, amber = '#f1fbfa', '#81e3ce', '#ffd380'
    text(80, 71, 'STANDARD   /   ' + repeat if known else 'UNKNOWN SAMPLE', 31, mint)
    text(77, 144, label, 79, white)
    rr(1105, 65, 1520, 152, 16, amber)
    for x in (1141, 1158, 1175):
        line(x - 9, 126, x + 9, 90, '#17353e', 7)
    text(1350, 109, 'SYNTHETIC', 48, '#112e37', 'mm')

    def cuvette(cx, g, position):
        color = rgb(g)
        # Foot, transparent body, inner sample chamber and polished rim.
        for k in range(25, 0, -1):
            ellipse(cx, 764, 118 + 2 * k, 15 + k * 1.1, (3, 11, 18, 13))
        rr(cx - 132, 258, cx + 132, 769, 23, '#153846', '#66929d', 3)
        rr(cx - 124, 265, cx + 124, 755, 19, '#102a36', '#305c69', 2)
        rr(cx - 113, 278, cx + 113, 744, 11, '#13333f', '#204955', 2)
        rr(cx - 111, 359, cx + 111, 741, 11, color)
        # The region from x = cx ± 84, y = 420..580 is exactly uniform.
        for side in (-1, 1):
            for i in range(20):
                x = cx + side * (110 - i)
                line(x, 363, x, 730, (2, 28, 40, round(95 * (1 - i / 20) ** 2)))
        for y in range(615, 737):
            t = (y - 615) / 122
            line(cx - 105, y, cx + 105, y, (6, 31, 48, round(75 * t * t)))
        ellipse(cx, 359, 111, 13, color)
        ellipse(cx, 358, 110, 12, (146, 255, 231, 83), (171, 255, 239, 205), 2)
        ellipse(cx - 20, 355, 70, 3, (223, 255, 243, 95))
        # Reflections stay well clear of all test masks.
        line(cx - 128, 282, cx - 128, 741, (225, 251, 247, 177), 3)
        line(cx + 129, 282, cx + 129, 742, (182, 238, 242, 117), 2)
        rr(cx - 120, 282, cx - 113, 733, 3, (229, 255, 255, 104))
        rr(cx - 105, 301, cx - 99, 718, 3, (210, 255, 243, 85))
        line(cx + 99, 306, cx + 99, 718, (187, 252, 235, 90), 2)
        for tick in range(11):
            y = 311 + tick * 38
            length = 21 if tick % 5 == 0 else 11
            line(cx + 119 - length, y, cx + 119, y, (237, 255, 252, 138), 2)
        rr(cx - 132, 245, cx + 132, 279, 13, '#245361', '#a6cfcd', 3)
        rr(cx - 112, 254, cx + 112, 270, 7, '#0a232f', '#65898f', 2)
        line(cx - 112, 247, cx + 77, 247, '#e0f4f3', 3)
        rr(cx - 106, 744, cx + 106, 757, 6, (83, 158, 161, 97))
        line(cx - 104, 753, cx + 103, 753, (220, 255, 248, 115), 2)
        text(cx, 817, '0' + str(position), 31, '#b2d1d3', 'mm')

    for idx, center in enumerate(CENTERS):
        cuvette(center, mean + (idx - 1) * 2, idx + 1)
    # Three filled reference dots form a small, original GlyLight mark.
    for i, r in enumerate((7, 10, 13)):
        ellipse(86 + 28 * i, 928, r, r, mint)
    text(176, 927, 'GlyLight', 42, white)
    text(800, 928, 'TEST ONLY', 32, amber, 'mm')
    text(1520, 928, '%02d   /   %02d' % (index, len(FIXTURES)), 32, mint, 'rm')
    info = PngImagePlugin.PngInfo()
    info.add_text('Description', 'SYNTHETIC. Test only. Do not use for laboratory calibration.')
    scene.resize((W, H), Image.Resampling.LANCZOS).save(HERE / filename, pnginfo=info)


def verify():
    readings = {}
    for filename, known, _, _, expected_g in FIXTURES:
        with Image.open(HERE / filename) as frame:
            assert frame.format == 'PNG' and frame.mode == 'RGB' and frame.size == (W, H)
            assert 'SYNTHETIC' in frame.info.get('Description', '')
            frame.load()
            values = []
            for position, cx in enumerate(CENTERS):
                expected_rgb = rgb(expected_g + 2 * (position - 1))
                # Verify all included pixel centers, using the same mask convention as the app.
                for shape, w, h in [('circle', 120, 120), ('rect', 120, 90)]:
                    samples = [frame.getpixel((cx + i, 500 + j))
                               for j in range(-h // 2, h // 2)
                               for i in range(-w // 2, w // 2)
                               if shape == 'rect' or hypot(i + 0.5, j + 0.5) <= w / 2]
                    assert samples and set(samples) == {expected_rgb}, (filename, position, shape)
                    assert max(c[1] for c in samples) < 255
                    if shape == 'circle':
                        values.append(statistics.mean(c[1] for c in samples))
            measured = statistics.mean(values)
            assert measured == expected_g
            readings.setdefault(known, []).append(measured)
            print(filename, values, 'mean =', measured)
    unknowns = readings.pop(None)
    levels = sorted(readings)
    assert levels == [100, 1000, 10000] and readings[1000] == [149, 151]
    xs = [log10(c) for c in levels]
    ys = [statistics.mean(readings[c]) for c in levels]
    mx, my = statistics.mean(xs), statistics.mean(ys)
    a = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sum((x - mx) ** 2 for x in xs)
    b = my - a * mx
    assert a == -50 and b == 300 and all(y == a * x + b for x, y in zip(xs, ys))
    assert isclose(10 ** ((unknowns[0] - b) / a), 3162.2776601683795)
    assert unknowns[1] < min(ys)
    print('PASS: all six files, both masks, 0% saturation, G = -50 log10(C/nM) + 300.')
    print('S01 = 3162.27766 nM. S02 = above (no numeric result).')


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Only check the existing PNGs.')
    args = parser.parse_args()
    if not args.check:
        for idx, fixture in enumerate(FIXTURES, 1):
            draw_fixture(idx, fixture)
    verify()
