/* General fluorescence studio. Classic mode and its data stay isolated. */
const Studio = (() => {
  'use strict';
  const G = General,
    M = G.metrics;
  const layouts = { base: '管下段', middle: '管身', row: '水平三圈' };
  const units = ['mg/L', 'µg/L', 'ng/mL', 'µg/mL', 'mg/mL', 'nM', 'µM', 'mM', 'mol/L', 'mg/kg', 'µg/kg', '%'];
  const fmtN = (v, n = 4) =>
    !Number.isFinite(v) ? '—' : Math.abs(v) >= 1e6 ? v.toExponential(3) : num(v, n);
  const signed = (v, n = 2) => (Number.isFinite(v) ? (v > 0 ? '+' : '') + fmtN(v, n) : '—');
  const percent = (v) => (Number.isFinite(v) ? fmtN(v, 2) + '%' : '—');
  const ubtn = (a, label, i = '', cl = '', id = '') =>
    '<button class="btn ' +
    cl +
    '" data-u="' +
    a +
    '" data-key="' +
    esc(id) +
    '">' +
    (i ? icon(i) : '') +
    esc(label) +
    '</button>';
  const ulink = (a, t, id = '', cl = '') =>
    '<button class="txt ' + cl + '" data-u="' + a + '" data-key="' + esc(id) + '">' + esc(t) + '</button>';
  const ui = (a, i, t, key = '') =>
    '<button class="iconBtn" aria-label="' +
    esc(t) +
    '" data-u="' +
    a +
    '" data-key="' +
    esc(key) +
    '">' +
    icon(i) +
    '</button>';
  const options = (pairs, current) =>
    Object.entries(pairs)
      .map(
        ([id, txt]) =>
          '<option value="' +
          esc(id) +
          '" ' +
          (id === String(current) ? 'selected' : '') +
          '>' +
          esc(txt) +
          '</option>',
      )
      .join('');
  const select = (id, t, entries, chosen) =>
    '<label>' + esc(t) + '<select id="' + id + '">' + options(entries, chosen) + '</select></label>';
  const mNames = Object.fromEntries(Object.entries(M).map(([id, m]) => [id, m.label]));
  const urow = (a, key, t, sub, i = 'doc', v = '') =>
    '<button class="item" data-u="' +
    a +
    '" data-key="' +
    esc(key) +
    '"><span class="iconBtn">' +
    icon(i) +
    '</span><span class="grow"><strong class="line">' +
    esc(t) +
    '</strong><span class="sub line" style="display:block">' +
    esc(sub) +
    '</span></span><b class="u-side">' +
    esc(v) +
    '</b>' +
    icon('next') +
    '</button>';
  const htmlTable = (headers, rows) =>
    '<div class="tableWrap"><table><thead><tr>' +
    headers.map((x) => '<th>' + esc(x) + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows.map((row) => '<tr>' + row.map((cell) => '<td>' + esc(cell) + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>';
  const empty = (txt, i = 'flask') => '<div class="u-empty">' + icon(i) + esc(txt) + '</div>';
  const prompt = (t, x) => '<div class="between"><h2>' + esc(t) + '</h2>' + x + '</div>';
  const chip = (t, side) => '<div class="u-stat"><span>' + esc(t) + '</span><b>' + esc(side) + '</b></div>';
  const verdict = (t, a, id) =>
    sheet(
      t,
      '<div class="two">' +
        ubtn('cancel', '取消', '', 'white') +
        ubtn(a, '确认', '', 'negative', id) +
        '</div>',
    );
  const claim = (id, t) =>
    '<label class="u-check"><input type="checkbox" id="' + id + '"><span>' + esc(t) + '</span></label>';
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const order = (a, b) => b.time.localeCompare(a.time) || (a.tube || 0) - (b.tube || 0);
  const styleMode = (p) => (p.practice ? '模拟练习' : p.quick ? '快速读图' : '实验项目');
  const fdesc = (f) =>
    M[f.metric].label + ' · ' + G.transforms[f.model] + ' · ' + (f.a > 0 ? '上升' : '下降');
  const fkey = (f) => f.metric + '-' + f.model;
  let db,
    P,
    projects = [],
    rr = [],
    ff = [],
    view = 'start',
    section = 'start',
    edit = null,
    viewer,
    source,
    activePick,
    filter = '',
    search = '',
    preview = null,
    origin,
    shown = 50,
    curveOrigin,
    requested = 'read',
    storedList = [],
    workingStd = [],
    modeCV = 'byPhoto';
  const currentFit = () => ff.find((f) => f.id === P.active);
  const std = () => rr.filter((r) => !r.excluded && ['standard', 'blank'].includes(r.kind));
  const entries = () => new Set(rr.map((r) => r.photo)).size;
  const concentration = (v) => fmtN(v) + ' ' + P.unit;
  const activeMetric = () => currentFit()?.metric || P.metric;
  const readyName = () => (P.practice ? '练习项目 · 合成图' : P.quick ? '快速读图 · 仅探索' : P.run);
  function openDB() {
    if (db) return;
    return new Promise((ok, no) => {
      const a = indexedDB.open('glylight_studio_v2', 1);
      a.onupgradeneeded = () => {
        for (const name of ['projects', 'reads', 'fits', 'images', 'meta']) {
          const store = a.result.createObjectStore(name);
          if (name === 'reads' || name === 'fits') store.createIndex('project', 'project');
        }
      };
      a.onerror = () => no(a.error);
      a.onblocked = () => no(Error('请先关闭其他荧标页面再重试'));
      a.onsuccess = () => {
        db = a.result;
        db.onversionchange = () => {
          db.close();
          db = null;
        };
        ok();
      };
    });
  }
  function readDB(table, id, project) {
    return new Promise((ok, no) => {
      const s = db.transaction(table).objectStore(table);
      const a = project ? s.index('project').getAll(project) : id === undefined ? s.getAll() : s.get(id);
      a.onsuccess = () => ok(a.result);
      a.onerror = () => no(a.error);
    });
  }
  function commit(ops, guard = null) {
    return new Promise((ok, no) => {
      const names = [...new Set(ops.map((o) => o[0]).concat(guard ? ['projects'] : []))];
      const tx = db.transaction(names, 'readwrite');
      let problem = null;
      tx.onabort = () => no(problem || tx.error || Error('未写入，数据没有改变'));
      tx.oncomplete = () => ok();
      const put = () => {
        try {
          for (const [table, id, value] of ops) {
            const os = tx.objectStore(table);
            if (value === undefined) os.delete(id);
            else os.put(value, id);
          }
        } catch (e) {
          problem = e;
          tx.abort();
        }
      };
      if (!guard) return put();
      const request = tx.objectStore('projects').get(guard.id);
      request.onsuccess = () => {
        if (request.result?.revision !== guard.revision) {
          problem = Error('项目已在其他页面更新，请返回后重新打开');
          tx.abort();
          return;
        }
        put();
      };
    });
  }
  async function reload(id = P?.id) {
    projects = (await readDB('projects')).sort(order);
    P = projects.find((p) => p.id === id) || projects[0];
    if (!P) return;
    [rr, ff] = await Promise.all([readDB('reads', null, P.id), readDB('fits', null, P.id)]);
    rr.forEach(G.upgrade);
    rr.sort(order);
    ff.sort(order);
  }
  async function write(ops, patch = {}) {
    const next = { ...P, ...patch, revision: P.revision + 1 };
    await commit([...ops, ['projects', P.id, next]], P);
    await reload(P.id);
  }
  function project(args) {
    return {
      id: uid('J'),
      time: new Date().toISOString(),
      active: '',
      revision: 0,
      unit: 'mg/L',
      metric: 'gb',
      layout: 'base',
      name: '快速读图',
      device: '未记录',
      light: '未记录',
      protocol: '临时观察',
      run: stamp().slice(0, 10),
      ...args,
    };
  }
  async function createProject(p) {
    await commit([
      ['projects', p.id, p],
      ['meta', 'last', p.id],
    ]);
    await reload(p.id);
  }
  async function start() {
    await openDB();
    await reload(await readDB('meta', 'last'));
    if (!P) await createProject(project({ quick: true }));
    renderHome();
  }
  function dispose() {
    viewer?.destroy();
    viewer = null;
    source?.destroy();
    source = null;
    edit = null;
  }
  const header = (name, end = '', action = 'back') =>
    '<div class="bar">' +
    ui(action, 'back', '返回') +
    '<h1 class="grow line">' +
    esc(name) +
    '</h1>' +
    end +
    '</div>';
  function tabs(v) {
    return (
      '<nav>' +
      [
        ['start', 'home', '读图'],
        ['cal', 'cal', '标定'],
        ['history', 'hist', '记录'],
        ['guide', 'guide', '指南'],
      ]
        .map(
          ([id, ic, t]) =>
            '<button data-u="' +
            id +
            '" class="' +
            (id === v ? 'active' : '') +
            '"><span>' +
            icon(ic) +
            '</span>' +
            t +
            '</button>',
        )
        .join('') +
      '</nav>'
    );
  }
  function show(v, title, body, tab = true, end = '') {
    if (!['editor', 'photo'].includes(v)) dispose();
    if (tab) section = v;
    view = v;
    const heading = typeof title === 'string' ? header(title, end, 'start') : title.html;
    render(
      'studio',
      heading +
        '<main class="shell v ' +
        (tab ? '' : 'noNav') +
        '">' +
        body +
        '</main>' +
        (tab ? tabs(v) : ''),
      false,
    );
  }
  function banner() {
    return (
      '<button class="card u-project" data-u="projects"><span class="iconBtn">' +
      icon('flask') +
      '</span><span class="grow"><strong class="line">' +
      esc(P.name) +
      '</strong><span class="sub line">' +
      esc(readyName() + ' · ' + P.unit + ' · ' + layouts[P.layout]) +
      '</span></span><b>切换</b>' +
      icon('next') +
      '</button>'
    );
  }
  function recordRow(r) {
    const m = ff.find((f) => f.id === r.curveId)?.metric || r.signalKey || P.metric;
    const value = r.excluded
      ? '已排除'
      : r.known != null
        ? concentration(r.known)
        : r.result.c != null
          ? concentration(r.result.c)
          : r.kind === 'read'
            ? M[m].label + ' ' + fmtN(r.sig.vals[m], 3)
            : G.status[r.result.state];
    return urow(
      'photo',
      r.id,
      r.sample,
      G.types[r.kind] + ' · ' + timeOf(r.time).slice(5) + ' · ' + r.tube + ' 号管',
      'pic',
      value,
    );
  }
  const labReady = () => typeof window.GlyHost?.cameraReport === 'function';
  function captureInfo(t) {
    if (!t) return '';
    return (
      '<p class="ct-capture">实验相机 · ' +
      esc(t.session?.slice(0, 8) || '') +
      ' / 第 ' +
      esc(t.sequence || 1) +
      ' 张<br>' +
      (t.aeLocked ? '曝光已锁' : '曝光未确认') +
      ' · ' +
      (t.awbLocked ? '白平衡已锁' : '白平衡未确认') +
      ' · ISO ' +
      esc(t.iso ?? '—') +
      ' · ' +
      (t.exposureNs ? fmtN(t.exposureNs / 1e6, 3) + ' ms' : '曝光时间未知') +
      '</p>'
    );
  }
  function shotBox() {
    const list = P.shots || [];
    return list.length
      ? '<section class="card v s8">' +
          prompt('待处理照片', tag(list.length + ' 张')) +
          '<p class="sub">逐张取样并保存。未处理照片暂存在本项目，尚未计入实验和导出。</p>' +
          list
            .map(
              (q, i) =>
                '<div class="between">' +
                ulink(
                  'openShot',
                  '读第 ' + (i + 1) + ' 张 · ' + G.types[q.kind] + ' / ' + timeOf(q.time),
                  q.id,
                ) +
                ulink('forgetShot', '移除', q.id) +
                '</div>',
            )
            .join('') +
          '</section>'
      : '';
  }
  function labButton(kind) {
    if (!labReady() || P.practice) return '';
    return ubtn('labCamera', '实验相机 · 锁曝光和白平衡', 'cam', 'soft', kind);
  }
  async function queueShots(files) {
    if (P.practice) throw Error('请在实测项目拍摄');
    const meta = JSON.parse(GlyHost.cameraReport());
    if (files.length !== meta.length || !files.length) throw Error('图像和相机记录数不一致');
    const ops = [],
      added = [];
    if (
      new Set(meta.map((t) => t.file)).size !== meta.length ||
      new Set(files.map((f) => f.name)).size !== files.length
    )
      throw Error('照片标识重复，请重新拍摄');
    const done = new Set([...rr, ...(P.shots || [])].map((z) => z.capture?.file).filter(Boolean));
    for (const [i, file] of files.entries()) {
      const t = meta.find((x) => x.file === file.name) || meta[i];
      if (!t || t.file !== file.name || !file.size) throw Error('无法匹配拍摄元数据，请重新拍摄');
      if (done.has(t.file)) continue;
      const id = uid('K');
      const blob = new Blob([await file.arrayBuffer()], { type: 'image/jpeg' });
      ops.push(['images', id, blob]);
      added.push({ id, capture: t, kind: requested, time: new Date().toISOString() });
    }
    if (added.length) await write(ops, { shots: [...(P.shots || []), ...added] });
    if (typeof GlyHost.photosStored === 'function') GlyHost.photosStored(meta[0].file);
    renderHome();
    if (added.length) await openShot(added[0].id);
    else toast('这批照片已经转入当前项目');
  }
  async function openShot(id) {
    const q = P.shots?.find((x) => x.id === id);
    if (!q) throw Error('找不到待处理照片');
    const blob = await readDB('images', q.id);
    if (!blob) throw Error('照片暂存文件缺失');
    await enterFile(blob, q.kind, false, null, null, q);
  }
  function renderHome() {
    const f = currentFit();
    const top =
      '<section class="cover"><div class="bar"><div class="flex brand"><div class="mark">' +
      icon('logo') +
      '</div>荧标 <span>GLYLIGHT 3</span></div>' +
      ui('projects', 'settings', '切换与新建项目') +
      '</div>' +
      '<div class="seg mode"><button class="active" data-u="start">通用荧光</button><button data-u="classic">草甘膦</button><button data-u="demo">论文演示</button></div>' +
      '<div class="hero"><div class="hero-copy"><div class="eyebrow">' +
      (P.practice ? 'PRACTICE' : 'FLUORESCENCE　/　' + esc(M[activeMetric()].label)) +
      '</div><h1>' +
      (P.practice ? '五管模拟练习' : '多管荧光读数') +
      '</h1><p class="sub">' +
      (P.practice ? '练习数据与实验记录分开' : '取色 · 色差 · 标准曲线') +
      '</p></div>' +
      art +
      '</div>' +
      '<div class="two">' +
      (P.practice
        ? ubtn('kit', '生成标准图', 'flask', 'ref', 'standard') +
          ubtn('kit', '模拟质控', 'check', 'glass', 'qc')
        : ubtn('camera', '拍摄照片', 'cam') + ubtn('import', '相册导入', 'pic', 'glass')) +
      '</div></section>';
    let body = banner() + shotBox() + labButton(f ? 'sample' : 'read');
    if (P.quick && window.GlyExample) body += ubtn('example', '复算来图 · 逐管看公式', 'pic', 'soft');
    if (P.practice)
      body +=
        msg('此项目仅生成模拟图。先读取标准图，填入已知值后标定，最后查看质控结果。', true) +
        ubtn('leavePractice', '回到实测项目', 'back', 'white slim');
    else if (P.quick)
      body +=
        '<div class="u-call">' +
        icon('info') +
        '<div class="grow"><strong>先看看颜色？</strong><p class="sub">可以直接导入。正式实验请为每个体系建立独立项目。</p></div>' +
        ulink('new', '新建项目') +
        '</div>';
    if (f)
      body +=
        '<div class="card v s8">' +
        prompt('当前曲线', ulink('version', '查看曲线', f.id)) +
        '<div class="between"><strong class="grow line">' +
        esc(f.name) +
        '</strong>' +
        tag('R² ' + fmtN(f.r2)) +
        '</div><div class="sub">' +
        esc(fdesc(f) + ' · ' + fmtN(f.min) + ' – ' + concentration(f.max)) +
        '</div>' +
        msg(
          f.warnings.length ? '探索曲线 · ' + f.warnings.join('，') : '曲线尚需独立质控，范围外不外推。',
          !!f.warnings.length,
        ) +
        '</div>';
    else
      body +=
        '<div class="card v s8">' +
        prompt('建立标准曲线', ulink('cal', '前往标定')) +
        '<p class="sub">录入浓度后，可比较 12 个信号的线性和对数模型。未标定时只记录颜色。</p>' +
        '<div class="two">' +
        ubtn(P.practice ? 'kit' : 'add', '标准液', 'plus', 'soft slim', 'standard') +
        ubtn(P.practice ? 'kit' : 'add', '空白图', 'plus', 'white slim', 'blank') +
        '</div></div>';
    body +=
      prompt('近期读数', ulink('history', '查看全部')) +
      (rr.length
        ? rowBox(rr.slice(0, 4).map(recordRow).join(''))
        : empty('还没有读数，试试上方的相册导入', 'pic'));
    if (!P.practice)
      body += rowBox(urow('practice', '', '试一次五管练习', '不需要照片，内置已知浓度与质控样', 'flask'));
    show('start', { html: top }, body);
  }
  function projectsList() {
    sheet(
      '研究项目',
      '<p class="sub">每个项目分别保存条件、照片、标准点和曲线。同一体系换仪器或光照时，请另建项目。</p>' +
        '<div class="two">' +
        ubtn('new', '新建项目', 'plus') +
        ubtn('copy', '复制条件', 'doc', 'soft') +
        '</div>' +
        rowBox(
          projects
            .map((p) =>
              urow(
                'switch',
                p.id,
                p.name,
                styleMode(p) + ' · ' + p.run + ' · ' + p.unit,
                'flask',
                p.id === P.id ? '当前' : '',
              ),
            )
            .join(''),
        ) +
        ubtn('details', '查看当前条件', 'info', 'white slim'),
    );
  }
  function newProject(copy = false) {
    const o = copy && !P.practice ? P : {};
    const defaults = stamp();
    sheet(
      '新建检测体系',
      '<p class="sub">按本次实验的条件填写。之后可复制这些条件开始新批次。</p>' +
        field('prName', '体系或分析物名称', o.name || '', '例如 己二胺荧光检测') +
        '<div class="two">' +
        select('prUnit', '浓度单位', Object.fromEntries(units.map((x) => [x, x])), o.unit || 'mg/L') +
        select('prMetric', '默认查看信号', mNames, o.metric || 'gb') +
        '</div>' +
        select('prLayout', '默认取样布局', layouts, o.layout || 'base') +
        field('prBatch', '批次', defaults, '例如 批次 03') +
        field('prDevice', '拍摄设备', o.device || originalDevice, '手机型号或相机编号') +
        field('prLight', '光源、曝光与白平衡', o.light || '', '记录光源、距离、曝光、白平衡等', 150) +
        field('prProtocol', '检测及取样说明', o.protocol || '', '如 固定暗箱、相同时间、管下段', 220) +
        ubtn('create', '保存并进入', 'check'),
    );
  }
  async function saveProject() {
    const p = project({
      name: readField('prName'),
      unit: readField('prUnit'),
      run: readField('prBatch'),
      device: readField('prDevice'),
      light: readField('prLight'),
      protocol: readField('prProtocol'),
      layout: readField('prLayout'),
      metric: readField('prMetric'),
    });
    if (!p.name || !p.run || !p.device || !p.light || !p.protocol)
      throw Error('请填写项目名称、批次、设备、拍摄条件和取样说明');
    if (projects.some((a) => a.name === p.name && a.run === p.run))
      throw Error('同名项目已有这个批次，请更换批次');
    await waitFor('正在新建项目', () => createProject(p));
    renderHome();
  }
  async function switchTo(id) {
    if (!projects.some((p) => p.id === id)) throw Error('项目不存在');
    await commit([['meta', 'last', id]]);
    await reload(id);
    search = filter = '';
    shown = 50;
    renderHome();
  }
  function projectDetails() {
    sheet(
      '当前项目',
      pair('名称', P.name) +
        pair('批次', P.run) +
        pair('单位', P.unit) +
        pair('拍摄设备', P.device) +
        pair('拍摄条件', P.light) +
        pair('方法说明', P.protocol) +
        pair('选区', layouts[P.layout]) +
        pair('默认信号', M[P.metric].label) +
        pair('已保存', entries() + ' 张图，' + rr.length + ' 管') +
        ubtn('copy', '复制条件开新批次', 'plus', 'soft'),
    );
  }
  function guide() {
    show(
      'guide',
      '实验指南',
      banner() +
        '<div class="card v">' +
        prompt('第一次操作', ulink('practice', '进入练习')) +
        '<ol class="u-how"><li><b>新建项目</b><p>为每种分析物、检测条件和单位分开建档。固定光源、暗箱、白平衡、曝光、距离和反应时间。</p></li>' +
        '<li><b>找管并核对位置</b><p>竖直排管，深色背景，管身间有间隔。每管三个白圈避开边缘、气泡和反光。缩放只影响显示。</p></li>' +
        '<li><b>录入标液</b><p>按从左到右的实际顺序填写浓度。每档优先用至少三份独立制备并拍摄的标液。三圈只计一管。</p></li>' +
        '<li><b>比较信号与残差</b><p>均值之比 G/B 对蓝绿变化敏感，分母偏暗时不稳定。相对亮度 Y 是逐像素计算的图像信号，无法替代仪器荧光强度。</p></li>' +
        '<li><b>验证后再测未知样</b><p>另配已知浓度的质控样，不用于拟合。检查反算偏差与重复性，尤其是最低档。用独立批次检验，不能只看 R²。</p></li></ol></div>' +
        '<section class="card v s8"><details open><summary>怎样量出肉眼看到的色差？</summary><p>在取样页选第二支管，往下看色差。默认与同图第一管比较。想跨图看 ΔE₀₀，请在“取色与校正”固定一个独立的参照，后续所有标液和样品沿用同一参照。色差只有大小，不能区分变色方向。</p></details>' +
        '<details><summary>怎样练习校正和扣背景？</summary><p>进入五管练习，生成标准图，点“取色与校正 → 标准色卡 → 放置练习色块”。展开矩阵检查黄色核验块校正前后的色差。再选“扣背景”，在模拟图深色区取样。应用后对照原图与处理后的 RGB。练习中的参考值只适用于模拟图。</p></details>' +
        '<details><summary>正式实验要用色卡和背景吗？</summary><p>仅在已知当前光源下的目标 sRGB 时使用灰卡或多色卡。另留核验块检查效果。背景应是具有相同杂散光的匹配区域，零浓度空白需单列拍摄。不满足条件可使用原图。每张照片需单独核对，应用后的处理方式要与标准液一致。</p></details>' +
        '<details><summary>怎样锁定相机？</summary><p>安卓实测项目中点“实验相机”，先摆好标准样，等画面稳定，再分别锁曝光和白平衡。确认状态后连续拍摄，最多 8 张。切后台或换会话要重新核实。待处理照片逐张保存后才会导出。相册、系统相机和电脑端不控制硬件锁。</p></details>' +
        '<details><summary>选什么模型？</summary><p>线性模型以 C 作横坐标，对数模型以 log₁₀(C) 作横坐标。各档信号先按图片平均，再按浓度档等权回归。可用于信号上升或下降的体系。选定后请固定指标、取样方法及单位。</p></details>' +
        '<details><summary>怎样按整张图验证？</summary><p>把同一文件的所有管一起移出，用剩余照片的至少三档标液拟合，再反算移出的标液。同图同档只计一个均值。标称超出训练范围的组会跳过，反算失败的组会导致误差不汇总。“整图内点”单独汇总训练上下限之间的标称浓度。先看验证覆盖和失败数，再比较误差。请另留独立质控样。</p></details><details><summary>什么是浓度内点留出？</summary><p>至少四档正浓度时，逐一去掉一档内点，按剩下的浓度档拟合并反算被留出的浓度。MAPE 越小，内点的平均相对误差越小。无法在范围内反算时不显示总误差。端点不参与留出，结果仅作模型比较。</p></details>' +
        '<details><summary>何时估算检出限和定量限？</summary><p>按 ICH Q2(R2) §3.2.3.3 的思路，LOD ≈ 3.3s/|a|，LOQ ≈ 10s/|a|。s 是独立空白响应的样本标准差，a 是低浓度适用的线性斜率。本版保守要求十张不同的空白图且 s 大于零。请确认独立制样及低端线性。用低浓度样验证后才能报告。空白不作零浓度拟合点。</p></details>' +
        '<details><summary>怎样读质控结果？</summary><p>相对偏差 =（测得 − 标称）/ 标称 × 100%。测得比 = 测得 / 标称 × 100%。基质加标回收率还需要未加标样与加标量，两者不能直接等同。质控超范围时保留失败记录。</p></details>' +
        '<details><summary>图像与隐私</summary><p>原图、坐标和曲线保存在本机。照片哈希只能识别相同文件，重新压缩的照片仍要人工辨别。清除数据或卸载前先导出 ZIP。存档用来复核，不会自动恢复。此版本无需网络权限。</p></details></section>' +
        msg('科研辅助工具。显示的是反应液浓度估计，不自动折算原样浓度，也不能据此判定食品合格。', true) +
        '<p class="sub ctr">荧标 GlyLight 3.0.0 · 通用荧光</p>',
    );
  }

  function chooseInput(camera, kind) {
    if (P.practice) throw Error('模拟项目不能导入照片，请先切换项目');
    dismiss();
    requested = kind || 'read';
    const input = $(camera ? 'stCam' : 'stPic');
    input.value = '';
    input.click();
  }
  function request(kind) {
    if (P.practice) return kit(kind);
    if (kind === 'qc' && !currentFit()) throw Error('请先保存一条曲线');
    sheet(
      '添加' + G.types[kind],
      msg('当前项目 · ' + P.name + '　' + P.unit) +
        '<div class="two">' +
        ubtn('camera', '相机拍摄', 'cam', '', kind) +
        ubtn('import', '从相册导入', 'pic', 'soft', kind) +
        '</div>' +
        labButton(kind),
    );
  }
  async function fixture(kind) {
    const cv = document.createElement('canvas');
    cv.width = 960;
    cv.height = 620;
    const pen = cv.getContext('2d'),
      cs = kind === 'standard' ? [0.2, 2.5, 5, 15, 20] : [kind === 'qc' ? 10 : 0];
    pen.fillStyle = '#08121b';
    pen.fillRect(0, 0, 960, 620);
    const n = rr.filter((r) => r.kind === kind).length;
    cs.forEach((c, i) => {
      const x = (960 * (i + 0.5)) / cs.length;
      const g = kind === 'blank' ? 80 + [0, -1, 1, 0][n % 4] : Math.round(80 + 5 * c);
      pen.fillStyle = '#162f42';
      pen.fillRect(x - 65, 73, 130, 503);
      pen.fillStyle = 'rgb(38,' + g + ',135)';
      pen.fillRect(x - 56, 126, 112, 443);
      pen.fillStyle = '#3a7191';
      pen.fillRect(x - 72, 76, 144, 31);
      pen.fillStyle = '#dbf8ff';
      pen.textAlign = 'center';
      pen.font = '20px monospace';
      pen.fillText(c + ' mg/L', x, 601);
    });
    pen.textAlign = 'left';
    pen.fillText('GLYLIGHT  SIMULATION    ' + kind + ' / ' + n, 24, 38);
    ColorTools.demoColors.forEach((p) => {
      pen.fillStyle = p.measured;
      pen.fillRect(p.x - 16, p.y - 16, 33, 33);
    });
    return new Promise((res, rej) =>
      cv.toBlob((b) => (b ? res(b) : rej(Error('无法创建练习图'))), 'image/png'),
    );
  }
  async function kit(kind) {
    if (!P.practice) throw Error('请在独立练习项目中生成模拟照片');
    if (kind === 'qc' && !currentFit()) throw Error('先保存标准曲线，再生成模拟质控图');
    await waitFor('生成练习图', async () => enterFile(await fixture(kind), kind, true));
  }
  function modelMeta(m) {
    return { width: source.src.width, height: source.src.height, model: clone(m) };
  }
  function editorScreen() {
    const e = edit,
      d = source.d,
      m = e.m;
    const detected = d.ok ? '检测到 ' + d.base.length + ' 管' : '手动排管';
    const canReuse =
      !e.review && P.template?.width === source.src.width && P.template?.height === source.src.height;
    const top = header(e.review ? '来图复算' : '取样与读数', tag(detected, !d.ok), 'back');
    show(
      'editor',
      { html: top },
      '<div class="u-meta"><b class="line">' +
        esc(e.review ? '原图演示 · 不写入实验记录' : P.name) +
        '</b><span>' +
        source.src.width +
        ' × ' +
        source.src.height +
        ' px</span></div>' +
        '<div class="u-lens"><canvas id="u-cv" aria-label="荧光管选区，拖动三圈调整取样"></canvas><div class="u-zoom">' +
        ui('out', 'minus', '缩小') +
        ui('fit', 'reset', '适合屏幕') +
        ui('in', 'plus', '放大') +
        '</div></div>' +
        '<div class="u-pills" id="u-pills"></div>' +
        '<div class="ct-toolbar"><div id="u-handling"></div>' +
        ubtn('colors', '取色与校正', 'home', 'soft slim') +
        '</div>' +
        captureInfo(e.capture) +
        '<div class="card v s8 u-grid"><div class="u-line"><label>管数<select id="u-count">' +
        options(
          Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, i + 1 + ' 管'])),
          m.centers.length,
        ) +
        '</select></label>' +
        select('u-layout', '布局', layouts, m.mode) +
        ulink('restore', '重新识别') +
        '</div>' +
        '<div class="flex u-size"><span>直径</span><input id="u-size" aria-label="选区直径" class="grow" type="range" min="3" step="2"><b id="u-px"></b></div>' +
        '<div class="between"><span id="u-at" class="sm"></span><div class="u-arrows">' +
        ['←', '↑', '↓', '→']
          .map(
            (s, i) =>
              '<button data-u="move" data-key="' + i + '" aria-label="微调' + s + '">' + s + '</button>',
          )
          .join('') +
        '</div></div>' +
        '<div class="between wrap">' +
        ulink('shift', '整体上移', '-1') +
        ulink('shift', '整体下移', '1') +
        (canReuse ? ulink('reuse', '套用上次选区') : '') +
        '</div>' +
        '<div class="sub" id="u-why"></div></div>' +
        '<section class="card v s8"><div class="between"><h2>逐管信号</h2><select aria-label="查看信号" class="u-smallsel" id="u-metric">' +
        options(mNames, e.metric) +
        '</select></div>' +
        '<div id="u-live"></div><div id="u-color"></div><div id="u-poscheck"></div><div id="u-reading"></div><div class="u-probe"><div id="u-probe"></div>' +
        ubtn('probe', '检查选区偏移 ±2 像素', 'home', 'soft') +
        '</div><details><summary>三圈明细与位置波动</summary><div id="u-zone"></div></details><details class="u-math"><summary>这个数是怎么算的？</summary><div id="u-calc"></div></details></section>' +
        (e.review
          ? msg(
              '从左到右的原始标签为 ' +
                e.review.labels.join('、') +
                ' ' +
                e.review.unit +
                '。这里只复算颜色，标签不参与计算。',
            ) +
            ubtn('example', '恢复原始选区', 'reset', 'soft') +
            ubtn('start', '返回首页', 'back', 'white')
          : '') +
        '<section class="card v" ' +
        (e.review ? 'hidden' : '') +
        '><div class="between"><h2>标注管序</h2>' +
        tag(P.unit) +
        '</div>' +
        select('u-all', '整图用途，可逐管修改', { ...G.types, mixed: '混合用途' }, e.kind) +
        '<div class="v s8" id="u-list-box"><label>按管序粘贴浓度，0 代表空白<input id="u-knowns" maxlength="230" autocomplete="off" placeholder="例如 0.2/2.5/5/15/20"></label>' +
        ubtn('applyList', '填入浓度', 'check', 'soft slim') +
        '</div>' +
        '<div id="u-fields" class="v"></div><div id="u-forecast"></div>' +
        field('u-note', '本图备注', '', '样品处理、稀释或批次说明', 200) +
        '<p class="sub">' +
        esc(P.device + ' · ' + P.light) +
        '</p>' +
        claim(
          'u-verified',
          P.quick
            ? '已核对管序和选区，图像仅用于探索'
            : P.practice
              ? '仅用于练习，已核对管序和选区'
              : '已核对管序、选区、拍摄条件及样品用途',
        ) +
        '<div id="u-problem"></div>' +
        ubtn('save', '保存本图读数', 'save') +
        '</section>' +
        '<p class="sub ctr">每管三个等大圆取均值，不计作三次实验。多管共用一份原图。</p>',
      false,
    );
    bindView();
    fields();
    compute();
  }
  function bindView() {
    const e = edit;
    viewer?.destroy();
    viewer = Rack.viewport(
      $('u-cv'),
      source.src,
      e.m,
      (i, dirty) => {
        e.focus = i;
        if (dirty) {
          e.method = '手动调整';
          compute();
        } else refresh();
      },
      e.focus,
      false,
      source.d,
      ColorTools.markers(e.recipe),
    );
  }
  function resetModel(m, method) {
    const e = edit;
    const had = e.rows;
    e.m = m;
    e.method = method;
    e.focus = 0;
    if (had.length !== m.centers.length) {
      e.rows = m.centers.map((_, i) => formRow(i, e.kind));
      $('u-knowns').value = '';
      if (had.some((r) => r.known !== '' && r.kind !== 'blank')) toast('管数已更改，请重新核对浓度和管序');
    }
    $('u-count').value = m.centers.length;
    $('u-layout').value = m.mode;
    bindView();
    fields();
    compute();
  }
  function compute() {
    const m = edit.m;
    $('u-verified').checked = false;
    Rack.normalize(m, source.src.width, source.src.height);
    edit.check = Rack.check(m, source.src.width, source.src.height);
    edit.readings = Rack.read(source, m, edit.recipe);
    edit.check =
      edit.check ||
      Chroma.conflict(
        edit.recipe,
        edit.readings.flatMap((x) => x.rois),
      );
    viewer.draw();
    refresh();
  }
  function refresh() {
    const e = edit,
      m = e.m,
      index = e.focus,
      metric = e.metric,
      k = m.centers[index];
    const a = e.readings[index],
      v = a.sig.vals;
    $('u-handling').innerHTML = ColorTools.badge(e.recipe);
    $('u-color').innerHTML =
      ColorTools.tubePanel(a, e.readings[0], e.readings.length) + ColorTools.strip(e.readings, index);
    $('u-size').max = Rack.maxD(source.src.width, source.src.height, m.axis);
    $('u-size').value = m.d;
    $('u-px').textContent = m.d + ' px';
    $('u-at').textContent = index + 1 + ' 号 · ' + k.x + ', ' + k.y;
    $('u-why').textContent =
      e.method +
      ' · 可拖动管内白圈，或选管后点图重新定位。箭头每次移动 1 px。' +
      (source.d.ok ? source.d.reason : '请核对管数与取样区域。');
    const strip = $('u-pills'),
      old = strip.scrollLeft;
    strip.style.gridTemplateColumns = 'repeat(' + Math.min(e.readings.length, 5) + ',minmax(0,1fr))';
    strip.innerHTML = e.readings
      .map(
        (a, i) =>
          '<button data-u="focus" data-key="' +
          i +
          '" class="' +
          (index === i ? 'on' : '') +
          '">' +
          (i + 1) +
          ' 号 <b>' +
          fmtN(a.sig.vals[metric], metric === 'Y' || metric.length > 1 ? 3 : 1) +
          '</b></button>',
      )
      .join('');
    strip.scrollLeft = old;
    const selected = strip.children[index];
    if (
      selected &&
      (selected.offsetLeft < strip.scrollLeft ||
        selected.offsetLeft + selected.clientWidth > strip.scrollLeft + strip.clientWidth)
    )
      strip.scrollLeft = selected.offsetLeft - strip.clientWidth / 3;
    $('u-live').innerHTML =
      '<div class="u-live"><div><span>' +
      esc(M[metric].label) +
      ' · ' +
      (index + 1) +
      ' 号管</span><strong>' +
      fmtN(v[metric], 4) +
      '</strong></div><div class="u-rgb"><i style="background:rgb(' +
      [v.r, v.g, v.b].map((t) => Math.round(t || 0)).join(',') +
      ')"></i>' +
      [v.r, v.g, v.b].map((x, i) => 'RGB'[i] + ' ' + fmtN(x, 1)).join('　') +
      '</div></div>';
    const problems = [
      e.check,
      a.sig.issues[metric],
      a.sig.disp[metric] > 10 ? '三圈差异较大，检查管壁、气泡和反光。' : '',
    ].filter(Boolean);
    if (m.centers.length > 1) {
      const x = e.readings[0].sig.vals,
        y = e.readings[1].sig.vals;
      const delta = ['g', 'b', 'gb']
        .map(
          (key) =>
            M[key].label +
            ' ' +
            (x[key] && Number.isFinite(y[key]) && !e.readings.slice(0, 2).some((t) => t.sig.issues[key])
              ? signed(100 * (y[key] / x[key] - 1), 2) + '%'
              : '—'),
        )
        .join('　');
      $('u-poscheck').innerHTML =
        '<p class="sub">2 号相对 1 号的变化</p><b class="u-delta">' + esc(delta) + '</b>';
    } else $('u-poscheck').innerHTML = '';
    $('u-reading').innerHTML = problems.map((t) => msg(t, true)).join('') + signalTable(e.readings, metric);
    $('u-calc').innerHTML = arithmetic(a);
    $('u-probe').innerHTML = probeReport(e.readings, metric);
    $('u-probe').nextElementSibling.hidden = !!$('u-probe').innerHTML;
    $('u-zone').innerHTML =
      htmlTable(
        ['圈', 'R', 'G', 'B', 'Y', '像素数'],
        a.rois.map((z, i) => [i + 1, fmtN(z.r, 1), fmtN(z.g, 1), fmtN(z.b, 1), fmtN(z.Y), z.n]),
      ) +
      (M[metric].interval
        ? pair('管内位置 SD · ' + M[metric].label, fmtN(a.sig.sd[metric]))
        : pair('管内位置 CV · ' + M[metric].label, percent(a.sig.disp[metric]))) +
      '<p class="sub">位置差异只反映同一管内的变化，不代替独立重复。</p>';
    forecast();
  }
  function probeReport(list, metric) {
    const bounds = list.map((r) => r.perturb?.summary[metric]);
    if (bounds.some((b) => !b)) return '';
    const [a, b] = bounds;
    let hint = '';
    if (b) {
      if (a.n < 9 || b.n < 9) hint = '前两管存在无效位置，暂不判断重叠。';
      else
        hint =
          a.hi < b.lo || b.hi < a.lo
            ? '前两管的读数区间没有重叠。仅限这九个位置，仍需用独立样品验证。'
            : '前两管的读数区间有重叠，轻微挪动可能影响两管比较。建议检查管壁、反光和取样高度。';
    }
    return (
      '<div class="v s8 u-probe-body"><h3>位置敏感性 · ' +
      esc(M[metric].label) +
      '</h3>' +
      htmlTable(
        ['管', '最小值', '最大值', '有效位置'],
        list.map((r, i) => [
          r.tube || i + 1,
          fmtN(bounds[i].lo, 5),
          fmtN(bounds[i].hi, 5),
          bounds[i].n + ' / 9',
        ]),
      ) +
      (hint ? msg(hint, a.n < 9 || b.n < 9 || !(a.hi < b.lo || b.hi < a.lo)) : '') +
      '<p class="sub">每管三个圆一起移动，横纵各取 −2、0、+2 像素，共九种位置。越界、重叠或信号异常的位置不计。原始读数保持不变。此区间不代表置信区间或独立重复。</p></div>'
    );
  }
  async function probeNow() {
    const e = edit,
      original = JSON.stringify(e.m);
    if (e.check) throw Error(e.check);
    const results = await Rack.probe(source, clone(e.m), e.recipe);
    if (edit !== e || original !== JSON.stringify(edit.m)) return;
    e.readings.forEach((r, i) => (r.perturb = results[i]));
    refresh();
    $('u-probe').scrollIntoView({ block: 'nearest' });
  }

  function arithmetic(item) {
    const n = item.rois.reduce((t, z) => t + z.n, 0);
    const values = (item.rawSig || item.sig).vals,
      fmt = (x) => fmtN(x, 5);
    const sum = (k) => item.rois.reduce((s, z) => s + Math.round(z[k] * z.n), 0);
    const rgb = item.rois[0].centerRGB;
    const l = rgb?.map((v) => SourcePixels.linear(v));
    const details = l
      ? '<p>取第 1 圈中心的一个像素，RGB 为 ' +
        rgb.join('、') +
        '。分别线性化后为 ' +
        l.map(fmt).join('、') +
        '。加权得到这个像素的 Y 为 ' +
        fmt(0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]) +
        '。</p>'
      : '';
    const ratio =
      values.b > 0
        ? fmt(values.g) + ' ÷ ' + fmt(values.b) + ' ≈ ' + fmt(values.gb)
        : '蓝色通道为零，不能计算';
    return (
      '<div class="u-arith">' +
      (item.rawSig
        ? msg(
            '以下像素明细为原图。先算每圈线性 RGB 均值，减去所选背景，再乘色卡矩阵并转回 sRGB。详见色差与校正说明。',
          )
        : '') +
      '<p>三个圆分别有 ' +
      item.rois.map((z) => z.n).join('、') +
      ' 个像素，合计 ' +
      n +
      ' 个。只读取原图圆内的像素，缩放预览不影响读数。</p>' +
      htmlTable(
        ['通道', '像素总和', '像素数', '平均值'],
        ['r', 'g', 'b'].map((k) => [k.toUpperCase(), sum(k), n, fmt(values[k])]),
      ) +
      '<p><b>绿色 / 蓝色</b>　' +
      ratio +
      '。先求各通道平均值，再相除。表中显示值已四舍五入。</p>' +
      '<p><b>相对亮度 Y</b>　对每个像素，取各通道值除以 255 得 u。u ≤ 0.04045 时取 u / 12.92，否则取 ((u + 0.055) / 1.055) 的 2.4 次方，分别得到 r、g、b。</p>' +
      '<p class="u-eq">Yᵢ = 0.2126 r + 0.7152 g + 0.0722 b</p>' +
      details +
      '<p>这管的 Y 均值为 ' +
      fmt(values.Y * n) +
      ' ÷ ' +
      n +
      ' ≈ <b>' +
      fmt(values.Y) +
      '</b>。此处使用 sRGB 相对亮度，不能直接等同于仪器荧光强度。</p>' +
      '<p class="sub">颜色怎么算与浓度标签无关。只有未知样或质控样才会按已启用的曲线反算。</p></div>'
    );
  }
  function signalTable(list, metric) {
    const keys = Array.from(new Set([metric, 'gb', 'g', 'b', 'r', 'Y', 'bg']));
    return (
      '<p class="sub u-slide-hint">左右滑动表格，查看其他通道</p>' +
      htmlTable(
        ['管', ...keys.map((k) => (k === 'Y' ? 'Y' : M[k].label))],
        list.map(({ sig }, i) => [
          i + 1,
          ...keys.map(
            (k) => fmtN(sig.vals[k], ['r', 'g', 'b'].includes(k) ? 2 : 4) + (sig.issues[k] ? ' ⚠' : ''),
          ),
        ]),
      )
    );
  }
  function formRow(i, kind) {
    return {
      sample: 'P' + String(entries() + 1).padStart(3, '0') + '-' + String(i + 1).padStart(2, '0'),
      kind,
      known: kind === 'blank' ? '0' : '',
    };
  }
  async function showExample() {
    const ex = window.GlyExample;
    if (!P.quick || !ex) throw Error('当前项目无读图示例');
    const bytes = Uint8Array.from(atob(ex.photo), (c) => c.charCodeAt(0));
    await enterFile(new File([bytes], 'example.' + ex.ext, { type: ex.mime }), 'read', false, null, ex);
    $('u-calc').parentElement.open = true;
    await probeNow();
    window.scrollTo(0, 0);
  }
  async function enterFile(file, kind, sim = false, prior = null, review = null, shot = null) {
    if (!!P.practice !== sim) throw Error('模拟图与实验项目必须隔离');
    const box = await Rack.open(file);
    const same = rr.find((r) => r.hash === box.hash);
    if (review && box.hash !== review.hash) {
      box.destroy();
      throw Error('示例图像校验失败');
    }
    if (same && !prior && !review) {
      box.destroy();
      sheet(
        '该图片已保存',
        msg('同一张原图不能记作独立重复。可以在记录中查看，或重新调整未被曲线引用的原图。', true) +
          ubtn('photo', '打开已有记录', 'pic', '', same.id),
      );
      return;
    }
    dispose();
    source = box;
    const m = prior
      ? clone(prior.model)
      : sim && kind !== 'standard'
        ? Rack.propose(box, 'middle', 1)
        : Rack.propose(box, P.layout);
    edit = {
      m,
      focus: 0,
      kind,
      metric: prior?.signalKey || activeMetric(),
      method: prior ? '原图复核' : box.d.ok ? '自动提议' : '默认布局',
      rows: m.centers.map((_, i) => formRow(i, kind)),
      prior,
    };
    edit.demoPatches = sim && (!prior || prior.demoPatches === true);
    edit.shot = shot;
    edit.capture = shot?.capture || prior?.capture || null;
    const fixed = currentFit()?.anchor ? currentFit() : P.standardTemplate?.cfg;
    edit.recipe =
      prior?.recipe ||
      (!prior && !review && fixed?.anchor
        ? Chroma.build(
            { anchor: fixed.anchor, anchorRGB: fixed.anchorRGB, anchorSource: fixed.anchorSource },
            () => {},
          )
        : null);
    if (review) {
      edit.m = clone(review.model);
      edit.review = review;
      edit.metric = 'gb';
      edit.rows = edit.m.centers.map((_, i) => formRow(i, 'read'));
      edit.method = '示例初始选区';
    }
    if (prior)
      edit.rows = rr
        .filter((r) => r.photo === prior.photo)
        .sort((a, b) => a.tube - b.tube)
        .map((r) => ({ kind: r.kind, known: r.known == null ? '' : String(r.known), sample: r.sample }));
    if (sim && kind === 'standard' && m.centers.length === 5)
      edit.rows.forEach((r, i) => (r.known = String([0.2, 2.5, 5, 15, 20][i])));
    if (sim && kind === 'qc') edit.rows.forEach((r) => (r.known = '10'));
    try {
      editorScreen();
      if (prior) $('u-note').value = prior.memo;
    } catch (err) {
      dispose();
      renderHome();
      throw err;
    }
  }
  function fields() {
    const rows = edit.rows,
      same = rows.every((r) => r.kind === rows[0].kind);
    $('u-all').value = same ? rows[0].kind : 'mixed';
    $('u-list-box').hidden = !rows.some((r) => ['standard', 'qc', 'blank'].includes(r.kind));
    $('u-fields').innerHTML = rows
      .map((r, i) => {
        const known = ['standard', 'qc'].includes(r.kind);
        return (
          '<div class="u-form"><div class="between"><b>' +
          (i + 1) +
          ' 号</b><select data-tube="' +
          i +
          '" data-field="kind" aria-label="' +
          (i + 1) +
          '号用途">' +
          options(G.types, r.kind) +
          '</select></div>' +
          '<div class="' +
          (known ? 'two' : '') +
          '"><label>样品编号<input data-tube="' +
          i +
          '" data-field="sample" maxlength="52" value="' +
          esc(r.sample) +
          '"></label>' +
          (known
            ? '<label>' +
              esc((r.kind === 'qc' ? '标称值 ' : '浓度 ') + P.unit) +
              '<input inputmode="decimal" autocomplete="off" data-tube="' +
              i +
              '" data-field="known" value="' +
              esc(r.known) +
              '" maxlength="22"></label>'
            : '') +
          '</div></div>'
        );
      })
      .join('');
  }
  function changeType(r, k) {
    const old = r.kind;
    r.kind = k;
    if (k === 'blank') r.known = '0';
    else if (!['standard', 'qc'].includes(k) || old === 'blank') r.known = '';
  }
  function applyList() {
    const seq = readField('u-knowns')
      .split(/[\/,，、;\s；]+/)
      .filter(Boolean);
    if (seq.length !== edit.rows.length)
      throw Error('需要按管序填入 ' + edit.rows.length + ' 个浓度，当前 ' + seq.length + ' 个');
    const nums = seq.map(G.input);
    const isQC = $('u-all').value === 'qc';
    if (isQC && nums.includes(0)) throw Error('质控浓度须为正值，空白请单独标为“空白”');
    edit.rows.forEach((r, i) => {
      r.kind = isQC ? 'qc' : nums[i] === 0 ? 'blank' : 'standard';
      r.known = String(nums[i]);
    });
    edit.kind = isQC ? 'qc' : 'standard';
    $('u-verified').checked = false;
    fields();
    forecast();
  }
  function draftRows() {
    const f = currentFit(),
      e = edit;
    if (e.check) throw Error(e.check);
    const used = new Set();
    return e.rows.map((form, i) => {
      const kind = form.kind,
        sample = form.sample.trim(),
        x = e.readings[i];
      if (!sample || used.has(sample)) throw Error('请填写图内唯一的样品编号');
      used.add(sample);
      if (x.rois.some((z) => z.transparent)) throw Error('第 ' + (i + 1) + ' 管有透明像素，请移动选区');
      let known = null;
      if (kind === 'standard' || kind === 'qc') {
        if (form.known === '') throw Error('请填写第 ' + (i + 1) + ' 管的浓度或点“填入浓度”');
        known = G.input(form.known);
        if (!(known > 0)) throw Error('标准液及质控值须大于 0，零浓度请选空白');
      } else if (kind === 'blank') known = 0;
      if (kind === 'qc' && !f) throw Error('请先建立曲线，再录入独立质控样');
      if (kind === 'qc' && e.rows.some((t) => ['standard', 'blank'].includes(t.kind)))
        throw Error('独立质控请单独制备和拍摄');
      const r = {
        ...x,
        demoPatches: !!e.demoPatches,
        capture: e.capture,
        sample,
        known,
        kind,
        project: P.id,
        signalKey: e.metric,
        hash: source.hash,
        tube: i + 1,
        id: 'TMP' + i,
        curveId: ['sample', 'qc'].includes(kind) && f ? f.id : null,
      };
      if (['blank', 'standard'].includes(kind)) {
        const first = std().find((q) => q.photo !== e.prior?.photo);
        if (first && G.protocol(first, 'g') !== G.protocol(r, 'g'))
          throw Error('与已有标液或空白的校正方式不一致。请点“取色与校正”核对，或复制条件新建项目');
      }
      r.result = G.evaluate(r, f);
      if (r.result.state === 'mismatch')
        throw Error('当前曲线使用了不同的校正方式或参照色。请先核对设置，或改为仅读颜色');
      if (r.result.state === 'dependent') throw Error('质控照片不能与标定照片相同');
      return r;
    });
  }
  function forecast() {
    if (!edit || !edit.readings) return;
    let text = '',
      warning = '';
    try {
      const rows = draftRows();
      const a = rows.filter((r) => ['sample', 'qc'].includes(r.kind));
      if (a.length)
        text +=
          msg(
            currentFit()
              ? '按当前曲线 · ' + fdesc(currentFit()) + ' 反算，切换上方查看信号不会更换曲线。'
              : '尚未标定，本次只保存原始信号。',
          ) +
          htmlTable(
            ['管序', '估计 ' + P.unit, '状态', '质控偏差'],
            a.map((r) => [r.tube, fmtN(r.result.c), G.status[r.result.state], percent(r.result.relative)]),
          );
      const s = rows.filter((r) => r.kind === 'standard');
      if (s.length) {
        const levels = new Set(s.map((r) => r.known));
        text += msg('本图有 ' + levels.size + ' 个正浓度档。同一档在同一张图上只计一次。保存后可比较曲线。');
        if (levels.size >= 3) {
          try {
            const f = G.fit(rows, edit.metric, 'lin');
            text += plot(f) + '<div class="sub">仅预览本图 · ' + esc(fdesc(f)) + '，未应用于样品。</div>';
          } catch (e) {
            text += msg(e.message, true);
          }
        }
      }
      const q = rows.find((r) => r.sig.issues[edit.metric]);
      if (q)
        text += msg(
          q.sample + ' · ' + q.sig.issues[edit.metric] + '。本信号不可用于标定，请复查或换用其他指标。',
          true,
        );
    } catch (e) {
      warning = e.message;
    }
    $('u-forecast').innerHTML = text;
    $('u-problem').innerHTML = warning ? msg(warning, true) : '';
    $('app').querySelector('[data-u="save"]').disabled = !!warning;
  }
  const locked = (id) => ff.some((f) => f.ids.includes(id));
  function canEdit(list) {
    return list.every((r) => !locked(r.id) && !r.curveId && !r.excluded);
  }
  async function saveReading() {
    if (edit.review) throw Error('读图示例不写入项目');
    const rows = draftRows(),
      e = edit;
    if (!$('u-verified').checked) throw Error('请先核对照片、管序与取样区');
    const photo = e.prior?.photo || uid('P');
    const time = new Date().toISOString();
    const old = rr.filter((r) => r.photo === photo);
    if (!canEdit(old)) throw Error('此原图已用于曲线、定量或排除，不可修改');
    const ops = old.map((r) => ['reads', r.id]);
    if (!old.length) ops.push(['images', photo, source.file]);
    const memo = readField('u-note');
    for (const r of rows) {
      Object.assign(r, {
        id: uid('R'),
        time,
        photo,
        memo,
        file: 'photos/' + photo + '.' + source.ext,
        width: source.src.width,
        height: source.src.height,
        orientation: source.src.orientation,
        method: e.method,
        layout: e.m.mode,
        model: clone(e.m),
      });
      ops.push(['reads', r.id, r]);
    }
    const next = rows.some((r) => r.kind === 'standard' || r.kind === 'blank') ? 'cal' : 'result';
    const go = async () => {
      const patch = { template: modelMeta(e.m) };
      if (next === 'cal') patch.standardTemplate = { ...patch.template, cfg: Chroma.spec(e.recipe) };
      if (e.shot) {
        ops.push(['images', e.shot.id]);
        patch.shots = P.shots.filter((s) => s.id !== e.shot.id);
      }
      await write(ops, patch);
      const vals = rows.length;
      dispose();
      toast('已保存 ' + vals + ' 管读数和一张原图');
      if (next === 'cal') {
        activePick = e.metric + '-lin';
        calibration();
      } else await detail(rows[0].id, 'start');
    };
    await waitFor('保存整张原图与读数', go);
  }

  function plot(f) {
    const tx = (x) => (f.model === 'lin' ? x : Math.log10(x));
    const start = tx(f.min),
      end = tx(f.max);
    const X = (x) => 60 + ((x - start) / (end - start)) * 250;
    const vals = f.points.flatMap((p) => [p.mean + (p.sd || 0), p.mean - (p.sd || 0), p.expected]);
    const low = Math.min(...vals),
      high = Math.max(...vals),
      pad = Math.max((high - low) * 0.14, Number.EPSILON);
    const Y = (v) => 159 - (125 * (v - low + pad)) / (high - low + 2 * pad);
    let svg =
      '<svg class="u-plot" viewBox="0 0 350 205" role="img" aria-label="观测信号与拟合曲线"><text x="8" y="15">' +
      esc(M[f.metric].label) +
      '</text>';
    for (let i = 0; i <= 3; i++) {
      const y = low + ((high - low) * i) / 3;
      svg +=
        '<path d="M57 ' +
        Y(y) +
        'H323" stroke="#d4e7e4"/><text text-anchor="end" x="52" y="' +
        (Y(y) + 4) +
        '">' +
        fmtN(y, 3) +
        '</text>';
    }
    for (let i = 0; i < 3; i++) {
      const x = start + ((end - start) * i) / 2;
      svg += '<text x="' + X(x) + '" y="174" text-anchor="middle">' + fmtN(x, 3) + '</text>';
    }
    svg +=
      '<path d="M' +
      X(start) +
      ' ' +
      Y(G.forward(f, f.min)) +
      ' L' +
      X(end) +
      ' ' +
      Y(G.forward(f, f.max)) +
      '" stroke="#168172" stroke-width="2"/>';
    for (const p of f.points) {
      const x = X(tx(p.c)),
        y = Y(p.mean);
      if (p.sd > 0)
        svg +=
          '<path stroke="#123d47" d="M' +
          x +
          ' ' +
          Y(p.mean - p.sd) +
          'V' +
          Y(p.mean + p.sd) +
          'm-3 0h6 M' +
          (x - 3) +
          ' ' +
          Y(p.mean - p.sd) +
          'h6"/>';
      svg +=
        '<path stroke="#db8b32" stroke-dasharray="2 2" d="M' +
        x +
        ' ' +
        y +
        'V' +
        Y(p.expected) +
        '"/><circle cx="' +
        x +
        '" cy="' +
        y +
        '" r="4.8" fill="#0f5865" stroke="#fff" stroke-width="1.4"/>';
    }
    return (
      svg +
      '<text text-anchor="middle" x="186" y="194">' +
      esc(f.model === 'lin' ? '浓度 C（' + P.unit + '）' : 'log₁₀(C / ' + P.unit + ')') +
      '</text></svg>'
    );
  }
  // Show errors for held-out images separately from internal concentration interpolation.
  function foldInfo(f) {
    const v = f.byPhoto;
    if (!v) return msg('旧版保存的曲线未附整图验证，请在候选曲线中查看新计算。');
    return (
      '<div class="ct-ranked"><div class="between"><strong>整图交叉验证</strong>' +
      tag(v.photos + ' 张照片') +
      '</div>' +
      '<div class="three u-metrics">' +
      chip('MAPE', percent(v.mape)) +
      chip('浓度 RMSE', fmtN(v.rmse)) +
      chip('平均偏差', signed(v.bias, 4)) +
      '</div>' +
      '<small>每轮留出一整张照片，同图同浓度合并一次。可反算 ' +
      v.n +
      ' 组，失败 ' +
      v.failed +
      ' 组，不具备条件 ' +
      v.skipped +
      ' 组。RMSE 和平均偏差使用项目浓度单位，MAPE 为百分比。</small>' +
      (v.reason ? '<small>' + esc(v.reason) + '</small>' : '') +
      (v.inside && v.inside.n + v.inside.failed > 0
        ? '<small><b>整图内点 MAPE　' +
          percent(v.inside.mape) +
          '</b>　有效 ' +
          v.inside.n +
          ' 组，失败 ' +
          v.inside.failed +
          ' 组。此项预先排除训练区间两端，只反映区间内部。</small>'
        : '') +
      (v.folds.length
        ? '<details><summary>逐图回算明细</summary>' +
          htmlTable(
            ['图像摘要', '标称', '预测', '相对误差', '状态'],
            v.folds.map((p) => [p.hash.slice(0, 8), fmtN(p.c), fmtN(p.pred), percent(p.err), p.state]),
          ) +
          '</details>'
        : '') +
      '<small>不同文件不保证独立制样。用于比较候选信号，另留独立样品质控。</small></div>'
    );
  }
  function scoreName() {
    return modeCV === 'byPhoto' ? '整图误差' : modeCV === 'inside' ? '区间内部' : '内点误差';
  }
  function curveBlock(f) {
    const v = f.validation,
      l = f.limits;
    return (
      '<div class="between"><h3>' +
      esc(fdesc(f)) +
      '</h3>' +
      tag(f.points.length + ' 档 · ' + f.nImages + ' 张标液图') +
      '</div>' +
      '<span class="ct-method">' +
      esc((f.handling || '原图') + (f.anchor ? ' · 参照 ' + f.anchor : '')) +
      '</span>' +
      plot(f) +
      '<div class="u-eq">' +
      esc(M[f.metric].label) +
      ' = ' +
      fmtN(f.a, 6) +
      ' × ' +
      (f.model === 'log' ? 'log₁₀(C)' : 'C') +
      (f.b >= 0 ? ' + ' : ' − ') +
      fmtN(Math.abs(f.b), 6) +
      '</div>' +
      '<div class="three u-metrics">' +
      chip('R²', fmtN(f.r2, 5)) +
      chip('信号 RMSE', fmtN(f.rmse, 5)) +
      chip('内点 MAPE', percent(v.mape)) +
      '</div>' +
      '<p class="sub">C 以 ' +
      esc(P.unit) +
      ' 代入。点为各档均值，竖线为有重复时的 ±1 SD。内点留出 ' +
      v.n +
      ' 档可反算，' +
      v.failed +
      ' 档失败。</p>' +
      (f.warnings.length
        ? msg(f.warnings.join('。') + '。仅作探索，须独立验证。', true)
        : msg('需另测独立质控样，拟合好不代表定量准确。')) +
      foldInfo(f) +
      '<details open><summary>标定点与残差</summary>' +
      htmlTable(
        ['C', '图数', '均值', '残差', 'SD', 'CV', '留出偏差'],
        f.points.map((p) => [
          fmtN(p.c),
          p.n,
          fmtN(p.mean),
          signed(p.residual, 4),
          fmtN(p.sd),
          percent(p.cv),
          percent(p.errPct),
        ]),
      ) +
      '</details>' +
      '<div class="u-limits"><div class="between"><b>初估限值 · ' +
      esc(P.unit) +
      '</b>' +
      tag('空白图 ' + l.n + ' 张') +
      '</div>' +
      '<div class="three u-metrics">' +
      chip('空白 SD', fmtN(l.sd, 5)) +
      chip('检出限 LOD', fmtN(l.lod)) +
      chip('定量限 LOQ', fmtN(l.loq)) +
      '</div><p class="sub">' +
      esc(l.why) +
      '</p></div>'
    );
  }
  function pickHTML() {
    const ok = storedList.filter((f) => !f.error);
    const f = ok.find((m) => fkey(m) === activePick) || ok.find((m) => m.metric === P.metric) || ok[0];
    if (!f) return msg(storedList[0]?.error || '请先读取标液', true);
    activePick = fkey(f);
    const score = (m) =>
      modeCV === 'byPhoto'
        ? m.byPhoto?.mape
        : modeCV === 'inside'
          ? m.byPhoto?.inside?.mape
          : m.validation?.mape;
    const sorted = storedList.slice().sort((x, y) => (score(x) ?? Infinity) - (score(y) ?? Infinity));
    const choose = sorted
      .map((m) => {
        if (m.error)
          return (
            '<div class="u-bad">' +
            esc(M[m.metric].label + ' / ' + G.transforms[m.model] + ' · ' + m.error) +
            '</div>'
          );
        return (
          '<button class="u-choice ' +
          (activePick === fkey(m) ? 'on' : '') +
          '" data-u="selectFit" data-key="' +
          fkey(m) +
          '"><b>' +
          esc(M[m.metric].label) +
          '</b><span>' +
          esc(G.transforms[m.model]) +
          (m.a > 0 ? ' ↑' : ' ↓') +
          '</span><span>' +
          fmtN(m.r2, 5) +
          '</span><span>' +
          percent(score(m)) +
          '</span></button>'
        );
      })
      .join('');
    return (
      '<section id="u-fitcard" class="card v"><div class="between"><h2>比较候选曲线</h2>' +
      tag(ok.length + ' / ' + storedList.length + ' 可拟合') +
      '</div>' +
      '<div class="ct-options">' +
      [
        ['byPhoto', '整图留出'],
        ['inside', '整图内点'],
        ['levels', '浓度内点留出'],
      ]
        .map(
          ([k, t]) =>
            '<button data-u="cvMode" data-key="' +
            k +
            '" class="' +
            (k === modeCV ? 'on' : '') +
            '">' +
            t +
            '</button>',
        )
        .join('') +
      '</div>' +
      '<p class="sub">' +
      (modeCV === 'byPhoto'
        ? '每次留出一整张照片。若包含反算失败的组，总误差显示 —。'
        : modeCV === 'inside'
          ? '同样留出整张图，只统计标称浓度严格位于训练上下限之间的组。请另查端点失败。'
          : '每次移除整档中间浓度。单张图内的比较仅供探索。') +
      ' 按可用 MAPE 从小到大排序，不自动选模型。点一行看残差和失败数。</p>' +
      '<div class="u-choices"><div class="u-choice u-ch"><span>信号</span><span>模型</span><span>R²</span><span>' +
      scoreName() +
      '</span></div>' +
      choose +
      '</div>' +
      '<div class="v" id="u-selected">' +
      curveBlock(f) +
      ubtn('saveFit', '保存此曲线', 'save') +
      '</div></section>'
    );
  }
  function versionRow(f) {
    return urow(
      'version',
      f.id,
      f.name,
      fdesc(f) + ' · ' + timeOf(f.time),
      'cal',
      f.id === P.active ? '使用中' : 'R² ' + fmtN(f.r2, 3),
    );
  }
  function rangeHTML(levels) {
    const a = Array.from(levels).sort((x, y) => x - y);
    const opt = (id, label, initial) =>
      '<label>' +
      esc(label) +
      '<select id="' +
      id +
      '">' +
      a
        .map(
          (v, i) => '<option value="' + v + '" ' + (i === initial ? 'selected' : '') + '>' + v + '</option>',
        )
        .join('') +
      '</select></label>';
    return (
      '<section class="card v s8"><div class="between"><h2>拟合范围 · ' +
      esc(P.unit) +
      '</h2>' +
      ulink('resetRange', '全部浓度') +
      '</div><div class="two">' +
      opt('u-from', '最低浓度', 0) +
      opt('u-to', '最高浓度', a.length - 1) +
      '</div>' +
      '<p class="sub" id="u-subset">默认使用全部 ' +
      a.length +
      ' 档。可按预设方案选取连续区间，至少保留三档。勿仅为提高 R² 事后挑选范围。</p></section>'
    );
  }
  function updateRange(reset = false) {
    const from = $('u-from'),
      to = $('u-to');
    if (reset) {
      from.selectedIndex = 0;
      to.selectedIndex = to.options.length - 1;
    }
    const lo = Number(from.value),
      hi = Number(to.value);
    const count = to.selectedIndex - from.selectedIndex + 1,
      n = from.options.length;
    const ok = count >= 3;
    $('u-subset').textContent = ok
      ? '使用 ' +
        count +
        ' / ' +
        n +
        ' 档正浓度。空白单列。' +
        (count < n
          ? '区间外的标准液保留在原记录中，不参与本次拟合。'
          : '按预设方案选择范围，勿仅按 R² 挑选。')
      : '上下限内至少应有三档正浓度。';
    workingStd = ok ? std().filter((r) => r.kind === 'blank' || (r.known >= lo && r.known <= hi)) : [];
    storedList = ok ? G.compare(workingStd) : [];
    $('u-models').innerHTML = ok ? pickHTML() : msg('区间不足三档，请重选上下限，或点“全部浓度”。', true);
  }
  function calibration() {
    const data = std(),
      levels = new Set(data.filter((r) => r.kind === 'standard').map((r) => r.known)),
      n = new Set(data.filter((r) => r.kind === 'blank').map((r) => r.hash)).size;
    modeCV =
      new Set(data.filter((r) => r.kind === 'standard').map((r) => r.hash)).size > 1 ? 'byPhoto' : 'levels';
    workingStd = data;
    storedList = levels.size >= 3 ? G.compare(workingStd) : [];
    const active = currentFit();
    let content =
      banner() +
      '<section class="card v">' +
      prompt('标定数据', tag(levels.size + ' 档 · ' + n + ' 张空白图')) +
      '<div class="two">' +
      ubtn('add', '添加标液', 'plus', '', 'standard') +
      ubtn('add', '添加空白', 'plus', 'soft', 'blank') +
      '</div>' +
      '<p class="sub">默认使用本项目全部有效标准液。至少三档正浓度，空白不参与拟合。换批次请选择“复制条件”。</p>' +
      (data.length ? ulink('stdList', '核对标准与空白记录') : '') +
      '</section>';
    if (ff.length) {
      content +=
        prompt('曲线版本', active ? ulink('deactivate', '暂停反算') : '') +
        rowBox(ff.map(versionRow).join(''));
      if (active) content += ubtn('add', '用独立样品验证', 'check', 'soft', 'qc');
    }
    if (storedList.length) content += rangeHTML(levels) + '<div id="u-models">' + pickHTML() + '</div>';
    else
      content += empty(
        levels.size ? '还需要 ' + (3 - levels.size) + ' 个正浓度档' : '可以一次导入一排标准管',
        'cal',
      );
    show('cal', '标定与质控', content);
  }
  function confirmFit() {
    const f = storedList.find((m) => !m.error && fkey(m) === activePick);
    if (!f) throw Error('请选择有效的曲线');
    sheet(
      '保存曲线版本',
      field('u-cname', '曲线名', M[f.metric].label + ' ' + G.transforms[f.model] + ' · V' + (ff.length + 1)) +
        pair('标定范围', fmtN(f.min) + ' – ' + concentration(f.max)) +
        pair('信号方向', f.a > 0 ? '随浓度上升' : '随浓度下降') +
        msg('保存后锁定引用的标准点和空白图。以后的未知样将使用这条曲线，不改写已有读数。') +
        (f.warnings.length ? msg(f.warnings.join('。'), true) : '') +
        claim('u-accept', '已核对浓度、方向和残差，了解仍需独立验证') +
        ubtn('commitFit', '保存并启用', 'check'),
    );
  }
  async function commitFit() {
    const name = readField('u-cname');
    if (!name || ff.some((f) => f.name === name)) throw Error('请填写未使用的曲线名');
    if (!$('u-accept').checked) throw Error('请先核对并确认曲线');
    const a = storedList.find((f) => !f.error && fkey(f) === activePick);
    if (!a) throw Error('候选曲线失效');
    const f = {
      ...G.fit(workingStd, a.metric, a.model),
      project: P.id,
      id: uid('F'),
      name,
      time: new Date().toISOString(),
    };
    await write([['fits', f.id, f]], { active: f.id });
    renderHome();
    toast('已启用 ' + name);
  }
  function version(id) {
    const f = ff.find((a) => a.id === id);
    if (!f) throw Error('曲线不存在');
    const results = G.quality(rr, f);
    const on = f.id === P.active;
    const status = on ? tag('使用中') : tag('历史版本');
    const qs = rr.filter((r) => r.kind === 'qc' && r.curveId === f.id);
    show(
      'version',
      { html: header('曲线详情', status) },
      '<section class="card v"><h2>' +
        esc(f.name) +
        '</h2><p class="sub">' +
        esc(P.name + '　·　' + timeOf(f.time)) +
        '</p>' +
        curveBlock(f) +
        (on
          ? ubtn('add', '测量质控样', 'check', '', 'qc')
          : ubtn('activate', '切换到此版本', 'check', '', f.id)) +
        '</section>' +
        '<section class="card v s8"><h2>独立质控</h2>' +
        (results.length
          ? htmlTable(
              ['标称', '有效 / 总图', '浓度均值', 'CV', '相对偏差'],
              results.map((q) => [
                fmtN(q.c),
                q.n + ' / ' + q.nAll,
                fmtN(q.mean),
                percent(q.cv),
                percent(q.bias),
              ]),
            ) +
            msg(
              '有效图数低于总数时，请逐张复核无法定量的记录。',
              results.some((v) => v.n < v.nAll),
            )
          : empty('暂无有效质控记录', 'check')) +
        (qs.length ? rowBox(qs.map(recordRow).join('')) : '') +
        '</section>' +
        '<details class="card"><summary>引用的标液和空白记录</summary>' +
        rr
          .filter((r) => f.ids.includes(r.id))
          .map(recordRow)
          .join('') +
        '</details>' +
        ubtn('export', '导出整项目', 'out', 'white'),
      false,
    );
  }
  function history() {
    const body =
      banner() +
      '<div class="card v s8">' +
      prompt('本项目记录', ulink('export', '导出')) +
      '<div class="sub">' +
      entries() +
      ' 张原图 · ' +
      rr.length +
      ' 管 · ' +
      ff.length +
      ' 个曲线版本</div>' +
      '<div class="u-search"><input id="u-search" placeholder="搜索管号、样品编号或备注" value="' +
      esc(search) +
      '">' +
      '<select id="u-filter" aria-label="筛选记录">' +
      options({ '': '全部', ...G.types, cal: '标定数据', removed: '已排除' }, filter) +
      '</select></div></div>' +
      '<div id="u-list" class="v"></div>';
    show('history', '原图与记录', body);
    listRecords();
  }
  function listRecords() {
    const matches = rr.filter(
      (r) =>
        (!filter ||
          r.kind === filter ||
          (filter === 'cal' && ['standard', 'blank'].includes(r.kind)) ||
          (filter === 'removed' && r.excluded)) &&
        (!search ||
          [r.sample, r.tube + ' 号管', r.memo, r.id].join(' ').toLowerCase().includes(search.toLowerCase())),
    );
    $('u-list').innerHTML = matches.length
      ? rowBox(matches.slice(0, shown).map(recordRow).join('')) +
        (matches.length > shown ? ubtn('more', '继续显示', '', 'white slim') : '')
      : empty('没有匹配的记录', 'hist');
  }
  async function detail(id, from) {
    const r = rr.find((r) => r.id === id);
    if (!r) throw Error('记录不存在');
    const same = rr.filter((t) => t.photo === r.photo).sort((a, b) => a.tube - b.tube);
    if (!source || source.hash !== r.hash || view !== 'photo') {
      const file = await readDB('images', r.photo);
      if (!file) throw Error('找不到原图，请核对本机存储');
      const box = await Rack.open(file);
      if (box.hash !== r.hash) {
        box.destroy();
        throw Error('原图校验失败');
      }
      dispose();
      source = box;
    } else {
      viewer?.destroy();
      viewer = null;
    }
    origin = from || origin || 'history';
    preview = r.id;
    const f = ff.find((x) => x.id === r.curveId);
    const s = r.result;
    const unit = P.unit;
    const title = G.types[r.kind] + ' · ' + r.tube + ' 号管';
    let summary =
      '<div class="between"><h2 class="line grow">' +
      esc(r.sample) +
      '</h2>' +
      tag(G.status[s.state], !['ok', 'standard', 'raw', 'blank'].includes(s.state)) +
      '</div>';
    if (r.known != null) summary += pair(r.kind === 'qc' ? '标称浓度' : '已知浓度', concentration(r.known));
    if (f) {
      summary +=
        pair('估计浓度', s.c == null ? '—' : concentration(s.c)) +
        pair('反算信号', M[f.metric].label + '　' + fmtN(r.sig.vals[f.metric], 5)) +
        ulink('version', '查看 ' + f.name, f.id);
      if (r.kind === 'qc')
        summary += pair('相对偏差', percent(s.relative)) + pair('测得 / 标称', percent(s.percent));
      if (f.warnings.length || P.quick) summary += msg('探索性读数，不能作为已验证的定量结果。', true);
    }
    if (r.excluded) summary += msg('已排除 · ' + r.excluded, true);
    const bad = Object.keys(M)
      .filter((k) => r.sig.issues[k] && (k !== 'de' || r.sig.anchor))
      .map((k) => M[k].label + ' ' + r.sig.issues[k]);
    if (bad.length) summary += msg(bad.join('。'), true);
    const multi =
      '<div class="u-pills">' +
      same
        .map(
          (t) =>
            '<button data-u="tube" data-key="' +
            t.id +
            '" class="' +
            (t.id === r.id ? 'on' : '') +
            '">' +
            t.tube +
            ' 号 · ' +
            esc(t.sample) +
            '</button>',
        )
        .join('') +
      '</div>';
    let content =
      '<div class="u-lens"><canvas id="u-cv"></canvas><div class="u-zoom">' +
      ui('out', 'minus', '缩小') +
      ui('fit', 'reset', '适合屏幕') +
      ui('in', 'plus', '放大') +
      '</div></div>' +
      multi +
      '<section class="card v s8">' +
      summary +
      captureInfo(r.capture) +
      ColorTools.badge(r.recipe) +
      ColorTools.tubePanel(r, same[0], same.length) +
      ColorTools.strip(same, same.indexOf(r), true) +
      '<div class="three u-metrics">' +
      ['gb', 'Y', 'bg', 'r', 'g', 'b'].map((k) => chip(M[k].label, fmtN(r.sig.vals[k], 4))).join('') +
      '</div><details class="u-math"><summary>这个数是怎么算的？</summary>' +
      arithmetic(r) +
      '</details>' +
      probeReport(same, f?.metric || r.signalKey || P.metric) +
      '</section>' +
      (same.length > 1
        ? '<section class="card v s8"><h3>同图各管</h3>' +
          signalTable(same, f?.metric || r.signalKey || P.metric) +
          '</section>'
        : '') +
      '<section class="card v s8"><h3>选区与原图</h3>' +
      htmlTable(
        ['圈', 'X', 'Y', '直径', 'R', 'G', 'B', 'Y 亮度'],
        r.rois.map((z, i) => [i + 1, z.x, z.y, z.w, fmtN(z.r, 1), fmtN(z.g, 1), fmtN(z.b, 1), fmtN(z.Y)]),
      ) +
      '<p class="sub">坐标是外接方框的左上角，单位 px。查看图片时可点管号或放大，原始读数保持不变。</p>' +
      pair('项目', P.name) +
      pair('记录时间', timeOf(r.time)) +
      pair('照片尺寸', r.width + ' × ' + r.height) +
      pair('来源', r.method) +
      pair('备注', r.memo || '—') +
      '<details><summary>原图校验值</summary><p class="sub">SHA-256　' +
      esc(r.hash) +
      '</p></details></section>' +
      (locked(r.id)
        ? msg('此记录已被曲线引用，原始读数已锁定。')
        : ubtn('exclude', r.excluded ? '恢复此记录' : '排除此记录', 'info', 'white slim', r.id)) +
      (canEdit(same) ? ubtn('editImage', '重选此图或修改标注', 'home', 'white', r.id) : '') +
      ubtn('export', '导出整项目', 'out', 'soft');
    show('photo', { html: header(title, tag(styleMode(P))) }, content, false);
    viewer = Rack.viewport(
      $('u-cv'),
      source.src,
      r.model,
      (idx) => {
        if (same[idx] && same[idx].id !== preview) detail(same[idx].id, origin).catch(fail);
      },
      r.tube - 1,
      true,
      source.d,
      ColorTools.markers(r.recipe),
    );
    $('app').querySelector('.u-pills .on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
  function exportSheet() {
    if (!rr.length) throw Error('请先保存至少一条记录');
    sheet(
      '导出当前项目',
      pair('项目', P.name) +
        pair('照片 / 管数', entries() + ' 张 / ' + rr.length + ' 管') +
        pair('曲线版本', ff.length + ' 条') +
        '<p class="sub">12 张工作表包括色差、参照与校正、整图留出及拍摄条件。ZIP 另含原图和项目 JSON。只导出已保存的读数，待处理照片请先逐张保存。</p>' +
        ubtn('zip', 'Excel 和原图 ZIP', 'out') +
        ubtn('xlsx', '仅保存 Excel 工作簿', 'doc', 'soft'),
    );
  }
  async function exportNow(zip) {
    dismiss();
    await waitFor('整理实验记录', async () => {
      const files = Archive.files(P, rr, ff, (id) => readDB('images', id), zip);
      await download(files, zip);
    });
  }

  function goTab(v) {
    if (v === 'cal') calibration();
    else if (v === 'history') history();
    else if (v === 'guide') guide();
    else renderHome();
  }
  function back() {
    if (!$('overlay').hidden) {
      dismiss();
      return true;
    }
    if (view === 'start') return false;
    if (view === 'editor') {
      if (edit.review) {
        renderHome();
        return true;
      }
      sheet(
        '离开取样？',
        msg('这次未保存的改动将丢失。原有记录不变。', true) +
          '<div class="two">' +
          ubtn('cancel', '继续取样', '', 'white') +
          ubtn('discard', '放弃', '', 'negative') +
          '</div>',
      );
    } else if (view === 'photo') goTab(origin);
    else if (view === 'version') goTab(curveOrigin || 'cal');
    else renderHome();
    return true;
  }
  function exclude(id) {
    const r = rr.find((t) => t.id === id);
    if (!r || locked(id)) throw Error('曲线已引用，不能排除');
    sheet(
      r.excluded ? '恢复记录？' : '附理由排除',
      pair('样品', r.sample) +
        (r.excluded ? msg(r.excluded) : field('u-reason', '排除原因', '', '例如 确认反光或标注错误', 140)) +
        '<p class="sub">保留原始数据，影响以后拟合与汇总。</p>' +
        ubtn('mark', r.excluded ? '确认恢复' : '确认排除', 'check', '', id),
    );
  }
  async function actU(a, id) {
    if (busy || page !== 'studio') return;
    if (a === 'cancel') {
      dismiss();
      return;
    }
    const f = currentFit();
    switch (a) {
      case 'cvMode':
        modeCV = id;
        $('u-fitcard').outerHTML = pickHTML();
        break;
      case 'colors':
        ColorTools.open(source, edit, P.standardTemplate, (recipe) => {
          edit.recipe = recipe;
          bindView();
          compute();
          toast('已应用，原图保持不变');
        });
        break;
      case 'labCamera':
        if (!labReady() || P.practice) throw Error('请在安卓的实测项目使用实验相机');
        dismiss();
        requested = id || 'read';
        $('labCamera').value = '';
        $('labCamera').click();
        break;
      case 'openShot':
        await waitFor('打开待处理照片', () => openShot(id));
        break;
      case 'forgetShot':
        sheet(
          '移除这张待处理照片？',
          msg('仅移除本项目中这张尚未保存的照片，无法恢复。', true) +
            ubtn('deleteShot', '确认移除', '', 'negative', id),
        );
        break;
      case 'deleteShot':
        if (!P.shots?.some((q) => q.id === id)) throw Error('找不到照片');
        await write([['images', id]], { shots: P.shots.filter((q) => q.id !== id) });
        renderHome();
        break;
      case 'classic':
      case 'demo':
        dispose();
        await savePrefs({ workspace: 'classic', mode: a === 'classic' ? 'lab' : 'demo' });
        home();
        break;
      case 'back':
        back();
        break;
      case 'start':
      case 'guide':
      case 'cal':
      case 'history':
        if (a === 'cal') activePick = null;
        if (a === 'history') {
          filter = search = '';
          shown = 50;
        }
        goTab(a);
        break;
      case 'details':
        projectDetails();
        break;
      case 'projects':
        projectsList();
        break;
      case 'example':
        await waitFor('按原坐标逐像素复算', showExample);
        break;
      case 'new':
      case 'copy':
        newProject(a === 'copy');
        break;
      case 'create':
        await saveProject();
        break;
      case 'practice': {
        const p = projects.find((x) => x.practice);
        if (p) await switchTo(p.id);
        else {
          await createProject(
            project({
              practice: true,
              name: '五管练习 · 模拟',
              device: '荧标内置模拟器',
              light: '合成颜色，无物理光源',
              protocol: '已知浓度演示。严禁用于实测。',
              run: '模拟练习',
            }),
          );
          renderHome();
        }
        break;
      }
      case 'leavePractice':
        await switchTo(projects.find((o) => !o.practice).id);
        break;
      case 'switch':
        activePick = null;
        await switchTo(id);
        break;
      case 'kit':
        await kit(id);
        break;
      case 'add':
        await request(id);
        break;
      case 'import':
      case 'camera':
        chooseInput(a === 'camera', id || (f && !P.practice ? 'sample' : 'read'));
        break;
      case 'out':
      case 'in':
      case 'fit':
        viewer?.zoomBy(a === 'fit' ? 0 : a === 'in' ? 1.65 : 1 / 1.65);
        break;
      case 'focus':
        edit.focus = +id;
        viewer.select(+id);
        refresh();
        break;
      case 'restore':
        resetModel(Rack.propose(source, P.layout), source.d.ok ? '自动提议' : '默认布局');
        break;
      case 'reuse':
        resetModel(clone(P.template.model), '复用模板');
        break;
      case 'probe':
        await waitFor('检查九个位置的读数', probeNow);
        break;
      case 'move':
      case 'shift': {
        const m = edit.m,
          r = m.centers[edit.focus];
        if (a === 'shift') m.centers.forEach((p) => (p.y += Number(id)));
        else {
          const [x, y] = [
            [-1, 0],
            [0, -1],
            [0, 1],
            [1, 0],
          ][+id];
          r.x += x;
          r.y += y;
        }
        edit.method = '手动调整';
        compute();
        break;
      }
      case 'applyList':
        applyList();
        break;
      case 'discard':
        goTab(section);
        break;
      case 'save':
        if (edit.prior) {
          sheet(
            '更新此图的读数？',
            msg('保存后将替换此图原有的未锁定读数。原图保留。', true) + ubtn('replace', '确认更新', 'save'),
          );
        } else await saveReading();
        break;
      case 'replace':
        dismiss();
        await saveReading();
        break;
      case 'stdList':
        filter = 'cal';
        search = '';
        shown = 50;
        history();
        break;
      case 'resetRange':
        updateRange(true);
        break;
      case 'selectFit': {
        activePick = id;
        $('u-fitcard').outerHTML = pickHTML();
        $('u-selected').scrollIntoView({ block: 'start' });
        break;
      }
      case 'saveFit':
        confirmFit();
        break;
      case 'commitFit':
        await waitFor('保存曲线版本', commitFit);
        break;
      case 'version':
        curveOrigin = section;
        version(id);
        break;
      case 'activate':
        if (!ff.some((q) => q.id === id)) throw Error('请选择当前项目的曲线');
        await write([], { active: id });
        renderHome();
        break;
      case 'deactivate':
        await write([], { active: '' });
        calibration();
        toast('已暂停反算，历史结果未改动');
        break;
      case 'more':
        shown += 50;
        listRecords();
        break;
      case 'photo':
      case 'tube':
        await waitFor('核验原图', () => detail(id, a === 'photo' ? section : origin));
        break;
      case 'editImage': {
        const r = rr.find((r) => r.id === id);
        if (!r || !canEdit(rr.filter((t) => t.photo === r.photo))) throw Error('读数已锁定');
        await waitFor('打开原图', () => enterFile(source.file, r.kind, !!P.practice, r));
        break;
      }
      case 'exclude':
        exclude(id);
        break;
      case 'mark': {
        const r = rr.find((t) => t.id === id);
        if (!r || locked(id)) throw Error('记录已锁定');
        const why = r.excluded ? '' : readField('u-reason');
        if (!r.excluded && !why) throw Error('请输入排除理由');
        await write([
          [
            'reads',
            id,
            {
              ...r,
              excluded: why,
              changes: [...(r.changes || []), { time: new Date().toISOString(), excluded: why }],
            },
          ],
        ]);
        await detail(id, origin);
        break;
      }
      case 'export':
        exportSheet();
        break;
      case 'xlsx':
      case 'zip':
        await exportNow(a === 'zip');
        break;
    }
  }
  document.addEventListener('click', (ev) => {
    const button = ev.target.closest('button[data-u]');
    if (button && !button.disabled) actU(button.dataset.u, button.dataset.key).catch(fail);
  });
  function onForm(ev) {
    const el = ev.target;
    if (page !== 'studio' || busy) return;
    try {
      if (el.id === 'u-from' || el.id === 'u-to') {
        updateRange();
        return;
      }
      if (el.id === 'u-filter') {
        filter = el.value;
        shown = 50;
        listRecords();
        return;
      }
      if (el.id === 'u-search') {
        search = el.value.trim();
        shown = 50;
        listRecords();
        return;
      }
      if (!edit || view !== 'editor') return;
      if (el.id === 'u-size') {
        edit.m.d = +el.value;
        edit.method = '手动调整';
        compute();
      }
      if (el.id === 'u-layout' || el.id === 'u-count') {
        resetModel(Rack.propose(source, $('u-layout').value, Number($('u-count').value)), '布局调整');
      }
      if (el.id === 'u-metric') {
        edit.metric = el.value;
        refresh();
      }
      if (el.id === 'u-all' && el.value === 'mixed') {
        fields();
        toast('请在下方分别选择每管用途');
        return;
      }
      if (el.id === 'u-all' && el.value !== 'mixed') {
        edit.kind = el.value;
        edit.rows.forEach((r) => changeType(r, el.value));
        fields();
        forecast();
        $('u-verified').checked = false;
      }
      if (el.dataset.tube != null) {
        const r = edit.rows[Number(el.dataset.tube)];
        if (el.dataset.field === 'kind') {
          changeType(r, el.value);
          fields();
        } else r[el.dataset.field] = el.value;
        $('u-verified').checked = false;
        forecast();
      }
    } catch (e) {
      fail(e);
    }
  }
  document.addEventListener('input', (e) => {
    if (e.target.tagName !== 'SELECT') onForm(e);
  });
  document.addEventListener('change', (e) => {
    if (e.target.tagName === 'SELECT') onForm(e);
  });
  for (const id of ['stPic', 'stCam'])
    $(id).addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file && !busy && page === 'studio')
        waitFor('分析原图和管序', () => enterFile(file, requested)).catch(fail);
    });
  $('labCamera').addEventListener('change', (ev) => {
    const files = [...ev.target.files];
    if (files.length && !busy && page === 'studio')
      waitFor('保存本次拍摄的照片', () => queueShots(files)).catch(fail);
  });
  return { start, back };
})();
