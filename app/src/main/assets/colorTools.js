/* Separate draft for the inspector. A tap must never move the tube masks. */
(function (root) {
  'use strict';
  const C = Chroma;
  const demoColors = Object.freeze(
    [
      { measured: '#787D86', target: '#808080' },
      { measured: '#B74144', target: '#C34341' },
      { measured: '#43905B', target: '#489357' },
      { measured: '#335BA7', target: '#375DA0' },
      { measured: '#C8AD61', target: '#D5B15C', hold: true },
    ].map((s, i) => ({ ...s, x: 570 + 60 * i, y: 32, d: 17 })),
  );
  const fmt = (x, n = 2) => (Number.isFinite(x) ? Number(x.toFixed(n)).toString() : '—');
  const btn = (act, label, style = 'white', key = '') =>
    '<button class="btn slim ' +
    style +
    '" data-ct="' +
    act +
    '" data-id="' +
    key +
    '">' +
    label +
    '</button>';
  const swatch = (hex) => '<i class="ct-swatch" style="background:' + hex + '"></i>';
  function breakdown(col) {
    return (
      '<div class="ct-codes"><span><small>色相 H</small><b>' +
      (col.h === null ? '无彩色' : fmt(col.h, 1) + '°') +
      '</b></span>' +
      '<span><small>饱和度 S</small><b>' +
      fmt(col.s, 1) +
      '%</b></span><span><small>明值 V</small><b>' +
      fmt(col.v, 1) +
      '%</b></span>' +
      '<span><small>L* 明度</small><b>' +
      fmt(col.l) +
      '</b></span><span><small>a* 红绿</small><b>' +
      fmt(col.a) +
      '</b></span>' +
      '<span><small>b* 黄蓝</small><b>' +
      fmt(col.bb) +
      '</b></span></div>'
    );
  }
  const rgbText = (v) => ['r', 'g', 'b'].map((k) => fmt(v[k], 2)).join(' / ');
  function pointLabel(p) {
    return '(' + p.x + ', ' + p.y + ') · Ø ' + p.d + ' px';
  }
  function markers(recipe, pointer = null) {
    return {
      pointer,
      list: () => [
        ...(recipe?.patches || []).map((p, i) => ({ ...p, role: '' + (i + 1) })),
        ...(recipe?.dark ? [{ ...recipe.dark, role: '背' }] : []),
        ...(pointer ? [{ ...pointer, pointer: true }] : []),
      ],
    };
  }
  function badge(r) {
    return (
      '<div class="ct-recipe">' +
      swatch(r?.anchor || '#D0E6E4') +
      '<span>' +
      C.describeRecipe(r) +
      (r?.anchor ? ' · 固定参照 ' + r.anchor : ' · 未固定参照') +
      '</span></div>'
    );
  }
  function delta(a, b) {
    const A = [a.l, a.a, a.bb],
      B = [b.l, b.a, b.bb];
    return { d: C.de00(A, B), d76: C.de76(A, B) };
  }
  // Adjacent colours share a common reference. Labels also work without perceiving the colour.
  function strip(rows, index, detail = false) {
    if (rows.length < 2) return '';
    const s = rows[0].sig;
    const ref = s.anchor ? C.describe(s.anchorRGB || C.parseHex(s.anchor)) : s.issues.l ? null : s.color;
    return (
      '<div class="ct-strip"><small>各管 ΔE₀₀ · ' +
      (s.anchor ? '对固定色' : '对 1 号管') +
      '</small>' +
      '<div class="ct-strip-grid" style="--ct-count:' +
      Math.min(rows.length, 6) +
      '">' +
      rows
        .map((r, i) => {
          const v = r.sig,
            ok = !v.issues.l && ref,
            score = ok ? fmt(delta(v.color, ref).d, 2) : '—';
          return (
            '<button type="button" data-u="' +
            (detail ? 'tube' : 'focus') +
            '" data-key="' +
            (detail ? esc(r.id) : i) +
            '" aria-label="查看第 ' +
            (i + 1) +
            ' 管，色差 ' +
            score +
            '" aria-pressed="' +
            (index === i) +
            '">' +
            '<i style="background:' +
            v.color.hex +
            '"></i><span>' +
            (i + 1) +
            ' 号</span><b>' +
            score +
            '</b></button>'
          );
        })
        .join('') +
      '</div></div>'
    );
  }
  async function copyHex(tone) {
    if (!tone) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(tone);
        toast('已复制 ' + tone);
        return;
      }
    } catch {}
    const field = document.createElement('input');
    field.value = tone;
    field.setAttribute('readonly', '');
    field.style.cssText = 'position:fixed;top:0;opacity:0';
    document.body.appendChild(field);
    field.select();
    field.setSelectionRange(0, tone.length);
    try {
      toast(document.execCommand('copy') ? '已复制 ' + tone : '请长按复制 ' + tone);
    } catch {
      toast('色值 ' + tone);
    } finally {
      field.remove();
    }
  }
  function tubePanel(row, first, total = 1) {
    const s = row.sig,
      c = s.color,
      r = row.recipe;
    if (!c) return '';
    const problem = s.issues.l;
    const ref = s.anchor ? C.describe(s.anchorRGB || C.parseHex(s.anchor)) : first?.sig.color;
    const can = ref && !problem && (s.anchor || !first?.sig.issues.l);
    const d = can ? delta(c, ref) : null;
    const title = s.anchor ? '固定色 ' + s.anchor : total > 1 ? '本图 1 号管' : '无固定参照';
    const raw = row.rawSig;
    return (
      '<div class="ct-inspect">' +
      '<div class="between"><div class="ct-paint">' +
      swatch(c.hex) +
      '<b>' +
      c.hex +
      '</b></div><small>sRGB · D65 / 2°</small></div>' +
      breakdown(c) +
      (problem ? msg('颜色仅供预览。' + problem, true) : '') +
      (total > 1 || s.anchor
        ? '<div class="ct-compare">' +
          swatch(ref.hex) +
          '<span>对比' +
          title +
          '<br><small>ΔE₇₆　' +
          fmt(d?.d76, 3) +
          '</small></span><strong>ΔE₀₀　' +
          fmt(d?.d, 3) +
          '</strong></div>'
        : '') +
      (!s.anchor
        ? '<p class="sub">' +
          (total > 1 ? '默认与 1 号管比较，供看图使用。' : '') +
          '在取色器中固定参照，才可用 ΔE₀₀ 标定。</p>'
        : '') +
      (raw
        ? '<div class="ct-duo"><span>' +
          swatch(raw.color.hex) +
          '原图 RGB　' +
          rgbText(raw.vals) +
          '</span><span>' +
          swatch(c.hex) +
          '处理后 RGB　' +
          rgbText(s.vals) +
          '</span></div>'
        : '') +
      (s.anchor
        ? '<small>参照 RGB　' +
          s.anchorRGB.map((v) => fmt(v, 4)).join(' / ') +
          ' · ' +
          (s.refHash ? '取样固定' : '输入色码') +
          '</small>'
        : '') +
      '<details><summary>色差与校正说明</summary><p>先求三圈平均 RGB，再算 HSV 和 D65 白点的 CIE L*a*b*。色相在 0° 和 360° 处相接，仅用于读色。ΔE₀₀ 表示与参照的颜色差距，没有增加或减少的方向。照片色差不等同于浓度差或荧光光谱差。</p>' +
      (r?.applied ? receipt(r) : '<p>原图模式保留相机输出的 sRGB。没有使用色卡或背景扣除。</p>') +
      '</details></div>'
    );
  }
  function receipt(c) {
    const active = c.patches.filter((p) => !p.hold),
      test = c.patches.filter((p) => p.hold);
    const matrix = c.patches.length
      ? '<details><summary>线性 RGB 矩阵与色块误差</summary><p class="ct-matrix">' +
        c.matrix.map((row) => row.map((v) => v.toFixed(5)).join('　')).join('<br>') +
        '</p>' +
        c.patches
          .map(
            (p, i) =>
              '<p>' +
              (i + 1) +
              ' · ' +
              (p.hold ? '核验' : '校正') +
              ' ' +
              p.target +
              '　' +
              pointLabel(p) +
              '<br>ΔE₀₀　' +
              fmt(p.before) +
              ' → ' +
              (p.clipped ? '色域外' : fmt(p.after)) +
              '</p>',
          )
          .join('') +
        '</details>'
      : '';
    return (
      '<div class="ct-note">' +
      badge(c) +
      (c.dark
        ? '<p>背景 ' +
          pointLabel(c.dark) +
          '，原始 RGB 为 ' +
          rgbText(c.dark.zone) +
          '。逐圈线性光均值减同图背景。</p>'
        : '') +
      (active.length
        ? '<p>' +
          active.length +
          ' 个色块参与校正。' +
          (test.length ? '另有 ' + test.length + ' 块仅核验。' : '没有独立色块，拟合误差仅反映自洽程度。') +
          '</p>'
        : '') +
      (c.patches.some((p) => p.clipped)
        ? msg('部分色块校正后超出 sRGB 范围。请核对目标和拍摄条件。', true)
        : '') +
      (test.some((p) => p.after > p.before + 0.01)
        ? msg('有核验块的色差增大，建议暂停使用该校正。', true)
        : '') +
      matrix +
      '</div>'
    );
  }
  let inspector = null;
  function close() {
    if (inspector) {
      inspector.destroy();
      inspector = null;
    }
  }
  function open(box, e, template, apply) {
    const focus = e.focus,
      pt = e.m.centers[focus],
      ptr = { ...pt, d: Math.min(e.m.d, 11) };
    const cfg = C.spec(e.recipe);
    const zones = e.readings.flatMap((z) => z.rois);
    let tone = null,
      spotRGB,
      overexposed = false,
      built = null;
    const sameSize =
      template?.width === box.src.width && template?.height === box.src.height && template?.cfg;
    const makeRadio = (key, text, checked) =>
      '<button data-ct="section" data-id="' +
      key +
      '" class="' +
      (checked ? 'on' : '') +
      '">' +
      text +
      '</button>';
    const sizes = Array.from(new Set([1, 3, 5, 11, 21, 41, 81, ptr.d, e.m.d])).sort((a, b) => a - b);
    sheet(
      '取色与校正',
      '<div id="ct-sheet" class="v s8">' +
        '<div class="ct-tabs">' +
        makeRadio('ref', '取色 / 比色', true) +
        makeRadio('card', '标准色卡') +
        makeRadio('dark', '扣背景') +
        '</div>' +
        '<div class="u-lens ct-lens"><canvas id="ct-cv" aria-label="点选颜色，拖动平移"></canvas><div class="u-zoom">' +
        '<button data-ct="out" aria-label="缩小">−</button><button data-ct="fit" aria-label="全图">全图</button><button data-ct="in" aria-label="放大">＋</button><span id="ct-xy"></span></div></div>' +
        '<div class="between"><select aria-label="取色直径" class="ct-size" id="ct-size">' +
        sizes
          .filter((d) => d <= Math.min(box.src.width, box.src.height))
          .map(
            (d) =>
              '<option value="' +
              d +
              '" ' +
              (ptr.d === d ? 'selected' : '') +
              '>' +
              (d === 1 ? '单像素' : '直径 ' + d + ' px') +
              '</option>',
          )
          .join('') +
        '</select>' +
        '<div class="u-arrows">' +
        ['←', '↑', '↓', '→']
          .map(
            (s, i) =>
              '<button data-ct="step" data-id="' + i + '" aria-label="取色点' + s + '">' + s + '</button>',
          )
          .join('') +
        '</div></div>' +
        '<div id="ct-spot"></div>' +
        '<div id="ct-ref" class="v s8"><div id="ct-hsv"></div><p class="sub">点图取原图颜色，拖动平移。固定管色会保留当前校正后的读数，之后移动选区不会更改已固定的参照。</p>' +
        '<div class="two">' +
        btn('pin', '固定所取色', 'soft') +
        btn('tube', '固定 ' + (focus + 1) + ' 号管色') +
        '</div>' +
        '<div class="ct-target"><input maxlength="7" id="ct-refhex" aria-label="固定参照色值" placeholder="#RRGGBB" value="' +
        cfg.anchor +
        '">' +
        btn('setref', '固定色值') +
        btn('unpin', '清除') +
        '</div></div>' +
        '<div id="ct-card" class="v s8" hidden><p class="sub">点照片上均匀色块中心，输入该块在当前照明条件下已知的目标 sRGB。可用一块中性灰，或至少四个不同颜色拟合矩阵。另留一块检验效果。</p>' +
        (e.demoPatches
          ? btn('demo', '放置练习色块', 'soft') + '<small>合成照片专用。前四块校正，黄色只核验。</small>'
          : '') +
        '<div class="ct-target"><input maxlength="7" id="ct-target" aria-label="色卡目标值" placeholder="目标 #RRGGBB">' +
        btn('patch', '加校正块', 'soft') +
        btn('hold', '加核验块') +
        '</div>' +
        '<p class="sub">灰卡用实测目标值。紫外激发时不能直接套用日光下的色卡值。多色块建议覆盖红、绿、蓝与灰色。</p><div id="ct-patches"></div></div>' +
        '<div class="v s8" id="ct-dark" hidden><p class="sub">选择同一张照片里的匹配背景，避开试管、反光与边缘。按线性 RGB 逐圈扣除。背景不同于零浓度空白，不计入空白实验。</p>' +
        '<div class="two">' +
        btn('dark', '设为背景', 'soft') +
        btn('undark', '取消背景') +
        '</div><div id="ct-bg"></div></div>' +
        '<div id="ct-summary" aria-live="polite"></div>' +
        (sameSize ? btn('restore', '套用上次标液图的校正位置', 'white') : '') +
        '<div class="ct-bottom">' +
        btn('clear', '全部清除') +
        btn('apply', '应用并返回', '') +
        '</div>' +
        '<p class="sub">点右上角关闭可放弃本次调整。应用后请核对试管位置，再保存整张图。</p></div>',
    );
    const root = $('ct-sheet');
    const panel = root.closest('.sheet');
    panel.classList.add('ct-dialog');
    panel.appendChild(root.querySelector('.ct-bottom'));
    const marker = markers(cfg, ptr);
    const select = (x, y) => {
      ptr.x = x;
      ptr.y = y;
      updateSpot();
      inspector.draw();
    };
    marker.tap = select;
    inspector = Rack.viewport($('ct-cv'), box.src, e.m, () => {}, e.focus, true, box.d, marker);
    function updateSpot() {
      $('ct-xy').textContent = 'x ' + ptr.x + '　y ' + ptr.y;
      try {
        const z = C.spot(box, ptr);
        if (z.transparent) throw Error('取色区域有透明像素');
        overexposed = [z.satR, z.sat, z.satB].some((x) => x >= 0.01);
        spotRGB = [z.r, z.g, z.b];
        const col = C.describe(spotRGB, cfg.anchorRGB || cfg.anchor);
        tone = col.hex;
        $('ct-spot').innerHTML =
          '<div class="ct-spot">' +
          swatch(tone) +
          '<button class="ct-copy" data-ct="copy" aria-label="复制 ' +
          tone +
          '"><b>' +
          tone +
          '</b><small>复制色号</small></button><div><b>' +
          rgbText(z) +
          '</b><small>原图 RGB · ' +
          z.n +
          ' px</small></div></div>';
        $('ct-hsv').innerHTML =
          (overexposed ? msg('取色区有通道高光截断 ≥1%。可复制色号，请另选区域固定参照。', true) : '') +
          breakdown(col) +
          (cfg.anchor ? '<p class="sub">取色点对固定色 ΔE₀₀ 为 ' + fmt(col.de, 3) + '</p>' : '');
      } catch (err) {
        tone = null;
        $('ct-spot').innerHTML = msg(err.message, true);
        $('ct-hsv').innerHTML = '';
      }
    }
    function update() {
      $('ct-refhex').value = cfg.anchor;
      $('ct-patches').innerHTML = cfg.patches
        .map(
          (p, i) =>
            '<div class="ct-patch">' +
            swatch(p.target) +
            '<span>' +
            (i + 1) +
            ' · ' +
            (p.hold ? '核验' : '校正') +
            ' ' +
            p.target +
            '<small>' +
            pointLabel(p) +
            '</small></span>' +
            btn('remove', '移除', 'white', i) +
            '</div>',
        )
        .join('');
      $('ct-bg').innerHTML = cfg.dark
        ? '<span class="sub">所选背景 · ' + pointLabel(cfg.dark) + '</span>'
        : '';
      try {
        built =
          cfg.anchor || cfg.patches.length || cfg.dark ? C.build(cfg, (p) => C.spot(box, p), zones) : null;
        const sample = C.process(e.readings[focus].rois, built);
        $('ct-summary').innerHTML =
          (built ? receipt(built) : badge()) +
          (built?.anchorSource && (built.anchorSource.key || 'raw') !== built.key
            ? msg('固定参照与当前试管使用的校正方式不同。如需同条件比较，请在校正后重新固定管色。', true)
            : '') +
          (built?.applied
            ? '<p class="sub">第 ' + (focus + 1) + ' 管处理后 RGB　' + rgbText(sample.sig.vals) + '</p>'
            : '') +
          (sample.sig.issues.l ? msg(sample.sig.issues.l, true) : '');
        panel.querySelector('[data-ct=apply]').disabled = false;
      } catch (err) {
        built = undefined;
        $('ct-summary').innerHTML = msg(err.message, true);
        panel.querySelector('[data-ct=apply]').disabled = true;
      }
      updateSpot();
      inspector.draw();
    }
    root.querySelector('#ct-size').onchange = (ev) => {
      ptr.d = +ev.target.value;
      updateSpot();
      inspector.draw();
    };
    panel.onclick = (event) => {
      const t = event.target.closest('[data-ct]');
      if (!t) return;
      const act = t.dataset.ct,
        i = t.dataset.id;
      try {
        if (act === 'copy') {
          copyHex(tone);
          return;
        }
        if (act === 'section') {
          for (const b of root.querySelectorAll('[data-ct=section]')) {
            b.classList.toggle('on', b.dataset.id === i);
            $('ct-' + b.dataset.id).hidden = b.dataset.id !== i;
          }
          return;
        }
        if (act === 'in' || act === 'out' || act === 'fit') {
          inspector.zoomBy(act === 'in' ? 1.8 : act === 'out' ? 0.55 : 0);
          return;
        }
        if (act === 'step') {
          const [x, y] = [
            [-1, 0],
            [0, -1],
            [0, 1],
            [1, 0],
          ][+i];
          select(
            Math.max(0, Math.min(box.src.width - 1, ptr.x + x)),
            Math.max(0, Math.min(box.src.height - 1, ptr.y + y)),
          );
          return;
        }
        if (['dark', 'patch', 'hold', 'pin'].includes(act) && !tone) throw Error('请先取有效颜色');
        if (['dark', 'patch', 'hold'].includes(act) && ptr.d < 5) throw Error('校正请用直径 5 像素或以上');
        if (act === 'pin' && overexposed) throw Error('取色区高光截断，不可固定为测量参照');
        if (act === 'pin') {
          cfg.anchor = tone;
          cfg.anchorRGB = spotRGB;
          cfg.anchorSource = { hash: box.hash, spot: { ...ptr } };
        }
        if (act === 'tube') {
          if (built === undefined) throw Error('请先完成色卡校正');
          const s = C.process(e.readings[focus].rois, built).sig;
          if (s.issues.l) throw Error(s.issues.l);
          cfg.anchor = s.color.hex;
          cfg.anchorRGB = [s.vals.r, s.vals.g, s.vals.b];
          cfg.anchorSource = {
            hash: box.hash,
            tube: focus + 1,
            areas: e.readings[focus].rois.map(C.mid),
            key: s.key,
          };
        }
        if (act === 'setref') {
          const typed = C.parseHex($('ct-refhex').value);
          if (cfg.anchorSource && C.hex(typed) === cfg.anchor) {
            $('ct-refhex').value = cfg.anchor;
            toast('已保留取样精度。如需改为整数色码，请先清除参照');
            return;
          }
          cfg.anchorRGB = typed;
          cfg.anchor = C.hex(typed);
          cfg.anchorSource = null;
        }
        if (act === 'unpin') {
          cfg.anchor = '';
          cfg.anchorRGB = null;
          cfg.anchorSource = null;
        }
        if (act === 'patch' || act === 'hold') {
          if (cfg.patches.length >= 24) throw Error('最多 24 块');
          cfg.patches.push({ ...ptr, target: C.hex(C.parseHex($('ct-target').value)), hold: act === 'hold' });
          $('ct-target').value = '';
        }
        if (act === 'demo' && e.demoPatches) {
          cfg.patches = demoColors.map((p) => ({ ...C.point(p), hold: !!p.hold, target: p.target }));
          $('ct-target').value = '';
          inspector.zoomBy(0);
        }
        if (act === 'dark') cfg.dark = { ...ptr };
        if (act === 'undark') cfg.dark = null;
        if (act === 'remove') cfg.patches.splice(+i, 1);
        if (act === 'clear') Object.assign(cfg, C.spec(null));
        if (act === 'restore' && sameSize) Object.assign(cfg, C.spec(template.cfg));
        if (act === 'apply') {
          if (built === undefined) throw Error('请先检查校正条件');
          if ($('ct-target').value.trim()) throw Error('请先加入色块，或清空未使用的目标色值');
          if ($('ct-refhex').value.trim() !== cfg.anchor) throw Error('请先点固定色值，或清除未保存的参照色');
          dismiss();
          apply(built);
          return;
        }
        update();
      } catch (err) {
        fail(err);
      }
    };
    update();
  }
  root.ColorTools = Object.freeze({
    open,
    close,
    markers,
    tubePanel,
    badge,
    receipt,
    delta,
    demoColors,
    strip,
  });
})(globalThis);
