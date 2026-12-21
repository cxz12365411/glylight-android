'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../app/src/main/assets/chromatics.js');
require('../app/src/main/assets/analysis.js');
require('../app/src/main/assets/rack.js');
const G = globalThis.General,
  R = globalThis.Rack;
const close = (a, b, eps = 1e-9) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= eps, a + ' vs ' + b);
const roi = (g, b = 100, extra = {}) => ({
  r: 25,
  g,
  b,
  Y: g / 300,
  n: 137,
  sat: 0,
  satR: 0,
  satB: 0,
  transparent: false,
  ...extra,
});
const sig = (g, b = 100) => G.signals(Array.from({ length: 3 }, () => roi(g, b)));
const row = (x, y, id, hash = id, kind = 'standard') => ({
  id,
  hash,
  kind,
  known: x,
  project: 'A',
  sample: id,
  sig: sig(y),
});
const series = (levels, fn) => levels.map((c, i) => row(c, fn(c), 's' + i));
const linear = () => series([1, 2, 3, 4, 5], (x) => 5 + 20 * x);
const fit = (rows = linear(), metric = 'g', model = 'lin') => ({
  ...G.fit(rows, metric, model),
  id: 'F0',
  project: 'A',
});

test('Input parsed as nonnegative concentration, without silently turning empty or malformed entries into blanks', () => {
  for (const v of [
    '1.2.3',
    '',
    null,
    undefined,
    '1,2',
    '1 mg',
    'NaN',
    'Infinity',
    '1e400',
    '1e-500',
    '-1',
    '1e-13',
    '1e13',
  ])
    assert.throws(() => G.input(v));
  for (const [v, x] of [
    ['0', 0],
    ['0。2', 0.2],
    ['.25', 0.25],
    [' 2.5e-2 ', 0.025],
    ['1e-12', 1e-12],
    ['1e12', 1e12],
  ])
    assert.equal(G.input(v), x);
});
test('Three equal masks use mean green / mean blue, not mean of ratios; Y is averaged from individual masks', () => {
  const a = G.signals([roi(50, 20, { Y: 0.1 }), roi(60, 80, { Y: 0.2 }), roi(70, 110, { Y: 0.5 })]);
  close(a.vals.gb, 180 / 210);
  close(a.vals.bg, 210 / 180);
  close(a.vals.Y, 0.8 / 3);
  close(a.disp.g, 100 / 6);
  close(a.vals.r, 25);
  assert.throws(() => G.signals([roi(4)]));
  assert.throws(() => G.signals([roi(4), roi(NaN), roi(3)]));
});
test('Saturation flags are specific to the selected channel, and unsafe denominators block the ratio', () => {
  let s = G.signals([roi(10, 80, { satR: 0.01 }), roi(29), roi(42)]);
  assert.ok(s.issues.r && s.issues.Y);
  assert.equal(s.issues.gb, '');
  s = G.signals([roi(10, 0), roi(20, 80), roi(20, 40)]);
  assert.ok(s.issues.gb);
  assert.equal(s.issues.bg, '');
  assert.equal(sig(10, 0).vals.gb, null);
  s = G.signals([roi(30), roi(40, 90, { transparent: true }), roi(80)]);
  assert.ok(Object.values(s.issues).every(Boolean));
  const rr = linear();
  rr[0].sig.issues.g = 'bad';
  assert.throws(() => fit(rr), /bad/);
  assert.doesNotThrow(() => fit(rr, 'Y'));
  assert.equal(G.compare(rr).length, 24);
});
test('Same photo at one level has one weight; excluded results, QCs and unknowns are not fitted', () => {
  const set = [
    row(1, 10, 'a', 'image-A'),
    row(1, 50, 'b', 'image-A'),
    row(1, 60, 'c', 'image-B'),
    { ...row(1, 240, 'd'), excluded: 'reflection' },
    row(1, 200, 'e', 'e', 'qc'),
    row(1, 253, 'f', 'f', 'sample'),
    row(2, 55, 'g'),
    row(3, 65, 'h'),
  ];
  const f = fit(set);
  close(f.points[0].mean, 45);
  close(f.points[0].sd, 15 * Math.SQRT2);
  close(f.a, 10);
  assert.equal(f.points[0].n, 2);
  assert.equal(f.ids.length, 5);
  assert.equal(f.validation.mape, null);
  assert.equal(f.validation.n, 0);
  assert.equal(f.limits.loq, null);
  assert.throws(() => fit(set.slice(0, -1)), /3/);
  assert.throws(() => fit([...set, { ...row(5, 85, 'p'), project: 'other' }]), /跨项目/);
});
test('Linear calibration, leave-one-level-out check, domain limits and immutable input', () => {
  const rows = linear(),
    snap = JSON.stringify(rows),
    f = fit(rows);
  assert.equal(snap, JSON.stringify(rows));
  close(f.a, 20);
  close(f.b, 5);
  close(f.r2, 1);
  close(f.validation.mape, 0);
  assert.equal(f.validation.n, 3);
  assert.equal(f.points[0].held, undefined);
  assert.equal(f.points[4].held, undefined);
  close(G.inverse(f, 25).c, 1);
  close(G.inverse(f, 105).c, 5);
  assert.deepEqual(G.inverse(f, 24.999), { state: 'below', c: null });
  assert.deepEqual(G.inverse(f, 105.001), { state: 'above', c: null });
  assert.equal(G.inverse(f, NaN).state, 'invalid');
  assert.equal(G.inverse(null, 100).state, 'unfit');
  assert.throws(() => fit(series([1, 2, 3], () => 25)));
  assert.throws(() =>
    fit(
      series([1, 2, 3], (x) => x),
      'g',
      'unsupported',
    ),
  );
});
test('Negative response in log concentration is inverted in the correct direction', () => {
  const f = fit(
    series([0.01, 0.1, 1, 10, 100], (x) => 112 - 31 * Math.log10(x)),
    'g',
    'log',
  );
  close(f.a, -31);
  close(f.b, 112);
  close(G.inverse(f, 96.5).c, Math.sqrt(10));
  assert.equal(G.inverse(f, 175).state, 'below');
  assert.equal(G.inverse(f, 49).state, 'above');
  assert.equal(f.limits.lod, null);
  close(f.validation.mape, 0);
});
test('A failed internal prediction suppresses aggregate MAPE and identifies reversal', () => {
  const rr = linear();
  rr[1].sig = sig(200);
  const f = fit(rr);
  assert.ok(f.reversals > 0);
  assert.ok(f.validation.failed > 0);
  assert.equal(f.validation.mape, null);
});
test('10 distinct blank images, positive SD and linear scale are required; below provisional LOQ is suppressed', () => {
  const blanks = Array.from({ length: 10 }, (_, i) => row(0, i % 2 ? 11 : 5, 'b' + i, 'h' + i, 'blank'));
  const rr = linear().concat(blanks);
  const f = fit(rr);
  close(f.limits.sd, Math.sqrt(10));
  close(f.limits.lod, (3.3 * Math.sqrt(10)) / 20);
  close(f.limits.loq, Math.sqrt(10) / 2);
  assert.equal(G.inverse(f, 25).state, 'low');
  close(G.inverse(f, 45).c, 2);
  assert.equal(fit(rr.slice(0, -1).concat({ ...blanks[0], id: 'r2' })).limits.loq, null);
  assert.equal(fit(rr, 'g', 'log').limits.loq, null);
  assert.equal(fit(linear().concat(blanks.map((b) => ({ ...b, sig: sig(10) })))).limits.lod, null);
});
test('QC independence, reference range, measured ratio, source project and excluded results', () => {
  const f = fit();
  const qc = (y, id, hash = id, known = 3) => {
    const r = { ...row(known, y, id, hash, 'qc'), curveId: f.id };
    return { ...r, result: G.evaluate(r, f) };
  };
  assert.equal(qc(65, 'a', 's0').result.state, 'dependent');
  assert.equal(qc(65, 'a', 'a', 7).result.state, 'qcOutside');
  const a = qc(68, 'A'),
    b = qc(62, 'B');
  close(a.result.relative, 5);
  close(a.result.percent, 105);
  close(a.result.bias, 0.15);
  assert.throws(() => G.evaluate({ ...a, project: 'B' }, f));
  const c = G.quality(
    [
      a,
      b,
      { ...a, id: 'xx' },
      qc(200, 'z'),
      { ...b, excluded: 'bad', hash: 'y' },
      { ...b, curveId: 'F1', hash: 'q' },
    ],
    f,
  )[0];
  assert.equal(c.nAll, 3);
  assert.equal(c.n, 2);
  close(c.mean, 3);
  close(c.bias, 0);
  const s = row(null, 52, 'sim', 'pic', 'sample');
  assert.equal(G.evaluate(s, null).state, 'unfit');
  assert.equal(G.evaluate({ ...s, kind: 'standard', known: 3 }, f).c, null);
  s.sig.issues.g = 'saturated';
  assert.equal(G.evaluate(s, f).state, 'invalid');
});
test('Layout guard rejects overlap, wrong order and out-of-frame masks. Normalization, odd diameters and true circle count', () => {
  const m = {
    centers: [
      { x: 20, y: 50 },
      { x: 50, y: 50 },
    ],
    d: 13,
    axis: 'v',
    mode: 'base',
  };
  R.normalize(m, 100, 100);
  assert.equal(R.check(m, 100, 100), '');
  assert.equal(m.step, 17);
  assert.deepEqual(
    R.areas(m, 0).map((r) => r.y),
    [27, 44, 61],
  );
  m.centers[1].x = 25;
  assert.match(R.check(m, 100, 100), /重叠/);
  m.centers[1].x = 101;
  assert.match(R.check(m, 100, 100), /超出/);
  R.normalize(m, 100, 100);
  assert.equal(R.check(m, 100, 100), '');
  m.centers.reverse();
  assert.match(R.check(m, 100, 100), /排列/);
  for (const axis of ['v', 'h'])
    for (const w of [20, 41, 100, 1571, 3500]) {
      const p = R.normalize({ centers: [{ x: -3, y: 1e5 }], axis, d: 1000 }, w, w);
      assert.equal(p.d % 2, 1);
      assert.ok(p.d <= 501);
      assert.equal(R.check(p, w, w), '');
    }
});
