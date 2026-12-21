/*
 * 荧标 · Three-region fluorescence sampler. Browser/WebView, no dependencies.
 * The view is a projection only. Analysis always uses the decoded source at
 * 1:1 with a right-angle EXIF transform, never a screenshot or the preview.
 */
(function () {
  'use strict';

  const clip = (n, lo, hi) => Math.max(lo, Math.min(n, hi));
  const distance = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const invalid = '无法识别照片，请使用完整的 JPEG、PNG 或静态 WebP 文件。';
  const large = '照片过大。请改用 2400 万像素以内、长边不超过 8192 像素、大小不超过 32 MB 的照片。';
  const bytes = async (blob, start, length) =>
    new DataView(await blob.slice(start, start + length).arrayBuffer());
  const tag = (dv, pos) =>
    String.fromCharCode(dv.getUint8(pos), dv.getUint8(pos + 1), dv.getUint8(pos + 2), dv.getUint8(pos + 3));

  // IFD0 has a SHORT orientation field, inline in the entry. Only read that
  // field; never follow thumbnail, GPS or vendor-private metadata pointers.
  async function readExif(blob, offset, length) {
    const dv = await bytes(blob, offset, Math.min(length, 131072));
    if (dv.byteLength < 10) return null;
    const t = tag(dv, 0) === 'Exif' ? 6 : 0;
    if (dv.byteLength < t + 10) return null;
    const le = dv.getUint16(t) === 0x4949;
    if ((!le && dv.getUint16(t) !== 0x4d4d) || dv.getUint16(t + 2, le) !== 42) return null;
    const ifd = t + dv.getUint32(t + 4, le);
    if (ifd + 2 > dv.byteLength) return null;
    const count = dv.getUint16(ifd, le);
    for (let i = 0, p = ifd + 2; i < count && p + 12 <= dv.byteLength; i++, p += 12) {
      if (dv.getUint16(p, le) !== 0x0112 || dv.getUint16(p + 2, le) !== 3 || dv.getUint32(p + 4, le) !== 1)
        continue;
      const orientation = dv.getUint16(p + 8, le);
      if (orientation >= 1 && orientation <= 8) return { orientation, pos: offset + p + 8, le };
    }
    return null;
  }

  // Check the encoded size before allocating a bitmap. Jump over compressed
  // data rather than reading a second file-sized ArrayBuffer on the phone.
  async function inspect(blob) {
    if (!blob || blob.size < 16) throw Error(invalid);
    if (blob.size > 32 * 1024 * 1024) throw Error(large);
    const dv = await bytes(blob, 0, 65536);
    let w = 0,
      h = 0,
      meta,
      mime,
      pngExif;
    const animated = '不支持动态图片，请导入单张静态照片。';
    if (dv.getUint16(0) === 0xffd8) {
      mime = 'image/jpeg';
      let p = 2;
      for (let i = 0; i < 512 && p + 4 <= blob.size; i++) {
        const local = p + 10 <= dv.byteLength;
        const b = local ? dv : await bytes(blob, p, 10);
        const j = local ? p : 0;
        const m = b.getUint8(j + 1);
        if (b.getUint8(j) !== 0xff || m === 0xda || m === 0xd9) break;
        if (m === 0xff) {
          p++;
          continue;
        }
        const size = b.getUint16(j + 2);
        if (size < 2 || p + 2 + size > blob.size) throw Error(invalid);
        if (m === 0xe1 && !meta && size >= 8 && tag(b, j + 4) === 'Exif')
          meta = await readExif(blob, p + 4, size - 2);
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
          h = b.getUint16(j + 5);
          w = b.getUint16(j + 7);
        }
        p += size + 2;
      }
    } else if (dv.getUint32(0) === 0x89504e47 && tag(dv, 12) === 'IHDR' && dv.byteLength >= 24) {
      mime = 'image/png';
      w = dv.getUint32(16);
      h = dv.getUint32(20);
      let p = 8;
      for (let i = 0; p + 12 <= blob.size && i < 2048; i++) {
        const local = p + 8 <= dv.byteLength;
        const b = local ? dv : await bytes(blob, p, 8);
        const j = local ? p : 0;
        const name = tag(b, j + 4);
        const size = b.getUint32(j);
        if (p + 12 + size > blob.size) throw Error(invalid);
        if (name === 'acTL') throw Error(animated);
        if (name === 'IEND') break;
        if (name === 'eXIf' && !meta) {
          meta = await readExif(blob, p + 8, size);
          pngExif = [p, p + size + 12];
        }
        p += size + 12;
      }
    } else if (tag(dv, 0) === 'RIFF' && tag(dv, 8) === 'WEBP') {
      mime = 'image/webp';
      let p = 12;
      for (let i = 0; i < 512 && p + 8 <= blob.size; i++) {
        const local = p + 18 <= dv.byteLength;
        const b = local ? dv : await bytes(blob, p, 18);
        const j = local ? p : 0;
        const name = tag(b, j),
          size = b.getUint32(j + 4, true);
        if (p + 8 + size > blob.size) throw Error(invalid);
        if (name === 'ANIM') throw Error(animated);
        if (name === 'VP8X') {
          if (b.getUint8(j + 8) & 2) throw Error(animated);
          w = 1 + (b.getUint32(j + 11, true) >>> 8);
          h = 1 + (b.getUint32(j + 14, true) >>> 8);
        } else if (name === 'VP8 ' && !w) {
          w = b.getUint16(j + 14, true) & 16383;
          h = b.getUint16(j + 16, true) & 16383;
        } else if (name === 'VP8L' && !w) {
          const bits = b.getUint32(j + 9, true);
          w = 1 + (bits & 16383);
          h = 1 + ((bits >>> 14) & 16383);
        } else if (name === 'EXIF' && !meta) {
          meta = await readExif(blob, p + 8, size);
        }
        p += 8 + size + (size & 1);
      }
    }
    if (!w || !h) throw Error(invalid);
    if (Math.max(w, h) > 8192 || w * h > 24000000) throw Error(large);
    if (Math.min(w, h) < 8) throw Error('照片分辨率太低，无法选取三处区域。');

    // Suppress automatic EXIF rotation in a temporary, sliced Blob. PNG
    // chunks have CRCs, so omit eXIf as a whole. The file saved by the
    // caller is never rewritten. This also handles mirror orientations.
    let raw = blob;
    const orientation = meta ? meta.orientation : 1;
    if (orientation !== 1) {
      const parts = pngExif
        ? [blob.slice(0, pngExif[0]), blob.slice(pngExif[1])]
        : [blob.slice(0, meta.pos), new Uint8Array(meta.le ? [1, 0] : [0, 1]), blob.slice(meta.pos + 2)];
      raw = new Blob(parts, { type: mime });
    }
    const transform = [
      null,
      [1, 0, 0, 1, 0, 0],
      [-1, 0, 0, 1, w, 0],
      [-1, 0, 0, -1, w, h],
      [1, 0, 0, -1, 0, h],
      [0, 1, 1, 0, 0, 0],
      [0, 1, -1, 0, h, 0],
      [0, -1, -1, 0, h, w],
      [0, -1, 1, 0, 0, w],
    ][orientation];
    return {
      raw,
      w,
      h,
      width: orientation >= 5 ? h : w,
      height: orientation >= 5 ? w : h,
      orientation,
      transform,
    };
  }

  function conflict(p, q) {
    const dx = Math.abs(p.x - q.x),
      dy = Math.abs(p.y - q.y);
    return p.shape === 'rect' ? dx < p.w && dy < p.h : dx * dx + dy * dy < p.w * p.w;
  }

  // Integer upright coordinates, top-left origin, half-open bounding box.
  // Disk membership uses pixel centers. No rounding of reported averages.
  const linear = Float64Array.from({ length: 256 }, (_, i) => {
    const c = i / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  function sample(ctx, source, roi, expanded = false) {
    let Y = 0,
      satR = 0,
      satB = 0,
      centerRGB = null,
      lr = 0,
      lg = 0,
      lb = 0;
    const { x, y, w, h, shape } = roi;
    const tw = Math.min(512, w),
      th = Math.min(512, h);
    if (ctx.canvas.width !== tw) ctx.canvas.width = tw;
    if (ctx.canvas.height !== th) ctx.canvas.height = th;
    ctx.imageSmoothingEnabled = false;
    const [a, b, c, d, tx, ty] = source.transform;
    let r = 0,
      g = 0,
      blue = 0,
      n = 0,
      sat = 0,
      transparent = false;
    for (let j = 0; j < h; j += th)
      for (let i = 0; i < w; i += tw) {
        const cols = Math.min(tw, w - i),
          rows = Math.min(th, h - j);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, tw, th);
        ctx.setTransform(a, b, c, d, tx - x - i, ty - y - j);
        ctx.drawImage(source.bitmap, 0, 0);
        const data = ctx.getImageData(0, 0, cols, rows).data;
        for (let py = 0, k = 0; py < rows; py++) {
          const yy = 2 * (j + py) + 1 - h;
          for (let px = 0; px < cols; px++, k += 4) {
            const xx = 2 * (i + px) + 1 - w;
            if (shape === 'circle' && xx * xx + yy * yy > w * w) continue;
            if (data[k + 3] !== 255) transparent = true;
            r += data[k];
            g += data[k + 1];
            blue += data[k + 2];
            if (data[k + 1] === 255) sat++;
            if (expanded) {
              if (xx === 0 && yy === 0) centerRGB = [data[k], data[k + 1], data[k + 2]];
              if (data[k] === 255) satR++;
              if (data[k + 2] === 255) satB++;
              lr += linear[data[k]];
              lg += linear[data[k + 1]];
              lb += linear[data[k + 2]];
              Y += 0.2126 * linear[data[k]] + 0.7152 * linear[data[k + 1]] + 0.0722 * linear[data[k + 2]];
            }
            n++;
          }
        }
      }
    if (expanded)
      return {
        ...roi,
        r: r / n,
        g: g / n,
        b: blue / n,
        n,
        sat: sat / n,
        satR: satR / n,
        satB: satB / n,
        Y: Y / n,
        lin: [lr / n, lg / n, lb / n],
        centerRGB,
        transparent,
      };
    return { values: { ...roi, r: r / n, g: g / n, b: blue / n, n, sat: sat / n }, transparent };
  }

  class RoiEditor {
    constructor(container, onChange) {
      this.el = container;
      this.onChange = onChange;
      this.canvas = document.createElement('canvas');
      const cv = this.canvas;
      cv.className = 'gl-roi';
      cv.tabIndex = 0;
      cv.setAttribute(
        'aria-label',
        '三处取样区。拖动圆框或点按照片移动选区，双指缩放和平移，数字键切换，方向键微调。',
      );
      Object.assign(cv.style, {
        display: 'block',
        width: '100%',
        height: '100%',
        background: '#0b2227',
        userSelect: 'none',
        touchAction: 'none',
        cursor: 'crosshair',
      });
      container.appendChild(cv);
      this.ctx = cv.getContext('2d');
      this.back = document.createElement('canvas');
      this.tile = document.createElement('canvas').getContext('2d', {
        willReadFrequently: true,
        colorSpace: 'srgb',
      });
      this.shape = 'circle';
      this.fraction = 0.12;
      this.active = 0;
      this.version = 0;
      this.points = new Map();
      this.labels = [];
      this.resize = this.resize.bind(this);
      if (globalThis.ResizeObserver) {
        this.observer = new ResizeObserver(this.resize);
        this.observer.observe(cv);
      } else window.addEventListener('resize', this.resize);
      this._events();
      this.resize();
    }

    async load(blob, initialRois) {
      const request = ++this.version;
      const data = await inspect(blob).catch((error) => {
        if (error instanceof RangeError) throw Error(invalid);
        throw error;
      });
      if (this.dead || request !== this.version) return;
      let bitmap;
      try {
        bitmap = await createImageBitmap(data.raw);
      } catch (_) {
        throw Error('照片解码失败，请用相册另存为 JPEG 后重试。');
      }
      if (this.dead || request !== this.version) {
        bitmap.close();
        return;
      }
      if (bitmap.width !== data.w || bitmap.height !== data.h) {
        bitmap.close();
        throw Error('系统解码尺寸与原图不符，无法准确取样。请另存后重试。');
      }
      delete data.raw;
      const { width, height } = data;
      const short = Math.min(width, height);
      const prior = initialRois && initialRois.length ? initialRois : null;
      if (prior) {
        const first = prior[0];
        if (
          prior.length !== 3 ||
          !first ||
          !['circle', 'rect'].includes(first.shape) ||
          !prior.every(
            (p) =>
              p &&
              [p.x, p.y, p.w, p.h].every(Number.isInteger) &&
              p.shape === first.shape &&
              p.w === first.w &&
              p.h === first.h &&
              p.w > 0 &&
              p.h > 0 &&
              (p.shape === 'rect' || p.w === p.h) &&
              p.x >= 0 &&
              p.y >= 0 &&
              p.x + p.w <= width &&
              p.y + p.h <= height,
          )
        ) {
          bitmap.close();
          throw Error('选区与当前照片不匹配，请检查原图尺寸及方向。');
        }
        this.shape = first.shape;
        this.fraction = first.w / short;
      }
      this._release();
      this.source = { ...data, bitmap };
      this.short = short;
      this.start = prior
        ? prior.map((p) => ({ x: p.x + p.w / 2, y: p.y + p.h / 2 }))
        : [0.28, 0.5, 0.72].map((k) => ({ x: width * k, y: height / 2 }));
      this.centers = this.start.map((p) => ({ ...p }));
      this.rectAspect = prior && prior[0].shape === 'rect' ? prior[0].h / prior[0].w : 0.75;
      this.active = 0;
      this.cache = [];
      this.fit();
      this._update();
    }

    _release() {
      cancelAnimationFrame(this.scheduled);
      this.scheduled = null;
      this.points.clear();
      this.drag = null;
      if (this.source) this.source.bitmap.close();
      this.source = null;
      this.rois = null;
    }

    destroy() {
      this.dead = true;
      ++this.version;
      this._release();
      if (this.observer) this.observer.disconnect();
      window.removeEventListener('resize', this.resize);
      this.canvas.remove();
      this.canvas.width = this.back.width = this.tile.canvas.width = 1;
    }

    setShape(shape) {
      if (!['circle', 'rect'].includes(shape)) return;
      this.shape = shape;
      this._update();
    }

    setSize(fraction) {
      if (!Number.isFinite(+fraction) || +fraction <= 0) return;
      this.fraction = Math.min(+fraction, 1);
      this._update();
    }

    select(index) {
      if (!Number.isInteger(index) || index < 0 || index > 2) return;
      this.active = index;
      this._update();
    }

    reset() {
      if (!this.source) return;
      this.centers = this.start.map((p) => ({ ...p }));
      this.active = 0;
      this.fit();
      this._update();
    }

    fit() {
      this.zoom = 1;
      this.dx = this.dy = 0;
      this.resize();
    }

    resize() {
      if (this.dead) return;
      const rect = this.canvas.getBoundingClientRect();
      this.vw = rect.width;
      this.vh = rect.height;
      if (!this.vw || !this.vh) return;
      const dpr = Math.min(2.5, window.devicePixelRatio || 1, 1600 / Math.max(this.vw, this.vh));
      const w = Math.round(this.vw * dpr),
        h = Math.round(this.vh * dpr);
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = this.back.width = w;
        this.canvas.height = this.back.height = h;
      }
      this.dpr = dpr;
      if (this.source) this._view();
    }

    _update() {
      if (!this.source) return;
      cancelAnimationFrame(this.scheduled);
      this.scheduled = null;
      const { width, height, orientation } = this.source;
      const w = clip(Math.round(this.fraction * this.short), 1, this.shape === 'circle' ? this.short : width);
      const h = this.shape === 'circle' ? w : clip(Math.round(w * this.rectAspect), 1, height);
      const rois = this.centers.map((p, i) => {
        const x = clip(Math.round(p.x - w / 2), 0, width - w);
        const y = clip(Math.round(p.y - h / 2), 0, height - h);
        const c = this.cache[i];
        if (
          !c ||
          c.values.x !== x ||
          c.values.y !== y ||
          c.values.w !== w ||
          c.values.h !== h ||
          c.values.shape !== this.shape
        ) {
          this.cache[i] = sample(this.tile, this.source, { shape: this.shape, x, y, w, h });
        }
        return { ...this.cache[i].values };
      });
      this.rois = rois;
      const transparent = this.cache.some((c) => c.transparent);
      const overlap = rois.some((p, i) => rois.some((q, j) => i < j && conflict(p, q)));
      this._draw();
      this.onChange({
        rois: rois.map((p) => ({ ...p })),
        width,
        height,
        orientation,
        active: this.active,
        overlap,
        transparent,
      });
    }

    _toImage(p) {
      return { x: (p.x - this.ox) / this.scale, y: (p.y - this.oy) / this.scale };
    }

    _view() {
      if (!this.source || !this.vw || !this.vh) return;
      const src = this.source;
      const s = (this.scale = this.zoom * Math.min(this.vw / src.width, this.vh / src.height));
      const mx = (s * src.width - this.vw) / 2,
        my = (s * src.height - this.vh) / 2;
      this.dx = mx > 0 ? clip(this.dx, -mx, mx) : 0;
      this.dy = my > 0 ? clip(this.dy, -my, my) : 0;
      this.ox = -mx + this.dx;
      this.oy = -my + this.dy;
      const bg = this.back.getContext('2d');
      bg.setTransform(1, 0, 0, 1, 0, 0);
      bg.fillStyle = '#0b2227';
      bg.fillRect(0, 0, this.back.width, this.back.height);
      bg.setTransform(this.dpr * s, 0, 0, this.dpr * s, this.dpr * this.ox, this.dpr * this.oy);
      bg.transform(...src.transform);
      bg.imageSmoothingEnabled = s < 2;
      bg.drawImage(src.bitmap, 0, 0);
      this._draw();
    }

    _zoomAt(zoom, anchor, at) {
      if (!this.source || !this.scale) return;
      const next = clip(zoom, 1, 12);
      const s = (next / this.zoom) * this.scale;
      this.dx = at.x - this.vw / 2 - (anchor.x - this.source.width / 2) * s;
      this.dy = at.y - this.vh / 2 - (anchor.y - this.source.height / 2) * s;
      this.zoom = next;
      this._view();
    }

    zoomBy(factor) {
      if (!this.source || !this.scale || !Number.isFinite(factor)) return;
      const p = { x: this.vw / 2, y: this.vh / 2 };
      this._zoomAt(this.zoom * factor, this._toImage(p), p);
    }

    _screen(i) {
      const p = this.rois[i],
        w = p.w * this.scale,
        h = p.h * this.scale;
      return { x: this.ox + p.x * this.scale + w / 2, y: this.oy + p.y * this.scale + h / 2, w, h };
    }

    _draw() {
      if (!this.rois || !this.vw || !this.vh) return;
      const ctx = this.ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.back, 0, 0);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const boxes = this.rois.map((_, i) => this._screen(i));
      const order = [0, 1, 2].filter((i) => i !== this.active).concat(this.active);
      this.labels = [];
      ctx.lineJoin = 'round';
      for (const i of order) {
        const { x, y, w, h } = boxes[i];
        if (x + w / 2 < 0 || y + h / 2 < 0 || x - w / 2 > this.vw || y - h / 2 > this.vh) continue;
        const active = i === this.active;
        const warn = this.rois.some((p, j) => i !== j && conflict(p, this.rois[i]));
        const color = warn ? '#ffb466' : active ? '#42ead3' : '#ffffff';
        ctx.beginPath();
        if (this.shape === 'circle') ctx.arc(x, y, w / 2, 0, 2 * Math.PI);
        else ctx.rect(x - w / 2, y - h / 2, w, h);
        ctx.lineWidth = active ? 5 : 4;
        ctx.strokeStyle = 'rgba(5,30,38,.68)';
        ctx.stroke();
        ctx.lineWidth = active ? 2.5 : 1.6;
        ctx.strokeStyle = color;
        ctx.stroke();

        // Outside numbered tags; prefer above but keep them on-screen and
        // out of the way of adjacent regions, even for a vertical cuvette.
        const options = [
          [0, -1],
          [1, 0],
          [-1, 0],
          [0, 1],
          [1, -1],
          [-1, -1],
          [1, 1],
          [-1, 1],
        ];
        const choices = options.map(([dx, dy]) => ({
          x: x + dx * (w / 2 + 13),
          y: y + dy * (h / 2 + 13),
        }));
        const place = choices.find(
          (p) =>
            p.x > 10 &&
            p.y > 10 &&
            p.x < this.vw - 10 &&
            p.y < this.vh - 10 &&
            !boxes.some((q) => Math.abs(p.x - q.x) < q.w / 2 + 11 && Math.abs(p.y - q.y) < q.h / 2 + 11) &&
            !this.labels.some((q) => distance(q, p) < 20),
        );
        if (!place && (x < 0 || x > this.vw || y < 0 || y > this.vh)) continue;
        const label = place || { x: clip(x, 11, this.vw - 11), y: clip(y - h / 2 - 13, 11, this.vh - 11) };
        this.labels.push({ ...label, i });
        ctx.beginPath();
        ctx.arc(label.x, label.y, 9, 0, 2 * Math.PI);
        ctx.fillStyle = active ? color : '#0b2227';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = active ? '#0b2227' : color;
        ctx.stroke();
        ctx.fillStyle = active ? '#0b2227' : color;
        ctx.font = 'bold 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), label.x, label.y + 0.2);
      }
    }

    _hit(p) {
      const labels = this.labels.filter((q) => distance(p, q) <= 10);
      if (labels.length) return labels[labels.length - 1].i;
      let best = Infinity,
        index = -1;
      for (let i = 0; i < 3; i++) {
        const q = this._screen(i),
          dx = Math.abs(p.x - q.x),
          dy = Math.abs(p.y - q.y);
        const dist = distance(q, p);
        const inside = this.shape === 'circle' ? dist <= q.w / 2 : dx <= q.w / 2 && dy <= q.h / 2;
        if ((inside || dist <= 18) && (dist < best || (dist === best && this.active === i))) {
          index = i;
          best = dist;
        }
      }
      return index;
    }

    _move(p, instant) {
      const i = this.active,
        { w, h } = this.rois[i];
      this.centers[i] = {
        x: clip(p.x, w / 2, this.source.width - w / 2),
        y: clip(p.y, h / 2, this.source.height - h / 2),
      };
      if (instant) this._update();
      else if (!this.scheduled) this.scheduled = requestAnimationFrame(() => this._update());
    }

    _events() {
      const cv = this.canvas;
      const localPoint = (e) => {
        const box = cv.getBoundingClientRect();
        return { x: e.clientX - box.left, y: e.clientY - box.top };
      };
      const pinch = () => {
        const [a, b] = this.points.values();
        return { center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, span: Math.max(1, distance(a, b)) };
      };
      cv.oncontextmenu = (e) => e.preventDefault();
      cv.onpointerdown = (e) => {
        if (!this.rois || !this.scale || e.button !== 0 || this.points.size >= 2) return;
        const p = localPoint(e);
        this.points.set(e.pointerId, p);
        cv.setPointerCapture(e.pointerId);
        if (this.points.size === 2) {
          const { center, span } = pinch();
          this.drag = { type: 'pinch', anchor: this._toImage(center), span, zoom: this.zoom };
          return;
        }
        const index = this._hit(p);
        if (index >= 0) {
          this.select(index);
          const q = this._screen(index);
          this.drag = { type: 'roi', x: q.x - p.x, y: q.y - p.y };
        } else this.drag = { type: 'tap', p, dx: this.dx, dy: this.dy };
      };
      cv.onpointermove = (e) => {
        const drag = this.drag;
        if (!drag || !this.points.has(e.pointerId)) return;
        const p = localPoint(e);
        this.points.set(e.pointerId, p);
        if (drag.type === 'pinch') {
          const { center, span } = pinch();
          this._zoomAt((drag.zoom * span) / drag.span, drag.anchor, center);
        } else if (drag.type === 'roi') {
          this._move(this._toImage({ x: p.x + drag.x, y: p.y + drag.y }));
        } else if (drag.type === 'pan' || distance(drag.p, p) > 6) {
          if (this.zoom > 1) {
            drag.type = 'pan';
            this.dx = drag.dx + p.x - drag.p.x;
            this.dy = drag.dy + p.y - drag.p.y;
            this._view();
          } else {
            drag.type = 'roi';
            drag.x = drag.y = 0;
            this._move(this._toImage(p));
          }
        }
      };
      const end = (e) => {
        if (!this.points.delete(e.pointerId)) return;
        const drag = this.drag;
        this.drag = null;
        if (drag && e.type === 'pointerup') {
          const p = localPoint(e);
          if (drag.type === 'tap') {
            const q = this._toImage(p);
            if (q.x >= 0 && q.x < this.source.width && q.y >= 0 && q.y < this.source.height)
              this._move(q, true);
          } else if (drag.type === 'roi') {
            this._move(this._toImage({ x: p.x + drag.x, y: p.y + drag.y }), true);
          }
        }
        if (this.scheduled) this._update();
      };
      cv.onpointerup = cv.onpointercancel = cv.onlostpointercapture = end;
      cv.addEventListener(
        'wheel',
        (e) => {
          if (!this.rois || !e.ctrlKey) return;
          e.preventDefault();
          const p = localPoint(e);
          this._zoomAt(this.zoom * Math.exp(-0.01 * e.deltaY), this._toImage(p), p);
        },
        { passive: false },
      );
      cv.onkeydown = (e) => {
        if (!this.rois) return;
        const dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
        if (dir) {
          const p = this.rois[this.active],
            step = e.shiftKey ? 10 : 1;
          this._move({ x: p.x + p.w / 2 + step * dir[0], y: p.y + p.h / 2 + step * dir[1] }, true);
        } else if (['1', '2', '3'].includes(e.key)) this.select(Number(e.key) - 1);
        else if (e.key === '+' || e.key === '=') this.zoomBy(1.25);
        else if (e.key === '-') this.zoomBy(0.8);
        else if (e.key === '0') this.fit();
        else return;
        e.preventDefault();
      };
    }
  }

  globalThis.RoiEditor = RoiEditor;
  globalThis.SourcePixels = Object.freeze({
    inspect,
    linear: (n) => linear[n],
    sample: (ctx, source, roi) => sample(ctx, source, roi, true),
  });
})();
