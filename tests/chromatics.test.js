'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
require('../app/src/main/assets/chromatics.js');
require('../app/src/main/assets/analysis.js');
const C = globalThis.Chroma,
  G = globalThis.General;
const close = (a, b, eps = 1e-8) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) <= eps, String(a) + ' vs ' + b);
const rgb = (r, g, b, more = {}) => {
  const lin = [r, g, b].map(C.linear),
    Y = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  return {
    r,
    g,
    b,
    lin,
    Y,
    x: 20,
    y: 20,
    w: 11,
    h: 11,
    n: 97,
    transparent: false,
    sat: 0,
    satR: 0,
    satB: 0,
    ...more,
  };
};
const at = (i, extra = {}) => ({ x: 10 + i * 25, y: 130, d: 11, ...extra });
const trip = (z) => [z, z, z];
const row = (c, photo, y = 20 * c + 5, more = {}) => ({
  known: c,
  hash: photo,
  kind: 'standard',
  project: 'lab',
  id: photo + '/' + c,
  ...C.process(trip(rgb(50, y, 80))),
  ...more,
});
const pack = (k) => [1, 2, 3, 4, 5].map((c) => row(c, k));
const fit = (rows) => ({ ...G.fit(rows, 'g', 'lin'), id: 'fit1', project: 'lab' });
test('sRGB transfer function, hexadecimal, HSV hue seam, neutral colours and D65 Lab', () => {
  for (let i = 0; i <= 255; i++) close(C.encode(C.linear(i)), i);
  close(C.linear(128), 0.21586050011389926);
  assert.deepEqual(C.hsv([0, 0, 0]), [null, 0, 0]);
  assert.deepEqual(C.hsv([255, 0, 0]), [0, 100, 100]);
  assert.deepEqual(C.hsv([0, 255, 255]), [180, 100, 100]);
  assert.ok(C.hsv([255, 0, 1])[0] > 359);
  assert.equal(C.hsv([52, 52, 52])[0], null);
  assert.equal(C.hex(C.parseHex('20a0b8')), '#20A0B8');
  for (const t of ['#FFF', '#00ggff', '#00000000', '!123456', '0xDDEEFF']) assert.throws(() => C.parseHex(t));
  for (const [r, lab] of [
    [
      [255, 255, 255],
      [100, 0, 0],
    ],
    [
      [0, 0, 0],
      [0, 0, 0],
    ],
    [
      [255, 0, 0],
      [53.2408, 80.0925, 67.2032],
    ],
    [
      [0, 255, 0],
      [87.7347, -86.1827, 83.1793],
    ],
    [
      [0, 0, 255],
      [32.297, 79.1875, -107.8602],
    ],
  ])
    C.lab(r).forEach((v, i) => close(v, lab[i], 0.00012));
});
test('CIEDE2000 reference pairs, neutrals, hue wrap and full-precision anchor', () => {
  const a = [50, 2.6772, -79.7751],
    b = [50, 0, -82.7485];
  close(C.de00(a, b), 2.0425, 0.00005);
  close(C.de00(a, b), C.de00(b, a));
  close(C.de76([0, 1, 0], [0, 4, 4]), 5);
  close(C.de00([50, 0, 0], [0, 0, 0]), 36.5193, 0.0001);
  close(C.de00([40, 30, -0.1], [40, 30, 0.1]), C.de00([40, 30, 0.1], [40, 30, -0.1]));
  const rgb = [82.33124018, 126.54321, 149.49997],
    color = C.describe(rgb, rgb);
  close(color.de, 0);
  close(color.de76, 0);
  assert.ok(C.describe(rgb, C.hex(rgb)).de > 0);
  assert.throws(() => C.build({ anchor: '#000000', anchorRGB: rgb }, () => null), /参照/);
});
if (process.env.CIEDE2000_FILE)
  test('34 external CIEDE2000 numerical reference cases in both directions', () => {
    const cases = fs.readFileSync(process.env.CIEDE2000_FILE, 'utf8').trim().split(/\r?\n/);
    assert.equal(cases.length, 34);
    let worst = 0;
    for (const s of cases) {
      const vals = s.trim().split(/\s+/).map(Number);
      assert.equal(vals.length, 7);
      const a = vals.slice(0, 3),
        b = vals.slice(3, 6);
      for (const d of [C.de00(a, b), C.de00(b, a)]) {
        close(d, vals[6], 0.00005);
        worst = Math.max(worst, Math.abs(d - vals[6]));
      }
    }
    console.log('34 pairs, maximum absolute deviation', worst);
  });
