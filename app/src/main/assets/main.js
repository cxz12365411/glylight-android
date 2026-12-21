'use strict';
const demo = Science.demo;
const originalDevice = window.GlyHost ? GlyHost.device() : '本机相机';
const labels = {
  ok: '范围内',
  saturated: '选区过曝',
  below: '低于标定范围',
  above: '高于标定范围',
  uncalibrated: '未标定',
  invalid: '读数无效',
  blank: '空白样',
  standard: '标准液',
};
let prefs = {
  device: originalDevice,
  light: '365 nm 紫外光 · 暗箱',
  batch: '实验-' + stamp().slice(0, 10),
  run: '标定-' + stamp().slice(0, 10),
  active: '',
  mode: 'lab',
};
let records = [],
  curves = [],
  page = 'home',
  histFilter = 'all',
  historyQuery = '',
  editor,
  editState,
  blob,
  draft,
  photoUrl,
  toastTimer,
  detailId,
  detailOrigin = 'hist',
  lastTab = 'home',
  busy = false;
const getCurve = (id) => (id === demo.id ? demo : curves.find((c) => c.id === id));
const current = () => getCurve(prefs.active);
const byId = (id) => records.find((r) => r.id === id);
const isDemo = () => prefs.mode === 'demo';
const labData = () => records.filter((r) => r.mode === 'lab');
const standards = () =>
  labData().filter(
    (r) => r.kind !== 'sample' && r.batch === prefs.run && r.device === prefs.device && r.light === prefs.light
  );
