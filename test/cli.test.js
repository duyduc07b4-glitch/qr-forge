// cli.test.js — end-to-end tests of the command line interface.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "cli.js");

function run(args, input) {
  return spawnSync(process.execPath, [CLI, ...args], {
    input,
    encoding: "utf8",
  });
}

test("prints a terminal QR code when no output file is given", () => {
  const r = run(["HELLO WORLD"]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("█"));
  assert.match(r.stderr, /version 1, ECC M, mask \d, mode alphanumeric/);
});

test("writes a PNG file with -o", () => {
  const dir = mkdtempSync(join(tmpdir(), "qr-forge-"));
  const file = join(dir, "out.png");
  const r = run(["https://example.com", "-o", file]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(file));
  const bytes = readFileSync(file);
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.match(r.stderr, /wrote .*out\.png \(version 2, ECC M/);
});

test("writes an SVG file with --svg", () => {
  const dir = mkdtempSync(join(tmpdir(), "qr-forge-"));
  const file = join(dir, "out.svg");
  const r = run(["https://example.com", "--svg", file, "--ecc", "Q"]);
  assert.equal(r.status, 0, r.stderr);
  const svg = readFileSync(file, "utf8");
  assert.ok(svg.startsWith("<svg "));
  assert.match(r.stderr, /ECC Q/);
});

test("reads the text from stdin when the argument is '-'", () => {
  const r = run(["-"], "HELLO WORLD\n");
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("█"));
  assert.match(r.stderr, /mode alphanumeric/);
});

test("rejects over-long input and bad options with exit code 1", () => {
  const tooLong = run(["x".repeat(300), "--ecc", "H"]);
  assert.equal(tooLong.status, 1);
  assert.match(tooLong.stderr, /too long/);

  const badEcc = run(["test", "--ecc", "Z"]);
  assert.equal(badEcc.status, 1);
  assert.match(badEcc.stderr, /invalid --ecc/);

  const missing = run([]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /missing text argument/);
});

test("--help and --version work", () => {
  const help = run(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);
  const version = run(["--version"]);
  assert.equal(version.status, 0);
  assert.match(version.stdout, /qr-forge 0\.1\.0/);
});
