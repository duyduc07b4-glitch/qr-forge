// png.js — minimal PNG writer (8-bit grayscale), built from the PNG
// specification (ISO/IEC 15948). Only node:zlib (standard library) is used,
// for the DEFLATE-compressed IDAT stream.
import { deflateSync } from "node:zlib";

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

export function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/**
 * Render a QR matrix (rows of 0/1, 1 = dark) to a PNG image buffer.
 * Options: scale (pixels per module, default 8), border (quiet-zone width
 * in modules, default 4 — the specification's quiet zone).
 */
export function encodePNG(matrix, options = {}) {
  const scale = options.scale ?? 8;
  const border = options.border ?? 4;
  if (!Number.isInteger(scale) || scale < 1) {
    throw new Error(`qr-forge: PNG scale must be a positive integer, got "${scale}"`);
  }
  if (!Number.isInteger(border) || border < 0) {
    throw new Error(`qr-forge: PNG border must be a non-negative integer, got "${border}"`);
  }
  const size = matrix.length;
  const dim = (size + border * 2) * scale;

  const raw = Buffer.alloc(dim * (dim + 1));
  for (let y = 0; y < dim; y++) {
    const rowOffset = y * (dim + 1);
    raw[rowOffset] = 0; // filter type: none
    const my = Math.floor(y / scale) - border;
    for (let x = 0; x < dim; x++) {
      const mx = Math.floor(x / scale) - border;
      const dark = my >= 0 && my < size && mx >= 0 && mx < size && matrix[my][mx] === 1;
      raw[rowOffset + 1 + x] = dark ? 0 : 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(dim, 0);
  ihdr.writeUInt32BE(dim, 4);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 0; // colour type 0 (grayscale)
  // bytes 10–12: compression, filter, interlace — all zero (standard values)

  return Buffer.concat([
    PNG_SIGNATURE,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
