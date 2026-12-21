/* GlyLight 3. Image colour science, no DOM or network. Input is decoded sRGB.
 * All transformations are derived data. Reference geometry is in upright pixels. */
(function (root) {
  'use strict';
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const fail = (ok, message) => {
    if (!ok) throw Error(message);
  };
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  const mul = (m, v) => m.map((row) => dot(row, v));
  const eye = () => [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const linear = (x) => {
    const u = x / 255;
    return u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4;
  };
  const encode = (u) => 255 * (u <= 0.0031308 ? 12.92 * u : 1.055 * u ** (1 / 2.4) - 0.055);
  const hex = (rgb) =>
    '#' +
    rgb
      .map((x) =>
        Math.round(clamp(x, 0, 255))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
      .toUpperCase();
  function parseHex(v) {
    const s = String(v).trim();
    fail(/^#?[a-f0-9]{6}$/i.test(s), '请输入六位 sRGB 色值，如 #808080');
    return s
      .slice(-6)
      .match(/../g)
      .map((x) => parseInt(x, 16));
  }
  function hsv(rgb) {
    const [r, g, b] = rgb.map((q) => q / 255),
      v = Math.max(r, g, b),
      d = v - Math.min(r, g, b);
    let h = null;
    if (d > 1e-12) {
      const a = v === r ? (g - b) / d : v === g ? 2 + (b - r) / d : 4 + (r - g) / d;
      h = (((a * 60) % 360) + 360) % 360;
    }
    return [h, v > 1e-12 ? (100 * d) / v : 0, 100 * v];
  }
  // sRGB to XYZ, D65 2 degree observer. White is the matrix row sum.
  const XYZ = [
    [0.4124564, 0.3575761, 0.1804375],
    [0.2126729, 0.7151522, 0.072175],
    [0.0193339, 0.119192, 0.9503041],
  ];
  const white = mul(XYZ, [1, 1, 1]);
  function lab(rgb) {
    const [x, y, z] = mul(XYZ, rgb.map(linear)).map((n, i) => {
      const t = n / white[i];
      return t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116;
    });
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  const de76 = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
  // CIEDE2000, unit parametric factors. Handle neutral colours and the hue seam.
  function de00([L1, a1, b1], [L2, a2, b2]) {
    const rad = Math.PI / 180,
      cos = (d) => Math.cos(d * rad),
      sin = (d) => Math.sin(d * rad),
      ratio = (c) => Math.sqrt(c ** 7 / (c ** 7 + 25 ** 7));
    const corr = 1 + 0.5 * (1 - ratio((Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2));
    const A1 = a1 * corr,
      A2 = a2 * corr,
      c1 = Math.hypot(A1, b1),
      c2 = Math.hypot(A2, b2);
    const hue = (a, b) => {
      let h = Math.atan2(b, a) / rad;
      return h < 0 ? h + 360 : h;
    };
    const h1 = hue(A1, b1),
      h2 = hue(A2, b2),
      neutral = c1 * c2 < 1e-25;
    let dh = h2 - h1;
    if (neutral) dh = 0;
    else if (dh > 180 + 1e-10) dh -= 360;
    else if (dh < -180 - 1e-10) dh += 360;
    const L = (L1 + L2) / 2,
      C = (c1 + c2) / 2,
      sum = h1 + h2;
    const H = neutral
      ? sum
      : Math.abs(h1 - h2) <= 180 + 1e-10
        ? sum / 2
        : (sum + (sum < 360 ? 360 : -360)) / 2;
    const T = 1 - 0.17 * cos(H - 30) + 0.24 * cos(2 * H) + 0.32 * cos(3 * H + 6) - 0.2 * cos(4 * H - 63);
    const l = (L2 - L1) / (1 + (0.015 * (L - 50) ** 2) / Math.sqrt(20 + (L - 50) ** 2));
    const c = (c2 - c1) / (1 + 0.045 * C);
    const h = (2 * Math.sqrt(c1 * c2) * sin(dh / 2)) / (1 + 0.015 * C * T);
    const rt = -2 * ratio(C) * sin(60 * Math.exp(-(((H - 275) / 25) ** 2)));
    return Math.sqrt(Math.max(0, l * l + c * c + h * h + rt * c * h));
  }
  function describe(rgb, anchor) {
    fail(rgb.length === 3 && rgb.every((x) => Number.isFinite(x) && x >= 0 && x <= 255 + 1e-8), 'RGB 无效');
    const [h, s, v] = hsv(rgb),
      [l, a, bb] = lab(rgb);
    const target = anchor ? lab(Array.isArray(anchor) ? anchor : parseHex(anchor)) : null;
    return {
      hex: hex(rgb),
      h,
      s,
      v,
      l,
      a,
      bb,
      de: target ? de00([l, a, bb], target) : null,
      de76: target ? de76([l, a, bb], target) : null,
    };
  }
  const mask = (p) => ({ shape: 'circle', x: p.x - (p.d - 1) / 2, y: p.y - (p.d - 1) / 2, w: p.d, h: p.d });
  function spot(box, p) {
    const a = mask(p);
    fail(
      Number.isInteger(p.x) &&
        Number.isInteger(p.y) &&
        Number.isInteger(p.d) &&
        p.d > 0 &&
        p.d <= 501 &&
        p.d % 2 === 1 &&
        a.x >= 0 &&
        a.y >= 0 &&
        a.x + a.w <= box.src.width &&
        a.y + a.h <= box.src.height,
      '圆形取色区超出原图，请移动取色点或减小直径',
    );
    return root.SourcePixels.sample(box.tile, box.src, a);
  }
  function point(p) {
    return { x: p.x, y: p.y, d: p.d };
  }
  const hasLight = (z) => [z.satR, z.sat, z.satB].some((v) => v >= 0.01);
  function validRef(p, z) {
    fail(p.d >= 5, '校正请选直径至少 5 像素的均匀区域');
    fail(!z.transparent && !hasLight(z), '参照区透明或过曝，请重新取样');
    fail(
      z.lin?.every((v) => Number.isFinite(v) && v >= 0 && v <= 1 + 1e-8),
      '参照区缺少有效的线性 RGB',
    );
  }
  function overlap(p, q) {
    return Math.hypot(p.x - q.x, p.y - q.y) < (p.d + q.d) / 2;
  }
  const mid = (a) => ({ x: a.x + (a.w - 1) / 2, y: a.y + (a.h - 1) / 2, d: a.w });
  function conflict(recipe, areas) {
    if (!recipe) return '';
    return [...recipe.patches, recipe.dark].filter(Boolean).some((p) => areas.some((a) => overlap(p, mid(a))))
      ? '参照色块或背景与试管选区重叠，请移开'
      : '';
  }
  // A 3×3 through-origin fit in linear RGB. Pivoted inverse with conditioning check.
  function inv3(m) {
    const a = m.map((v, i) => v.concat(eye()[i]));
    const msg = '色块颜色太接近，无法稳定求解。请加入红、绿、蓝及中性块';
    for (let i = 0; i < 3; i++) {
      let k = i;
      for (let j = i + 1; j < 3; j++) if (Math.abs(a[j][i]) > Math.abs(a[k][i])) k = j;
      [a[k], a[i]] = [a[i], a[k]];
      const d = a[i][i];
      fail(Math.abs(d) > 1e-10, msg);
      a[i] = a[i].map((x) => x / d);
      for (let j = 0; j < 3; j++)
        if (j !== i) {
          const f = a[j][i];
          a[j] = a[j].map((x, n) => x - f * a[i][n]);
        }
    }
    const out = a.map((row) => row.slice(3));
    const norm = (x) => Math.max(...x.map((row) => row.reduce((s, v) => s + Math.abs(v), 0)));
    fail(norm(m) * norm(out) < 10000, msg);
    return out;
  }
  function matrixFor(patches) {
    const used = patches.filter((p) => !p.hold);
    if (!patches.length) return eye();
    fail(
      used.length === 1 || used.length >= 4,
      '校正需要 1 个中性灰块，或至少 4 个不同颜色的标准块。核验块不计入拟合',
    );
    const x = used.map((p) => p.zone.lin),
      y = used.map((p) => parseHex(p.target).map(linear));
    if (used.length === 1) {
      const rgb = parseHex(used[0].target);
      fail(
        Math.max(...rgb) - Math.min(...rgb) <= 3 && rgb.every((q) => q >= 32 && q <= 235),
        '单块校正仅限有已知目标值的中性灰卡，三通道应接近，范围 32–235',
      );
      const gains = x[0].map((q, i) => y[0][i] / q);
      fail(
        gains.every((v) => v >= 0.2 && v <= 5),
        '灰卡增益过大或过小，请核对目标值和照明',
      );
      return eye().map((r, i) => r.map((z) => z * gains[i]));
    }
    fail(new Set(used.map((p) => p.target)).size >= 4, '至少需要四个不同目标色');
    const cross = (u, v) =>
      [0, 1, 2].map((i) => [0, 1, 2].map((j) => u.reduce((s, r, n) => s + r[i] * v[n][j], 0)));
    const inv = inv3(cross(x, x));
    inv3(cross(y, y));
    const matrix = cross(y, x).map((row) => mul(inv, row));
    fail(
      matrix.flat().every((v) => Number.isFinite(v) && Math.abs(v) < 6),
      '色卡拟合不稳定，检查参考值与取样点',
    );
    inv3(matrix);
    return matrix;
  }
  function build(cfg, read, areas = []) {
    const anchor = cfg.anchor ? hex(parseHex(cfg.anchor)) : '';
    const anchorRGB = anchor ? cfg.anchorRGB || parseHex(anchor) : null;
    if (anchor)
      fail(
        Array.isArray(anchorRGB) &&
          anchorRGB.length === 3 &&
          anchorRGB.every((v) => Number.isFinite(v) && v >= 0 && v <= 255 + 1e-8) &&
          hex(anchorRGB) === anchor,
        '参照 RGB 与色值不符',
      );
    const anchorSource = anchor ? cfg.anchorSource || null : null;
    const refs = [];
    const zone = (p) => {
      fail(!refs.some((q) => overlap(p, q)), '参照区相互重叠，请换一个位置');
      refs.push(p);
      const z = read(p);
      validRef(p, z);
      return { ...point(p), zone: z };
    };
    fail((cfg.patches || []).length <= 24, '单张图最多 24 个参考色块');
    const patches = (cfg.patches || []).map((p) => ({
      ...zone(p),
      hold: !!p.hold,
      target: hex(parseHex(p.target)),
    }));
    const dark = cfg.dark ? zone(cfg.dark) : null;
    const matrix = matrixFor(patches);
    const model = patches.length ? (patches.filter((p) => !p.hold).length === 1 ? 'gray' : 'matrix') : 'none';
    const applied = !!dark || !!patches.length;
    const key = applied
      ? JSON.stringify([
          'L3',
          model,
          patches
            .filter((p) => !p.hold)
            .map((p) => p.target)
            .sort(),
          !!dark,
        ])
      : 'raw';
    const recipe = { anchor, anchorRGB, anchorSource, patches, dark, model, matrix, applied, key };
    const why = conflict(recipe, areas);
    fail(!why, why);
    for (const p of patches) {
      const map = mul(matrix, p.zone.lin),
        ref = lab(parseHex(p.target));
      p.clipped = map.some((v) => v < -1e-8 || v > 1 + 1e-8);
      p.before = de00(ref, lab(p.zone.lin.map(encode)));
      p.after = p.clipped ? null : de00(ref, lab(map.map(encode)));
    }
    return recipe;
  }
  function spec(c) {
    return {
      anchor: c?.anchor || '',
      anchorRGB: c?.anchorRGB || null,
      anchorSource: c?.anchorSource || null,
      dark: c?.dark ? point(c.dark) : null,
      patches: (c?.patches || []).map((p) => ({ ...point(p), hold: p.hold, target: p.target })),
    };
  }
  function translate(rois, recipe) {
    const zero = recipe.dark?.zone.lin || [0, 0, 0],
      mix = recipe.model === 'matrix';
    return rois.map((z) => {
      const net = z.lin.map((v, i) => v - zero[i]);
      const out = mul(recipe.matrix, net);
      const blocked = out.map((v) => !Number.isFinite(v) || v < -1e-8 || v > 1 + 1e-8);
      const lin = out.map((v) => clamp(v)),
        [r, g, b] = lin.map(encode);
      const any = mix && hasLight(z) ? 1 : 0;
      return {
        ...z,
        r,
        g,
        b,
        Y: dot([0.2126, 0.7152, 0.0722], lin),
        net,
        unclipped: out,
        blocked,
        satR: any || z.satR,
        sat: any || z.sat,
        satB: any || z.satB,
      };
    });
  }
  function process(rois, recipe) {
    const raw = root.General.signals(rois);
    if (!recipe) return { rois, sig: raw };
    const zones = recipe.applied ? translate(rois, recipe) : rois;
    const sig = root.General.signals(zones, recipe.anchor, recipe.anchorRGB);
    sig.key = recipe.key;
    sig.refHash = recipe.anchorSource?.hash || null;
    return {
      rois,
      sig,
      recipe,
      ...(recipe.applied
        ? {
            rawSig: raw,
            adjusted: zones.map((z) => ({
              r: z.r,
              g: z.g,
              b: z.b,
              Y: z.Y,
              net: z.net,
              unclipped: z.unclipped,
              blocked: z.blocked,
            })),
          }
        : {}),
    };
  }
  function describeRecipe(r) {
    return (
      [r?.model === 'gray' ? '灰卡增益' : r?.model === 'matrix' ? '多色卡矩阵' : '', r?.dark ? '扣背景' : '']
        .filter(Boolean)
        .join(' + ') || '原图'
    );
  }
  root.Chroma = Object.freeze({
    linear,
    encode,
    hex,
    parseHex,
    hsv,
    lab,
    de76,
    de00,
    describe,
    mask,
    spot,
    point,
    mid,
    conflict,
    build,
    spec,
    translate,
    process,
    describeRecipe,
  });
})(globalThis);