const getActive = () => (isDemo() ? demo : current());
const labOK = (c) => c && c.id !== demo.id && c.device === prefs.device && c.light === prefs.light;
const savePrefs = async (patch) => {
  const next = { ...prefs, ...patch };
  await Store.write([['prefs', 'current', next]]);
  prefs = next;
};
const recent = (a, b) => b.time.localeCompare(a.time);
async function load() {
  [records, curves] = await Promise.all([Store.read('records'), Store.read('curves')]);
  records.sort(recent);
  curves.sort(recent);
}
function toast(t) {
  clearTimeout(toastTimer);
  $('toast').textContent = t;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => ($('toast').hidden = true), 3400);
}
function dismiss() {
  window.ColorTools?.close();
  $('overlay').hidden = true;
  $('overlay').innerHTML = '';
}
function sheet(t, html) {
  window.ColorTools?.close();
  $('overlay').innerHTML =
    `<section class="sheet v" role="dialog" aria-modal="true" aria-label="${esc(t)}"><div class="between"><h2>${esc(t)}</h2>${ib('close', 'close', '关闭')}</div>${html}</section>`;
  $('overlay').hidden = false;
}
function explain(t, content, proceed, label, id = '', cl = '') {
  sheet(
    t,
    `<p class="dim">${esc(content)}</p><div class="two">${btn('close', '取消', '', 'white')}${btn(proceed, label, '', cl, id)}</div>`
  );
}
function fail(e) {
  let t = e?.message || String(e);
  if (e?.name === 'QuotaExceededError') t = '保存空间不足，请先导出归档并清理手机空间。';
  if (e?.name === 'AbortError') t = '操作中断，请重试。';
  toast(t);
}
async function waitFor(label, fn) {
  if (busy) return;
  busy = true;
  $('work').textContent = label;
  $('wait').hidden = false;
  try {
    return await fn();
  } finally {
    busy = false;
    $('wait').hidden = true;
  }
}
function nav(which) {
  return (
    '<nav>' +
    [
      ['home', '检测'],
      ['cal', '标定'],
      ['hist', '记录'],
      ['guide', '指南'],
    ]
      .map(
        ([id, t]) =>
          `<button class="${which === id ? 'active' : ''}" data-a="${id}"><span>${icon(id)}</span>${t}</button>`
      )
      .join('') +
    '</nav>'
  );
}
function clean() {
  if (editor) {
    editor.destroy();
    editor = null;
  }
  if (photoUrl) {
    URL.revokeObjectURL(photoUrl);
    photoUrl = null;
  }
  editState = blob = draft = null;
}
function render(name, html, tab = false) {
  dismiss();
  clean();
  page = name;
  document.body.classList.toggle("studio", name==="studio");
  if (tab) lastTab = name;
  $('app').innerHTML = html + (tab ? nav(name) : '');
  window.scrollTo(0, 0);
}
function row(a, id, title, sub, i = 'doc', side = '') {
  return `<button class="item" data-a="${a}" data-id="${esc(id)}"><span class="iconBtn">${icon(i)}</span><span class="grow"><strong class="line">${esc(title)}</strong><span class="sub line" style="display:block">${esc(sub)}</span></span>${side}${icon('next')}</button>`;
}
function recordRow(r) {
  let val =
    r.kind === 'sample'
      ? r.concentration != null
        ? fmt(r.concentration)
        : labels[r.status]
      : r.kind === 'blank'
        ? '空白'
        : fmt(r.known);
  return row(
    'detail',
    r.id,
    r.sample,
    `${r.mode === 'demo' ? '演示 · ' : ''}${r.batch} · ${timeOf(r.time).slice(5)}`,
    r.kind === 'sample' ? 'flask' : 'cal',
    `<b class="teal sm">${esc(val)}</b>`
  );
}
function modeTabs() {
  return `<div class="seg mode"><button data-a="general">通用荧光</button><button data-a="lab" class="${!isDemo() ? 'active' : ''}">草甘膦</button><button data-a="demo" class="demo ${isDemo() ? 'active' : ''}">论文演示</button></div>`;
}
function home() {
  const d = isDemo(),
    c = getActive(),
    rs = records.filter((r) => r.mode === prefs.mode && r.kind === 'sample').slice(0, 3);
  const ready = d || labOK(c);
  render(
    'home',
    `<section class="cover">
 <div class="bar"><div class="flex brand"><div class="mark">${icon('logo')}</div>荧标 <span>GLYLIGHT</span></div>${ib('setup', 'settings', '拍摄设置')}</div>
 ${modeTabs()}
 <div class="hero"><div class="hero-copy"><div class="eyebrow">${d ? 'FIG. 4F　/　DEMO' : 'GLYPHOSATE　/　G'}</div>
 <h1>${d ? '读懂荧光曲线' : '草甘膦荧光检测'}</h1>
 <p class="sub">${d ? '用模拟图练习选区与反算' : '拍摄反应液，读取三处荧光'}</p></div>${art}</div>
 <div class="two">${d ? btn('simulate', '载入示例', 'flask', 'ref') : btn('camera', '拍摄样品', 'cam')}${btn('album', '导入照片', 'pic', 'glass')}</div></section>
 <main class="shell v">
 ${d ? msg('论文演示 · 结果仅供学习，演示数据不会进入实验报表。', true) : ''}
 ${
   ready
     ? `<div class="card v s8"><div class="between"><h3>${d ? '论文参考曲线' : '当前标定曲线'}</h3><button data-a="${d ? 'reference' : 'picker'}" class="txt flex">${d ? '看原理' : '切换'} ${icon('next')}</button></div>
 <div class="flex"><b class="grow line">${esc(c.name)}</b>${tag('R² ' + num(c.r2, 4))}</div>
 <div class="sub">${fmt(c.min)} – ${fmt(c.max)}　·　${esc(c.device)}</div>
 ${!d ? `<div class="sub line">${esc(prefs.light)}　·　${esc(prefs.batch)}</div>` : ''}</div>`
     : `<div class="card v"><div class="flex"><div class="iconBtn">${icon('cal')}</div><div class="grow"><h3>先建立标准曲线</h3><div class="sub">未标定时可读 RGB，暂不计算浓度。</div></div></div>
 <div class="${curves.length ? 'two' : ''}">${btn('cal', '开始标定', 'plus', 'soft slim')}${curves.length ? btn('picker', '选择曲线', '', 'white slim') : ''}</div></div>`
 }
 <div class="between"><h2>${d ? '演示记录' : '近期样品'}</h2><button data-a="recent" class="txt flex">查看全部 ${icon('next')}</button></div>
 ${rs.length ? `<div class="card list">${rs.map(recordRow).join('')}</div>` : `<div class="card empty">${icon('hist')}<h3>暂无${d ? '演示' : '样品'}记录</h3><p class="sub">保存后可查看原图、读数和曲线。</p></div>`}
 ${d ? btn('demoCamera', '拍摄演示照片', 'cam', 'white') : rowBox(row('guide', '', '第一次使用？', '了解拍摄条件与标定步骤', 'guide'))}
 </main>`,
    true
  );
}
function rowBox(content) {
  return `<div class="card list">${content}</div>`;
}
function settings() {
  sheet(
    '实验与拍摄设置',
    `<p class="sub">按原图的拍摄条件填写。更换设备或光源后，请重新标定。</p>
 ${field('dev', '拍摄设备', prefs.device)}${field('light', '光源与拍摄条件', prefs.light)}
 ${field('batch', '样品批次', prefs.batch)}${field('run', '标定批次', prefs.run)}
 <div class="sub">新一轮标定请更改标定批次。相同批次、设备和光照条件的标准液一起拟合。旧数据会保留。</div>${btn('saveSetup', '保存设置', 'check')}`
  );
}
const readField = (id) => $(id).value.trim();
async function updateSettings() {
  const p = {
    device: readField('dev'),
    light: readField('light'),
    batch: readField('batch'),
    run: readField('run'),
  };
  if (Object.values(p).some((v) => !v)) throw Error('请填写设备、光照和批次');
  if (p.device !== prefs.device || p.light !== prefs.light) p.active = '';
  await savePrefs(p);
  dismiss();
  showTab(page);
  toast('已保存拍摄条件');
}
function pointsTable(points) {
  return `<div class="tableWrap"><table><thead><tr><th>浓度 nM</th><th>次数</th><th>均值 G</th><th>SD</th><th>CV %</th></tr></thead><tbody>${points.map((p) => `<tr><td>${num(p.c, 4)}</td><td>${p.n}</td><td>${num(p.mean)}</td><td>${num(p.sd)}</td><td>${num(p.cv)}</td></tr>`).join('')}</tbody></table></div>`;
}
function fitPreview(list) {
  const pts = Science.group(list);
  let fit = null,
    reason;
  try {
    fit = Science.fit(list);
  } catch (e) {
    reason = e.message;
  }
  return `<div class="card v"><div class="between"><h3>标定进度</h3>${tag(pts.length + ' 个浓度点')}</div>
 ${pts.length ? pointsTable(pts) : '<p class="sub">标准液取样后，这里会列出每个浓度的平均 G 值和重复性。</p>'}
 ${fit ? chart(fit) + `<p class="sub">逐点等权拟合。保存前请检查标准点的偏离程度和重复性，R² 单独不能证明准确度。</p>` + btn('saveCurve', '保存并使用曲线', 'save') : msg(reason, pts.length >= 3)}</div>`;
}
function calibrate() {
  const rs = standards();
  render(
    'cal',
    `${heading('标准曲线', false, ib('setup', 'settings', '标定设置'))}<main class="shell v">
 ${
   isDemo()
     ? `<div class="card v"><div class="between"><h3>论文图 4F</h3>${tag('演示', true)}</div>${chart(demo)}<p class="sub">图中绘出论文拟合直线。未提供的原始读数没有补造。</p>${btn('simulate', '用示例练习', 'flask')}</div>${btn('switchCal', '切换到实验标定', 'cal', 'white')}`
     : `<div class="card v s8"><div class="between"><h3 class="line">${esc(prefs.run)}</h3><button class="txt" data-a="setup">更改批次</button></div>
 <p class="sub">${esc(prefs.device)} · ${esc(prefs.light)}</p>
 <div class="two mt">${btn('addStd', '添加标准液', 'plus', 'slim')}${btn('addBlank', '记录空白样', '', 'soft slim')}</div></div>
 ${fitPreview(rs)}
 ${rs.length ? `<h3>本批次读数</h3>${rowBox(rs.map((r) => row('detail', r.id, (r.excluded ? '[已排除] ' : '') + (r.kind === 'blank' ? '空白样' : fmt(r.known)) + ' · ' + r.repeat, r.sample + '　G ' + num(r.g), 'flask')).join(''))}` : ''}
 <div class="between"><h3>已保存曲线</h3>${tag(curves.length + ' 条')}</div>
 ${curves.length ? rowBox(curves.map((c) => curveRow(c, 'curve')).join('')) : msg('使用同一设备和光照拍摄至少 3 种正浓度的标准液。空白样单独记录，不参与对数拟合。')}`
 }
 </main>`,
    true
  );
}
function curveRow(c, a) {
  return row(
    a,
    c.id,
    c.name,
    `${timeOf(c.time)} · R² ${num(c.r2, 4)}`,
    'cal',
    prefs.active === c.id ? tag('在用') : ''
  );
}
function chooseCurve() {
  sheet(
    '选择实测曲线',
    `<p class="sub">只有与当前拍摄设备和光照相同的曲线可以启用。</p>${curves.map((c) => curveRow(c, 'useCurve')).join('') || msg('还没有保存的曲线。')}${btn('cal', '前往标定', 'cal', 'soft')}`
  );
}
function showCurve(c) {
  render(
    'curve',
    heading('曲线详情') +
      `<main class="shell noNav v"><div class="card v"><h2>${esc(c.name)}</h2>${chart(c)}${c.id === demo.id ? msg('论文演示专用。论文中的手机检出限为 18 nM，标定下限为 30 nM。两者含义不同。', true) : pointsTable(c.points)}${pair('拍摄设备', c.device)}${pair('拍摄条件', c.light)}${pair('版本', c.id)}${pair('保存日期', c.time.slice(0, 10))}</div>${c.id !== demo.id ? btn('useCurve', '使用这条曲线', 'check', '', c.id) : btn('simulate', '载入演示图', 'flask')}${
        c.records.length
          ? rowBox(
              c.records
                .map((id) => byId(id))
                .filter(Boolean)
                .map(recordRow)
                .join('')
            )
          : ''
      }</main>`
  );
}
async function commitCurve() {
  const data = Science.fit(standards()),
    name = readField('curveName');
  if (!name) throw Error('请填写曲线名称');
  const c = {
    ...data,
    mode: 'lab',
    time: new Date().toISOString(),
    id: uid('C'),
    name,
    device: prefs.device,
    light: prefs.light,
    run: prefs.run,
  };
  const p = { ...prefs, mode: 'lab', active: c.id };
  await Store.write([
    ['curves', c.id, c],
    ['prefs', 'current', p],
  ]);
  prefs = p;
  await load();
  home();
  toast('已启用新曲线，原有记录不会改变');
}
async function useCurve(c) {
  if (!labOK(c)) throw Error('拍摄条件不一致，请核对设备和光源设置。');
  await savePrefs({ active: c.id, mode: 'lab' });
  home();
  toast('已切换实验曲线');
}

