/* Spreadsheet and original-data export for one project. No user-provided
 * strings are interpreted as file names, XML or spreadsheet formulas. */
(function (root) {
  'use strict';
  const g = General,
    M = g.metrics;
  const H = (text, width = 18, type = 'text') => [text, width, type];
  const N = (name, w = 17) => H(name, w, 'decimal'),
    I = (name, w = 11) => H(name, w, 'integer');
  const doc = (name, tip, headers, rows) => ({ name, tip, blankTip: tip, headers, rows });
  function label(s) {
    return M[s]?.label || '';
  }
  const pct = (x) => (x == null ? null : x / 100);
  const P = (name, w = 16) => H(name, w, 'ratio');
  const note = (s) =>
    Object.entries(s.issues)
      .filter(([k, msg]) => msg && (k !== 'de' || s.anchor))
      .map(([key, msg]) => label(key) + ' ' + msg)
      .join('；');
  const layout = { base: '管下段', middle: '管身', row: '水平三圈' };
  function tables(p, records, fits) {
    if ([...records, ...fits].some((t) => t.project !== p.id)) throw Error('项目数据不匹配');
    const unit = p.unit,
      titles = ['gb', 'g', 'b', 'r', 'Y', 'bg'];
    const prefix = p.practice ? '【模拟练习】' : p.quick ? '【快速读图】' : '';
    const meta = doc(
      '项目说明',
      '按项目封存。数值为相应单位下的读数，独立拍摄与制样须由实验者核实。',
      [H('字段', 26), H('内容', 87)],
      [
        ['项目', prefix + p.name],
        ['编号', p.id],
        ['批次', p.run],
        ['浓度单位', unit],
        ['设备', p.device],
        ['光照及曝光', p.light],
        ['方法及取样', p.protocol],
        ['预设', layout[p.layout]],
        ['默认信号', label(p.metric)],
        ['当前曲线 ID', p.active || '无'],
        ['版本', '荧标 3.0.0 · 通用工作区'],
        [
          '色度与色差',
          '线性校正后按每圈转回 sRGB，整管均值转 HSV 与 CIE Lab D65。固定参照以完整精度计算，六位色号为舍入显示。色相 H 及同图第一管色差不用于反算。',
        ],
        [
          '整图验证',
          '每次留出一个文件的全部标液。同图同浓度均值为一组，范围外跳过，反算失败时不汇总。整图内点仅汇总训练上下限之间的标称浓度。仍需独立验证。',
        ],
        ['图像', '原图只随 ZIP 导出。坐标基于方向校正后的原图，原点在左上，向右、向下为正。'],
        [
          '颜色',
          '逐管读数为使用的信号。选区像素和颜色与色差保留原图信息。使用校正时对逐圈线性 RGB 均值处理，见参照与校正。',
        ],
        [
          '复算',
          '每圈像素中心按圆形掩模取样，三圈大小相同。合计三圈的通道总和除以像素总数，得到通道均值。每个像素的亮度先计算再求均值。',
        ],
        [
          '线性化',
          'u 为通道值 / 255。u ≤ 0.04045 时取 u / 12.92，否则取 ((u + 0.055) / 1.055)^2.4，再以 0.2126、0.7152、0.0722 分别加权 r、g、b。',
        ],
        [
          '偏移检查',
          '按逐管读数的信号列，原位及横纵 ±2 像素组合共九处的有效最小值、最大值与位置数。越界、重叠及信号异常者不计。未检查时留空。不是独立重复。',
        ],
        ['质量提示', '单圈任一相关通道满值比例达到 1% 或分母均值小于 1 时，该指标不可用于定量。'],
        [
          '曲线',
          'S = a·x + b，线性 x = C，对数 x = log₁₀(C)。按浓度档等权拟合正浓度，空白单列。同图同浓度先平均。',
        ],
        [
          '留出检查',
          '至少四档时逐一留出内点浓度，按剩余档回归并在范围内反算。MAPE 为浓度绝对相对误差的均值。不能替代独立验证。',
        ],
        [
          '限值',
          '仅在线性模型、至少十张空白图且空白 SD 大于零时，初估 3.3 SD / |a| 与 10 SD / |a|。须另用低浓度样品验证。',
        ],
        ['判读', '只在曲线内且不低于已估算的 LOQ 时显示浓度。质控测得比为测得 / 标称，不等于加标回收率。'],
        ['归档', '所有数值保留浮点精度。旧记录不随当前曲线重算。排除项保留理由。照片张数不等于独立制样数。'],
        [
          '算法依据',
          'W3C WCAG 2.2 Relative luminance · ICH Q2(R2) 3.2.3.3 · Eurachem 2025 方法验证指南。仅供科研评估。',
        ],
      ],
    );
    const rows = [],
      rois = [],
      qc = [],
      frows = [],
      levels = [],
      qcstat = [];
    const modelById = new Map(fits.map((f) => [f.id, f]));
    for (const r of records) {
      const f = modelById.get(r.curveId),
        metric = f?.metric || r.signalKey || p.metric;
      const st = g.status[r.result.state] || r.result.state;
      rows.push([
        r.sample,
        g.types[r.kind],
        r.known,
        r.result.c,
        st,
        ...titles.map((k) => r.sig.vals[k]),
        label(metric),
        r.sig.disp[metric] === null ? null : r.sig.disp[metric] / 100,
        note(r.sig),
        r.excluded || '',
        r.curveId,
        r.id,
        r.time,
        r.tube,
        r.file,
        r.hash,
        r.memo,
        r.layout ? layout[r.layout] : '',
        r.method,
        r.project,
        r.perturb?.summary[metric]?.lo ?? null,
        r.perturb?.summary[metric]?.hi ?? null,
        r.perturb?.summary[metric]?.n ?? null,
        Chroma.describeRecipe(r.recipe),
        r.sig.vals[metric],
      ]);
      r.rois.forEach((a, i) =>
        rois.push([
          r.sample,
          r.id,
          i + 1,
          a.x,
          a.y,
          a.w,
          a.n,
          a.r,
          a.g,
          a.b,
          a.Y,
          a.satR,
          a.sat,
          a.satB,
          r.width,
          r.height,
          r.orientation,
          r.tube,
          r.file,
          ...['r', 'g', 'b'].map((k) => Math.round(a[k] * a.n)),
          a.Y * a.n,
          ...(a.centerRGB || [null, null, null]),
          ...(a.lin || [null, null, null]),
          ...(r.adjusted?.[i]?.unclipped || [null, null, null]),
        ]),
      );
      if (r.kind === 'qc')
        qc.push([
          r.sample,
          r.known,
          r.result.c,
          r.result.bias,
          pct(r.result.relative),
          pct(r.result.percent),
          st,
          r.excluded || '',
          r.curveId,
          r.id,
          r.file,
        ]);
    }
    for (const f of fits) {
      frows.push([
        f.name,
        label(f.metric),
        g.transforms[f.model],
        f.a,
        f.b,
        f.r2,
        f.min,
        f.max,
        f.rmse,
        pct(f.validation.mape),
        f.validation.n,
        f.validation.failed,
        f.limits.n,
        f.limits.sd,
        f.limits.lod,
        f.limits.loq,
        f.limits.why,
        f.warnings.join('；'),
        f.time,
        f.id,
        f === modelById.get(p.active) ? '是' : '',
        f.ids.join(' '),
        f.handling || '原图',
        f.anchor || '',
        f.protocol || 'raw',
        pct(f.byPhoto?.mape),
        f.byPhoto?.rmse,
        f.byPhoto?.bias,
        f.byPhoto?.n,
        f.byPhoto?.failed,
        f.byPhoto?.skipped,
        pct(f.byPhoto?.inside?.mape),
        f.byPhoto?.inside?.n,
        f.byPhoto?.inside?.failed,
      ]);
      for (const v of f.points)
        levels.push([
          f.name,
          v.c,
          v.mean,
          v.n,
          v.sd,
          pct(v.cv),
          v.expected,
          v.residual,
          v.held,
          pct(v.errPct),
          f.id,
          v.ids.join(' '),
        ]);
      for (const v of g.quality(records, f))
        qcstat.push([f.name, v.c, v.nAll, v.n, v.mean, v.sd, pct(v.cv), pct(v.bias), f.id]);
    }
    const cmp = g
      .compare(records)
      .map((f) => [
        label(f.metric),
        g.transforms[f.model],
        f.a,
        f.b,
        f.r2,
        pct(f.validation?.mape),
        f.validation?.n,
        f.validation?.failed,
        f.limits?.lod,
        f.limits?.loq,
        f.error || f.warnings.join('；') || '需独立验证',
        f.limits?.why,
        pct(f.byPhoto?.mape),
        f.byPhoto?.rmse,
        f.byPhoto?.bias,
        f.byPhoto?.n,
        f.byPhoto?.failed,
        f.byPhoto?.skipped,
        f.byPhoto?.reason || '',
        pct(f.byPhoto?.inside?.mape),
        f.byPhoto?.inside?.n,
        f.byPhoto?.inside?.failed,
      ]);
    const colors = [],
      cards = [],
      shots = [],
      folds = [],
      once = new Set(),
      first = new Map();
    for (const r of records) if (r.tube === 1) first.set(r.photo, r);
    for (const r of records) {
      const v = r.sig.vals,
        c = r.sig.color,
        before = r.rawSig || r.sig,
        ref = first.get(r.photo)?.sig;
      const goodRef = r.sig.issues.l || ref?.issues.l || !ref ? null : ref.color;
      const diff = goodRef ? Chroma.de00([c.l, c.a, c.bb], [goodRef.l, goodRef.a, goodRef.bb]) : null;
      const cfg = r.recipe;
      colors.push([
        r.sample,
        r.id,
        r.tube,
        r.file,
        Chroma.describeRecipe(cfg),
        before.color.hex,
        ...['r', 'g', 'b', 'Y', 'gb', 'bg'].map((k) => before.vals[k]),
        c.hex,
        c.h,
        v.s,
        v.v,
        v.l,
        v.a,
        v.bb,
        r.sig.anchor || '',
        r.sig.issues.de ? null : v.de,
        r.sig.issues.l ? null : c.de76,
        diff,
        r.sig.issues.l || '',
        r.sig.key,
        r.sig.sd?.a,
        r.sig.sd?.bb,
        ...(r.sig.anchorRGB || [null, null, null]),
        r.sig.refHash,
      ]);
      if (once.has(r.photo)) continue;
      once.add(r.photo);
      if (cfg) {
        const entries = [...cfg.patches, ...(cfg.dark ? [cfg.dark] : [])];
        for (const [idx, q] of entries.entries()) {
          const z = q.zone;
          cards.push([
            r.file,
            r.hash,
            idx + 1,
            q.target ? (q.hold ? '独立色块核验' : '校正色块') : '同图背景',
            q.target || '',
            q.x,
            q.y,
            q.d,
            z.n,
            z.r,
            z.g,
            z.b,
            ...z.lin,
            q.before,
            q.after,
            q.clipped ? '超出色域' : '',
            cfg.model,
            ...cfg.matrix.flat(),
          ]);
        }
      }
      const t = r.capture;
      shots.push([
        r.file,
        r.hash,
        t ? '实验相机' : p.practice ? '模拟图' : '外部图像或系统相机',
        t?.session,
        t?.sequence,
        typeof t?.at === 'string' ? Date.parse(t.at) : t?.at,
        t?.cameraId,
        t?.model,
        t?.aeSupported == null ? '' : t.aeSupported ? '支持' : '不支持',
        t?.awbSupported == null ? '' : t.awbSupported ? '支持' : '不支持',
        t ? (t.aeLocked ? '是' : '未确认') : '',
        t ? (t.awbLocked ? '是' : '未确认') : '',
        t?.iso,
        t?.exposureNs,
        t?.aperture,
        t?.focusD,
        t?.gains?.join(' / '),
        t?.aeState,
        t?.awbState,
        r.width,
        r.height,
        Chroma.describeRecipe(cfg),
        ...['aeRequested', 'awbRequested', 'timestampMatched'].map((k) =>
          t?.[k] == null ? '' : t[k] ? '是' : '否',
        ),
      ]);
    }
    for (const f of fits)
      for (const q of f.byPhoto?.folds || []) {
        folds.push([
          f.name,
          f.id,
          label(f.metric),
          g.transforms[f.model],
          q.hash,
          q.nTrain,
          q.lo,
          q.hi,
          q.c,
          q.signal,
          q.pred,
          pct(q.err),
          q.state,
          q.interior == null ? '不适用' : q.interior ? '是' : '否',
        ]);
      }
    const addon = [
      doc(
        '颜色与色差',
        '按图像 sRGB 编码均值转 HSV 与 Lab，D65、2°。原图列始终保留。固定参照用于标定，同图 1 号管比较仅供观察。越界时预览十六进制色值已裁剪。',
        [
          H('样品'),
          H('记录 ID', 26),
          I('管序'),
          H('照片', 40),
          H('处理', 25),
          H('原图 HEX'),
          ...['R', 'G', 'B', 'Y', 'G/B', 'B/G'].map((k) => N('原图 ' + k)),
          H('结果 HEX'),
          N('H (°)'),
          N('S (%)'),
          N('V (%)'),
          N('L*'),
          N('a*'),
          N('b*'),
          H('固定参照'),
          N('固定 ΔE00'),
          N('固定 ΔE76'),
          N('对 1 号 ΔE00', 21),
          H('颜色提示', 40),
          H('方法标识', 50),
          N('a* 位置 SD'),
          N('b* 位置 SD'),
          N('参照 R'),
          N('参照 G'),
          N('参照 B'),
          H('参照源图 SHA-256', 70),
        ],
        colors,
      ),
      doc(
        '参照与校正',
        '色卡用原始线性 RGB 拟合。矩阵按行排列。样品先减背景再乘矩阵，核验块不参与拟合。ΔE00 只描述色卡偏差。',
        [
          H('照片', 40),
          H('SHA-256', 70),
          I('序号'),
          H('用途', 21),
          H('目标 sRGB'),
          I('圆心 X'),
          I('圆心 Y'),
          I('直径'),
          I('像素数'),
          N('R'),
          N('G'),
          N('B'),
          N('线性 R'),
          N('线性 G'),
          N('线性 B'),
          N('校正前 ΔE00'),
          N('校正后 ΔE00'),
          H('提示'),
          H('色卡模式'),
          ...['11', '12', '13', '21', '22', '23', '31', '32', '33'].map((k) => N('M' + k)),
        ],
        cards,
      ),
      doc(
        '整图留出',
        '仅限已保存的新曲线。每轮整张标液原图排除。同图同浓度合并，训练范围外不反算。不同文件不等同于独立制备。',
        [
          H('曲线名', 24),
          H('曲线 ID', 26),
          H('信号'),
          H('模型'),
          H('留出 SHA-256', 70),
          I('训练档数'),
          N('训练下限'),
          N('训练上限'),
          N('标称 ' + unit),
          N('信号'),
          N('反算 ' + unit),
          P('相对偏差'),
          H('状态', 26),
          H('训练区间内点', 21),
        ],
        folds,
      ),
      doc(
        '拍摄条件',
        '每张照片一行。锁定来自拍摄帧回报。外部导入或系统相机的锁定状态未知，空白不能解释为已锁。',
        [
          H('照片', 40),
          H('SHA-256', 70),
          H('来源', 30),
          H('会话', 42),
          I('顺序'),
          N('拍摄 Unix ms', 22),
          H('镜头 ID'),
          H('设备', 28),
          H('AE 能力'),
          H('AWB 能力'),
          H('曝光锁'),
          H('白平衡锁'),
          N('ISO'),
          N('曝光 ns'),
          N('光圈'),
          N('对焦距离 (D)', 20),
          H('增益 R/Ge/Go/B', 36),
          I('AE 状态'),
          I('AWB 状态'),
          I('宽'),
          I('高'),
          H('校正', 28),
          H('请求曝光锁'),
          H('请求白平衡锁'),
          H('时间戳配对', 18),
        ],
        shots,
      ),
    ];
    const headers = [
      H('样品', 24),
      H('类型', 13),
      N('标称 ' + unit),
      N('反算 ' + unit),
      H('状态', 22),
      ...titles.map((k) => N(label(k))),
      H('信号', 17),
      P('管内位置 CV'),
      H('通道提示', 43),
      H('排除理由', 27),
      H('曲线 ID', 26),
      H('记录 ID', 26),
      H('时间 UTC', 30),
      I('管序'),
      H('原图相对路径', 40),
      H('原图 SHA-256', 70),
      H('备注', 32),
      H('选区布局'),
      H('选区来源', 20),
      H('项目 ID', 26),
      N('偏移最小值'),
      N('偏移最大值'),
      I('有效位置数'),
      H('处理方式', 24),
      N('所选信号值'),
    ];
    return [
      doc(
        '逐管读数',
        prefix +
          p.name +
          '　·　' +
          p.run +
          '　·　按实际处理条件读取，校正前的信号在“颜色与色差”。超范围时浓度留空。',
        headers,
        rows,
      ),
      doc(
        '选区像素',
        '每管三圈，圆心位于边界框的中心。X、Y 为边界框左上角像素下标，第一像素从 0 开始。',
        [
          H('样品', 24),
          H('记录 ID', 26),
          I('圈序'),
          I('X px'),
          I('Y px'),
          I('直径 px'),
          I('像素数'),
          N('R'),
          N('G'),
          N('B'),
          N('相对亮度 Y'),
          P('R 饱和'),
          P('G 饱和'),
          P('B 饱和'),
          I('图宽'),
          I('图高'),
          I('EXIF'),
          I('管序'),
          H('原图相对路径', 40),
          I('R 总和', 16),
          I('G 总和', 16),
          I('B 总和', 16),
          N('像素亮度总和', 21),
          I('中心 R'),
          I('中心 G'),
          I('中心 B'),
          ...['原线性 R', '原线性 G', '原线性 B', '处理线性 R', '处理线性 G', '处理线性 B'].map((k) => N(k)),
        ],
        rois,
      ),
      doc(
        '模型比较',
        '按导出时全部未排除的标准点计算。未保存的候选模型仅供选择，不能用于已保存记录反算。',
        [
          H('信号'),
          H('模型'),
          N('斜率 a'),
          N('截距 b'),
          N('R²'),
          P('内点留出 MAPE', 22),
          I('可反算档数', 14),
          I('失败档数', 13),
          N('LOD ' + unit),
          N('LOQ ' + unit),
          H('拟合提示', 42),
          H('限值提示', 44),
          P('整图 MAPE'),
          N('整图浓度 RMSE'),
          N('整图平均偏差'),
          I('可反算组数', 16),
          I('失败组数'),
          I('跳过组数'),
          H('整图验证说明', 45),
          P('整图内点 MAPE', 20),
          I('内点可反算组', 18),
          I('内点失败组', 18),
        ],
        cmp,
      ),
      doc(
        '曲线版本',
        '每行是一条已保存的曲线，浓度单位 ' + unit + '。即使变更当前曲线，历史反算结果仍引用保存时的版本。',
        [
          H('曲线名', 26),
          H('信号'),
          H('模型'),
          H('斜率 a', 23, 'coeff'),
          H('截距 b', 23, 'coeff'),
          N('R²'),
          N('下限'),
          N('上限'),
          N('信号 RMSE'),
          P('内点留出 MAPE', 22),
          I('可反算档数', 14),
          I('失败档数', 13),
          I('空白图数', 13),
          N('空白 SD'),
          N('初估 LOD'),
          N('初估 LOQ'),
          H('限值说明', 43),
          H('拟合提示', 48),
          H('时间 UTC', 30),
          H('曲线 ID', 26),
          H('当前启用', 13),
          H('引用记录 ID', 60),
          H('校正'),
          H('固定参照'),
          H('方法标识', 56),
          P('整图 MAPE'),
          N('整图浓度 RMSE'),
          N('整图平均偏差'),
          I('可反算组数', 16),
          I('失败组数'),
          I('跳过组数'),
          P('整图内点 MAPE', 20),
          I('内点可反算组', 18),
          I('内点失败组', 18),
        ],
        frows,
      ),
      doc(
        '标定残差',
        '残差 = 各档观测信号均值 − 拟合信号。SD 和 CV 以照片为单位。同一照片内的圈不作为独立重复。',
        [
          H('曲线名', 26),
          N('浓度 ' + unit),
          N('平均信号'),
          I('图数'),
          N('信号 SD'),
          P('信号 CV'),
          N('拟合信号'),
          N('残差'),
          N('留出浓度'),
          P('留出相对误差', 19),
          H('曲线 ID', 27),
          H('标准记录 ID', 48),
        ],
        levels,
      ),
      doc(
        '独立质控',
        '未参与该曲线拟合的质控记录。测得比 = 测得 / 标称，偏差 = 测得 − 标称。',
        [
          H('样品', 24),
          N('标称 ' + unit),
          N('测得 ' + unit),
          N('偏差'),
          P('相对偏差'),
          P('测得比'),
          H('状态', 24),
          H('排除理由', 28),
          H('曲线 ID', 26),
          H('记录 ID', 26),
          H('原图相对路径', 40),
        ],
        qc,
      ),
      doc(
        '质控汇总',
        '逐曲线、逐档汇总。同图多管先平均，同图有任一无法反算则该图不参加均值，仍计入总图数。',
        [
          H('曲线名', 26),
          N('标称 ' + unit),
          I('总图数'),
          I('有效图数', 14),
          N('浓度均值'),
          N('SD'),
          P('CV'),
          P('相对偏差'),
          H('曲线 ID', 26),
        ],
        qcstat,
      ),
      meta,
      ...addon,
    ];
  }
  function files(p, records, fits, readPhoto, zip) {
    const defs = tables(p, records, fits);
    const book = Report.workbook(defs);
    const items = [
      {
        name: 'GlyLight.xlsx',
        get: async () =>
          new Blob([book], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      },
    ];
    if (zip) {
      items.push({
        name: 'project.json',
        get: async () =>
          new Blob(
            [
              JSON.stringify(
                { version: '3.0.0', project: { ...p, shots: undefined }, records, curves: fits },
                null,
                2,
              ),
            ],
            {
              type: 'application/json',
            },
          ),
      });
      for (const [name, id] of new Map(records.map((r) => [r.file, r.photo]))) {
        items.push({
          name,
          get: async () => {
            const image = await readPhoto(id);
            if (!image) throw Error('找不到原图，已停止导出');
            return image;
          },
        });
      }
    }
    return items;
  }
  root.Archive = Object.freeze({ tables, files });
})(globalThis);
