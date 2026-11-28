// qr.js — QR Code generator implemented from the specification
// (ISO/IEC 18004), zero dependencies. Supports versions 1–10, all four
// error-correction levels (L/M/Q/H), byte mode (UTF-8) and alphanumeric
// mode, Reed–Solomon error correction over GF(256), block interleaving,
// and mask selection by the specification's penalty rules.

// ---------------------------------------------------------------------------
// Error-correction block table.
// ECC_TABLE[version][level] = [ecCodewordsPerBlock, [[blocks, dataCwEach], ...]]
// (groups in order: group 1 blocks first, then group 2 blocks).
// ---------------------------------------------------------------------------
const ECC_TABLE = {
  1: { L: [7, [[1, 19]]], M: [10, [[1, 16]]], Q: [13, [[1, 13]]], H: [17, [[1, 9]]] },
  2: { L: [10, [[1, 34]]], M: [16, [[1, 28]]], Q: [22, [[1, 22]]], H: [28, [[1, 16]]] },
  3: { L: [15, [[1, 55]]], M: [26, [[1, 44]]], Q: [18, [[2, 17]]], H: [22, [[2, 13]]] },
  4: { L: [20, [[1, 80]]], M: [18, [[2, 32]]], Q: [26, [[2, 24]]], H: [16, [[4, 9]]] },
  5: { L: [26, [[1, 108]]], M: [24, [[2, 43]]], Q: [18, [[2, 15], [2, 16]]], H: [22, [[2, 11], [2, 12]]] },
  6: { L: [18, [[2, 68]]], M: [16, [[4, 27]]], Q: [24, [[4, 19]]], H: [28, [[4, 15]]] },
  7: { L: [20, [[2, 78]]], M: [18, [[4, 31]]], Q: [18, [[2, 14], [4, 15]]], H: [26, [[4, 13], [1, 14]]] },
  8: { L: [24, [[2, 97]]], M: [22, [[2, 38], [2, 39]]], Q: [22, [[4, 18], [2, 19]]], H: [26, [[4, 14], [2, 15]]] },
  9: { L: [30, [[2, 116]]], M: [22, [[3, 36], [2, 37]]], Q: [20, [[4, 16], [4, 17]]], H: [24, [[4, 12], [4, 13]]] },
  10: { L: [18, [[2, 68], [2, 69]]], M: [26, [[4, 43], [1, 44]]], Q: [24, [[6, 19], [2, 20]]], H: [28, [[6, 15], [2, 16]]] },
};

// Total codewords (data + EC) per version, index = version - 1.
const TOTAL_CODEWORDS = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346];

// Alignment pattern centre coordinates per version.
const ALIGNMENT_CENTERS = {
  1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30],
  6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
};

// Zero remainder bits appended after the final message, per version.
const REMAINDER_BITS = { 1: 0, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7, 7: 0, 8: 0, 9: 0, 10: 0 };

// Two-bit error-correction indicators used in the format information.
const ECC_FORMAT_BITS = { L: 0b01, M: 0b00, Q: 0b11, H: 0b10 };

export const ECC_LEVELS = ["L", "M", "Q", "H"];
export const MAX_VERSION = 10;

function dataCapacityCodewords(version, eccLevel) {
  return ECC_TABLE[version][eccLevel][1]
    .reduce((sum, [blocks, per]) => sum + blocks * per, 0);
}

// ---------------------------------------------------------------------------
// GF(256) arithmetic, primitive polynomial x^8+x^4+x^3+x^2+1 (0x11D),
// generator element 2 — as used by the QR specification.
// ---------------------------------------------------------------------------
const GF_EXP = new Array(512);
const GF_LOG = new Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMultiply(a, b) {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

// Reed–Solomon generator polynomial of the given degree:
// (x - α^0)(x - α^1)...(x - α^(degree-1)); coefficients highest-degree first.
function reedSolomonGenerator(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]; // times x
      next[j + 1] ^= gfMultiply(poly[j], GF_EXP[i]); // times α^i
    }
    poly = next;
  }
  return poly;
}

// Error-correction codewords for one data block.
function reedSolomonRemainder(data, degree) {
  const gen = reedSolomonGenerator(degree);
  const rest = new Array(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ rest.shift();
    rest.push(0);
    for (let i = 0; i < degree; i++) rest[i] ^= gfMultiply(gen[i + 1], factor);
  }
  return rest;
}