let intentKind = 'sample';
function requestPhoto(kind) {
  intentKind = kind;
  sheet(
    kind === 'blank' ? '添加空白样' : '添加标准液',
    `<p class="sub">本次照片归入「${esc(prefs.run)}」。请选取同一份反应液的三处均匀荧光区域。</p><div class="two">${btn('captureStd', '拍照', 'cam')}${btn('importStd', '从相册导入', 'pic', 'soft')}</div>`
  );
}
function choosePhoto(kind, useCamera) {
  intentKind = kind;
  dismiss();
  const input = $(useCamera ? 'take' : 'pick');
  input.value = '';
  input.click();
}
function editControls() {
  return `<div class="frame"><div class="viewer" id="viewer"></div><div class="imageCtl">${ib('minus', 'minus', '缩小')}${ib('zoom', 'plus', '放大')}${ib('reset', 'reset', '恢复位置')}</div></div>
 <p class="sub">拖动 3 个选区或点按空位移动当前选区。双指可缩放。</p>
 <div class="two"><div class="seg" id="shape"><button class="active" data-a="circle"><span class="circle"></span>圆形</button><button data-a="rect"><span class="circle sq"></span>矩形</button></div>
 <label class="row"><span style="white-space:nowrap">大小</span><input id="size" type="range" min="2" max="36" value="12" aria-label="选区大小"></label></div>
 <div id="zones" class="three s8"></div><div id="quality"></div>`;
}
function nameRep(kind, mode, batch) {
  const list = records.filter((r) => r.mode === mode && r.kind === kind && r.batch === batch);
  const prefix = mode === 'demo' ? 'D' : kind === 'sample' ? 'S' : kind === 'blank' ? 'B' : 'STD';
  const used = new Set(list.map((r) => r.sample));
  let n = list.length + 1;
  while (used.has(prefix + String(n).padStart(2, '0'))) n++;
  return prefix + String(n).padStart(2, '0');
}
function valueCard(data) {
  const c = getCurve(data.curveId);
  let value = labels[data.status] || '—';
  if (data.kind === 'sample' && data.concentration != null) value = fmt(data.concentration);
  return `<div class="card result v s8"><div class="between"><h3>${data.mode === 'demo' ? '论文演示' : data.kind === 'sample' ? '检测结果' : '区域读数'}</h3>${data.mode === 'demo' ? tag('非实验数据', true) : tag('G 通道')}</div>
 <div class="between wrap"><div><div class="sub">平均 G</div><div class="num big">${num(data.g, 3)}</div></div><div class="right"><div class="sub">${data.kind === 'sample' ? '反应液浓度' : '记录类型'}</div><div class="value">${esc(value)}</div></div></div>
 ${c ? `<div class="sub">${esc(c.name)}　·　R² ${num(c.r2, 4)}</div>` : ''}
 ${data.status === 'uncalibrated' ? msg('本次仅保存颜色读数。需要浓度时，请先完成标定再测。') : ''}
 ${['below', 'above'].includes(data.status) ? msg('超出当前标定范围，不外推浓度。请核对拍摄条件和标准点。') : ''}
 </div>`;
}
function measurement() {
  const { rois, overlap, transparent } = editState;
  if (overlap) throw Error('三个选区有重叠，请调整位置或缩小选区。');
  if (transparent) throw Error('选区包含透明像素，请改选不透明区域。');
  const { g, saturated } = Science.signal(rois);
  if (saturated) throw Error('选区过曝，至少一处有 1% 或更多像素的 G 值达到 255。请重新取样。');
  const c = draft.kind === 'sample' ? getActive() : null;
  const v = draft.kind === 'sample' ? Science.measure(g, c) : { status: draft.kind, concentration: null };
  return { ...v, g, curveId: c ? c.id : null, kind: draft.kind, mode: draft.mode };
}
function onSelection(s) {
  editState = s;
  $('zones').innerHTML = s.rois
    .map(
      (p, i) =>
        `<button class="roiRow ${s.active === i ? 'active' : ''}" data-a="zone" data-id="${i}" aria-label="选区 ${i + 1}">选区 ${i + 1}<b class="num">G ${num(p.g, 1)}</b><span class="sub">R ${num(p.r, 1)} · B ${num(p.b, 1)}</span></button>`
    )
    .join('');
  $('quality').hidden = true;
  $('saveRead').disabled = false;
  try {
    $('answer').innerHTML = valueCard(measurement());
  } catch (e) {
    $('quality').hidden = false;
    $('quality').innerHTML = msg(e.message, true);
    $('answer').innerHTML = '';
    $('saveRead').disabled = true;
  }
}
async function begin(file, kind, simulated = false) {
  if (!file) return;
  if (kind !== 'sample' && isDemo()) throw Error('标准液只能在实验模式录入。');
  const mode = prefs.mode,
    batch = mode === 'demo' ? '论文演示' : kind === 'sample' ? prefs.batch : prefs.run;
  const title =
    mode === 'demo'
      ? '演示取样'
      : kind === 'standard'
        ? '标准液取样'
        : kind === 'blank'
          ? '空白样取样'
          : '样品取样';
  const sample = nameRep(kind, mode, batch);
  const from = page;
  render(
    'edit',
    heading(title, true, tag(mode === 'demo' ? '仅演示' : '实验', mode === 'demo')) +
      `<main class="shell noNav v">
 ${editControls()}
 <div id="answer"></div>
 ${simulated ? msg('这是程序生成的三块模拟荧光区，默认平均 G 为 145。移动选区可观察换算结果的变化。', true) : ''}
 <section class="card v">
 ${
   kind === 'standard'
     ? `<div class="flex"><label class="grow">已知浓度<input inputmode="decimal" type="text" autocomplete="off" id="known" maxlength="20" placeholder="正数"></label><label style="width:96px">单位<select id="unit"><option>nM</option><option>µM</option></select></label></div>
 <div class="pillrow">${[30, 50, 100, 500, 1000, 5000, 10000, 30000, 50000, 80000].map((k) => `<button data-a="preset" data-id="${k}">${fmt(k)}</button>`).join('')}</div>`
     : ''
 }
 <div class="two">${field('sample', '样品编号', sample, '如 S01')}${field('repeat', '独立测量编号', '1', '如 1、2、3', 24)}</div>
 ${field('memo', '备注（选填）', '', '样品基质、处理条件等', 220)}
 ${pair('批次', batch)}
 ${mode === 'lab' ? pair('拍摄设备', prefs.device) + pair('拍摄条件', prefs.light) + `<label class="flex"><input type="checkbox" style="width:20px;height:20px;accent-color:#007468;flex:none;margin:0" id="attest">已核对原图的设备与光照条件</label>` : ''}
 </section>
 <button class="btn" id="saveRead" data-a="saveRead" disabled>${icon('save')}保存${mode === 'demo' ? '演示记录' : kind === 'standard' ? '标准点' : kind === 'blank' ? '空白样' : '检测记录'}</button>
 <div class="sub ctr">三处选区合为一次测量。请保留未裁剪的原始照片。</div></main>`
  );
  blob = file;
  draft = { mode, kind, batch, simulated, from };
  editor = new RoiEditor($('viewer'), onSelection);
  try {
    await editor.load(file);
  } catch (err) {
    showTab(kind === 'sample' ? 'home' : 'cal');
    throw err;
  }
}
async function saveRecord() {
  if (!draft || !editState) return;
  const v = measurement(),
    sample = readField('sample'),
    repeat = readField('repeat'),
    note = readField('memo');
  const { kind, mode, batch } = draft;
  let known = kind === 'blank' ? 0 : null;
  if (kind === 'standard') {
    let raw = readField('known');
    if (!/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) throw Error('请输入标准液的已知浓度和单位。');
    known = Number((Number(raw) * ($('unit').value === 'µM' ? 1000 : 1)).toPrecision(14));
    if (!Number.isFinite(known) || known <= 0) throw Error('标准液浓度应大于零，空白样请单独记录。');
  }
  if (!sample || !repeat) throw Error('请填写样品和独立测量编号。');
  if (mode === 'lab' && !$('attest').checked) throw Error('请核对拍摄条件，确认后勾选。');
  if (
    records.some(
      (r) => r.mode === mode && r.kind === kind && r.sample === sample && r.repeat === repeat && r.batch === batch
    )
  )
    throw Error('本批次已存在该样品的这一测量编号，请修改编号。');
  const { width, height, orientation, rois } = editState,
    photoId = uid('P');
  const bytes = await blob.arrayBuffer();
  const header = new Uint8Array(bytes, 0, 12);
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (i) =>
    i.toString(16).padStart(2, '0')
  ).join('');
  if (mode === 'lab') {
    const same = records.filter(
      (r) =>
        r.mode === mode &&
        r.batch === batch &&
        r.kind === kind &&
        (kind === 'sample' ? r.sample === sample : kind === 'standard' ? r.known === known : true)
    );
    for (const old of same) {
      if (old.excluded) continue;
      let previous = old.hash;
      if (!previous) {
        const saved = await Store.read('photos', old.photoId);
        if (saved && saved.size === bytes.byteLength)
          previous = Array.from(
            new Uint8Array(await crypto.subtle.digest('SHA-256', await saved.arrayBuffer())),
            (i) => i.toString(16).padStart(2, '0')
          ).join('');
      }
      if (previous === hash) throw Error('同一原图不能计为独立重复。请另拍一张，或在记录中复核原读数。');
    }
  }
  const ext = header[0] === 255 ? 'jpg' : header[0] === 137 ? 'png' : 'webp';
  const r = {
    id: uid('R'),
    sample,
    repeat,
    batch,
    note,
    known,
    hash,
    time: new Date().toISOString(),
    device: draft.simulated ? '程序模拟' : prefs.device,
    light: draft.simulated ? '程序模拟' : prefs.light,
    width,
    height,
    orientation,
    rois,
    photoId,
    file: 'photos/' + photoId + '.' + ext,
    ...v,
  };
  // IndexedDB stores a private copy. Do not depend on the transient camera URI.
  const copy = new Blob([bytes], { type: ext === 'jpg' ? 'image/jpeg' : 'image/' + ext });
  await Store.write([
    ['records', r.id, r],
    ['photos', photoId, copy],
  ]);
  await load();
  if (kind === 'sample') {
    detailOrigin = 'home';
    await detail(r.id);
  } else calibrate();
  toast('已保存读数和原图');
}
function showArchive() {
  const list = records.filter((r) => r.mode === prefs.mode && (histFilter === 'all' || r.kind === histFilter));
  const q = historyQuery.trim().toLowerCase();
  const visible = list.filter((r) => [r.sample, r.batch, r.repeat, r.note].join(' ').toLowerCase().includes(q));
  $('recCount').textContent = visible.length + ' 条';
  $('recList').innerHTML = visible.length
    ? rowBox(visible.map(recordRow).join(''))
    : `<div class="card empty">${icon('hist')}<h3>没有匹配记录</h3><p class="sub">${q ? '可换个编号或批次试试。' : '记录按实验与演示分开保存。'}</p></div>`;
}
function historyPage() {
  const d = isDemo();
  if (d) histFilter = 'all';
  render(
    'hist',
    heading(
      '测量记录',
      false,
      d ? tag('论文演示', true) : `<button class="flex" data-a="export">${icon('out')}导出</button>`
    ) +
      `<main class="shell v">
 <div class="seg"><button data-a="lab" class="${d ? '' : 'active'}">实验记录</button><button data-a="demo" class="${d ? 'active' : ''}">演示记录</button></div>
 <input id="search" placeholder="查找样品、批次或备注" type="search" value="${esc(historyQuery)}">
 <div class="between"><div class="pillrow">${(d
   ? [['all', '论文演示']]
   : [
       ['all', '全部'],
       ['sample', '样品'],
       ['standard', '标准液'],
       ['blank', '空白样'],
     ]
 )
   .map(
     ([k, t]) =>
       `<button data-a="filter" data-id="${k}" class="${histFilter === k ? 'active' : ''}">${t}</button>`
   )
   .join('')}</div><span class="sub" id="recCount"></span></div>
 <div id="recList"></div>${d ? msg('演示记录单独保存在本机，不加入实验标定或科研导出。', true) : btn('export', '导出实验数据', 'out', 'white')}
 </main>`,
    true
  );
  $('search').oninput = () => {
    historyQuery = $('search').value;
    showArchive();
  };
  showArchive();
}
function roiPicture(r) {
  const size = Math.min(r.width, r.height);
  return `<div class="preview"><img alt="原始照片" id="original"><svg id="marks" viewBox="0 0 ${r.width} ${r.height}">${r.rois.map((p, i) => `<g stroke="#fcffeb" stroke-width="${size * 0.004}" fill="none">${p.shape === 'circle' ? `<circle cx="${p.x + p.w / 2}" cy="${p.y + p.h / 2}" r="${p.w / 2}"/>` : `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}"/>`}<text x="${p.x + p.w / 2}" y="${p.y + p.h / 2}" fill="#fff" stroke="#092c31" style="paint-order:stroke" dominant-baseline="central" text-anchor="middle" font-size="${size * 0.045}">${i + 1}</text></g>`).join('')}</svg></div>`;
}
async function detail(id) {
  const r = byId(id);
  if (!r) throw Error('未找到该条记录。');
  const c = getCurve(r.curveId),
    photo = await Store.read('photos', r.photoId);
  const locked = curves.some((x) => x.records.includes(r.id));
  detailId = id;
  const parallels = records.filter(
    (x) =>
      x.mode === r.mode &&
      x.kind === 'sample' &&
      x.sample === r.sample &&
      x.batch === r.batch &&
      x.curveId === r.curveId &&
      x.status === 'ok'
  );
  const stats = Science.stats(parallels.map((x) => x.concentration));
  render(
    'detail',
    heading(r.sample, true, tag(r.mode === 'demo' ? '演示' : '已保存', r.mode === 'demo')) +
      `<main class="shell noNav v">${valueCard(r)}
 ${r.mode === 'demo' ? msg('论文演示结果，不能作为实测数据。', true) : ''}
 ${r.kind === 'sample' && r.status === 'ok' && stats.n > 1 ? `<section class="card v s8"><h3>同批次 · 同样品 · 同曲线</h3>${pair('独立测量数', stats.n)}${pair('浓度均值', fmt(stats.mean))}${pair('样本标准差', fmt(stats.sd))}${pair('变异系数', num(stats.cv) + '%')}</section>` : ''}
 <section class="card v s8"><div class="between"><h3>原图与选区</h3><button class="txt" data-a="marks">隐藏选区</button></div>${photo ? roiPicture(r) : msg('原图丢失', true)}
 <table><thead><tr><th>区域</th><th>R</th><th>G</th><th>B</th></tr></thead><tbody>${r.rois.map((p, i) => `<tr><td>${i + 1}</td><td>${num(p.r)}</td><td class="teal">${num(p.g)}</td><td>${num(p.b)}</td></tr>`).join('')}</tbody></table>
 <div class="micro">${r.width} × ${r.height} px　·　${r.rois[0].shape === 'circle' ? '圆形' : '矩形'}　·　原图坐标取样</div></section>
 ${c ? `<section class="card v">${chart(c, r)}${pair('曲线版本', c.id)}</section>` : ''}
 <section class="card v s8">${pair('保存时间', timeOf(r.time))}${pair('样品批次', r.batch)}${pair('独立测量', r.repeat)}${r.kind === 'standard' ? pair('已知浓度', fmt(r.known)) : ''}${pair('拍摄设备', r.device)}${pair('光照条件', r.light)}${pair('备注', r.note || '—')}${pair('记录编号', r.id)}</section>
 ${r.kind === 'sample' ? btn('home', '继续检测', 'home') : r.kind === 'standard' ? btn('toggleExclude', r.excluded ? '恢复参与新拟合' : '从新拟合中排除', 'cal', 'soft', id) : btn('cal', '返回标定', 'cal', 'soft')}
 ${locked ? msg('此标准点已被历史曲线引用。为保留复算依据，只能调整后续拟合的取舍。') : `<button class="txt red" data-a="remove" data-id="${id}">删除这条记录和原图</button>`}</main>`
  );
  if (photo) {
    photoUrl = URL.createObjectURL(photo);
    $('original').src = photoUrl;
  }
}

