'use strict';
const $ = (id) => document.getElementById(id);
const esc = (x) =>
  String(x == null ? '' : x).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const num = (x, d = 2) =>
  Number.isFinite(x) ? (x !== 0 && Math.abs(x) < 10 ** -d ? x.toPrecision(3) : String(+x.toFixed(d))) : '—';
const fmt = (x) => (Number.isFinite(x) ? (x >= 1000 ? `${num(x / 1000, 4)} µM` : `${num(x, 3)} nM`) : '—');
const timeOf = (t) =>
  new Date(t).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
const stamp = () => {
  const t = new Date();
  return new Date(t - t.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace(/[T:]/g, '-');
};
const uid = (p) =>
  p +
  Date.now().toString(36).toUpperCase() +
  Array.from(crypto.getRandomValues(new Uint8Array(5)), (v) => v.toString(16).padStart(2, '0')).join('');
const paths = {
  logo: 'M8 3h8M10 3v7l-6 9q-1 2 2 2h12q3 0 2-2l-6-9V3M7 15q3-2 5 0t5 0M19 4v5M16.5 6.5h5',
  cam: 'M4 7h3l2-3h6l2 3h3q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V9q0-2 2-2M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  pic: 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M3 17l6-6 6 6 3-3 3 3M17 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  home: 'M3 8V5q0-2 2-2h3M16 3h3q2 0 2 2v3M21 16v3q0 2-2 2h-3M8 21H5q-2 0-2-2v-3M3 12h18M9 8h6M9 16h6',
  cal: 'M3 3v18h18M7 6l13 11M12 6h.1M8 13h.1M17 11h.1M14 16h.1',
  hist: 'M3 12a9 9 0 1 1 3 6.7M3 5v7h6M12 7v5l4 3',
  guide: 'M12 6C9 3 5 4 2 4v15c3 0 7-1 10 2 3-3 7-2 10-2V4c-3 0-7-1-10 2v15',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M6 18 18 6',
  next: 'M9 5l7 7-7 7',
  back: 'M19 12H4l7-7M4 12l7 7',
  save: 'M5 3h12l4 4v14H3V3h2M7 3v7h10V3M7 21v-7h10v7',
  out: 'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
  wave: 'M2 13h5l3-9 4 16 3-7h5',
  check: 'M4 12l5 5L20 6',
  settings:
    'M3 7h5M13 7h8M3 17h9M17 17h4M13 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M17 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  reset: 'M3 5v6h6M3 11a9 9 0 1 1 2 7',
  flask: 'M8 3h8M10 3v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M7 15h10',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v6M12 7v.5',
  doc: 'M5 2h9l5 5v15H5ZM14 2v6h5M9 12h6M9 16h6',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
};
const icon = (k) =>
  `<svg class="i" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`;
const btn = (a, t, i = '', cl = '', id = '') =>
  `<button class="btn ${cl}" data-a="${a}" data-id="${esc(id)}">${i ? icon(i) : ''}${esc(t)}</button>`;
const ib = (a, i, t) => `<button class="iconBtn" data-a="${a}" aria-label="${t}">${icon(i)}</button>`;
const pair = (a, b) => `<div class="recap"><span>${esc(a)}</span><strong>${esc(b)}</strong></div>`;
const tag = (s, amber = false) => `<span class="tag ${amber ? 'alert' : ''}">${esc(s)}</span>`;
const msg = (s, amber = false) => `<div class="notice ${amber ? 'amber' : ''}">${esc(s)}</div>`;
const field = (id, label, value = '', hint = '', max = 64) =>
  `<label>${esc(label)}<input id="${id}" maxlength="${max}" autocomplete="off" placeholder="${esc(hint)}" value="${esc(value)}"></label>`;
const heading = (t, back = true, right = '') =>
  `<div class="bar">${back ? ib('back', 'back', '返回') : ''}<h1 class="grow line">${esc(t)}</h1>${right}</div>`;
const art = `<svg class="art" viewBox="0 0 160 170" aria-hidden="true">
<defs>
<pattern id="grid" width="13" height="13" patternUnits="userSpaceOnUse"><circle cx="6" cy="6" r=".9" fill="#c5fff8" opacity=".28"/></pattern>
<radialGradient id="glow"><stop stop-color="#16ffb8" stop-opacity=".55"/><stop offset="1" stop-color="#04d6b1" stop-opacity="0"/></radialGradient>
<linearGradient id="tube"><stop stop-color="#b5ecf7" stop-opacity=".42"/><stop offset=".15" stop-color="#d9f6fc" stop-opacity=".1"/><stop offset=".7" stop-color="#75b4bf" stop-opacity=".1"/><stop offset="1" stop-color="#b1ffff" stop-opacity=".6"/></linearGradient>
<linearGradient id="fluid" x2="0" y2="1"><stop stop-color="#c4ffde"/><stop offset=".2" stop-color="#4bffbc"/><stop offset="1" stop-color="#05a895"/></linearGradient>
</defs>
<path fill="url(#grid)" d="M4 14h149v142H4z"/><circle cx="83" cy="104" r="70" fill="url(#glow)"/>
<g transform="rotate(17 80 90)"><path d="M57 28v93a23 23 0 0 0 46 0V28z" stroke="#99d7d9" stroke-width="1.5" fill="url(#tube)"/>
<path d="M61 90l38-12v43a19 19 0 0 1-38 0Z" fill="url(#fluid)"/><ellipse cx="80" cy="84" rx="20" ry="4" fill="#bbffe0" transform="rotate(-17 80 84)"/><path d="M64 39v77" stroke="white" stroke-width="3.5" opacity=".65" stroke-linecap="round"/><rect x="53" y="23" width="54" height="9" rx="4.5" fill="#438087" stroke="#b1eeee" stroke-width="1.5"/>
<path d="M89 46h13m-8 9h8m-13 9h13m-8 9h8" stroke="#e0ffff" stroke-width="1.5"/><g fill="#e3fff4"><circle cx="86" cy="100" r="3"/><circle cx="75" cy="113" r="4"/><circle cx="91" cy="119" r="2"/><circle cx="78" cy="68" r="2.5"/></g></g>
<path d="M36 42l3 9 9 3-9 3-3 9-3-9-9-3 9-3zM126 100l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" fill="#86ffde"/><path d="M16 95h33m66 0h32" stroke="#8fe9ce" stroke-dasharray="3 3"/></svg>`;
function chart(c, measured = null) {
  const low = Math.log10(c.min),
    high = Math.log10(c.max),
    X = (x) => 42 + (269 * (x - low)) / (high - low),
    Y = (g) => 147 - g * 0.5;
  let grid = '',
    points = '';
  for (const g of [0, 50, 100, 150, 200, 250])
    grid += `<path d="M39 ${Y(g)}H317" stroke="#dfebe8"/><text x="32" y="${Y(g) + 4}" text-anchor="end">${g}</text>`;
  const ticks = high - low > 1.2 ? [low, (low + high) / 2, high] : [low, high];
  for (const x of ticks) grid += `<text x="${X(x)}" y="164" text-anchor="middle">${num(x, 3)}</text>`;
  for (const p of c.points)
    points += `<circle cx="${X(Math.log10(p.c))}" cy="${Y(p.mean)}" r="4.3" fill="#00776a" stroke="#fff" stroke-width="1.5"/>`;
  if (measured && measured.concentration > 0)
    points += `<circle cx="${X(Math.log10(measured.concentration))}" cy="${Y(measured.g)}" r="5" fill="#e48923" stroke="#fff" stroke-width="1.5"/>`;
  return `<div><div class="between wrap"><b class="num">G = ${num(c.b, 3)} ${c.a < 0 ? '−' : '+'} ${num(Math.abs(c.a), 3)} x</b>${tag('R² ' + num(c.r2, 4))}</div><svg class="chart" viewBox="0 0 345 192" font-size="11" fill="#466769" role="img" aria-label="G 值与浓度常用对数的关系"><text x="15" y="12">G</text>${grid}<path d="M42 ${Y(c.a * low + c.b)} L311 ${Y(c.a * high + c.b)}" stroke="#119e8e" stroke-width="2.4" fill="none"/>${points}<text x="177" y="185" text-anchor="middle">x = log₁₀(C / nM)</text></svg><div class="sub">标定范围　${fmt(c.min)} – ${fmt(c.max)}</div></div>`;
}
function syntheticPhoto(g = 145) {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 640;
  const ctx = canvas.getContext('2d'),
    lg = ctx.createRadialGradient(480, 320, 70, 480, 320, 540);
  lg.addColorStop(0, '#17524d');
  lg.addColorStop(1, '#061321');
  ctx.fillStyle = lg;
  ctx.fillRect(0, 0, 960, 640);
  for (let i = 0; i < 3; i++) {
    const x = [269, 480, 691][i],
      v = g + [-2, 0, 2][i];
    ctx.fillStyle = '#092032';
    ctx.fillRect(x - 67, 99, 134, 420);
    ctx.strokeStyle = '#73a3b2';
    ctx.lineWidth = 3;
    ctx.strokeRect(x - 67, 99, 134, 420);
    ctx.fillStyle = '#92aec3';
    ctx.fillRect(x - 70, 91, 140, 13);
    ctx.fillStyle = 'rgb(21,' + v + ',' + Math.round(v * 0.86) + ')';
    ctx.shadowBlur = 28;
    ctx.shadowColor = ctx.fillStyle;
    ctx.fillRect(x - 60, 220, 120, 287);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#9bffdb';
    ctx.fillRect(x - 60, 220, 120, 4);
    ctx.fillStyle = '#e6faff55';
    ctx.fillRect(x - 58, 110, 8, 386);
    ctx.fillStyle = '#a4cfcf';
    ctx.font = '25px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('0' + (i + 1), x, 566);
  }
  ctx.fillStyle = '#ccf6e7';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('GLYLIGHT   /   SIMULATION', 480, 48);
  return new Promise((yes, no) => canvas.toBlob((b) => (b ? yes(b) : no(Error('无法生成示例图'))), 'image/png'));
}
const Store = (() => {
  let db;
  function open() {
    return new Promise((ok, no) => {
      const r = indexedDB.open('glylight_local_v1', 1);
      r.onupgradeneeded = () =>
        ['records', 'curves', 'photos', 'prefs'].forEach((t) => r.result.createObjectStore(t));
      r.onerror = () => no(r.error);
      r.onsuccess = () => {
        db = r.result;
        db.onversionchange = () => db.close();
        ok();
      };
    });
  }
  function read(t, k) {
    return new Promise((ok, no) => {
      const s = db.transaction(t).objectStore(t),
        r = k === undefined ? s.getAll() : s.get(k);
      r.onerror = () => no(r.error);
      r.onsuccess = () => ok(r.result);
    });
  }
  function write(ops) {
    return new Promise((ok, no) => {
      const tx = db.transaction(Array.from(new Set(ops.map((o) => o[0]))), 'readwrite');
      tx.oncomplete = () => ok();
      tx.onabort = () => no(tx.error || Error('保存中断，请重试'));
      try {
        for (const [t, k, v] of ops) {
          const s = tx.objectStore(t);
          if (v === undefined) s.delete(k);
          else s.put(v, k);
        }
      } catch (e) {
        tx.abort();
        no(e);
      }
    });
  }
  return { open, read, write };
})();
async function download(files, zip) {
  const host = window.GlyHost,
    name = 'GlyLight-' + stamp() + (zip ? '.zip' : '.xlsx');
  if (host) {
    if (!host.begin(name)) throw Error('导出正在进行，请先完成上次保存。');
    try {
      const push = async (bytes) => {
        for (let i = 0; i < bytes.length; i += 98304) {
          let b = '';
          const part = bytes.subarray(i, i + 98304);
          for (let j = 0; j < part.length; j += 8192) b += String.fromCharCode(...part.subarray(j, j + 8192));
          if (!host.chunk(btoa(b))) throw Error('文件写入失败，请检查手机剩余空间。');
        }
      };
      if (zip) await StreamZip.write(files, push);
      else await push(new Uint8Array(await (await files[0].get()).arrayBuffer()));
      if (!host.finish()) throw Error('未能打开保存窗口');
    } catch (err) {
      host.cancel();
      throw err;
    }
  } else {
    const parts = [];
    if (zip) await StreamZip.write(files, async (b) => parts.push(b));
    const blob = zip ? new Blob(parts, { type: 'application/zip' }) : await files[0].get();
    const a = document.createElement('a');
    a.download = name;
    a.href = URL.createObjectURL(blob);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
}
