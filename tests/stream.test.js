'use strict';
// node --test tests/stream.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {Blob} = require('node:buffer');
require('../app/src/main/assets/stream.js');
require('../app/src/main/assets/report.js');
const {write} = globalThis.StreamZip;
const CHUNK = 96 * 1024;

test('逐个读取、等待写入、UTF-8、边界、空文件及 ZIP32 逐字节核对', async () => {
  const files = [0,1,CHUNK-1,CHUNK,CHUNK+1,3*CHUNK+49].map((size, i) => ({
    name:'样品/照片'+i+'.bin',data:Uint8Array.from({length:size}, (_,j) => j % 251)
  }));
  const chunks = [];
  let pending = false, next = 0, lastEntry = -1;
  const entries = files.map(({name,data},i)=>({
    name, get:async () => {
      assert.equal(next++,i);
      assert.equal(pending,false);
      if (i) assert.equal(lastEntry, i-1, '在上一个文件写完之前获取了下一张照片');
      const blob = new Blob([data]);
      return {
        size:blob.size,
        slice:(s,e)=>{
          assert.ok(s>=0 && e<=blob.size && e-s<=CHUNK);
          assert.equal(pending,false);
          return blob.slice(s,e);
        }
      };
    }
  }));
  await write(entries,async part=>{
    assert.equal(pending,false);
    assert.ok(part instanceof Uint8Array && part.length>0 && part.length<=CHUNK);
    pending=true;
    await new Promise(resolve=>setImmediate(resolve));
    chunks.push(Buffer.from(part));
    lastEntry=next-1;
    pending=false;
  });
  assert.equal(pending,false);
  assert.equal(next,files.length);
  const archive = Buffer.concat(chunks);
  assert.deepEqual(archive,Buffer.from(globalThis.Report.zip(files)));
  const check = spawnSync('python3',['-c',
    'import io,sys,zipfile\nwith zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:\n'+
    ' assert z.testzip() is None\n assert len(z.filelist)==6\n'+
    ' assert z.read("样品/照片4.bin")==bytes(i%251 for i in range(98305))\n'+
    ' assert all(f.compress_type==0 for f in z.filelist)'],{input:archive});
  if (check.error && check.error.code === 'ENOENT') return; // pure Node check performed above
  assert.equal(check.status,0,check.stderr.toString());
});

test('拒绝过大的归档、无效路径和读取故障，写入失败即停止',async ()=>{
  const sink = async () => {};
  const big = {size:0xffffffff-80,slice:()=>{throw new Error('不应读取超限文件');}};
  await assert.rejects(write([{name:'abc', get:async()=>big}],sink),/ZIP32/);
  await assert.rejects(write(new Array(65535),sink),/ZIP32/);
  const get = async()=>new Blob(['abc']);
  for (const name of ['../abc','x/./z','\\abc','a:b','a\0','/root','试'.repeat(23000)]) {
    await assert.rejects(write([{name,get}],sink),/文件名/);
  }
  await assert.rejects(write([{name:'a',get},{name:'a',get}],sink),/重复/);
  await assert.rejects(write([{name:'a',get:async()=>null}],sink),/读取不到/);
  await assert.rejects(write([{name:'a',get:async()=>({size:1,slice:()=>new Blob([])})}],sink),/不完整/);
  let reads = 0;
  await assert.rejects(write([{name:'a',get:async()=>({size:1,slice:()=>new Blob([String(reads++)])})}],sink),/发生变化/);
  let calls = 0;
  await assert.rejects(write([{name:'a',get},{name:'b',get:()=>assert.fail()}],
    async()=>{if(++calls===2) throw new Error('存储空间不足');}),/空间不足/);
  assert.equal(calls,2);
});

test('超过百兆的图片批次写入模拟接收端，最多 96 KiB 一块',async ()=>{
  const blob=new Blob([new Uint8Array(4*1024*1024)]);
  const photos=Array.from({length:32},(_,i)=>({name:'photos/'+i+'.jpg',get:async()=>blob}));
  let bytes=0, max=0;
  await write(photos,async part=>{bytes+=part.length;max=Math.max(max,part.length);});
  const overhead=photos.reduce((sum,f)=>sum+76+Buffer.byteLength(f.name)*2,22);
  assert.equal(bytes,photos.length*blob.size+overhead);
  assert.equal(max,CHUNK);
});
