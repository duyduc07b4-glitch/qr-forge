// render.test.js — PNG / SVG / terminal output tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateSync, crc32 as zlibCrc32 } from "node:zlib";
import { encode } from "../src/qr.js";
import { encodePNG, crc32 } from "../src/png.js";
import { renderSVG, renderTerminal } from "../src/render.js";

const { matrix, size } = encode("HELLO WORLD", { eccLevel: "Q", mask: 1 });
const darkModules = matrix.flat().reduce((a, b) => a + b, 0);

function parseChunks(png) {
  const chunks = [];
  let offset = 8;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("ascii", offset + 4, offset + 8);
    const data = png.subarray(offset + 8, offset + 8 + length);
    const crc = png.readUInt32BE(offset + 8 + length);
    chunks.push({ type, data, crc });
    offset += 12 + length;
  }
  return chunks;
}

test("PNG has a valid signature, chunk structure and CRCs", () => {
  const png = encodePNG(matrix, { scale: 8, border: 4 });
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const chunks = parseChunks(png);
  assert.deepEqual(chunks.map((c) => c.type), ["IHDR", "IDAT", "IEND"]);
  for (const c of chunks) {
    const body = Buffer.concat([Buffer.from(c.type, "ascii"), c.data]);
    assert.equal(c.crc, zlibCrc32(body), `zlib CRC of ${c.type}`);
    assert.equal(c.crc, crc32(body), `own CRC of ${c.type}`);
  }
});

test("PNG IHDR describes a square 8-bit grayscale image of the right size", () => {
  const scale = 8;
  const border = 4;
  const png = encodePNG(matrix, { scale, border });
  const ihdr = parseChunks(png)[0].data;
  const dim = (size + border * 2) * scale;
  assert.equal(ihdr.readUInt32BE(0), dim);
  assert.equal(ihdr.readUInt32BE(4), dim);
  assert.equal(ihdr[8], 8); // bit depth
  assert.equal(ihdr[9], 0); // colour type: grayscale
});

test("PNG pixels decode to the matrix with a white quiet zone", () => {
  const scale = 3;
  const border = 4;
  const png = encodePNG(matrix, { scale, border });
  const idat = Buffer.concat(
    parseChunks(png).filter((c) => c.type === "IDAT").map((c) => c.data),
  );
  const raw = inflateSync(idat);
  const dim = (size + border * 2) * scale;
  assert.equal(raw.length, dim * (dim + 1)); // filter byte + pixels per row
  const pixel = (x, y) => raw[y * (dim + 1) + 1 + x];
  for (let y = 0; y < dim; y++) assert.equal(raw[y * (dim + 1)], 0, "filter byte");
  // Quiet zone is white.
  assert.equal(pixel(0, 0), 255);
  assert.equal(pixel(dim - 1, dim - 1), 255);
  // Every module maps to a scale x scale block of the right shade.
  let darkPixels = 0;
  for (let y = 0; y < dim; y++) {
    for (let x = 0; x < dim; x++) {
      const mx = Math.floor(x / scale) - border;
      const my = Math.floor(y / scale) - border;
      const expected = mx >= 0 && my >= 0 && mx < size && my < size
        && matrix[my][mx] === 1 ? 0 : 255;
      assert.equal(pixel(x, y), expected, `pixel (${x},${y})`);
      if (expected === 0) darkPixels++;
    }
  }
  assert.equal(darkPixels, darkModules * scale * scale);
});

test("SVG output is a standalone vector document of the right size", () => {
  const svg = renderSVG(matrix, { scale: 10, border: 4 });
  const dim = (size + 4 * 2) * 10;
  assert.ok(svg.startsWith("<svg "));
  assert.ok(svg.includes(`width="${dim}" height="${dim}"`));
  assert.ok(svg.includes(`viewBox="0 0 ${dim} ${dim}"`));
  const segments = svg.match(/M\d+ \d+h10v10h-10z/g) || [];
  assert.equal(segments.length, darkModules);
});

test("terminal output uses half blocks and keeps the quiet zone blank", () => {
  const out = renderTerminal(matrix, { border: 4 });
  const lines = out.split("\n");
  lines.pop(); // empty segment after the final newline
  const total = size + 4 * 2;
  assert.equal(lines.length, Math.ceil(total / 2));
  assert.ok(lines.every((l) => [...l].length === total));
  // The first character rows are pure quiet zone.
  assert.ok(lines[0].trim() === "" && lines[1].trim() === "");
  // The finder pattern shows up as block characters.
  assert.ok(out.includes("█"));
  assert.ok(out.includes("▀") || out.includes("▄"));
});