// ---------------------------------------------------------------------------
// Bit buffer
// ---------------------------------------------------------------------------
class BitBuffer {
  constructor() {
    this.bits = [];
  }
  push(value, length) {
    for (let i = length - 1; i >= 0; i--) this.bits.push((value >>> i) & 1);
  }
  get length() {
    return this.bits.length;
  }
  toBytes() {
    const out = [];
    for (let i = 0; i < this.bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | (this.bits[i + j] || 0);
      out.push(v);
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// Data encoding
// ---------------------------------------------------------------------------
const ALPHANUMERIC_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
const MODE_INDICATOR = { alphanumeric: 0b0010, byte: 0b0100 };

export function pickMode(text) {
  for (const ch of text) {
    if (!ALPHANUMERIC_CHARS.includes(ch)) return "byte";
  }
  return "alphanumeric";
}

function charCountBits(mode, version) {
  // Versions 1–9 use the short field; versions 10–26 the longer one.
  if (version <= 9) return mode === "byte" ? 8 : 9;
  return mode === "byte" ? 16 : 11;
}

function payloadBitLength(text, mode) {
  if (mode === "alphanumeric") {
    const n = text.length;
    return Math.floor(n / 2) * 11 + (n % 2) * 6;
  }
  return new TextEncoder().encode(text).length * 8;
}

function writePayload(buffer, text, mode) {
  if (mode === "alphanumeric") {
    for (let i = 0; i + 2 <= text.length; i += 2) {
      const pair = ALPHANUMERIC_CHARS.indexOf(text[i]) * 45
        + ALPHANUMERIC_CHARS.indexOf(text[i + 1]);
      buffer.push(pair, 11);
    }
    if (text.length % 2 === 1) {
      buffer.push(ALPHANUMERIC_CHARS.indexOf(text[text.length - 1]), 6);
    }
  } else {
    for (const byte of new TextEncoder().encode(text)) buffer.push(byte, 8);
  }
}

/**
 * Encode the data segment for `text` at the given error-correction level:
 * picks the smallest fitting version (1–10), builds the padded data
 * codewords, splits them into blocks, computes per-block error correction
 * and returns the interleaved final message.
 */
export function encodeData(text, eccLevel = "M") {
  if (typeof text !== "string" || text.length === 0) {
    throw new Error("qr-forge: input text must not be empty");
  }
  if (!ECC_LEVELS.includes(eccLevel)) {
    throw new Error(`qr-forge: invalid error-correction level "${eccLevel}" (use L, M, Q or H)`);
  }
  const mode = pickMode(text);
  const payloadBits = payloadBitLength(text, mode);

  let version = 0;
  for (let v = 1; v <= MAX_VERSION; v++) {
    const needed = 4 + charCountBits(mode, v) + payloadBits;
    if (needed <= dataCapacityCodewords(v, eccLevel) * 8) {
      version = v;
      break;
    }
  }
  if (version === 0) {
    const maxBits = dataCapacityCodewords(MAX_VERSION, eccLevel) * 8
      - 4 - charCountBits(mode, MAX_VERSION);
    const maxBytes = mode === "byte" ? Math.floor(maxBits / 8) : null;
    throw new Error(
      `qr-forge: input too long for version ${MAX_VERSION} at ECC level ${eccLevel}` +
      (maxBytes !== null ? ` (max ${maxBytes} bytes in byte mode)` : ""),
    );
  }

  const capacityBits = dataCapacityCodewords(version, eccLevel) * 8;
  const buffer = new BitBuffer();
  buffer.push(MODE_INDICATOR[mode], 4);
  const count = mode === "byte" ? new TextEncoder().encode(text).length : text.length;
  buffer.push(count, charCountBits(mode, version));
  writePayload(buffer, text, mode);

  // Terminator, pad to a codeword boundary, then pad codewords EC, 11, ...
  buffer.push(0, Math.min(4, capacityBits - buffer.length));
  buffer.push(0, (8 - (buffer.length % 8)) % 8);
  const dataCodewords = buffer.toBytes();
  for (let pad = 0xec; dataCodewords.length < capacityBits / 8; pad ^= 0xec ^ 0x11) {
    dataCodewords.push(pad);
  }

  // Split into blocks and compute error correction per block.
  const [ecPerBlock, groups] = ECC_TABLE[version][eccLevel];
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [blockCount, perBlock] of groups) {
    for (let i = 0; i < blockCount; i++) {
      const block = dataCodewords.slice(offset, offset + perBlock);
      offset += perBlock;
      dataBlocks.push(block);
      ecBlocks.push(reedSolomonRemainder(block, ecPerBlock));
    }
  }

  // Interleave data blocks, then EC blocks.
  const finalCodewords = [];
  const longest = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < longest; i++) {
    for (const block of dataBlocks) if (i < block.length) finalCodewords.push(block[i]);
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const block of ecBlocks) finalCodewords.push(block[i]);
  }

