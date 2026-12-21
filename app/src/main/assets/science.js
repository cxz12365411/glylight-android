// 荧标 · 浓度统一用 nM。计算保留原始精度，仅由界面决定显示位数。
(function (root) {
  'use strict';

  const finite = Number.isFinite;
  const validG = (g) => finite(g) && g >= 0 && g <= 255;
  const near = (x, y, scale = 1) =>
    Math.abs(x - y) <= 64 * Number.EPSILON * Math.max(1, Math.abs(x), Math.abs(y), scale);

  // Liu et al., Microchemical Journal 221 (2026), 117118, Fig. 4F.
  // time 为论文在线发布日期。论文未给出完整的原始标准点重复记录。
  const demo = Object.freeze({
    id: 'DEMO',
    mode: 'demo',
    name: '论文图 4F · 演示曲线',
    time: '2026-01-25',
    device: 'Xiaomi MIX 4',
    light: '365 nm 紫外光 · 暗箱',
    a: -53.48,
    b: 305.47,
    r2: 0.9803,
    min: 30,
    max: 80000,
    records: Object.freeze([]),
    points: Object.freeze([]),
  });

  function stats(numbers) {
    if (!Array.isArray(numbers)) throw new Error('统计数据须为数值数组');
    let n = 0,
      mean = 0,
      m2 = 0;
    for (const value of numbers) {
      if (!finite(value)) throw new Error('统计数据中存在无效读数');
      const delta = value - mean;
      n++;
      mean += delta / n;
      m2 += delta * (value - mean);
    }
    if (!n) return { n: 0, mean: null, sd: null, cv: null };
    const sd = n > 1 ? Math.sqrt(Math.max(0, m2) / (n - 1)) : null;
    const cv = sd === null || mean === 0 ? null : (sd / Math.abs(mean)) * 100;
    if (!finite(mean) || !finite(m2) || (cv !== null && !finite(cv))) {
      throw new Error('统计结果超出有效数值范围');
    }
    return { n, mean, sd, cv };
  }

  function signal(rois) {
    if (!Array.isArray(rois) || rois.length !== 3) throw new Error('请在同一张照片上选取三处荧光区域');
    let sum = 0,
      saturated = false;
    for (const roi of rois) {
      if (
        !roi ||
        !validG(roi.g) ||
        !finite(roi.sat) ||
        roi.sat < 0 ||
        roi.sat > 1 ||
        (roi.n !== undefined && (!Number.isSafeInteger(roi.n) || roi.n < 1))
      ) {
        throw new Error('选区读数无效，请重新选取荧光区域');
      }
      sum += roi.g;
      if (roi.sat >= 0.01 || roi.g === 255) saturated = true;
    }
    // 每个选区等权，三处合成一个读数，不计作三次独立重复。
    return { g: sum / 3, saturated };
  }

  function eligible(record) {
    if (
      !record ||
      record.mode !== 'lab' ||
      record.kind !== 'standard' ||
      record.excluded ||
      record.saturated ||
      record.curveId === demo.id ||
      (record.status !== undefined && record.status !== 'standard' && record.status !== 'ok') ||
      typeof record.id !== 'string' ||
      !record.id.trim() ||
      !finite(record.known) ||
      record.known <= 0 ||
      !validG(record.g) ||
      record.g === 255
    )
      return false;
    // 可使用只含汇总读数的测量记录。有原始选区时也检查其饱和度和一致性。
    if (record.rois !== undefined) {
      try {
        const value = signal(record.rois);
        if (value.saturated || !near(value.g, record.g)) return false;
      } catch (_) {
        return false;
      }
    }
    return true;
  }

  function collect(records) {
    if (!Array.isArray(records)) throw new Error('请选择用于标定的实验记录');
    const ids = new Set(),
      levels = new Map();
    for (const record of records) {
      if (!eligible(record)) continue;
      if (ids.has(record.id)) throw new Error('标准记录编号重复，请核对独立测量记录');
      ids.add(record.id);
      if (!levels.has(record.known)) levels.set(record.known, []);
      levels.get(record.known).push(record.g);
    }
    const points = Array.from(levels, ([c, values]) => ({ c, ...stats(values) }));
    points.sort((left, right) => left.c - right.c);
    return { points, records: Array.from(ids) };
  }

  function group(records) {
    return collect(records).points;
  }

  function fit(records) {
    const data = collect(records);
    const points = data.points;
    if (points.length < 3) throw new Error('至少需要 3 个不同的有效正浓度标准点');
    // 每个浓度只占一个点。中心化后再计算，避免原始平方和相减的误差。
    const x = points.map((p) => Math.log10(p.c));
    const y = points.map((p) => p.mean);
    const mx = stats(x).mean,
      my = stats(y).mean;
    let xx = 0,
      xy = 0,
      yy = 0;
    for (let i = 0; i < points.length; i++) {
      if (i > 0 && near(x[i - 1], x[i])) throw new Error('标准浓度过于接近，无法可靠拟合');
      const dx = x[i] - mx,
        dy = y[i] - my;
      xx += dx * dx;
      xy += dx * dy;
      yy += dy * dy;
    }
    if (!(xx > 0) || !(yy > 0)) throw new Error('标准点浓度或绿色读数缺少变化，无法拟合');
    const a = xy / xx,
      b = my - a * mx;
    if (!finite(a) || !finite(b)) throw new Error('拟合参数无效，请检查标准点');
    if (a >= 0 || near(a * x[0] + b, a * x[x.length - 1] + b, Math.abs(b))) {
      throw new Error('草甘膦校准曲线的斜率须为负，且绿色读数应有可辨别的下降');
    }
    const r2 = Math.min(1, (xy * xy) / (xx * yy));
    if (!finite(r2)) throw new Error('拟合优度无效，请检查标准点');
    return { a, b, r2, min: points[0].c, max: points[points.length - 1].c, ...data };
  }

  function measure(g, curve) {
    const empty = (status) => ({ status, concentration: null });
    if (!validG(g)) return empty('invalid');
    if (curve == null) return empty('uncalibrated');
    const { a, b, min, max } = curve;
    if (
      ![a, b, min, max].every(finite) ||
      a >= 0 ||
      min <= 0 ||
      max <= min ||
      (curve.r2 !== undefined && (!finite(curve.r2) || curve.r2 < 0 || curve.r2 > 1))
    ) {
      return empty('invalid');
    }
    // 先在 G 轴判断范围。负斜率下，较高的 G 对应较低的浓度。
    // 端点吸收浮点运算尾差；不把超出量程的数值外推为有效结果。
    const gMinC = a * Math.log10(min) + b;
    const gMaxC = a * Math.log10(max) + b;
    const scale = Math.abs(b);
    if (!finite(gMinC) || !finite(gMaxC) || gMinC <= gMaxC || near(gMinC, gMaxC, scale)) {
      return empty('invalid');
    }
    if (near(g, gMinC, scale)) return { status: 'ok', concentration: min };
    if (near(g, gMaxC, scale)) return { status: 'ok', concentration: max };
    if (g > gMinC) return empty('below');
    if (g < gMaxC) return empty('above');
    const concentration = 10 ** ((g - b) / a);
    if (!finite(concentration) || concentration <= 0) return empty('invalid');
    return { status: 'ok', concentration };
  }

  root.Science = Object.freeze({ group, fit, measure, demo, stats, signal });
})(globalThis);
