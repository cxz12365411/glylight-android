'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../app/src/main/assets/science.js');
const { group, fit, measure, demo, stats, signal } = globalThis.Science;

const close = (actual, expected, tolerance = 1e-10) => {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
    String(actual) + ' 应接近 ' + expected);
};
const standard = (id, known, g, extra) => ({
  mode: 'lab', kind: 'standard', status: 'standard', id, known, g, ...extra
});
const roi = (g, sat = 0, n = 1000) => ({ g, sat, n });
const empty = status => ({ status, concentration: null });

test('空集、单次测量、零均值、样本标准差和百分数 CV', () => {
  assert.deepEqual(stats([]), { n: 0, mean: null, sd: null, cv: null });
  assert.deepEqual(stats([13]), { n: 1, mean: 13, sd: null, cv: null });
  assert.deepEqual(stats([0, 0]), { n: 2, mean: 0, sd: 0, cv: null });
  assert.deepEqual(stats([9, 10, 11]), { n: 3, mean: 10, sd: 1, cv: 10 });
  close(stats([11, 13]).sd, Math.sqrt(2));
  for (const bad of [null, [NaN], [Infinity], [null], ['10'], [-1e308, 1e308]]) {
    assert.throws(() => stats(bad), Error);
  }
});

test('三处区域等权取均值，任一区饱和比例达到 1% 即标记', () => {
  const rois = [roi(100, 0, 100), roi(150, 0.009, 1000), roi(200, 0, 400)];
  assert.deepEqual(signal(rois), { g: 150, saturated: false });
  rois[1].sat = 0.01;
  assert.deepEqual(signal(rois), { g: 150, saturated: true });
  close(signal([roi(7.12), roi(7.21), roi(8.54)]).g, (7.12 + 7.21 + 8.54) / 3);
  assert.equal(signal([roi(2), roi(3), roi(255, 1)]).saturated, true);
  for (const broken of [null, [], [roi(2), roi(3)], [roi(2), roi(3), roi(4), roi(5)]]) {
    assert.throws(() => signal(broken), /三处/);
  }
  for (const bad of [null, roi(-1), roi(256), roi(NaN), roi(0, 0, 0), roi(2, -1),
    roi(2, 1.1), roi(2, Infinity), { g: 2 }, { g: null, sat: 0 }]) {
    assert.throws(() => signal([roi(100), bad, roi(150)]), /无效/);
  }
});

test('实验标准、独立重复与三处选区分层，拒绝无效、排除或饱和数据', () => {
  const records = [
    standard('c', 1000, 80), standard('a1', 10, 190, { rois: [roi(180), roi(190), roi(200)] }),
    standard('a2', 10, 210, { rois: [roi(200), roi(210), roi(220)] }), standard('b', 100, 120),
    ...[{ mode: 'demo' }, { curveId: 'DEMO' }, { kind: 'sample' }, { kind: 'blank' }, { excluded: true },
      { known: 0 }, { known: null }, { known: Infinity }, { known: -1 }, { known: '100' },
      { status: 'invalid' }, { status: 'saturated' }, { saturated: true },
      { rois: [roi(201), roi(201, 0.01), roi(201)] }, { rois: [] },
      { rois: [roi(20), roi(30), roi(40)] }, { g: 255 }, { g: -1 }, { g: 300 },
      { g: null }, { g: NaN }, { g: '200' }, { id: '' }, { mode: undefined }]
      .map((extra, index) => standard('skip' + index, 10, 201, extra)), null
  ];
  const points = group(records);
  assert.deepEqual(points.map(p => [p.c, p.n, p.mean]), [[10, 2, 200], [100, 1, 120], [1000, 1, 80]]);
  close(points[0].sd, Math.sqrt(200));
  close(points[0].cv, Math.sqrt(200) / 2);
  assert.equal(points[1].sd, null);
  assert.equal(points[1].cv, null);
  const curve = fit(records);
  assert.deepEqual(curve.points, points);
  assert.deepEqual(curve.records, ['c', 'a1', 'a2', 'b']);
  assert.deepEqual(group([]), []);
  assert.throws(() => fit(records.concat(records[0])), /编号重复/);
});