  return { version, mode, dataCodewords, dataBlocks, ecBlocks, finalCodewords };
}

// ---------------------------------------------------------------------------
// Format and version information (BCH codes)
// ---------------------------------------------------------------------------
export function getFormatBits(eccLevel, mask) {
  const data = (ECC_FORMAT_BITS[eccLevel] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

export function getVersionBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | rem;
}

function getBit(value, index) {
  return (value >>> index) & 1;
}

// Read the format information back out of a finished matrix (first copy)
// and decode it to { eccLevel, mask }. Exported for tests and tooling.
export function readFormatInfo(matrix) {
  const size = matrix.length;
  const positions = [];
  for (let i = 0; i <= 5; i++) positions.push([8, i]);
  positions.push([8, 7], [8, 8], [7, 8]);
  for (let i = 9; i < 15; i++) positions.push([14 - i, 8]);
  let bits = 0;
  positions.forEach(([x, y], i) => {
    if (matrix[y][x]) bits |= 1 << i;
  });
  for (const level of ECC_LEVELS) {
    for (let mask = 0; mask < 8; mask++) {
      if (getFormatBits(level, mask) === bits) return { eccLevel: level, mask };
    }
  }
  // Also verify the second copy agrees in size; callers may ignore.
  void size;
  return null;
}

// Read the 18-bit version information (versions >= 7) from a matrix.
export function readVersionInfo(matrix) {
  const size = matrix.length;
  if (size < 45) return null;
  let bits = 0;
  for (let i = 0; i < 18; i++) {
    if (matrix[Math.floor(i / 3)][size - 11 + (i % 3)]) bits |= 1 << i;
  }
  return bits;
}

// ---------------------------------------------------------------------------
// Matrix construction
// ---------------------------------------------------------------------------
class MatrixBuilder {
  constructor(version) {
    this.version = version;
    this.size = version * 4 + 17;
    this.modules = Array.from({ length: this.size }, () => new Array(this.size).fill(0));
    this.isFunction = Array.from({ length: this.size }, () => new Array(this.size).fill(false));
  }

  setFunction(x, y, dark) {
    if (0 <= x && x < this.size && 0 <= y && y < this.size) {
      this.modules[y][x] = dark ? 1 : 0;
      this.isFunction[y][x] = true;
    }
  }

  drawFunctionPatterns() {
    const { size } = this;
    // Timing patterns
    for (let i = 0; i < size; i++) {
      this.setFunction(6, i, i % 2 === 0);
      this.setFunction(i, 6, i % 2 === 0);
    }
    // Finder patterns with separators
    this.drawFinder(3, 3);
    this.drawFinder(size - 4, 3);
    this.drawFinder(3, size - 4);
    // Alignment patterns (skipping the three corners overlapped by finders)
    const centers = ALIGNMENT_CENTERS[this.version];
    for (let i = 0; i < centers.length; i++) {
      for (let j = 0; j < centers.length; j++) {
        const isCorner = (i === 0 && j === 0)
          || (i === 0 && j === centers.length - 1)
          || (i === centers.length - 1 && j === 0);
        if (!isCorner) this.drawAlignment(centers[j], centers[i]);
      }
    }
    // Reserve format information cells (values drawn after mask selection)
    this.drawFormatBits(0, "M");
    // Version information, versions 7 and up
    if (this.version >= 7) {
      const bits = getVersionBits(this.version);
      for (let i = 0; i < 18; i++) {
        const bit = getBit(bits, i);
        this.setFunction(size - 11 + (i % 3), Math.floor(i / 3), bit);
        this.setFunction(Math.floor(i / 3), size - 11 + (i % 3), bit);
      }
    }
  }

  drawFinder(cx, cy) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        this.setFunction(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
  }

  drawAlignment(cx, cy) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        this.setFunction(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }

  drawFormatBits(mask, eccLevel) {
    const bits = getFormatBits(eccLevel, mask);
    const { size } = this;
    for (let i = 0; i <= 5; i++) this.setFunction(8, i, getBit(bits, i));
    this.setFunction(8, 7, getBit(bits, 6));
    this.setFunction(8, 8, getBit(bits, 7));
    this.setFunction(7, 8, getBit(bits, 8));
    for (let i = 9; i < 15; i++) this.setFunction(14 - i, 8, getBit(bits, i));
    for (let i = 0; i < 8; i++) this.setFunction(size - 1 - i, 8, getBit(bits, i));
    for (let i = 8; i < 15; i++) this.setFunction(8, size - 15 + i, getBit(bits, i));
    this.setFunction(8, size - 8, 1); // dark module
  }

  placeData(bits) {
    const { size } = this;
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? size - 1 - vert : vert;
          if (!this.isFunction[y][x]) {
            this.modules[y][x] = i < bits.length ? bits[i] : 0;
            i++;
          }
        }
      }
    }
  }

  applyMask(mask) {
    const fn = MASK_FUNCTIONS[mask];
    for (let y = 0; y < this.size; y++) {
      for (let x = 0; x < this.size; x++) {
        if (!this.isFunction[y][x] && fn(y, x)) this.modules[y][x] ^= 1;
      }
    }
  }
}

