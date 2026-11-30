---
name: qr-forge
description: Generate QR codes fully offline — PNG, SVG, or terminal rendering — with an encoder written from the QR specification (ISO/IEC 18004), zero dependencies and no QR library. Use when a QR code is needed in a script, a build step, printed material, or an offline environment, for payloads up to 271 bytes (versions 1–10, all four ECC levels L/M/Q/H). Never use it to decode QR codes, or for payloads beyond version 10 capacity.
---

# qr-forge

`qr-forge` generates QR codes **from the specification** (ISO/IEC
18004) in plain Node.js: GF(256) arithmetic, Reed–Solomon error
correction, block interleaving, mask selection by the specification's
penalty rules (N1–N4), and a from-scratch PNG writer. No QR library is
used anywhere, and nothing is sent anywhere — it works fully offline.

Requires Node.js ≥ 18. Zero dependencies; not on npm — run it in
place from a clone of the repository.

## When to use

- A build script, CLI tool, or document pipeline needs a QR code
  without adding a dependency or calling a web service.
- Printing or embedding a QR code as PNG or SVG (links, Wi-Fi
  credentials, payment addresses, inventory labels).
- A quick visual check in the terminal during development.

## When NOT to use

- Decoding or validating an existing QR image: qr-forge only
  generates; there is no decoder and no `check` command.
- Payloads over 271 bytes (byte mode at ECC L): versions are capped
  at 10; versions 11–40 are not implemented.
- Kanji mode, ECI, structured append, or Micro QR: only byte (UTF-8)
  and alphanumeric modes exist.

## Commands

Run from the repository clone:

```bash
node src/cli.js "https://example.com" -o example.png   # PNG, 8-bit grayscale
node src/cli.js "HELLO WORLD" --ecc Q                  # drawn in the terminal
echo "https://example.com" | node src/cli.js - -o site.png --svg site.svg
node src/cli.js "text" --scale 4 --border 2 --mask 3   # PNG sizing / forced mask
node src/cli.js --version                              # print the version
```

Options: `-o, --output <file.png>` · `--svg <file.svg>` ·
`--ecc <L|M|Q|H>` (default M) · `--scale <n>` pixels per module
(default 8) · `--border <n>` quiet-zone modules (default 4) ·
`--mask <0-7>` (default: auto by penalty rules). The argument `-`
reads the text from standard input. With no output file, the code is
drawn in the terminal with Unicode half-blocks. Each written file is
reported on stderr with the chosen version, ECC level, mask, and
mode.

Exit codes: `0` on success; an unusable input (for example a payload
too long for version 10) exits `1` with the reason on stderr.

## Capacity (byte mode, UTF-8 bytes)

| ECC level | Max payload |
|-----------|-------------|
| L | 271 bytes |
| M | 213 bytes |
| Q | 151 bytes |
| H | 119 bytes |

Alphanumeric mode fits roughly 1.5× as many characters. The smallest
fitting version is selected automatically.

## Verified behavior (smoke-tested 30/11/2026, fictional data)

- `"HELLO WORLD" --ecc Q` rendered in the terminal and reported
  `version 1, ECC Q, mask 6, mode alphanumeric` on stderr.
- A fictional URL piped on stdin produced a valid PNG (296×296,
  8-bit grayscale) and a standalone SVG in one run, reporting
  version 3, ECC M, mask 3, mode byte.
- A 300-byte input at the default ECC M was refused with exit 1 and
  the message `input too long for version 10 at ECC level M
  (max 213 bytes in byte mode)` — matching the capacity table above.

## Guarantees (enforced by tests)

1. The test suite compares generated matrices **cell for cell**
   against golden matrices produced by two independent
   implementations (python-qrcode and segno, cross-checked against
   each other and against a hand computation from the
   specification).
2. The mask is chosen by the specification's penalty rules, so the
   output is a valid, decodable code; another encoder occasionally
   picking a different mask for the same input is normal — every
   mask produces a valid code.

## Library use

```js
import { encode } from './src/qr.js';
import { encodePNG } from './src/png.js';
import { renderSVG, renderTerminal } from './src/render.js';

const { matrix, version, mask } = encode('https://example.com', { eccLevel: 'M' });
// matrix: array of rows of 0/1 (1 = dark module), without a quiet zone
```

## Limitations

Honest list:

- Versions 1–10 only; no ECI, Kanji mode, numeric mode (numeric
  strings use alphanumeric mode — valid, slightly larger),
  structured append, or Micro QR.
- Generator only — no decoding or validation of existing codes.
