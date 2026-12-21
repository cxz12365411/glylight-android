// 荧标 · 离线实验记录导出。只写标准 OOXML 和 ZIP32，不依赖网络、宏或外部链接。
(function (scope) {
  'use strict';

  const encode = new TextEncoder();
  const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
    let v = i;
    for (let b = 0; b < 8; b++) v = v & 1 ? 0xedb88320 ^ (v >>> 1) : v >>> 1;
    return v >>> 0;
  });
  function crc32(data) {
    let v = 0xffffffff;
    for (let i = 0; i < data.length; i++) v = crcTable[(v ^ data[i]) & 255] ^ (v >>> 8);
    return (v ^ 0xffffffff) >>> 0;
  }

  // Stored entries: keep the original photo bytes intact, with just one archive allocation.
  function zip(files) {
    const seen = new Set();
    const max = 0xffffffff;
    const tooLarge = '归档过大，请减少一次导出的照片数量。';
    if (files.length >= 65535) throw new RangeError(tooLarge);
    let localSize = 0,
      dirSize = 0;
    const items = files.map(({ name, data }) => {
      if (
        typeof name !== 'string' ||
        /[\\:\0-\x1f]/.test(name) ||
        name.split('/').some((p) => !p || p === '.' || p === '..') ||
        seen.has(name)
      )
        throw new Error('归档中存在重复或无效的文件名。');
      seen.add(name);
      if (!(data instanceof Uint8Array)) throw new TypeError('缺少文件内容，请检查原图。');
      const path = encode.encode(name);
      if (path.length > 65535) throw new RangeError('文件名过长。');
      const offset = localSize;
      localSize += 30 + path.length + data.length;
      dirSize += 46 + path.length;
      return { path, data, offset };
    });
    const size = localSize + dirSize + 22;
    if (size >= max) throw new RangeError(tooLarge);
    let bytes;
    try {
      bytes = new Uint8Array(size);
    } catch (_) {
      throw new RangeError(tooLarge);
    }
    const view = new DataView(bytes.buffer);
    const u16 = (at, n) => view.setUint16(at, n, true);
    const u32 = (at, n) => view.setUint32(at, n, true);
    let dir = localSize;
    for (const { path, data, offset } of items) {
      u32(offset, 0x04034b50);
      u32(dir, 0x02014b50);
      u16(dir + 4, 20);
      const sum = crc32(data);
      for (const i of [offset + 4, dir + 6]) {
        u16(i, 20);
        u16(i + 2, 0x0800); // UTF-8
        u16(i + 8, 0x0021); // fixed DOS date for reproducible file contents
        u32(i + 10, sum);
        u32(i + 14, data.length);
        u32(i + 18, data.length);
        u16(i + 22, path.length);
      }
      u32(dir + 42, offset);
      bytes.set(path, dir + 46);
      bytes.set(path, offset + 30);
      bytes.set(data, offset + 30 + path.length);
      dir += 46 + path.length;
    }
    u32(dir, 0x06054b50);
    u16(dir + 8, items.length);
    u16(dir + 10, items.length);
    u32(dir + 12, dirSize);
    u32(dir + 16, localSize);
    return bytes;
  }

  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const RID = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  function escape(value) {
    const s = String(value);
    if (s.length > 32767) throw new RangeError('单元格文字超过 Excel 长度上限，请缩短记录。');
    return s
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '\ufffd')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/\r/g, '&#13;');
  }
  function letters(i) {
    let out = '';
    for (let n = i + 1; n; n = Math.floor((n - 1) / 26)) {
      out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
    }
    return out;
  }
  // User-provided text stays an inline string, including IDs beginning with =, +, @ or -.
  function cell(ref, value, style) {
    const tag = '<c r="' + ref + '" s="' + style + '"';
    if (value == null || value === '' || (typeof value === 'number' && !Number.isFinite(value)))
      return tag + '/>';
    if (typeof value === 'number') return tag + ' t="n"><v>' + value + '</v></c>';
    return tag + ' t="inlineStr"><is><t xml:space="preserve">' + escape(value) + '</t></is></c>';
  }

  // Keep number cells unrounded. Styles change only the display, not the values written.
  const columns = {
    text: [0, 49, 'left'],
    integer: [0, 1, 'right'],
    decimal: [0, 164, 'right'],
    key: [4, 164, 'right'],
    ratio: [0, 165, 'right'],
    coeff: [0, 166, 'right'],
    warn: [5, 49, 'center'],
    ok: [4, 49, 'center'],
    label: [0, 49, 'center'],
  };
  const cellStyles = {};
  function stylesheet() {
    const fonts = [
      ['223B49', 10],
      ['FFFFFF', 15, true],
      ['165350', 10],
      ['FFFFFF', 10, true],
      ['006C5A', 10, true],
      ['99440B', 10, true],
    ].map(
      ([color, size, bold]) =>
        '<font>' +
        (bold ? '<b/>' : '') +
        '<sz val="' +
        size +
        '"/><color rgb="FF' +
        color +
        '"/><name val="Microsoft YaHei"/></font>'
    );
    const fills = [
      '<fill><patternFill patternType="none"/></fill>',
      '<fill><patternFill patternType="gray125"/></fill>',
    ];
    for (const rgb of ['103448', 'E1F4F0', '0B715F', 'FFFFFF', 'F2F7F9', 'FFF1D8', 'DBF6EC']) {
      fills.push(
        '<fill><patternFill patternType="solid"><fgColor rgb="FF' +
          rgb +
          '"/><bgColor indexed="64"/></patternFill></fill>'
      );
    }
    const formats = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
    function xf(font, fill, fmt, align) {
      formats.push(
        '<xf xfId="0" fontId="' +
          font +
          '" fillId="' +
          fill +
          '" numFmtId="' +
          fmt +
          '" borderId="0" ' +
          'applyAlignment="1" applyNumberFormat="1" applyFont="1" applyFill="1"><alignment vertical="center" horizontal="' +
          align +
          '" ' +
          (align === 'center' ? '' : 'indent="1" ') +
          (fmt === 49 || font === 3 || font === 2 ? 'wrapText="1"' : 'shrinkToFit="1"') +
          '/></xf>'
      );
    }
    xf(1, 2, 0, 'left');
    xf(2, 3, 0, 'left');
    xf(3, 4, 0, 'center');
    for (const [k, [font, fmt, align]] of Object.entries(columns)) {
      cellStyles[k] = formats.length;
      for (const fill of [5, 6]) xf(font, k === 'warn' ? 7 : k === 'ok' ? 8 : fill, fmt, align);
    }
    return (
      '<styleSheet xmlns="' +
      NS +
      '"><numFmts count="3">' +
      '<numFmt numFmtId="164" formatCode="0.0000######"/>' +
      '<numFmt numFmtId="165" formatCode="0.0000%"/>' +
      '<numFmt numFmtId="166" formatCode="0.0000000000####"/></numFmts>' +
      '<fonts count="' +
      fonts.length +
      '">' +
      fonts.join('') +
      '</fonts>' +
      '<fills count="' +
      fills.length +
      '">' +
      fills.join('') +
      '</fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="' +
      formats.length +
      '">' +
      formats.join('') +
      '</cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
    );
  }

  function sheet(def, index, template) {
    const { name, headers, rows, tip, blankTip } = def;
    const lastCol = letters(headers.length - 1);
    const count = rows.length || (template ? 20 : 0);
    if (count + 3 > 1048576) throw new RangeError('记录超过 Excel 行数限制，请分批导出。');
    const last = lastCol + (count + 3);
    const tab = ['0B715F', '2A7993', 'A46129', '274660'][index % 4];
    const title =
      '荧标   /   0' + (index + 1) + '    ' + name + '     ·     ' + (template ? '科研记录模板' : '实验记录');
    const note = template ? blankTip : tip;
    const row = (i, h, data) => '<row r="' + i + '" ht="' + h + '" customHeight="1">' + data + '</row>';
    const head = headers.map((item, c) => cell(letters(c) + '3', item[0], 3)).join('');
    const widths = headers
      .map(
        (item, c) => '<col min="' + (c + 1) + '" max="' + (c + 1) + '" customWidth="1" width="' + item[1] + '"/>'
      )
      .join('');
    const list = [
      '<worksheet xmlns="' +
        NS +
        '"><sheetPr><tabColor rgb="FF' +
        tab +
        '"/><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:' +
        last +
        '"/>',
      '<sheetViews><sheetView workbookViewId="0" showGridLines="0" zoomScale="85">' +
        '<pane xSplit="2" ySplit="3" topLeftCell="C4" activePane="bottomRight" state="frozen"/>' +
        '<selection pane="topRight" activeCell="C1" sqref="C1"/><selection pane="bottomLeft" activeCell="A4" sqref="A4"/>' +
        '<selection pane="bottomRight" activeCell="C4" sqref="C4"/></sheetView></sheetViews>',
      '<sheetFormatPr defaultRowHeight="23"/><cols>' + widths + '</cols><sheetData>',
      row(1, 36, cell('A1', title, 1)),
      row(2, 33, cell('A2', note, 2)),
      row(3, 30, head),
    ];
    for (let i = 0; i < count; i++) {
      const values = rows[i] || [];
      let height = 25;
      const fields = headers.map((spec, c) => {
        let key = spec[2] || 'text';
        const v = values[c];
        if (key === 'status')
          key = !v ? 'label' : ['有效', '已纳入', '标准液', '空白样'].includes(v) ? 'ok' : 'warn';
        if (typeof v === 'string') {
          const lines = v
            .split(/\r?\n/)
            .reduce(
              (n, s) => n + Math.max(1, Math.ceil(s.replace(/[^\x00-\x7f]/g, '..').length / (spec[1] - 3))),
              0
            );
          height = Math.max(height, Math.min(180, lines * 16 + 7));
        }
        return cell(letters(c) + (i + 4), v, cellStyles[key] + (i % 2));
      });
      list.push(row(i + 4, height, fields.join('')));
    }
    list.push(
      '</sheetData><autoFilter ref="A3:' +
        last +
        '"/><mergeCells count="2">' +
        '<mergeCell ref="A1:' +
        lastCol +
        '1"/><mergeCell ref="A2:' +
        lastCol +
        '2"/></mergeCells>',
      '<pageMargins left="0.25" right="0.25" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>' +
        '<pageSetup paperSize="8" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>'
    );
    return list.join('');
  }

  const kinds = { standard: '标准液', blank: '空白样', sample: '未知样' };
  const states = {
    ok: '有效',
    saturated: '选区过曝',
    below: '低于标定范围',
    above: '高于标定范围',
    uncalibrated: '未标定',
    invalid: '无效',
    blank: '空白样',
    standard: '标准液',
  };
  const label = (r) => states[r.status] || r.status || '未判定';
  const key = (id) =>
    String(id ?? '')
      .trim()
      .toLowerCase();
  const isDemo = (c) => c.mode === 'demo' || c.demo === true || key(c.id) === 'demo' || key(c.curveId) === 'demo';
  function tables(records, curves) {
    const demoIds = new Set(
      curves
        .filter(isDemo)
        .map((c) => key(c.id))
        .filter(Boolean)
    );
    const lab = records.filter(
      (r) => r.mode === 'lab' && r.status !== 'demo' && !isDemo(r) && !demoIds.has(key(r.curveId))
    );
    const byId = new Map(lab.map((r) => [r.id, r]));
    const samples = lab.filter((r) => r.kind === 'sample');
    const sampleCurves = new Set(samples.map((r) => r.curveId));
    const versions = curves.filter(
      (c) =>
        !isDemo(c) && (c.mode === 'lab' || (c.records || []).some((id) => byId.has(id)) || sampleCurves.has(c.id))
    );
    const curveMap = new Map(versions.map((c) => [c.id, c]));
    const results = samples.map((r) => {
      const c = curveMap.get(r.curveId);
      let state = label(r);
      let nm = null;
      if (r.status === 'ok') {
        if (!c) state = '缺少曲线';
        else if (!Number.isFinite(r.concentration) || r.concentration <= 0) state = '无效';
        else nm = r.concentration;
      }
      return [
        r.sample,
        r.batch,
        r.repeat,
        r.g,
        nm,
        nm == null ? null : nm / 1000,
        state,
        r.curveId,
        r.id,
        r.time,
        r.device,
        r.light,
        r.photoId,
        r.file,
        r.note,
      ];
    });

    const roiRows = [],
      standards = [],
      linked = new Set();
    for (const r of lab) {
      (r.rois || []).forEach((q, i) => {
        roiRows.push([
          r.sample,
          r.id,
          kinds[r.kind],
          r.batch,
          r.repeat,
          i + 1,
          q.r,
          q.g,
          q.b,
          q.sat,
          q.shape === 'circle' ? '圆形' : '矩形',
          q.x,
          q.y,
          q.w,
          q.h,
          q.n,
          r.width,
          r.height,
          r.orientation,
          r.photoId,
          r.file,
          r.time,
          r.device,
          r.light,
        ]);
      });
    }
    // Never infer a historical calibration from today's choices. A standard may occur
    // in several curve versions; snapshot membership and statistics come from the curve.
    function addStd(r, curve, point) {
      const blank = r.kind === 'blank',
        positive = r.known > 0 && !blank;
      const state = blank ? '空白样' : curve ? '已纳入' : r.excluded ? '已排除' : '未纳入';
      standards.push([
        r.sample,
        r.id,
        kinds[r.kind],
        curve && curve.id,
        state,
        positive ? r.known : null,
        positive ? Math.log10(r.known) : null,
        blank ? null : r.g,
        blank ? r.g : null,
        point && point.n,
        point && point.mean,
        point && point.sd,
        point && point.cv,
        r.repeat,
        r.batch,
        label(r),
        r.time,
        r.device,
        r.light,
        r.photoId,
        r.file,
        r.note,
      ]);
    }
    for (const c of versions) {
      const pts = new Map((c.points || []).map((p) => [p.c, p]));
      for (const id of new Set(c.records || [])) {
        const r = byId.get(id);
        if (!r || r.kind !== 'standard' || !(r.known > 0)) continue;
        addStd(r, c, pts.get(r.known));
        pts.delete(r.known); // one summary per point, even with multiple measurements
        linked.add(id);
      }
    }
    for (const r of lab) if (r.kind !== 'sample' && !linked.has(r.id)) addStd(r, null, null);
    const models = versions.map((c) => [
      c.id,
      c.name,
      c.a,
      c.b,
      c.r2,
      c.min,
      c.max,
      (c.points || []).length,
      (c.records || []).length,
      c.time,
      c.device,
      c.light,
      'log10(C/nM)',
      'G = a × log10(C/nM) + b',
      'C (nM) = 10^((G − b)/a)',
      String(c.a),
      String(c.b),
    ]);
    return [
      {
        name: '样品结果',
        rows: results,
        tip: '每行代表一次独立测量。按记录 ID 查选区，按曲线版本查标定。浓度留空时请查看状态。',
        blankTip: '从第 4 行开始手工填写，每次独立测量占一行。同一张照片的三个选区共用记录 ID。模板不自动计算。',
        headers: [
          ['样品编号', 19],
          ['批次', 17],
          ['独立重复', 15],
          ['平均 G', 18, 'decimal'],
          ['浓度 (nM)', 21, 'key'],
          ['浓度 (µM)', 19, 'key'],
          ['状态', 20, 'status'],
          ['曲线版本', 29],
          ['记录 ID', 29],
          ['记录时间 (ISO 8601)', 34],
          ['拍摄设备', 24],
          ['光照条件', 23],
          ['照片 ID', 29],
          ['原图相对路径', 41],
          ['备注', 42],
        ],
      },
      {
        name: '选区读数',
        rows: roiRows,
        tip: '按原图方向校正后的坐标记录。左上角为原点，圆形按外接矩形定位。饱和占比为 G = 255 的像素比例。',
        blankTip:
          '每个选区占一行。X、Y 从校正方向后图像的左上角 0 起算。记录 RGB 均值、外接矩形及 G = 255 的像素占比。',
        headers: [
          ['样品编号', 19],
          ['记录 ID', 29],
          ['类型', 14, 'label'],
          ['批次', 17],
          ['独立重复', 15],
          ['选区序号', 15, 'integer'],
          ['R 均值', 18, 'decimal'],
          ['G 均值', 18, 'key'],
          ['B 均值', 18, 'decimal'],
          ['G 饱和占比', 16, 'ratio'],
          ['形状', 13, 'label'],
          ['X (px)', 13, 'integer'],
          ['Y (px)', 13, 'integer'],
          ['宽 (px)', 13, 'integer'],
          ['高 (px)', 13, 'integer'],
          ['像素数', 15, 'integer'],
          ['图像宽 (px)', 17, 'integer'],
          ['图像高 (px)', 17, 'integer'],
          ['EXIF 方向', 16, 'integer'],
          ['照片 ID', 29],
          ['原图相对路径', 41],
          ['记录时间 (ISO 8601)', 34],
          ['拍摄设备', 24],
          ['光照条件', 23],
        ],
      },
      {
        name: '标定点',
        rows: standards,
        tip: '按曲线版本和浓度分组，首条显示组内统计量。独立测量少于两次时 SD、CV 留空。空白样不参与拟合。',
        blankTip:
          '每次标定记录占一行。相同曲线和浓度的统计量填在首条记录，CV 填百分数。空白样只填空白 G，不取对数。',
        headers: [
          ['样品编号', 19],
          ['记录 ID', 29],
          ['类型', 14, 'label'],
          ['曲线版本', 29],
          ['纳入拟合', 16, 'status'],
          ['标准浓度 (nM)', 20, 'decimal'],
          ['log₁₀(C/nM)', 19, 'decimal'],
          ['实测 G', 18, 'key'],
          ['空白 G', 18, 'decimal'],
          ['独立测量数', 17, 'integer'],
          ['组均值 G', 18, 'key'],
          ['样本 SD', 18, 'decimal'],
          ['CV (%)', 18, 'decimal'],
          ['独立重复', 15],
          ['批次', 17],
          ['读数状态', 17, 'label'],
          ['记录时间 (ISO 8601)', 34],
          ['拍摄设备', 24],
          ['光照条件', 23],
          ['照片 ID', 29],
          ['原图相对路径', 41],
          ['备注', 42],
        ],
      },
      {
        name: '曲线版本',
        rows: models,
        tip: '每条曲线按保存时的版本归档。复算时以 nM 为单位，先算 (G − b) / a，再以 10 为底取幂。末两列保留系数原文。',
        blankTip: '每条曲线版本占一行。填写拟合斜率、截距、R² 和正浓度上下限。横轴为 log₁₀(C/nM)，纵轴为 G。',
        headers: [
          ['曲线版本', 29],
          ['曲线名称', 23],
          ['斜率 a', 24, 'coeff'],
          ['截距 b', 24, 'coeff'],
          ['R²', 21, 'coeff'],
          ['下限 (nM)', 20, 'decimal'],
          ['上限 (nM)', 20, 'decimal'],
          ['浓度级数', 15, 'integer'],
          ['标定记录数', 17, 'integer'],
          ['标定时间 (ISO 8601)', 34],
          ['拍摄设备', 24],
          ['光照条件', 23],
          ['横坐标', 19],
          ['拟合模型', 31],
          ['反算公式', 30],
          ['斜率原文', 29],
          ['截距原文', 29],
        ],
      },
    ];
  }

  function xlsx(records = [], curves = []) {
    return workbook(tables(records, curves));
  }
  function workbook(defs){
    const template = !defs.some((d) => d.rows.length);
    const files = [];
    const add = (name, body) => files.push({ name, data: encode.encode(XML + body) });
    const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    const override = (part, suffix) =>
      '<Override PartName="/xl/' + part + '.xml" ContentType="' + mime + suffix + '+xml"/>';
    const rel = (id, type, path) =>
      '<Relationship Id="rId' + id + '" Type="' + RID + '/' + type + '" Target="' + path + '"/>';
    const rels = (body) =>
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      body +
      '</Relationships>';
    add(
      '[Content_Types].xml',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        override('workbook', 'sheet.main') +
        override('styles', 'styles') +
        defs.map((_, i) => override('worksheets/sheet' + (i + 1), 'worksheet')).join('') +
        '</Types>'
    );
    add('_rels/.rels', rels(rel(1, 'officeDocument', 'xl/workbook.xml')));
    add(
      'xl/workbook.xml',
      '<workbook xmlns="' +
        NS +
        '" xmlns:r="' +
        RID +
        '"><bookViews><workbookView activeTab="0"/></bookViews><sheets>' +
        defs
          .map((d, i) => '<sheet name="' + d.name + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>')
          .join('') +
        '</sheets></workbook>'
    );
    add(
      'xl/_rels/workbook.xml.rels',
      rels(
        defs.map((_, i) => rel(i + 1, 'worksheet', 'worksheets/sheet' + (i + 1) + '.xml')).join('') +
          rel(defs.length + 1, 'styles', 'styles.xml')
      )
    );
    add('xl/styles.xml', stylesheet());
    defs.forEach((def, i) => add('xl/worksheets/sheet' + (i + 1) + '.xml', sheet(def, i, template)));
    return zip(files);
  }
  scope.Report = Object.freeze({ xlsx, zip, workbook });
})(globalThis);
