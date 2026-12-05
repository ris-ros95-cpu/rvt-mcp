import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, crc]);
}

function png(size, paint) {
  const rgba = Buffer.alloc(size * size * 4);
  const set = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = a;
  };
  paint(set, size);
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function paint(set, size) {
  const margin = Math.round(size * 0.18);
  const thick = Math.max(4, Math.round(size * 0.07));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) set(x, y, 16, 20, 24);
  }
  for (let t = 0; t < thick; t++) {
    for (let x = margin; x < size - margin; x++) set(x, size - margin - t, 255, 210, 63);
    for (let y = margin; y < size - margin; y++) set(margin + t, y, 255, 210, 63);
  }
  const dot = Math.round(size * 0.12);
  const ox = size - margin - dot * 2;
  const oy = margin + Math.round(size * 0.08);
  for (let y = 0; y < dot; y++) {
    for (let x = 0; x < dot; x++) set(ox + x, oy + y, 61, 220, 255);
  }
}

writeFileSync("public/icon-180.png", png(180, paint));
writeFileSync("public/favicon-32.png", png(32, paint));
