// ZIP32 (STORE) for a sequential Android file sink. No archive-sized typed array.
(function (scope) {
  'use strict';
  const CHUNK = 96 * 1024;
  const TOO_LARGE = '归档超过 ZIP32 容量，请分批导出。';
  const utf8 = new TextEncoder();
  const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let b = 0; b < 8; b++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });

  async function scan(blob, write) {
    let crc = 0xffffffff;
    for (let start = 0; start < blob.size; start += CHUNK) {
      const end = Math.min(blob.size, start + CHUNK);
      const part = new Uint8Array(await blob.slice(start, end).arrayBuffer());
      if (part.length !== end - start) throw new Error('原图读取不完整，请检查文件后重试。');
      for (let i = 0; i < part.length; i++) crc = crcTable[(crc ^ part[i]) & 255] ^ (crc >>> 8);
      if (write) await write(part);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function header(entry, central) {
    const base = central ? 46 : 30;
    const bytes = new Uint8Array(base + entry.path.length);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, central ? 0x02014b50 : 0x04034b50, true);
    if (central) {
      view.setUint16(4, 20, true);
      view.setUint32(42, entry.offset, true);
    }
    const p = central ? 6 : 4;
    view.setUint16(p, 20, true);
    view.setUint16(p + 2, 0x0800, true); // UTF-8. STORE, no trailing data descriptor.
    view.setUint16(p + 8, 0x0021, true);
    view.setUint32(p + 10, entry.crc, true);
    view.setUint32(p + 14, entry.size, true);
    view.setUint32(p + 18, entry.size, true);
    view.setUint16(p + 22, entry.path.length, true);
    bytes.set(entry.path, base);
    return bytes;
  }

  // Each entry is an immutable Blob. Read it twice in bounded slices so CRC and length
  // are in the local header even for readers unable to stream an uncompressed entry
  // with a trailing descriptor. The caller must discard the partial file on error.
  async function write(files, writeChunk) {
    if (!Array.isArray(files) || typeof writeChunk !== 'function')
      throw new TypeError('缺少文件列表或写入方法。');
    if (files.length >= 65535) throw new RangeError(TOO_LARGE);
    const seen = new Set();
    let localSize = 0,
      dirSize = 0;
    const entries = files.map((file) => {
      const name = file && file.name;
      if (
        typeof name !== 'string' ||
        /[\\:\0-\x1f]/.test(name) ||
        name.split('/').some((p) => !p || p === '.' || p === '..') ||
        seen.has(name) ||
        typeof file.get !== 'function'
      ) {
        throw new Error('归档中存在重复或无效的文件名，或缺少读取方法。');
      }
      seen.add(name);
      const path = utf8.encode(name);
      if (path.length > 65535) throw new RangeError('文件名过长。');
      dirSize += 46 + path.length;
      return { path };
    });
    for (let i = 0; i < entries.length; i++) {
      const item = entries[i];
      const blob = await files[i].get();
      if (!blob || !Number.isSafeInteger(blob.size) || blob.size < 0 || typeof blob.slice !== 'function')
        throw new Error('读取不到归档文件，请检查原图。');
      item.offset = localSize;
      item.size = blob.size;
      localSize += 30 + item.path.length + item.size;
      if (localSize + dirSize + 22 >= 0xffffffff) throw new RangeError(TOO_LARGE);
      item.crc = await scan(blob);
      await writeChunk(header(item, false));
      if ((await scan(blob, writeChunk)) !== item.crc) throw new Error('原图在导出期间发生变化，请重试。');
    }
    for (const item of entries) await writeChunk(header(item, true));
    const end = new Uint8Array(22);
    const view = new DataView(end.buffer);
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(8, entries.length, true);
    view.setUint16(10, entries.length, true);
    view.setUint32(12, dirSize, true);
    view.setUint32(16, localSize, true);
    await writeChunk(end);
  }
  scope.StreamZip = Object.freeze({ write });
})(globalThis);
