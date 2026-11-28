// qr.test.js — core encoder tests.
//
// Golden matrices: see test/golden.js for provenance. In short, the
// expected matrices come from python-qrcode and were cross-checked against
// segno (two independent implementations) and, at the data-codeword level,
// against a hand computation from ISO/IEC 18004 §7.4 that also matches the
// worked "HELLO WORLD" example in Thonky's QR Code Tutorial.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  encode,
  encodeData,
  getFormatBits,
  getVersionBits,
  readFormatInfo,
  readVersionInfo,
  pickMode,
} from "../src/qr.js";
import { GOLDEN } from "./golden.js";

test("golden matrices match the reference implementations cell for cell", () => {
  for (const [name, g] of Object.entries(GOLDEN)) {
    const result = encode(g.text, { eccLevel: g.eccLevel, mask: g.mask });
    assert.equal(result.version, g.version, `${name}: version`);
    assert.equal(result.size, g.matrix.length, `${name}: size`);
    const mine = result.matrix.map((row) => row.join(""));
    assert.deepEqual(mine, g.matrix, `${name}: matrix`);
  }
});

test("data codewords for HELLO WORLD (1-Q) match the hand-derived stream", () => {
  // Derived by hand from the alphanumeric encoding rules and identical to
  // the worked example in Thonky's QR Code Tutorial: mode 0010, count 11,
  // the five 11-bit pairs + one 6-bit remainder, terminator, EC/11 padding.
  const expected = [
    0x20, 0x5b, 0x0b, 0x78, 0xd1, 0x72, 0xdc,
    0x4d, 0x43, 0x40, 0xec, 0x11, 0xec,
  ];
  const { dataCodewords, version, mode } = encodeData("HELLO WORLD", "Q");
  assert.equal(version, 1);
  assert.equal(mode, "alphanumeric");
  assert.deepEqual(dataCodewords, expected);
});

test("mode selection: alphanumeric only when every char is in the table", () => {
  assert.equal(pickMode("HELLO WORLD 123"), "alphanumeric");
  assert.equal(pickMode("https://example.com"), "byte");
  assert.equal(pickMode("こんにちは"), "byte");
});

test("matrix size follows 17 + 4 * version", () => {
  const cases = [
    ["A", 1],
    ["https://example.com", 2],
    ["x".repeat(50), 4], // byte mode, ECC M
    ["https://example.com/" + "a".repeat(40), 4], // ECC M; 7 at H (golden)
  ];
  for (const [text, version] of cases) {
    const r = encode(text, { eccLevel: "M" });
    assert.equal(r.version, version, `version for ${text.length} chars`);
    assert.equal(r.size, 17 + 4 * version);
    assert.equal(r.matrix.length, r.size);
    assert.ok(r.matrix.every((row) => row.length === r.size));
  }
});

test("finder patterns sit at the three corners, timing alternates", () => {
  const { matrix: m, size } = encode("HELLO WORLD", { eccLevel: "Q", mask: 0 });
  const finder = [
    "1111111", "1000001", "1011101", "1011101", "1011101", "1000001", "1111111",
  ];
  const checkFinder = (ox, oy) => {
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        assert.equal(m[oy + y][ox + x], Number(finder[y][x]),
          `finder at (${ox + x},${oy + y})`);
      }
    }
  };
  checkFinder(0, 0);
  checkFinder(size - 7, 0);
  checkFinder(0, size - 7);
  // Timing patterns between the finders.
  for (let i = 8; i < size - 8; i++) {
    assert.equal(m[6][i], i % 2 === 0 ? 1 : 0, `timing row at x=${i}`);
    assert.equal(m[i][6], i % 2 === 0 ? 1 : 0, `timing column at y=${i}`);
  }
  // Dark module.
  assert.equal(m[size - 8][8], 1);
});

test("alignment pattern is centred correctly (version 2)", () => {
  const { matrix: m } = encode("https://example.com", { eccLevel: "M", mask: 0 });
  // Single alignment pattern centred at (18, 18).
  assert.equal(m[18][18], 1);
  assert.equal(m[16][16], 1);
  assert.equal(m[16][20], 1);
  assert.equal(m[20][16], 1);
  assert.equal(m[20][20], 1);
  assert.equal(m[17][17], 0);
  assert.equal(m[18][17], 0);
});