function exportSheet() {
  const rows = labData(),
    batches = Array.from(new Set(rows.map((r) => r.batch)));
  sheet(
    '导出科研记录',
    `<p class="sub">仅导出实验数据。选择样品批次时会自动附上关联曲线和标准液读数，便于独立复算。</p>
 <label>导出范围<select id="scope"><option value="">全部实验 · ${rows.length} 条记录</option>${batches.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join('')}</select></label>
 ${btn('zip', 'Excel 和原图压缩包', 'out')}${btn('xlsx', rows.length ? '只导出 Excel 表格' : '下载空白 Excel 模板', 'doc', 'soft')}
 <p class="sub">原始照片可能含拍摄地点等元数据。导出前请确认保存位置和接收人。</p>`
  );
}
async function exportNow(zip) {
  const batch = $('scope').value;
  const selected = labData().filter((r) => !batch || r.batch === batch);
  const ids = new Set(selected.map((r) => r.id)),
    curveIds = new Set(selected.map((r) => r.curveId));
  const needed = curves.filter((c) => !batch || curveIds.has(c.id) || c.records.some((id) => ids.has(id)));
  needed.forEach((c) => c.records.forEach((id) => ids.add(id)));
  const list = labData()
    .filter((r) => ids.has(r.id))
    .reverse();
  if (zip && !list.length) throw Error('暂无可归档的实验照片，可先下载 Excel 模板。');
  dismiss();
  await waitFor('正在整理实验记录…', async () => {
    const data = Report.xlsx(list, needed),
      sheetBlob = new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const files = [{ name: 'GlyLight.xlsx', get: async () => sheetBlob }];
    if (zip)
      list.forEach((r, i) =>
        files.push({
          name: r.file,
          get: async () => {
            $('work').textContent = `正在归档原图 ${i + 1} / ${list.length}`;
            const photo = await Store.read('photos', r.photoId);
            if (!photo) throw Error('缺少原图 ' + r.photoId + '，已停止归档。');
            return photo;
          },
        })
      );
    await download(files, zip);
  });
}
function guide() {
  render(
    'guide',
    heading('使用指南', false, tag('v1.0.0')) +
      `<main class="shell v"><section class="card v">
 <h2>从拍照到浓度</h2><div class="timeline v">
 <div><section><h3>准备已反应的样液</h3><p class="sub">手机只负责读图。按已验证的实验方法处理样品，保持暗箱、光源、比色皿位置和相机设置一致。</p></section></div>
 <div><section><h3>先建立标准曲线</h3><p class="sub">在「标定」添加至少三种正浓度的标准液。每次拍摄选三处均匀的荧光区，避开边缘、反光和气泡，记录已知浓度与单位。重复测量后核对曲线并保存。</p></section></div>
 <div><section><h3>再测未知样品</h3><p class="sub">在「检测」确认设备和曲线，再拍照或导入。结果是当前反应液的估计浓度。稀释倍数、提取体积和样品质量需另行核算。</p></section></div>
 <div><section><h3>保存并复查</h3><p class="sub">同批次、同样品、同一曲线的多次独立测量请使用相同样品编号和不同测量编号。在「记录」导出原图和 Excel。</p></section></div></div>
 ${btn('learn', '体验论文演示', 'flask', 'soft')}</section>
 <section class="card v s8"><h3>读数说明</h3>
 <details><summary>拍摄和选区有什么限制？</summary><p>支持静态 JPEG、PNG、WebP，建议使用普通 SDR 照片，单张不超过 32 MiB、2400 万像素、长边 8192 像素。使用系统相机，建议固定曝光、焦距和白平衡。相机不能锁定时，可先用专业模式拍摄再导入。更换设备或拍摄环境请新建标定。</p><p>默认圆形，可切换矩形。移动三处选区后，程序按原图像素分别计算 RGB 均值。三处 G 等权平均后是一次读数；像素 G=255 占任一区至少 1% 时暂停读数。这是软件的质量提醒阈值。</p></details>
 <details><summary>曲线怎么算？</summary><p>把浓度统一为 nM。以 x = log₁₀(C / nM) 为横轴、G 为纵轴。相同浓度的独立测量先平均，每个浓度等权拟合 G = a x + b。样品浓度 C = 10^((G − b) / a) nM。每次标定保留独立版本。1 µM = 1000 nM。</p><p>SD 是样本标准差，CV 为标准差除以均值的绝对值再乘 100%。少于两次独立测量时不提供 SD 和 CV。</p></details>
 <details><summary>如何判读范围和检出限？</summary><p>实验模式只在所选曲线的标定范围内反算。论文图 4F 在小米 MIX 4 上报告 30–80000 nM 的标定范围，手机检出限为 18 nM。这些数字不代表本机性能，需另用独立已知样品验证。演示与实测分开保存。</p></details>
 <details><summary>数据放在哪里？</summary><p>本机应用数据目录内保存照片、选区、曲线和记录。不需要登录或联网。清除应用数据或卸载会删除记录，请定期导出 ZIP。压缩包供复核，不能直接恢复到应用。</p></details>
 </section>
 ${msg('科研学习工具。仅凭照片和本软件的估计值，不能判断食品是否合格。', true)}
 <section class="card v s8"><h3>论文来源</h3><p class="sub">Y. Liu et al. In situ biosynthetic-driven fluorescence sensor combined with a smartphone platform for portable detection of glyphosate. Microchemical Journal 221 (2026) 117118.</p><p class="sub">DOI 10.1016/j.microc.2026.117118<br>参照第 2.5、3.7 节与图 4 独立开发。</p></section></main>`,
    true
  );
}
function showTab(tab) {
  (({ home, cal: calibrate, hist: historyPage, guide })[tab] || home)();
}
function back() {
  if (busy) return true;
  if (page === 'studio') return Studio.back();
  if (!$('overlay').hidden) {
    dismiss();
    return true;
  }
  if (page === 'edit') {
    explain('放弃这次读数？', '尚未保存的照片和选区将被清除。', 'discard', '放弃', '', 'negative');
    return true;
  }
  if (page === 'detail') {
    showTab(detailOrigin);
    return true;
  }
  if (page !== 'home') {
    showTab(page === 'curve' ? lastTab : 'home');
    return true;
  }
  return false;
}
window.onLabBack = back;
async function act(a, id) {
  if (busy) return;
  switch (a) {
    case 'general':
      await savePrefs({workspace:'studio'});
      await Studio.start();
      break;
    case 'home':
    case 'cal':
    case 'hist':
    case 'guide':
      historyQuery = '';
      histFilter = 'all';
      showTab(a);
      break;
    case 'back':
      back();
      break;
    case 'close':
      dismiss();
      break;
    case 'demo':
    case 'lab':
      await savePrefs({ mode: a });
      histFilter = 'all';
      historyQuery = '';
      showTab(page);
      break;
    case 'switchCal':
      await savePrefs({ mode: 'lab' });
      calibrate();
      break;
    case 'learn':
      await savePrefs({ mode: 'demo' });
      home();
      break;
    case 'recent':
      histFilter = 'sample';
      historyQuery = '';
      historyPage();
      break;
    case 'filter':
      histFilter = id;
      historyPage();
      break;
    case 'reference':
      showCurve(demo);
      break;
    case 'picker':
      chooseCurve();
      break;
    case 'useCurve':
      await useCurve(getCurve(id));
      break;
    case 'setup':
      settings();
      break;
    case 'saveSetup':
      await updateSettings();
      break;
    case 'camera':
    case 'demoCamera':
    case 'album':
      choosePhoto('sample', a !== 'album');
      break;
    case 'addStd':
    case 'addBlank':
      requestPhoto(a === 'addStd' ? 'standard' : 'blank');
      break;
    case 'captureStd':
    case 'importStd':
      choosePhoto(intentKind, a === 'captureStd');
      break;
    case 'simulate':
      if (!isDemo()) throw Error('请先切换到论文演示。');
      await waitFor('载入模拟图…', async () => begin(await syntheticPhoto(), 'sample', true));
      break;
    case 'zone':
      editor.select(+id);
      break;
    case 'circle':
    case 'rect':
      editor.setShape(a);
      $('shape')
        .querySelectorAll('button')
        .forEach((t) => t.classList.toggle('active', t.dataset.a === a));
      break;
    case 'zoom':
    case 'minus':
      editor.zoomBy(a === 'zoom' ? 1.45 : 1 / 1.45);
      break;
    case 'reset':
      editor.reset();
      break;
    case 'preset':
      $('unit').value = 'nM';
      $('known').value = id;
      break;
    case 'saveRead':
      await waitFor('正在保存原图与读数…', saveRecord);
      break;
    case 'saveCurve': {
      const c = Science.fit(standards());
      sheet(
        '保存曲线版本',
        field('curveName', '曲线名称', prefs.run + ' · V' + (curves.length + 1)) +
          pair('浓度点', c.points.length) +
          pair('拟合优度 R²', num(c.r2, 5)) +
          msg('请核对曲线与标准液。新曲线仅用于后续测量。') +
          btn('commitCurve', '保存并启用', 'check')
      );
      break;
    }
    case 'commitCurve':
      await waitFor('保存标定曲线…', commitCurve);
      break;
    case 'curve':
      showCurve(getCurve(id));
      break;
    case 'detail':
      detailOrigin = lastTab;
      await detail(id);
      break;
    case 'marks':
      if ($('marks')) {
        const hidden = $('marks').style.visibility === 'hidden';
        $('marks').style.visibility = hidden ? 'visible' : 'hidden';
        document.querySelector('[data-a="marks"]').textContent = hidden ? '隐藏选区' : '显示选区';
      }
      break;
    case 'toggleExclude': {
      const r = byId(id);
      if (r.kind !== 'standard') return;
      await Store.write([['records', id, { ...r, excluded: !r.excluded }]]);
      await load();
      calibrate();
      toast('已更新后续拟合的取舍，历史曲线保持不变');
      break;
    }
    case 'remove':
      explain(
        '确认删除？',
        '将删除这条读数和应用内的原图副本。此操作无法撤销。',
        'confirmRemove',
        '确认删除',
        id,
        'negative'
      );
      break;
    case 'confirmRemove': {
      const r = byId(id);
      if (!r || curves.some((c) => c.records.includes(id))) throw Error('曲线已引用，无法删除。');
      await Store.write([
        ['records', id],
        ['photos', r.photoId],
      ]);
      await load();
      showTab(detailOrigin);
      toast('已删除');
      break;
    }
    case 'discard':
      showTab(draft.kind === 'sample' ? 'home' : 'cal');
      break;
    case 'export':
      exportSheet();
      break;
    case 'zip':
    case 'xlsx':
      await exportNow(a === 'zip');
      break;
  }
}
document.addEventListener('click', (event) => {
  const el = event.target.closest('button[data-a]');
  if (el && !el.disabled) act(el.dataset.a, el.dataset.id).catch(fail);
  else if (event.target === $('overlay')) dismiss();
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'size' && editor) editor.setSize(+e.target.value / 100);
});
for (const id of ['take', 'pick'])
  $(id).addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) waitFor('正在读取原图…', () => begin(file, intentKind)).catch(fail);
  });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') back();
});
async function start() {
  await Store.open();
  prefs = { ...prefs, ...(await Store.read('prefs', 'current')) };
  await load();
  if (prefs.workspace==='classic' || (!prefs.workspace && (records.length || curves.length))) home();
  else await Studio.start();
}
start().catch((e) => {
  $('app').innerHTML =
    '<div class="load">本地存储无法打开。请检查剩余空间，并更新系统 WebView 后重试。<br>' +
    esc(e.message) +
    '</div>';
});