test('neutral gain operates in linear light and leaves raw data intact', () => {
  const z = rgb(100, 124, 144),
    zones = trip(z),
    snapshot = JSON.stringify(zones);
  const patch = at(0, { target: '#808080' });
  const gray = C.build({ patches: [patch] }, () => z);
  const r = C.process(zones, gray);
  for (const k of 'rgb') close(r.sig.vals[k], 128);
  close(r.sig.vals.Y, C.linear(128));
  close(r.rawSig.vals.r, 100);
  assert.equal(gray.model, 'gray');
  assert.equal(JSON.stringify(zones), snapshot);
  assert.deepEqual(
    C.build(C.spec(gray), () => z),
    gray,
  );
  assert.throws(() => C.build({ patches: [{ ...patch, target: '#901422' }] }, () => z), /中性/);
  assert.throws(() => C.build({ patches: [patch] }, () => rgb(4, 3, 7)), /增益/);
  assert.throws(() => C.build({ patches: [patch] }, () => rgb(1, 2, 3, { sat: 0.01 })), /过曝/);
  assert.throws(() => C.build({ patches: [patch], dark: patch }, () => z), /重叠/);
  assert.throws(() => C.build({ patches: [patch] }, () => z, [C.mask(patch)]), /重叠/);
  assert.throws(() => C.build({ dark: at(0, { d: 1 }) }, () => z), /直径/);
});
test('3 × 3 correction recovers a known channel permutation and the independent swatch never trains', () => {
  const values = [
    [162, 43, 46],
    [40, 160, 51],
    [63, 45, 157],
    [98, 99, 100],
    [174, 165, 91],
  ];
  const ps = values.map(([r, g, b], i) => at(i, { target: C.hex([g, r, b]), hold: i === 4 }));
  const read = (p) => rgb(...values[(p.x - 10) / 25]);
  const cc = C.build({ patches: ps }, read);
  assert.equal(cc.model, 'matrix');
  cc.matrix.flat().forEach((v, i) => close(v, [0, 1, 0, 1, 0, 0, 0, 0, 1][i]));
  close(cc.patches[4].after, 0);
  const changed = C.build({ patches: ps.map((p) => (p.hold ? { ...p, target: '#282845' } : p)) }, read);
  assert.deepEqual(cc.matrix, changed.matrix);
  assert.equal(cc.key, changed.key);
  assert.ok(changed.patches[4].after > 10);
  assert.throws(() => C.build({ patches: ps.slice(0, 3) }, read), /至少 4/);
  assert.throws(() => C.build({ patches: ps }, (p) => rgb(p.x, p.x, p.x)), /太接近/);
  assert.throws(() => C.build({ patches: ps.map((p) => ({ ...p, target: '#787878' })) }, read), /目标色/);
  const clipped = C.process(trip(rgb(20, 30, 40, { satB: 0.1 })), cc);
  assert.match(clipped.sig.issues.g, /截断/);
});
test('per-circle matched background, Y and domain gates, saturation and near-zero denominator', () => {
  const bg = rgb(20, 30, 60),
    recipe = C.build({ dark: at(0) }, () => bg);
  const r = C.process(trip(rgb(70, 130, 120)), recipe);
  close(r.sig.vals.r, C.encode(C.linear(70) - C.linear(20)));
  close(r.sig.vals.Y, r.rawSig.vals.Y - bg.Y);
  assert.ok(r.sig.vals.g !== 100);
  const neg = C.process(trip(rgb(10, 80, 100)), recipe);
  assert.equal(neg.sig.vals.r, null);
  assert.equal(neg.sig.vals.l, null);
  assert.ok(neg.adjusted[0].unclipped[0] < 0);
  assert.ok(neg.sig.vals.gb > 0);
  assert.match(neg.sig.issues.Y, /越界/);
  assert.match(C.process(trip(bg), recipe).sig.issues.gb, /分母/);
  assert.match(
    C.process(
      trip(rgb(220, 225, 230)),
      C.build({ patches: [at(0, { target: '#A0A0A0' })] }, () => rgb(120, 120, 120)),
    ).sig.issues.g,
    /越界/,
  );
});
test('legacy rows stay readable, fixed reference required for delta fit, no training-image scores', () => {
  const a = pack('old');
  for (const r of a) {
    r.sig = { vals: { g: r.sig.vals.g }, issues: { g: '' }, disp: { g: 0 } };
    const old = r.sig.vals.g;
    G.upgrade(r);
    close(r.sig.vals.g, old);
    assert.ok(r.sig.color.hex);
  }
  assert.equal(G.compare(a).length, 24);
  assert.equal(fit(a).byPhoto.n, 0);
  assert.throws(() => G.fit(a, 'de', 'lin'));
  const anchor = C.build({ anchor: '#112233', anchorSource: { hash: 'old', tube: 2 } }, () => null);
  const d = a.concat(pack('new')).map((q) => ({ ...q, ...C.process(q.rois, anchor) }));
  const f = G.fit(d, 'de', 'lin');
  assert.equal(f.validation.mape, null);
  assert.equal(f.byPhoto.n, 0);
  assert.match(f.byPhoto.reason, /固定参照/);
  d[0].sig.anchorRGB = [54, 54, 54];
  assert.throws(() => G.fit(d, 'de', 'lin'), /不一致/);
});
test('cross-photo folds keep tube siblings together and do not weight duplicate tubes as independent', () => {
  const a = pack('test'),
    b = pack('train');
  // Balanced residuals avoid testing outside the endpoints of the reciprocal fold.
  a[1] = row(2, 'test', 40);
  a[2] = row(3, 'test', 75);
  a[3] = row(4, 'test', 80);
  const repeat = { ...a[2], id: 'repeat' };
  const f = fit([...a, ...b, repeat]);
  assert.equal(f.nImages, 2);
  assert.equal(f.byPhoto.folds.length, 10);
  assert.equal(f.byPhoto.n, 10);
  const result = f.byPhoto.folds.find((v) => v.hash === 'test' && v.c === 3);
  close(result.pred, 3.5);
  close(result.err, 100 / 6);
  close(f.points[2].mean, 70);
  assert.ok(f.byPhoto.mape > 0);
  assert.equal(f.byPhoto.failed, 0);
  const gap = fit([1, 2, 3, 4, 5].map((n) => row(n, 'p' + n)));
  assert.equal(gap.byPhoto.skipped, 2);
  assert.equal(gap.byPhoto.n, 3);
  close(gap.byPhoto.mape, 0);
  close(gap.byPhoto.inside.mape, 0);
});
test('failed range predictions cannot inflate validation, other protocols cannot quantify', () => {
  const x = pack('a'),
    y = pack('b');
  x[0] = row(1, 'a', 12);
  const f = fit(x.concat(y));
  assert.ok(f.byPhoto.failed);
  assert.equal(f.byPhoto.mape, null);
  assert.equal(f.byPhoto.inside.n, 6);
  assert.equal(f.byPhoto.inside.failed, 0);
  assert.ok(f.byPhoto.inside.mape > 0);
  const q = { ...row(2, 'probe'), kind: 'sample' };
  q.sig.key = 'different';
  assert.equal(G.evaluate(q, f).state, 'mismatch');
  x[0].sig.key = 'other';
  assert.throws(() => fit(x.concat(y)), /不一致/);
});