test("format information reads back as the ECC level and mask used", () => {
  for (const eccLevel of ["L", "M", "Q", "H"]) {
    for (let mask = 0; mask < 8; mask++) {
      const { matrix } = encode("HELLO WORLD", { eccLevel, mask });
      assert.deepEqual(readFormatInfo(matrix), { eccLevel, mask },
        `format info for ${eccLevel}/${mask}`);
    }
  }
});

test("format bits match the specification's known constants", () => {
  // From the format information table in ISO/IEC 18004.
  assert.equal(getFormatBits("M", 0), 0b101010000010010);
  assert.equal(getFormatBits("M", 1), 0b101000100100101);
  assert.equal(getFormatBits("L", 0), 0b111011111000100);
  assert.equal(getFormatBits("H", 7), 0b000100000111011);
});

test("version information for version 7 matches the specification", () => {
  // 18-bit version information for version 7, ISO/IEC 18004 Annex D.
  assert.equal(getVersionBits(7), 0b000111110010010100);
  const { matrix, version } = encode(
    "https://example.com/" + "a".repeat(40), { eccLevel: "H", mask: 3 },
  );
  assert.equal(version, 7);
  assert.equal(readVersionInfo(matrix), 0b000111110010010100);
  assert.equal(readVersionInfo(encode("A").matrix), null);
});

test("smallest fitting version is chosen; ECC level changes the fit", () => {
  assert.equal(encodeData("a".repeat(14), "M").version, 1);
  assert.equal(encodeData("a".repeat(15), "M").version, 2);
  const text = "x".repeat(20);
  assert.equal(encodeData(text, "L").version, 2);
  assert.equal(encodeData(text, "M").version, 2);
  assert.equal(encodeData(text, "Q").version, 2);
  assert.equal(encodeData(text, "H").version, 3);
});

test("multi-block versions interleave group 1 and group 2 blocks", () => {
  // Version 5-Q has block groups [2 x 15, 2 x 16] data codewords.
  const d = encodeData("x".repeat(55), "Q");
  assert.equal(d.version, 5);
  assert.deepEqual(d.dataBlocks.map((b) => b.length), [15, 15, 16, 16]);
  assert.equal(d.ecBlocks.length, 4);
  assert.ok(d.ecBlocks.every((b) => b.length === 18));
  assert.equal(d.finalCodewords.length, 134); // total codewords of version 5
  // Interleaving: position 0..3 are the first codeword of each block.
  assert.equal(d.finalCodewords[0], d.dataBlocks[0][0]);
  assert.equal(d.finalCodewords[1], d.dataBlocks[1][0]);
  assert.equal(d.finalCodewords[2], d.dataBlocks[2][0]);
  assert.equal(d.finalCodewords[3], d.dataBlocks[3][0]);
});

test("UTF-8 text is encoded in byte mode by bytes, not characters", () => {
  const d = encodeData("あ", "M"); // 3 bytes in UTF-8
  assert.equal(d.mode, "byte");
  // mode(4) + count(8) + 3 bytes -> first codeword: 0100 0000 = 0x40,
  // second: low nibble of count + high nibble of 0xE3 = 0011 1110 = 0x3E.
  assert.equal(d.dataCodewords[0], 0x40);
  assert.equal(d.dataCodewords[1], 0x3e);
});

test("invalid inputs are rejected with clear errors", () => {
  assert.throws(() => encode(""), /must not be empty/);
  assert.throws(() => encode("x".repeat(300), { eccLevel: "H" }), /too long/);
  assert.throws(() => encode("test", { eccLevel: "Z" }), /invalid error-correction level/);
  assert.throws(() => encode("test", { mask: 9 }), /mask must be an integer 0-7/);
});

test("automatic mask selection yields a self-consistent matrix", () => {
  const r = encode("https://example.com", { eccLevel: "M" });
  assert.ok(r.mask >= 0 && r.mask <= 7);
  assert.deepEqual(readFormatInfo(r.matrix), { eccLevel: "M", mask: r.mask });
  // Re-encoding with that mask forced reproduces the identical matrix.
  const again = encode("https://example.com", { eccLevel: "M", mask: r.mask });
  assert.deepEqual(again.matrix, r.matrix);
});
