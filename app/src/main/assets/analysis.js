/* Numerical core of the general workflow. This module is independent of UI and storage. */
(function (root) {
  'use strict';
  const metrics = {
    gb: { label: 'G/B', channels: 'gb', numer: 'g', den: 'b' },
    g: { label: 'G', channels: 'g' },
    b: { label: 'B', channels: 'b' },
    r: { label: 'R', channels: 'r' },
    Y: { label: '相对亮度 Y', channels: 'rgb' },
    bg: { label: 'B/G', channels: 'bg', numer: 'b', den: 'g' },
    l: { label: 'L* 明度', channels: 'rgb', color: true },
    a: { label: 'a* 红绿', channels: 'rgb', color: true, interval: true },
    bb: { label: 'b* 黄蓝', channels: 'rgb', color: true, interval: true },
    s: { label: 'S 饱和度 %', channels: 'rgb', color: true },
    v: { label: 'V 明值 %', channels: 'rgb', color: true },
    de: { label: 'ΔE₀₀', channels: 'rgb', color: true },
  };
  const types = { read: '读颜色', standard: '标准液', blank: '空白', sample: '未知样', qc: '质控样' };
  const status = {
    raw: '仅读颜色',
    standard: '标准液',
    blank: '空白样',
    ok: '范围内',
    low: '低于估算定量限',
    below: '低于标定范围',
    above: '高于标定范围',
    invalid: '信号不可用',
    unfit: '未标定',
    mismatch: '校正或参照不匹配',
    dependent: '与标定共用照片',
    qcOutside: '质控标称值超出范围',
  };
  const transforms = { lin: '线性', log: '对数' };
  const finite = Number.isFinite;
  function assert(cond, text) {
    if (!cond) throw Error(text);
  }
  function stats(values) {
    const n = values.length;
    if (!n) return { n: 0, mean: null, sd: null, cv: null };
    assert(values.every(finite), '读数缺失或无效');
    const mean = values.reduce((a, b) => a + b, 0) / n;
    const sd = n > 1 ? Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1)) : null;
    return { n, mean, sd, cv: sd === null || mean === 0 ? null : (100 * sd) / Math.abs(mean) };
  }
  function input(value) {
    const text = String(value).trim().replace(/。/g, '.');
    assert(/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text), '请填写完整的非负浓度数值');
    const n = Number(text);
    assert(
      finite(n) && n >= 0 && n <= 1e12 && (n >= 1e-12 || (n === 0 && !/[1-9]/.test(text.split(/[eE]/)[0]))),
      '浓度须为 0 或在 10⁻¹² 至 10¹² 之间，请调整单位',
    );
    return Number(n.toPrecision(14));
  }
  function signals(rois, anchor = '', anchorRGB = null) {
    assert(Array.isArray(rois) && rois.length === 3, '每管需要三处选区');
    const out = {};
    for (const k of ['r', 'g', 'b', 'Y']) {
      const ar = rois.map((z) => z[k]);
      assert(
        ar.every((v) => finite(v) && v >= 0 && v <= (k === 'Y' ? 1 : 255) + 1e-8),
        '不是有效的颜色读数',
      );
      out[k] = stats(ar).mean;
    }
    const vals = {},
      issues = {},
      disp = {},
      sd = {};
    const color = (z) => Chroma.describe([z.r, z.g, z.b], anchorRGB || anchor);
    const col = color(out),
      each = rois.map(color);
    for (const [k, m] of Object.entries(metrics)) {
      let why = '';
      if (rois.some((z) => z.transparent || !(z.n > 0))) why = '区域透明或无像素';
      const sat = Array.from(m.channels).filter((ch) =>
        rois.some((z) => z[{ r: 'satR', g: 'sat', b: 'satB' }[ch]] >= 0.01),
      );
      if (sat.length) why = sat.join('/').toUpperCase() + ' 通道高光截断 ≥1%';
      const clipped = Array.from(m.channels).some((ch) => rois.some((z) => z.blocked?.['rgb'.indexOf(ch)]));
      if (m.den && rois.some((z) => z[m.den] < 1)) why = '分母通道均值小于 1';
      if (clipped) why = '扣除或校正后通道越界，不能用于定量';
      if (k === 'de' && !anchor) why = '需先固定参照色';
      const value = (z, c) => (m.color ? c[k] : m.den ? (z[m.den] > 0 ? z[m.numer] / z[m.den] : null) : z[k]);
      const v = value(out, col);
      vals[k] = finite(v) && !clipped ? v : null;
      issues[k] = why;
      const s = why ? null : stats(rois.map((z, i) => value(z, each[i])));
      sd[k] = s?.sd ?? null;
      disp[k] = m.interval ? null : (s?.cv ?? null);
    }
    return {
      vals,
      issues,
      disp,
      sd,
      color: col,
      anchor,
      anchorRGB: anchorRGB || (anchor ? Chroma.parseHex(anchor) : null),
      key: 'raw',
    };
  }
  function protocol(r, metric) {
    return (
      (r.sig.key || 'raw') +
      (metric === 'de' ? '|' + JSON.stringify(r.sig.anchorRGB || r.sig.anchor || '') : '')
    );
  }
  // Enrich in memory only, preserving the six saved readings and all previous estimates.
  function upgrade(r) {
    if (!r.sig.color && r.rois?.length === 3) {
      const s = signals(r.rois);
      for (const k of ['vals', 'issues', 'disp']) Object.assign(s[k], r.sig[k]);
      r.sig = s;
    }
    return r;
  }
  function groups(rows, metric, kind = 'standard') {
    assert(Object.hasOwnProperty.call(metrics, metric), '未知信号类型');
    const levels = new Map();
    for (const r of rows) {
      if (r.kind !== kind || r.excluded) continue;
      const c = kind === 'blank' ? 0 : r.known;
      assert(finite(c) && (kind === 'blank' || c > 0), '标准浓度需要大于 0');
      assert(r.hash && r.id, '记录缺少原图或编号');
      const s = r.sig;
      assert(
        s && !s.issues[metric] && finite(s.vals[metric]),
        r.sample + ' · ' + (s?.issues[metric] || '缺少读数') + '，请复核选区',
      );
      if (!levels.has(c)) levels.set(c, new Map());
      const images = levels.get(c);
      if (!images.has(r.hash)) images.set(r.hash, []);
      images.get(r.hash).push(r);
    }
    return Array.from(levels, ([c, imgs]) => {
      // Multiple views of the same photo at one concentration carry only one weight.
      const rg = Array.from(imgs.values());
      const comb = rg.map((arr) => stats(arr.map((r) => r.sig.vals[metric])).mean);
      const q = { c, ...stats(comb), ids: rg.flat().map((r) => r.id) };
      if (metrics[metric].interval) q.cv = null;
      return q;
    }).sort((a, b) => a.c - b.c);
  }
  function line(points, model) {
    assert(['lin', 'log'].includes(model), '模型类型错误');
    const x = points.map((p) => (model === 'log' ? Math.log10(p.c) : p.c));
    const y = points.map((p) => p.mean);
    const mx = stats(x).mean,
      my = stats(y).mean;
    let sxx = 0,
      syy = 0,
      sxy = 0;
    for (let j = 0; j < x.length; j++) {
      const dx = x[j] - mx,
        dy = y[j] - my;
      sxx += dx * dx;
      syy += dy * dy;
      sxy += dx * dy;
      if (j > 0) assert(!near(x[j], x[j - 1]), '两个浓度过于接近，请检查浓度和单位');
    }
    assert(sxx > 0 && syy > 0, '信号或浓度没有变化');
    const a = sxy / sxx,
      b = my - a * mx;
    assert(finite(a) && finite(b) && !near(a * x[0] + b, a * x[x.length - 1] + b), '斜率过小，无法反算');
    const r2 = Math.min(1, Math.max(0, (sxy * sxy) / (sxx * syy)));
    return { model, a, b, r2, min: points[0].c, max: points[points.length - 1].c };
  }
  function near(a, b) {
    return Math.abs(a - b) <= Math.max(Number.MIN_VALUE, Math.abs(a), Math.abs(b)) * Number.EPSILON * 128;
  }
  function forward(fit, c) {
    return fit.a * (fit.model === 'log' ? Math.log10(c) : c) + fit.b;
  }
  function inverse(fit, v) {
    if (!fit || !finite(v)) return { state: fit ? 'invalid' : 'unfit', c: null };
    const lo = forward(fit, fit.min),
      hi = forward(fit, fit.max),
      dir = Math.sign(fit.a);
    if (!dir || ![lo, hi].every(finite) || near(lo, hi)) return { state: 'invalid', c: null };
    if ((v - lo) * dir < 0 && !near(v, lo)) return { state: 'below', c: null };
    if ((v - hi) * dir > 0 && !near(v, hi)) return { state: 'above', c: null };
    const x = (v - fit.b) / fit.a;
    const c = near(v, lo) ? fit.min : near(v, hi) ? fit.max : fit.model === 'log' ? 10 ** x : x;
    if (!finite(c) || c <= 0 || c < fit.min || c > fit.max) return { state: 'invalid', c: null };
    // Do not report a number below even a provisional LOQ.
    if (fit.limits?.loq > c && !near(fit.limits.loq, c)) return { state: 'low', c: null };
    return { state: 'ok', c };
  }
  function limits(rows, f) {
    const blanks = rows.filter((r) => r.kind === 'blank' && !r.excluded);
    let p;
    try {
      p = groups(blanks, f.metric, 'blank')[0];
    } catch (e) {
      return { n: 0, why: e.message, lod: null, loq: null };
    }
    const out = { n: p?.n || 0, sd: p?.sd ?? null, mean: p?.mean ?? null, lod: null, loq: null, why: '' };
    if (f.model !== 'lin') out.why = '仅对原浓度线性模型估算，未对 log 浓度套用公式';
    else if (out.n < 10) out.why = '本版要求至少 10 张独立空白图，当前 ' + out.n + ' 张';
    else if (!(out.sd > 0)) out.why = '空白信号无变化，请检查量化精度';
    else {
      out.lod = (3.3 * out.sd) / Math.abs(f.a);
      out.loq = (10 * out.sd) / Math.abs(f.a);
      if (!finite(out.lod) || !finite(out.loq))
        return { ...out, lod: null, loq: null, why: '数值不稳定，暂不估算' };
      out.why =
        '初估，需用低浓度样品验证。' +
        (out.loq > f.max ? '定量限超出标定上限。' : out.loq < f.min ? '低于最低标准，仍不外推。' : '');
    }
    return out;
  }
  function fit(rows, metric, model) {
    const points = groups(rows, metric);
    assert(points.length >= 3, '至少录入 3 个不同的正浓度，空白单列');
    const f = { ...line(points, model), metric, points };
    const candidates = rows.filter((r) => !r.excluded && ['standard', 'blank'].includes(r.kind));
    assert(new Set(candidates.map((r) => r.project)).size === 1, '不能跨项目合并标定');
    const keys = new Set(candidates.map((r) => protocol(r, metric)));
    assert(keys.size === 1, '校正方法、色卡目标或固定参照色不一致，请分项目标定');
    f.protocol = protocol(candidates[0], metric);
    f.handling = Chroma.describeRecipe(candidates[0].recipe);
    f.anchor = metric === 'de' ? candidates[0].sig.anchor : '';
    f.anchorRGB = metric === 'de' ? candidates[0].sig.anchorRGB : null;
    f.anchorSource = metric === 'de' ? candidates[0].recipe?.anchorSource || null : null;
    f.ids = candidates.map((r) => r.id);
    f.sources = Array.from(new Set(candidates.map((r) => r.hash)));
    f.nImages = new Set(candidates.filter((r) => r.kind === 'standard').map((r) => r.hash)).size;
    f.minN = Math.min(...points.map((p) => p.n));
    f.reversals = 0;
    const errors = [],
      held = [];
    let failed = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      p.expected = forward(f, p.c);
      p.residual = p.mean - p.expected;
      errors.push(p.residual ** 2);
      if (i && f.a * (p.mean - points[i - 1].mean) <= 0) f.reversals++;
      if (i > 0 && i < points.length - 1 && points.length >= 4) {
        try {
          const part = line(
            points.filter((_, j) => i !== j),
            model,
          );
          const q = inverse(part, p.mean);
          assert(q.state === 'ok' && Math.sign(part.a) === Math.sign(f.a), '留出后模型不适用');
          p.held = q.c;
          p.errPct = (100 * (p.held - p.c)) / p.c;
          held.push(Math.abs(p.errPct));
        } catch (_) {
          p.held = null;
          p.errPct = null;
          failed++;
        }
      }
    }
    f.rmse = Math.sqrt(stats(errors).mean);
    f.validation = { n: held.length, failed, mape: failed ? null : stats(held).mean };
    f.limits = limits(rows, f);
    f.byPhoto = crossPhoto(candidates, f);
    f.warnings = [];
    if (f.nImages > 1 && f.byPhoto.failed)
      f.warnings.push('整图留出有 ' + f.byPhoto.failed + ' 个图内浓度组反算失败');
    if (metric === 'de' && candidates.some((r) => r.sig.refHash && f.sources.includes(r.sig.refHash))) {
      f.validation = { n: 0, failed: 0, mape: null, reason: '参照来自标液图或空白图' };
      for (const p of f.points) {
        p.held = null;
        p.errPct = null;
      }
      f.warnings.push('参照取自标定照片，为防止信息泄漏，未计入留出评分');
    }
    if (f.nImages === 1) f.warnings.push('全部标液来自同一张照片，准确度尚未验证');
    else if (f.minN < 3) f.warnings.push('有浓度档不足三张不同照片');
    if (f.reversals) f.warnings.push(f.reversals + ' 处相邻信号未按斜率方向变化');
    if (failed) f.warnings.push('留出检查有 ' + failed + ' 档无法反算');
    if (points.length < 4) f.warnings.push('少于四档，未做留出检查');
    if (f.r2 < 0.95) f.warnings.push('拟合偏离较大，请看残差');
    if (f.limits.loq !== null && f.limits.loq >= f.max) f.warnings.push('估算定量限达到或超出上限');
    return f;
  }
  // Each fold excludes one photo entirely. Histograms of tube counts cannot increase its weight.
  function crossPhoto(rows, fit) {
    const byFile = new Map(),
      levels = new Map();
    for (const r of rows) {
      if (r.kind !== 'standard' || r.excluded) continue;
      let ar = byFile.get(r.hash);
      if (!ar) byFile.set(r.hash, (ar = new Map()));
      if (!ar.has(r.known)) ar.set(r.known, []);
      ar.get(r.known).push(r.sig.vals[fit.metric]);
    }
    const result = {
      photos: byFile.size,
      eligible: 0,
      n: 0,
      failed: 0,
      skipped: 0,
      mape: null,
      rmse: null,
      bias: null,
      folds: [],
      inside: { n: 0, failed: 0, mape: null },
    };
    if (
      fit.metric === 'de' &&
      rows.some((r) => r.sig.refHash && rows.some((t) => t.hash === r.sig.refHash))
    ) {
      result.reason = '固定参照取自标定照片，未做整图交叉验证';
      return result;
    }
    if (byFile.size < 2) {
      result.reason = '至少需要两张不同的标液照片，单图不能整图留出';
      return result;
    }
    for (const ar of byFile.values())
      for (const [c, values] of ar) {
        const signal = stats(values).mean;
        ar.set(c, signal);
        if (!levels.has(c)) levels.set(c, { sum: 0, n: 0 });
        const t = levels.get(c);
        t.sum += signal;
        t.n++;
      }
    const ordered = [...levels.keys()].sort((a, b) => a - b),
      err = [],
      pct = [];
    for (const [hash, ar] of byFile) {
      const train = [];
      for (const c of ordered) {
        const { sum, n } = levels.get(c);
        const count = n - Number(ar.has(c));
        if (count) train.push({ c, mean: (sum - (ar.get(c) ?? 0)) / count });
      }
      let part;
      if (train.length >= 3)
        try {
          part = line(train, fit.model);
        } catch {}
      for (const [c, signal] of ar) {
        const row = {
          hash,
          c,
          signal,
          nTrain: train.length,
          lo: train[0]?.c ?? null,
          hi: train[train.length - 1]?.c ?? null,
          pred: null,
          err: null,
        };
        result.folds.push(row);
        if (train.length < 3 || c < row.lo || c > row.hi) {
          row.state = train.length < 3 ? '训练档不足' : '标称在训练范围外';
          result.skipped++;
          continue;
        }
        result.eligible++;
        row.interior = c > row.lo && c < row.hi;
        const test = part ? inverse(part, signal) : null;
        if (!test || test.state !== 'ok' || Math.sign(part.a) !== Math.sign(fit.a)) {
          row.state = !part
            ? '训练失败'
            : Math.sign(part.a) !== Math.sign(fit.a)
              ? '斜率反向'
              : status[test.state];
          result.failed++;
          continue;
        }
        row.state = '范围内';
        row.pred = test.c;
        row.err = (100 * (test.c - c)) / c;
        err.push(test.c - c);
        pct.push(Math.abs(row.err));
        result.n++;
      }
    }
    // Pre-specified secondary endpoint: only levels strictly between the training
    // extremes. Extrapolation failures at endpoints remain in the main result.
    const middle = result.folds.filter((q) => q.interior);
    const errors = middle.filter((q) => Number.isFinite(q.err)).map((q) => Math.abs(q.err));
    result.inside.n = errors.length;
    result.inside.failed = middle.length - errors.length;
    if (errors.length && !result.inside.failed) result.inside.mape = stats(errors).mean;
    if (result.n && !result.failed) {
      result.mape = stats(pct).mean;
      result.rmse = Math.sqrt(stats(err.map((v) => v * v)).mean);
      result.bias = stats(err).mean;
    } else
      result.reason = result.failed ? '有可评估组反算失败，未汇总误差' : '其余照片需覆盖留出浓度并含至少三档';
    return result;
  }
  function compare(rows) {
    const out = [];
    for (const metric of Object.keys(metrics))
      for (const model of Object.keys(transforms)) {
        try {
          out.push(fit(rows, metric, model));
        } catch (e) {
          out.push({ metric, model, error: e.message });
        }
      }
    return out;
  }
  function evaluate(r, f) {
    if (!['sample', 'qc'].includes(r.kind)) return { state: r.kind === 'read' ? 'raw' : r.kind, c: null };
    if (!f) return { state: 'unfit', c: null };
    assert(f.project === r.project, '曲线与当前项目不一致');
    if (protocol(r, f.metric) !== (f.protocol || 'raw')) return { state: 'mismatch', c: null };
    if (
      r.kind === 'qc' &&
      (f.sources.includes(r.hash) ||
        (f.metric === 'de' && (r.hash === f.anchorSource?.hash || r.hash === r.sig.refHash)))
    )
      return { state: 'dependent', c: null };
    if (r.kind === 'qc') {
      assert(finite(r.known) && r.known > 0, '质控标称浓度须为正数');
      if (r.known < f.min || r.known > f.max || (f.limits?.loq && r.known < f.limits.loq))
        return { state: 'qcOutside', c: null };
    }
    const val = r.sig.vals[f.metric];
    if (r.sig.issues[f.metric] || !finite(val)) return { state: 'invalid', c: null };
    const out = inverse(f, val);
    if (out.state === 'ok' && r.kind === 'qc') {
      assert(finite(r.known) && r.known > 0, '质控标称浓度须为正数');
      out.bias = out.c - r.known;
      out.relative = (100 * out.bias) / r.known;
      out.percent = (100 * out.c) / r.known;
    }
    return out;
  }
  function quality(rows, f) {
    const qc = rows.filter((r) => r.kind === 'qc' && !r.excluded && r.curveId === f.id);
    const levels = new Map();
    for (const r of qc) {
      if (!levels.has(r.known)) levels.set(r.known, new Map());
      const groups = levels.get(r.known);
      if (!groups.has(r.hash)) groups.set(r.hash, []);
      groups.get(r.hash).push(r.result.c);
    }
    return Array.from(levels, ([c, images]) => {
      const bins = Array.from(images.values());
      const valid = bins.filter((l) => l.every(finite)).map((l) => stats(l).mean);
      const summary = stats(valid);
      return { c, ...summary, nAll: bins.length, bias: summary.n ? (100 * (summary.mean - c)) / c : null };
    }).sort((a, b) => a.c - b.c);
  }
  root.General = Object.freeze({
    metrics,
    protocol,
    upgrade,
    crossPhoto,
    stats,
    signals,
    fit,
    groups,
    compare,
    forward,
    inverse,
    evaluate,
    quality,
    types,
    status,
    transforms,
    input,
  });
})(globalThis);
