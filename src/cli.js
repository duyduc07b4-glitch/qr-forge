#!/usr/bin/env node
// cli.js — qr-forge command line interface.
import { readFileSync, writeFileSync } from "node:fs";
import { encode, ECC_LEVELS } from "./qr.js";
import { encodePNG } from "./png.js";
import { renderSVG, renderTerminal } from "./render.js";

const VERSION = "0.1.0";

const USAGE = `qr-forge ${VERSION} — offline QR Code generator (versions 1–10)

Usage:
  qr-forge <text> [options]
  qr-forge - [options]            read the text from standard input

Options:
  -o, --output <file.png>   write a PNG image
      --svg <file.svg>      write an SVG image
      --ecc <L|M|Q|H>       error-correction level (default: M)
      --scale <n>           pixels per module for PNG (default: 8)
      --border <n>          quiet-zone width in modules (default: 4)
      --mask <0-7>          force a mask pattern (default: auto by penalty)
  -h, --help                show this help
  -v, --version             show the version

With no output file, the QR code is drawn in the terminal.
`;

function fail(message) {
  process.stderr.write(`qr-forge: ${message}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { eccLevel: "M", scale: 8, border: 4, mask: null, output: null, svg: null };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const takeValue = (flag) => {
      if (i + 1 >= argv.length) fail(`option ${flag} needs a value`);
      return argv[++i];
    };
    switch (arg) {
      case "-h":
      case "--help":
        process.stdout.write(USAGE);
        process.exit(0);
        break;
      case "-v":
      case "--version":
        process.stdout.write(`qr-forge ${VERSION}\n`);
        process.exit(0);
        break;
      case "-o":
      case "--output":
        opts.output = takeValue(arg);
        break;
      case "--svg":
        opts.svg = takeValue(arg);
        break;
      case "--ecc":
        opts.eccLevel = takeValue(arg).toUpperCase();
        break;
      case "--scale":
        opts.scale = Number(takeValue(arg));
        break;
      case "--border":
        opts.border = Number(takeValue(arg));
        break;
      case "--mask":
        opts.mask = Number(takeValue(arg));
        break;
      default:
        if (arg.startsWith("-") && arg !== "-") fail(`unknown option "${arg}" (see --help)`);
        positional.push(arg);
    }
  }
  if (positional.length === 0) fail("missing text argument (see --help)");
  if (positional.length > 1) fail("expected exactly one text argument");
  if (!ECC_LEVELS.includes(opts.eccLevel)) {
    fail(`invalid --ecc "${opts.eccLevel}" (use L, M, Q or H)`);
  }
  if (!Number.isInteger(opts.scale) || opts.scale < 1) {
    fail(`invalid --scale "${opts.scale}" (positive integer expected)`);
  }
  if (!Number.isInteger(opts.border) || opts.border < 0) {
    fail(`invalid --border "${opts.border}" (non-negative integer expected)`);
  }
  if (opts.mask !== null && (!Number.isInteger(opts.mask) || opts.mask < 0 || opts.mask > 7)) {
    fail(`invalid --mask "${opts.mask}" (integer 0–7 expected)`);
  }
  return { text: positional[0], opts };
}

function main() {
  const { text: rawText, opts } = parseArgs(process.argv.slice(2));
  const text = rawText === "-"
    ? readFileSync(0, "utf8").replace(/[\r\n]+$/, "")
    : rawText;

  let result;
  try {
    result = encode(text, { eccLevel: opts.eccLevel, mask: opts.mask });
  } catch (err) {
    fail(err.message.replace(/^qr-forge: /, ""));
  }

  const info = `version ${result.version}, ECC ${result.eccLevel}, mask ${result.mask}, mode ${result.mode}`;
  let wrote = false;
  if (opts.output) {
    writeFileSync(opts.output, encodePNG(result.matrix, { scale: opts.scale, border: opts.border }));
    process.stderr.write(`qr-forge: wrote ${opts.output} (${info})\n`);
    wrote = true;
  }
  if (opts.svg) {
    writeFileSync(opts.svg, renderSVG(result.matrix, { border: opts.border }));
    process.stderr.write(`qr-forge: wrote ${opts.svg} (${info})\n`);
    wrote = true;
  }
  if (!wrote) {
    process.stdout.write(renderTerminal(result.matrix, { border: opts.border }));
    process.stderr.write(`qr-forge: ${info}\n`);
  }
}

main();
