import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../bin/m3u-validate.js", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "m3u-validate-"));
const good = join(dir, "good.m3u");
const bad = join(dir, "bad.m3u");
writeFileSync(good, '#EXTM3U\n#EXTINF:-1 group-title="News",A\nhttps://a.example/1\n');
writeFileSync(bad, "#EXTINF:-1 A\nhttp://a.example/1\n");

const run = (args, input) =>
  spawnSync(process.execPath, [BIN, ...args], { input, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });

test("valid file exits 0", () => {
  const r = run([good]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 entry · 0 errors · 0 warnings · 0 info/);
});

test("invalid file exits 1 and lists issues with codes", () => {
  const r = run([bad]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /extinf-missing-comma/);
  assert.match(r.stdout, /missing-header/);
});

test("--json output parses", () => {
  const r = run(["--json", "--stats", bad]);
  const out = JSON.parse(r.stdout);
  assert.equal(out.valid, false);
  assert.equal(out.stats.entries, 1);
  assert.ok(out.issues.some((i) => i.code === "extinf-missing-comma"));
});

test("--quiet keeps only errors; --ignore removes rules", () => {
  assert.doesNotMatch(run(["--quiet", bad]).stdout, /warning/);
  const r = run(["--ignore", "extinf-missing-comma", bad]);
  assert.equal(r.status, 0);
});

test("reads stdin and several files", () => {
  assert.equal(run([], '#EXTM3U\n#EXTINF:-1,A\nhttps://a/1\n').status, 0);
  const r = run(["--json", good, bad]);
  assert.equal(JSON.parse(r.stdout).length, 2);
  assert.equal(r.status, 1);
});

test("usage errors exit 2", () => {
  assert.equal(run(["--nope", good]).status, 2);
  assert.equal(run(["--ignore", "not-a-rule", good]).status, 2);
  assert.equal(run([join(dir, "missing.m3u")]).status, 2);
});

test("--rules and --version", () => {
  assert.match(run(["--rules"]).stdout, /extinf-missing-comma/);
  assert.match(run(["--version"]).stdout, /^\d+\.\d+\.\d+/);
});
