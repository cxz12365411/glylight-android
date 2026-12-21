'use strict';
// node --test tests/report.test.js
// node tests/report.test.js --template "荧标-科研记录模板.xlsx"
const assert = require('node:assert/strict');
const fs = require('node:fs');
require('../app/src/main/assets/science.js');
require('../app/src/main/assets/report.js');
const { xlsx, zip } = globalThis.Report;
const { fit, measure, demo } = globalThis.Science;

function fixture() {
  const common = {time:'2026-03-01T15:40:03+08:00', device:'测试设备 X', light:'365 nm'};
  function record(id, known, g, extras) {
    const kind = known === null ? 'sample' : known === 0 ? 'blank' : 'standard';
    return {
      ...common, id, known, g, mode:'lab', kind, status:kind, sample:'T-' + id, batch:'007', repeat:'01',
      photoId:'P'+id, file:'photos/P'+id+'.jpg', width:600, height:800, orientation:6,
      rois:[g-1, g, g+1].map((v,i)=>({shape:'circle',x:12+i*20,y:7,w:16,h:16,n:208,r:13,g:v,b:0,sat:0})),
      ...extras
    };
  }
  const stds = [
    record('A', 10, 219), record('B', 10, 221, {repeat:'02'}),
    record('C', 100, 170), record('D', 1000, 120), record('E', 80, 167, {excluded:true}),
    record('F', 0, 230), record('G', 1500, 95, {mode:'demo',sample:'DUMMY'}),
  ];
  const c1 = {id:'V1', name:'初标', ...common, ...fit(stds)};
  const c2 = {id:'V2', name:'复标', ...common, ...fit(stds.slice(1))};
  const curves = [c1,c2,demo,{...demo,id:'DEMO2',mode:'demo',name:'DUMMY'}];
  const records = [
    ...stds, record('H', null, 170, {sample:'0001',curveId:'V1',note:'=A1&"安全"<值>\u0007',...measure(170,c1)}),
    record('I',null,171,{sample:'0001',repeat:'02',curveId:'V2',note:'+12',...measure(171,c2)}),
    record('J',null,240,{sample:'0002',curveId:'V1',...measure(240,c1)}),
    record('K',null,70,{sample:'0003',curveId:'V1',...measure(70,c1)}),
    record('L',null,99,{sample:'@测试',curveId:'V1',status:'saturated',concentration:0}),
    record('M',null,145.03,{sample:'DUMMY',mode:'demo',curveId:'DEMO'}),
    record('N',null,145.03,{sample:'DUMMY',mode:'lab',curveId:'DEMO'}),
    record('O',null,145.03,{sample:'DUMMY',mode:'lab',status:'demo'}),
    record('P',null,145.03,{sample:'DUMMY',mode:'lab',curveId:'DEMO2'})
  ];
  return {records,curves};
}

if (process.argv[2] === '--template') {
  if (!process.argv[3]) throw new Error('请提供 .xlsx 输出文件路径');
  fs.writeFileSync(process.argv[3],xlsx());
} else if (process.argv[2] === '--fixture') {
  const f = fixture();
  const bytes = zip([
    {name:'实验/复核表.xlsx',data:xlsx(f.records,f.curves)},
    {name:'实验/空白.xlsx',data:xlsx()},
    {name:'实验/对照数据.json',data:Buffer.from(JSON.stringify(f))},
    {name:'实验/照片字节.bin',data:Uint8Array.from([0,13,130,255])}
  ]);
  process.stdout.write(bytes);
} else {
  const test = require('node:test');
  test('UTF-8 ZIP 内容、CRC-32、分片视图和防止路径逃逸', () => {
    const entry = {name:'实验/读数.txt',data:Buffer.from('X123456789Y').subarray(1,10)};
    const bytes = Buffer.from(zip([entry]));
    assert.equal(bytes.readUInt32LE(0),0x04034b50);
    assert.equal(bytes.readUInt16LE(6),0x800);
    assert.equal(bytes.readUInt32LE(14),0xcbf43926);
    assert.equal(bytes.readUInt32LE(18),9);
    assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50);
    assert.ok(bytes.includes('123456789'));
    assert.throws(()=>zip([entry,entry]),/文件名/);
    for (const name of ['','/root','a/../b','..','c:\\dir','a/./b','a\0b']) {
      assert.throws(()=>zip([{...entry,name}]),/文件名/);
    }
  });
  test('空模板和含实验档案的工作簿可复现，且不改变原始对象', () => {
    const {records,curves} = fixture(), original = JSON.stringify({records,curves});
    const data = xlsx(records,curves);
    assert.ok(data instanceof Uint8Array);
    assert.deepEqual(data,xlsx(records,curves));
    assert.equal(JSON.stringify({records,curves}),original);
    assert.deepEqual(xlsx([],[demo]),xlsx());
    for (const id of ['DEMO','demo','dEmO',' DeMo ']) {
      const sample = records.find(r => r.id === 'H');
      const rows = [{ ...sample, id }, { ...sample, curveId:id }];
      assert.deepEqual(xlsx(rows,[{ ...curves[0], id, mode:'lab' }]), xlsx());
    }
    const raw = Buffer.from(data).toString('utf8');
    for(const title of ['样品结果','选区读数','标定点','曲线版本']) assert.ok(raw.includes(title));
    assert.equal(raw.includes('DUMMY'),false);
    assert.equal(raw.includes(demo.name),false);
    assert.doesNotMatch(raw,/<f[ >]|NaN|Infinity|undefined/);
    assert.ok(raw.includes('=A1&amp;&quot;安全&quot;&lt;值&gt;'));
  });
}
