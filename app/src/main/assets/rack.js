/* Dark-field rack proposal, grid editor, and native pixel readout. All positions
 * are upright pixel indices; detection uses a downsampled preview only. */
(function (root) {
  'use strict';
  const clamp = (v, l, h) => Math.max(l, Math.min(h, v));
  const odd = (v) => Math.max(3, 2 * Math.round((v - 1) / 2) + 1);
  const q = (items, f) => items.slice().sort((a, b) => a - b)[Math.floor((items.length - 1) * f)] || 0;
  function ranges(arr, limit, gap = 1, min = 2) {
    const result = [];
    let low = -1,
      last = -2;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] > limit) {
        if (low < 0) low = i;
        last = i;
      } else if (low >= 0 && i - last > gap) {
        if (last - low + 1 >= min) result.push([low, last]);
        low = -1;
      }
    }
    if (low >= 0 && last - low + 1 >= min) result.push([low, last]);
    return result;
  }
  function smooth(a, half) {
    const b = Array(a.length + 1).fill(0);
    for (let i = 0; i < a.length; i++) b[i + 1] = b[i] + a[i];
    return a.map((_, i) => {
      const lo = Math.max(0, i - half),
        hi = Math.min(a.length, i + half + 1);
      return (b[hi] - b[lo]) / (hi - lo);
    });
  }
  function detect({ width: w, height: h, data: pix }) {
    const generic = {
      ok: false,
      base: [],
      middle: [],
      l: 0,
      t: 0,
      r: w,
      b: h,
      spacing: w * 0.5,
      reason: '未找到规则排列的管列，请指定管数并移动白圈',
    };
    if (w < 30 || h < 30) return generic;
    const mask = new Uint8Array(w * h),
      strength = new Float32Array(w * h),
      row = Array(h).fill(0);
    for (let i = 0; i < w * h; i++) {
      const r = pix[4 * i],
        g = pix[4 * i + 1],
        b = pix[4 * i + 2],
        hi = Math.max(r, g, b),
        lo = Math.min(r, g, b);
      if (pix[4 * i + 3] < 255 || lo > 160 || hi - lo < 13) continue;
      if (hi > 32) {
        mask[i] = 1;
        row[Math.floor(i / w)]++;
      }
      strength[i] = (hi + 0.6 * (r + g + b - hi - lo)) * 0.625;
    }
    const peak = Math.max(...row);
    if (peak < w * 0.065) return generic;
    const bands = ranges(row, peak * 0.23, Math.max(2, h * 0.02), Math.max(10, h * 0.1));
    if (!bands.length) return generic;
    const [t, b] = bands.sort((a, c) => c[1] - c[0] - (a[1] - a[0]))[0],
      height = b - t + 1;
    const occ = Array(w).fill(0);
    for (let y = t; y <= b; y++) for (let x = 0; x < w; x++) occ[x] += mask[y * w + x] / height;
    const any = ranges(occ, 0.23, Math.max(2, w * 0.008), Math.max(4, w * 0.009));
    if (!any.length) return generic;
    let l = any[0][0],
      r = any[any.length - 1][1] + 1;
    // A continuous dark-coloured photo panel takes precedence over separate printed bars.
    const big = any.find((a) => a[1] - a[0] > w * 0.28 && a[1] - a[0] > height * 0.49);
    if (big && any.length > 1 && big[1] - big[0] > w * 0.43) {
      l = big[0];
      r = big[1] + 1;
    }
    if (r - l < 20) return generic;
    const D = { ...generic, l, t, r, b: b + 1 };
    function band(lo, hi) {
      const a = Array(r - l).fill(0);
      let n = 0;
      for (let y = Math.floor(t + lo * height); y < t + hi * height; y++) {
        for (let x = l; x < r; x++) a[x - l] += strength[y * w + x];
        n++;
      }
      return smooth(
        a.map((v) => v / n),
        Math.max(1, Math.round(a.length * 0.004)),
      );
    }
    const body = band(0.27, 0.61),
      base = band(0.78, 0.91);
    function spans(s) {
      const p = q(s, 0.08),
        u = q(s, 0.89);
      if (u - p < 12) return [];
      const runs = ranges(
        s,
        p + 0.39 * (u - p),
        Math.max(1, s.length * 0.009),
        Math.max(4, s.length * 0.016),
      );
      const widths = runs.map(([a, b]) => b - a + 1),
        md = q(widths, 0.6);
      return runs
        .filter(([a, b]) => b - a + 1 >= md * 0.43 && b - a + 1 <= md * 2.2)
        .map(([a, b]) => ({ x: l + (a + b + 1) * 0.5, w: b - a + 1 }));
    }
    let center = spans(body),
      low = spans(base);
    if (center.length < 2 || center.length > 12) return D;
    const gaps = center.slice(1).map((pt, i) => pt.x - center[i].x);
    const spacing = q(gaps, 0.5);
    if (
      gaps.some((dx) => dx < 0.54 * spacing || dx > 1.65 * spacing) ||
      center.some((v) => v.w > spacing * 0.94)
    )
      return D;
    if (center[center.length - 1].x - center[0].x < (r - l) * 0.31) return D;
    const choice = center.map((pt) => low.find((z) => Math.abs(z.x - pt.x) < 0.23 * spacing) || pt);
    // When the scene is mostly black, the bounding box may end at the liquid itself.
    const stable = choice.every((z, i) => z !== center[i]);
    return {
      ...D,
      ok: true,
      spacing,
      base: choice,
      middle: center,
      reason: stable ? '请检查每支管的白圈是否在均匀发光区域' : '管底对比不足，建议切换管身或手调',
    };
  }
  async function open(file) {
    const src = await SourcePixels.inspect(file);
    const bitmap = await createImageBitmap(src.raw);
    delete src.raw;
    if (src.w !== bitmap.width || src.h !== bitmap.height) {
      bitmap.close();
      throw Error('照片方向或尺寸异常，请用相册另存后重试');
    }
    if (Math.min(src.width, src.height) < 20) {
      bitmap.close();
      throw Error('照片过小，请导入较大的原始照片');
    }
    src.bitmap = bitmap;
    const preview = document.createElement('canvas');
    const scale = Math.min(1, 1200 / Math.max(src.width, src.height));
    preview.width = Math.round(src.width * scale);
    preview.height = Math.round(src.height * scale);
    const cx = preview.getContext('2d', { willReadFrequently: true });
    cx.scale(preview.width / src.width, preview.height / src.height);
    cx.transform(...src.transform);
    cx.drawImage(bitmap, 0, 0);
    const d = detect(cx.getImageData(0, 0, preview.width, preview.height));
    const sx = src.width / preview.width,
      sy = src.height / preview.height;
    for (const k of ['l', 'r', 'spacing']) d[k] *= sx;
    for (const k of ['t', 'b']) d[k] *= sy;
    for (const k of ['base', 'middle']) d[k] = d[k].map((p) => ({ x: p.x * sx, w: p.w * sx }));
    const tile = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())),
      (n) => n.toString(16).padStart(2, '0'),
    ).join('');
    const ext = bitmap && file.size ? await file.slice(0, 1).arrayBuffer() : null;
    return {
      src,
      d,
      tile,
      hash,
      file,
      ext: { 255: 'jpg', 137: 'png', 82: 'webp' }[new Uint8Array(ext)[0]] || 'jpg',
      destroy() {
        bitmap.close();
        tile.canvas.width = 1;
      },
    };
  }
  function maxD(w, h, axis) {
    return Math.max(
      3,
      Math.min(501, Math.floor(Math.min(axis === 'h' ? w / 3.8 : h / 3.8, axis === 'h' ? h : w) - 1)),
    );
  }
  function normalize(m, w, h) {
    const hi = maxD(w, h, m.axis);
    m.d = clamp(odd(m.d), 3, hi % 2 === 0 ? hi - 1 : hi);
    m.step = Math.max(m.d + 1, Math.round(m.d * 1.3));
    const rx = (m.d - 1) / 2 + (m.axis === 'h' ? m.step : 0),
      ry = (m.d - 1) / 2 + (m.axis === 'v' ? m.step : 0);
    for (const p of m.centers) {
      p.x = clamp(Math.round(p.x), rx, w - rx - 1);
      p.y = clamp(Math.round(p.y), ry, h - ry - 1);
    }
    return m;
  }
  function propose(box, mode = 'base', n = 0) {
    const {
      d,
      src: { width: w, height: h },
    } = box;
    const auto = d.ok && (!n || d.base.length === n);
    if (!n) n = auto ? d.base.length : 1;
    const one = n === 1,
      axis = mode === 'row' ? 'h' : 'v';
    const l = one ? 0 : d.l,
      r = one ? w : d.r,
      t = one ? 0 : d.t,
      b = one ? h : d.b;
    const pitch = auto ? d.spacing : (r - l) / n;
    const diameter = one
      ? Math.min(w, h) * 0.103
      : Math.min((b - t) * 0.046, pitch * (axis === 'h' ? 0.086 : 0.125));
    const centers = Array.from({ length: n }, (_, i) => {
      const ref = auto && !one ? (mode === 'base' ? d.base : d.middle)[i] : null;
      const x = ref ? ref.x : l + pitch * (i + 0.5);
      return { x: Math.floor(x), y: Math.floor(t + (b - t) * (mode === 'base' ? 0.8425 : 0.5)) };
    });
    return normalize({ centers, d: odd(diameter), axis, mode }, w, h);
  }
  function areas(m, i) {
    const p = m.centers[i],
      v = (m.d - 1) / 2;
    return [-1, 0, 1].map((n) => ({
      shape: 'circle',
      x: p.x - v + (m.axis === 'h' ? n * m.step : 0),
      y: p.y - v + (m.axis === 'v' ? n * m.step : 0),
      w: m.d,
      h: m.d,
    }));
  }
  function check(m, w, h) {
    const all = m.centers.flatMap((_, i) => areas(m, i));
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      if (a.x < 0 || a.y < 0 || a.x + a.w > w || a.y + a.h > h) return '取样区超出照片，请重设';
      for (let j = 0; j < i; j++)
        if (Math.hypot(a.x - all[j].x, a.y - all[j].y) < m.d)
          return '第 ' + (1 + Math.floor(j / 3)) + ' 与第 ' + (1 + Math.floor(i / 3)) + ' 管的选区重叠';
    }
    if (m.centers.some((p, i) => i && p.x <= m.centers[i - 1].x)) return '请让各管按编号从左到右排列';
    return '';
  }
  function read(box, m, recipe = null) {
    return m.centers.map((_, i) => {
      const rois = areas(m, i).map((a) => SourcePixels.sample(box.tile, box.src, a));
      return Chroma.process(rois, recipe);
    });
  }
  // The same three masks move together. The original measurement always remains the central reading.
  async function probe(box, m, recipe = null) {
    const err = check(m, box.src.width, box.src.height);
    if (err) throw Error(err);
    const result = [];
    for (let i = 0; i < m.centers.length; ++i) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const samples = [];
      for (const dy of [-2, 0, 2])
        for (const dx of [-2, 0, 2]) {
          const shifted = {
            ...m,
            centers: m.centers.map((p, j) => (j === i ? { x: p.x + dx, y: p.y + dy } : p)),
          };
          const invalid =
            check(shifted, box.src.width, box.src.height) || Chroma.conflict(recipe, areas(shifted, i));
          if (invalid) {
            samples.push({ dx, dy, invalid });
            continue;
          }
          const rois = areas(shifted, i).map((a) => SourcePixels.sample(box.tile, box.src, a));
          const { vals, issues } = Chroma.process(rois, recipe).sig;
          samples.push({ dx, dy, vals, issues });
        }
      const summary = {};
      for (const key of Object.keys(General.metrics)) {
        const values = samples
          .filter((s) => s.vals && !s.issues[key] && Number.isFinite(s.vals[key]))
          .map((s) => s.vals[key]);
        summary[key] = {
          n: values.length,
          lo: values.length ? Math.min(...values) : null,
          hi: values.length ? Math.max(...values) : null,
        };
      }
      result.push({ offset: 2, samples, summary });
    }
    return result;
  }
  function viewport(canvas, src, model, change, initial = 0, readonly = false, panel = null, marker = null) {
    const { width: w, height: h } = src,
      ctx = canvas.getContext('2d');
    let scale = 1,
      ox = 0,
      oy = 0,
      zoom = 1,
      cx = w / 2,
      cy = h / 2,
      vw = 0,
      vh = 0,
      active = initial;
    let firstView = true;
    let drag = null,
      pending = 0;
    const draw = () => {
      const bounds = canvas.getBoundingClientRect();
      vw = bounds.width;
      vh = bounds.height;
      if (!vw || !vh) return;
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      const cw = Math.round(vw * dpr),
        ch = Math.round(vh * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      if (
        firstView &&
        panel?.ok &&
        model.centers.length > 1 &&
        model.centers.every((q) => q.x >= panel.l && q.x <= panel.r && q.y >= panel.t && q.y <= panel.b)
      ) {
        zoom = clamp(
          Math.min(vw / (panel.r - panel.l + 14), vh / (panel.b - panel.t + 30)) / Math.min(vw / w, vh / h),
          1,
          5,
        );
        cx = (panel.l + panel.r) / 2;
        cy = (panel.t + panel.b) / 2;
      }
      firstView = false;
      scale = Math.min(vw / w, vh / h) * zoom;
      if (vw >= scale * w) cx = w / 2;
      else cx = clamp(cx, vw / 2 / scale, w - vw / 2 / scale);
      if (vh >= scale * h) cy = h / 2;
      else cy = clamp(cy, vh / 2 / scale, h - vh / 2 / scale);
      ox = vw / 2 - cx * scale;
      oy = vh / 2 - cy * scale;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#0b222d';
      ctx.fillRect(0, 0, vw, vh);
      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(scale, scale);
      ctx.transform(...src.transform);
      ctx.drawImage(src.bitmap, 0, 0);
      ctx.restore();
      model.centers.forEach((p, i) => {
        const x = ox + (p.x + 0.5) * scale,
          y = oy + (p.y + 0.5) * scale;
        const r = (model.d * scale) / 2;
        const chosen = i === active;
        for (const a of areas(model, i)) {
          ctx.beginPath();
          ctx.arc(ox + (a.x + a.w / 2) * scale, oy + (a.y + a.h / 2) * scale, r, 0, Math.PI * 2);
          ctx.lineWidth = 3.7;
          ctx.strokeStyle = 'rgba(7,28,40,.83)';
          ctx.stroke();
          ctx.lineWidth = 1.65;
          ctx.strokeStyle = chosen ? '#4affd1' : 'white';
          ctx.stroke();
        }
        let yy = y - (model.axis === 'v' ? model.step * scale : 0) - r - 15;
        if (yy < 11) yy = y + (model.axis === 'v' ? model.step * scale : 0) + r + 15;
        if (x < 0 || x > vw || yy < 0 || yy > vh) return;
        ctx.fillStyle = chosen ? '#44f8cf' : '#122e3f';
        ctx.beginPath();
        ctx.arc(x, yy, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = chosen ? '#122e3f' : 'white';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = chosen ? '#092d33' : '#fff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText(i + 1, x, yy + 0.5);
      });
      if (marker) {
        for (const p of marker.list()) {
          const x = ox + (p.x + 0.5) * scale,
            y = oy + (p.y + 0.5) * scale,
            r = (p.d * scale) / 2;
          ctx.save();
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          if (p.pointer) {
            const tick = Math.max(7, r + 2);
            for (const [dx, dy] of [
              [0, 1],
              [0, -1],
              [1, 0],
              [-1, 0],
            ]) {
              ctx.moveTo(x + dx * tick, y + dy * tick);
              ctx.lineTo(x + dx * (tick + 10), y + dy * (tick + 10));
            }
          }
          ctx.lineWidth = 4;
          ctx.strokeStyle = '#152c36';
          ctx.stroke();
          ctx.lineWidth = 2;
          ctx.strokeStyle = p.pointer ? '#fff067' : p.role === '背' ? '#f7aa51' : '#ff9aba';
          ctx.stroke();
          if (p.role) {
            ctx.fillStyle = ctx.strokeStyle;
            ctx.beginPath();
            ctx.roundRect?.(x - 11, y + r + 3, 22, 18, 5);
            if (!ctx.roundRect) ctx.rect(x - 11, y + r + 3, 22, 18);
            ctx.fill();
            ctx.fillStyle = '#0c2936';
            ctx.font = 'bold 12px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(p.role, x, y + r + 12);
          }
          ctx.restore();
        }
      }
    };
    const select = (i) => {
      active = i;
      if (zoom > 1) {
        cx = model.centers[i].x;
        cy = model.centers[i].y;
      }
      draw();
    };
    function zoomBy(n) {
      zoom = n === 0 ? 1 : clamp(zoom * n, 1, 15);
      const target = marker?.pointer || model.centers[active];
      cx = target.x;
      cy = target.y;
      draw();
    }
    const pos = (e) => {
      const b = canvas.getBoundingClientRect();
      return { x: e.clientX - b.x, y: e.clientY - b.y };
    };
    canvas.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      const a = pos(e);
      let best = Infinity,
        hit = -1;
      model.centers.forEach((p, i) => {
        const dx = a.x - ox - (p.x + 0.5) * scale,
          dy = a.y - oy - (p.y + 0.5) * scale;
        const dist = Math.hypot(
          Math.max(0, Math.abs(dx) - (model.axis === 'h' ? model.step * scale : 0)),
          Math.max(0, Math.abs(dy) - (model.axis === 'v' ? model.step * scale : 0)),
        );
        if (dist < best && dist < Math.max(16, model.d * scale * 0.65)) {
          best = dist;
          hit = i;
        }
      });
      if (marker?.tap) hit = -1;
      if (hit >= 0) {
        active = hit;
        draw();
        if (readonly) {
          change(active, false);
          return;
        }
        change(active, false);
      }
      const p = model.centers[active];
      drag = { id: e.pointerId, hit: readonly ? -1 : hit, a, x: p.x, y: p.y, cx, cy };
      canvas.setPointerCapture(e.pointerId);
    };
    canvas.onpointermove = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const a = pos(e),
        dx = (a.x - drag.a.x) / scale,
        dy = (a.y - drag.a.y) / scale;
      if (drag.hit >= 0) {
        const p = model.centers[active];
        p.x = drag.x + dx;
        p.y = drag.y + dy;
        normalize(model, w, h);
      } else {
        cx = drag.cx - dx;
        cy = drag.cy - dy;
      }
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(draw);
    };
    canvas.onpointerup = canvas.onpointercancel = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const a = pos(e);
      if (marker?.tap && e.type === 'pointerup' && Math.hypot(a.x - drag.a.x, a.y - drag.a.y) < 5) {
        const px = Math.floor((a.x - ox) / scale),
          py = Math.floor((a.y - oy) / scale);
        drag = null;
        if (px >= 0 && py >= 0 && px < w && py < h) marker.tap(px, py);
        draw();
        return;
      }
      if (
        !readonly &&
        drag.hit < 0 &&
        Math.hypot(a.x - drag.a.x, a.y - drag.a.y) < 4 &&
        e.type === 'pointerup'
      ) {
        const p = model.centers[active];
        if (a.x < ox || a.y < oy || a.x >= ox + w * scale || a.y >= oy + h * scale) {
          drag = null;
          return;
        }
        p.x = (a.x - ox) / scale - 0.5;
        p.y = (a.y - oy) / scale - 0.5;
        normalize(model, w, h);
        drag.hit = active;
      }
      const changed = drag.hit >= 0;
      drag = null;
      draw();
      if (changed) change(active, true);
    };
    const resize = new ResizeObserver(draw);
    resize.observe(canvas);
    draw();
    return {
      select,
      zoomBy,
      draw,
      destroy() {
        resize.disconnect();
        cancelAnimationFrame(pending);
        canvas.onpointerdown = canvas.onpointermove = canvas.onpointerup = canvas.onpointercancel = null;
      },
    };
  }
  root.Rack = Object.freeze({ detect, open, normalize, propose, areas, check, read, probe, maxD, viewport });
})(globalThis);
