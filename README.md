# qr-forge

An offline QR Code generator implemented **from the specification**
(ISO/IEC 18004) in plain Node.js — **zero dependencies**. The encoder is
written from scratch: GF(256) arithmetic, Reed–Solomon error correction,
block interleaving, mask evaluation by the specification's penalty rules,
plus a from-scratch PNG writer. No QR library is used anywhere.

## Features

- Versions **1–10**, all four error-correction levels (**L, M, Q, H**)
- **Byte mode** (UTF-8) and **alphanumeric mode**, chosen automatically
- Smallest fitting version selected automatically
- Mask chosen by the specification's penalty rules (N1–N4), or forced
  with `--mask`
- Three outputs:
  - **PNG** — 8-bit grayscale, written by the built-in minimal PNG encoder
    (only `node:zlib` from the standard library is used)
  - **SVG** — a compact standalone vector document
  - **Terminal** — Unicode half-block rendering with a quiet zone
- Reads the text from standard input when the argument is `-`
- Works fully offline; nothing is sent anywhere

## Installation

Requires Node.js 18 or newer. No packages to install.

```sh
git clone https://github.com/duyduc07b4-glitch/qr-forge.git
cd qr-forge
node src/cli.js "https://example.com" -o example.png
```

Or link it onto your PATH:

```sh
npm link   # makes `qr-forge` available as a command
```

## Usage

```
qr-forge <text> [options]
qr-forge - [options]            read the text from standard input

Options:
  -o, --output <file.png>   write a PNG image
      --svg <file.svg>      write an SVG image
      --ecc <L|M|Q|H>       error-correction level (default: M)
      --scale <n>           pixels per module for PNG (default: 8)
      --border <n>          quiet-zone width in modules (default: 4)
      --mask <0-7>          force a mask pattern (default: auto)
```

With no output file, the code is drawn in the terminal:

```sh
$ qr-forge "HELLO WORLD" --ecc Q
```

```sh
$ echo "https://example.com" | qr-forge - -o site.png --svg site.svg
qr-forge: wrote site.png (version 2, ECC M, mask 2, mode byte)
qr-forge: wrote site.svg (version 2, ECC M, mask 2, mode byte)
```

## Library API

```js
import { encode } from "qr-forge";
import { encodePNG } from "qr-forge/png";
import { renderSVG, renderTerminal } from "qr-forge/render";

const { matrix, version, mask } = encode("https://example.com", { eccLevel: "M" });
// matrix: array of rows of 0/1 (1 = dark module), without a quiet zone
```

## Capacity

Maximum byte-mode payloads (UTF-8 bytes) per error-correction level:

| ECC level | Max version | Max payload |
|-----------|-------------|-------------|
| L | 10 | 271 bytes |
| M | 10 | 213 bytes |
| Q | 10 | 151 bytes |
| H | 10 | 119 bytes |

Alphanumeric mode fits roughly 1.5× as many characters.

## How it is verified

The test suite (`npm test`) compares the generated matrices **cell for
cell** against golden matrices produced by two independent implementations
(python-qrcode and segno, cross-checked against each other and against a
hand computation from the specification; see `test/golden.js` for the full
provenance note). The PNG output is additionally decoded back to the
original text by an independent decoder (OpenCV's `QRCodeDetector`)
during development verification.

## Limitations

- Versions are capped at **10** (largest payload 271 bytes at ECC L);
  versions 11–40 are not implemented.
- No **ECI**, **Kanji mode**, Numeric mode, structured append, or
  Micro QR — byte and alphanumeric modes only. (Numeric-only strings are
  encoded in alphanumeric mode, which is valid but slightly larger.)
- There is **no decoder** — qr-forge only generates codes.
- Mask selection follows the specification's penalty rules; other
  encoders occasionally pick a different mask for the same input because
  of small rule-reading differences. Every mask produces a valid,
  decodable code.
- A `check` command for validating existing PNG files is not implemented
  yet.

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Nguyen Duy Duc.