const MASK_FUNCTIONS = [
  (r, c) => (r + c) % 2 === 0,
  (r, c) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

// ---------------------------------------------------------------------------
// Mask penalty evaluation (specification rules N1–N4)
// ---------------------------------------------------------------------------
export function evaluatePenalty(m) {
  const size = m.length;
  let penalty = 0;

  // N1: runs of five or more same-colour modules in rows and columns.
  const scoreRuns = (line) => {
    let runColor = line[0];
    let runLen = 1;
    let score = 0;
    for (let i = 1; i < line.length; i++) {
      if (line[i] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += runLen - 2; // 3 + (runLen - 5)
        runColor = line[i];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += runLen - 2;
    return score;
  };
  for (let y = 0; y < size; y++) penalty += scoreRuns(m[y]);
  for (let x = 0; x < size; x++) penalty += scoreRuns(m.map((row) => row[x]));

  // N2: 2x2 blocks of the same colour.
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x]
        && m[y][x] === m[y + 1][x + 1]) {
        penalty += 3;
      }
    }
  }

  // N3: finder-like patterns with a four-module light margin on either side.
  const patternA = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const patternB = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  const scorePatterns = (line) => {
    let score = 0;
    for (let i = 0; i + 11 <= line.length; i++) {
      const window = line.slice(i, i + 11);
      if (window.every((v, j) => v === patternA[j])
        || window.every((v, j) => v === patternB[j])) {
        score += 40;
      }
    }
    return score;
  };
  for (let y = 0; y < size; y++) penalty += scorePatterns(m[y]);
  for (let x = 0; x < size; x++) penalty += scorePatterns(m.map((row) => row[x]));

  // N4: deviation of the dark-module ratio from 50%.
  let dark = 0;
  for (const row of m) for (const v of row) dark += v;
  const total = size * size;
  const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
  penalty += k * 10;

  return penalty;
}

// ---------------------------------------------------------------------------
// Top-level encode
// ---------------------------------------------------------------------------
/**
 * Encode `text` into a QR matrix.
 * Options: eccLevel ("L"|"M"|"Q"|"H", default "M"),
 *          mask (0–7 to force a mask; null = choose by penalty rules).
 * Returns { version, size, eccLevel, mask, mode, matrix } where matrix is
 * an array of rows of 0/1 (1 = dark module), without a quiet zone.
 */
export function encode(text, options = {}) {
  const eccLevel = options.eccLevel ?? "M";
  const forcedMask = options.mask ?? null;
  if (forcedMask !== null && (!Number.isInteger(forcedMask) || forcedMask < 0 || forcedMask > 7)) {
    throw new Error(`qr-forge: mask must be an integer 0-7, got "${forcedMask}"`);
  }
  const { version, mode, finalCodewords } = encodeData(text, eccLevel);

  const bits = [];
  for (const byte of finalCodewords) {
    for (let i = 7; i >= 0; i--) bits.push((byte >>> i) & 1);
  }
  for (let i = 0; i < REMAINDER_BITS[version]; i++) bits.push(0);

  let best = null;
  const masksToTry = forcedMask !== null ? [forcedMask] : [0, 1, 2, 3, 4, 5, 6, 7];
  for (const mask of masksToTry) {
    const builder = new MatrixBuilder(version);
    builder.drawFunctionPatterns();
    builder.placeData(bits);
    builder.applyMask(mask);
    builder.drawFormatBits(mask, eccLevel);
    const penalty = forcedMask !== null ? 0 : evaluatePenalty(builder.modules);
    if (best === null || penalty < best.penalty) {
      best = { mask, penalty, matrix: builder.modules };
    }
  }

  return {
    version,
    size: version * 4 + 17,
    eccLevel,
    mask: best.mask,
    mode,
    matrix: best.matrix,
  };
}
