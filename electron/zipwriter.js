'use strict';
// A small zip writer and reader (deflate, no extra programs). The writer makes the
// Windows weekly backup and release packages; the reader unpacks updates. The backup
// needs no PowerShell: an unsigned app starting PowerShell is exactly what
// antivirus behaviour checks (Bitdefender and others) flag.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

let TABLE = null;
function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  if (!TABLE) {
    TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; TABLE[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

// entries: [{ name: 'OneTask/data/notes.json', file: '/abs/path' }]. Writes out
// atomically enough for backups: to out, which the caller renames when done.
function writeZip(out, entries) {
  const fd = fs.openSync(out, 'w', 0o600);
  const central = [];
  let offset = 0;
  const put = (b) => { fs.writeSync(fd, b); offset += b.length; };
  try {
    for (const e of entries) {
      const data = fs.readFileSync(e.file);
      const comp = zlib.deflateRawSync(data, { level: 9 });
      const name = Buffer.from(e.name.split(path.sep).join('/'), 'utf8');
      const { time, date } = dosTime(fs.statSync(e.file).mtime);
      const crc = crc32(data);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
      local.writeUInt16LE(time, 10); local.writeUInt16LE(date, 12); local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
      const at = offset;
      put(local); put(name); put(comp);
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
      c.writeUInt16LE(time, 12); c.writeUInt16LE(date, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24);
      c.writeUInt16LE(name.length, 28); c.writeUInt32LE(at, 42);
      central.push(Buffer.concat([c, name]));
    }
    const start = offset;
    central.forEach(put);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(offset - start, 12); end.writeUInt32LE(start, 16);
    put(end);
  } finally {
    fs.closeSync(fd);
  }
}

// Every file under dir as zip entries named prefix/relative/path; skip(abs) leaves some out.
function listFiles(dir, prefix, skip = () => false) {
  const out = [];
  const walk = (d, rel) => {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (skip(p)) continue;
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p, `${rel}/${f}`);
      else if (st.isFile()) out.push({ name: `${rel}/${f}`, file: p });
    }
  };
  if (fs.existsSync(dir)) walk(dir, prefix);
  return out;
}

// Unpacks a zip made by writeZip (stored or deflated entries) into dest. Refuses names
// that would land outside dest (absolute, "..", drive letters) and checks every checksum.
// Returns the list of files written.
function extractZip(file, dest) {
  const buf = fs.readFileSync(file);
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const root = path.resolve(dest);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('damaged zip directory');
    const method = buf.readUInt16LE(at + 10), crc = buf.readUInt32LE(at + 16), csize = buf.readUInt32LE(at + 20), size = buf.readUInt32LE(at + 24);
    const nlen = buf.readUInt16LE(at + 28), xlen = buf.readUInt16LE(at + 30), clen = buf.readUInt16LE(at + 32), local = buf.readUInt32LE(at + 42);
    const name = buf.slice(at + 46, at + 46 + nlen).toString('utf8');
    at += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;   // folders are made as needed
    if (/^([a-zA-Z]:|[\\/])/.test(name) || name.split(/[\\/]/).some((p) => p === '..' || p === '')) throw new Error(`unsafe name in zip: ${name}`);
    const target = path.resolve(root, ...name.split('/'));
    if (!target.startsWith(root + path.sep)) throw new Error(`unsafe name in zip: ${name}`);
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error('damaged zip entry');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.slice(start, start + csize);
    const data = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : null;
    if (!data) throw new Error(`unsupported compression in zip: ${name}`);
    if (data.length !== size || crc32(data) !== crc) throw new Error(`checksum mismatch in zip: ${name}`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data, { mode: /\.(sh|py)$/.test(name) ? 0o755 : 0o644 });
    out.push(name);
  }
  return out;
}

module.exports = { writeZip, listFiles, extractZip, crc32 };