test('各浓度均值等权拟合，独立重复数不影响浓度权重，不修改原始数据', () => {
  const records = Object.freeze([
    standard('A', 10, 200), standard('B', 100, 130), standard('C', 100, 134),
    standard('D', 1000, 99.5), standard('E', 1000, 100.5), standard('F', 1000, 100)
  ].map(Object.freeze));
  const curve = fit(records);
  assert.equal(curve.min, 10);
  assert.equal(curve.max, 1000);
  close(curve.a, -50);
  close(curve.b, 244);
  close(curve.r2, 5000 / 5216);
  close(measure(144, curve).concentration, 100);
});

test('拒绝浓度档数不足、水平、正斜率或不可分辨的曲线', () => {
  const a = standard('A', 1, 25), b = standard('B', 10, 25);
  assert.throws(() => fit([a, b, standard('C', 10, 12)]), /不同/);
  assert.throws(() => fit([a, b, standard('C', 100, 12, { mode: 'demo' })]), /不同/);
  assert.throws(() => fit([a, b, standard('C', 100, Infinity)]), /不同/);
  assert.throws(() => fit([a, b, standard('C', 100, 25)]), /变化/);
  assert.throws(() => fit([a, b, standard('C', 100, 26)]), /负/);
  assert.throws(() => fit([a, b, standard('C', 1 + Number.EPSILON, 23)]), /接近/);
});

test('论文图 4F 使用 log10(nM)，图 4A 的 G=195 与公布的近似系数相符', () => {
  assert.equal(demo.id, 'DEMO');
  assert.equal(demo.mode, 'demo');
  assert.equal(demo.r2, 0.9803);
  assert.deepEqual(demo.points, []);
  assert.deepEqual(demo.records, []);
  assert.throws(() => { demo.a = 0; }, TypeError);
  close(measure(195, demo).concentration, 116.314005554586);
  close(measure(195, demo).concentration, 116.283, 0.05);
  close(measure(145.03, demo).concentration, 1000);
  // 仅为程序自测的人工线性数据，不是论文原始实验数据。
  const synthetic = [30, 50, 100, 500, 1000, 5000, 10000, 30000, 50000, 80000]
    .map((c, i) => standard('T' + i, c, 305.47 - 53.48 * Math.log10(c)));
  const curve = fit(synthetic);
  close(curve.a, -53.48);
  close(curve.b, 305.47);
  close(curve.r2, 1);
  for (const record of synthetic) close(measure(record.g, curve).concentration, record.known, 1e-8);
});

test('上下限均计入有效范围，处理浮点尾差，超范围及低于下限的检出限不出浓度', () => {
  const low = 305.47 - 53.48 * Math.log10(30);
  const high = 305.47 - 53.48 * Math.log10(80000);
  for (const delta of [0, 1e-13, -1e-13]) {
    assert.deepEqual(measure(low + delta, demo), { status: 'ok', concentration: 30 });
    assert.deepEqual(measure(high + delta, demo), { status: 'ok', concentration: 80000 });
  }
  assert.deepEqual(measure(low + 1e-6, demo), empty('below'));
  assert.deepEqual(measure(high - 1e-6, demo), empty('above'));
  assert.deepEqual(measure(305.47 - 53.48 * Math.log10(18), demo), empty('below'));
  assert.deepEqual(measure(0, demo), empty('above'));
  assert.deepEqual(measure(255, demo), empty('below'));
});

test('无曲线与非法输入分别标识，数值不会被隐式转换', () => {
  assert.deepEqual(measure(100, null), empty('uncalibrated'));
  assert.deepEqual(measure(100), empty('uncalibrated'));
  for (const g of [undefined, null, '100', NaN, -1, 256, Infinity]) {
    assert.deepEqual(measure(g, demo), empty('invalid'));
  }
  for (const patch of [{ a: 0 }, { a: 10 }, { a: -Infinity }, { b: null }, { b: NaN },
    { min: 0 }, { min: -1 }, { min: 80000 }, { max: 1 }, { max: Infinity }, { a: -1e-300 },
    { r2: Infinity }, { r2: -0.1 }, { r2: 1.01 }]) {
    assert.deepEqual(measure(100, { ...demo, ...patch }), empty('invalid'));
  }
});
