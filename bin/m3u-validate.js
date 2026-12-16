#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { parse, validate, getStats, checkUrls, RULES } from "../src/index.js";

const HELP = `Usage: m3u-validate [options] <file | url | ->

Validate M3U / M3U8 playlists: header, #EXTINF syntax, quotes, URLs, duplicates.

Options:
  --json             Print results as JSON
  --quiet            Only report errors
  --stats            Print playlist statistics (groups, logos, live vs VOD)
  --check-urls       Also check that every http(s) stream responds
  --timeout <ms>     Per-URL timeout for --check-urls (default 8000)
  --concurrency <n>  Parallel requests for --check-urls (default 8)
  --ignore <codes>   Comma-separated rule codes to skip, e.g. insecure-http,no-extinf
  --rules            List all rule codes
  -h, --help         Show this help
  -v, --version      Show version

Several files can be given at once. Use "-" (or pipe) to read from stdin.
Exit code: 0 = valid, 1 = errors found, 2 = bad usage or unreadable input.

Online validator: https://m3u.codes/tools/m3u-validator/`;

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const red = paint(31);
const yellow = paint(33);
const blue = paint(36);
const dim = paint(2);
const bold = paint(1);
const SEV = { error: red("error  "), warning: yellow("warning"), info: blue("info   ") };

function parseArgs(argv) {
  const opts = { files: [], json: false, quiet: false, stats: false, checkUrls: false, timeout: 8000, concurrency: 8, ignore: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "-v" || a === "--version") opts.version = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--quiet") opts.quiet = true;
    else if (a === "--stats") opts.stats = true;
    else if (a === "--rules") opts.rules = true;
    else if (a === "--check-urls") opts.checkUrls = true;
    else if (a === "--timeout") opts.timeout = Number(value());
    else if (a === "--concurrency") opts.concurrency = Number(value());
    else if (a === "--ignore") opts.ignore.push(...value().split(",").map((s) => s.trim()).filter(Boolean));
    else if (a.startsWith("--") ) throw new Error(`Unknown option ${a}`);
    else opts.files.push(a);
  }
  for (const code of opts.ignore) if (!RULES[code]) throw new Error(`Unknown rule code "${code}" (see --rules)`);
  if (!(opts.timeout > 0)) throw new Error("--timeout must be a positive number");
  if (!(opts.concurrency >= 1)) throw new Error("--concurrency must be at least 1");
  return opts;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function readInput(src) {
  if (src === "-") return readStdin();
  if (/^https?:\/\//i.test(src)) {
    const res = await fetch(src, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${src}`);
    return res.text();
  }
  return readFile(src, "utf8");
}

async function run(src, opts) {
  const text = await readInput(src);
  const parsed = parse(text);
  const result = validate(parsed, { ignore: opts.ignore });

  if (opts.checkUrls) {
    const checks = await checkUrls(parsed.entries, { timeout: opts.timeout, concurrency: opts.concurrency });
    const dead = new Map(checks.filter((c) => !c.ok).map((c) => [c.url, c]));
    for (const entry of parsed.entries) {
      const c = dead.get(entry.url);
      if (!c) continue;
      result.issues.push({
        code: "stream-unreachable",
        severity: "error",
        message: `Stream did not respond (${c.status ? `HTTP ${c.status}` : c.error}).`,
        line: entry.line,
        entry: entry.title || entry.url,
      });
      result.errorCount++;
    }
    result.issues.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
    result.valid = result.errorCount === 0;
    result.urlChecks = { checked: checks.length, reachable: checks.length - dead.size, unreachable: dead.size };
  }
  if (opts.stats) result.stats = getStats(parsed);
  if (opts.quiet) {
    result.issues = result.issues.filter((i) => i.severity === "error");
  }
  return result;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function printHuman(src, r, opts) {
  const name = src === "-" ? "<stdin>" : src;
  if (r.issues.length) {
    console.log(bold(name));
    const width = String(Math.max(...r.issues.map((i) => i.line ?? 0))).length;
    for (const i of r.issues) {
      const line = String(i.line ?? "").padStart(width);
      console.log(`  ${dim(line)}  ${SEV[i.severity]}  ${i.message}  ${dim(i.code)}`);
    }
  }
  const parts = [plural(r.entryCount, "entry", "entries"), plural(r.errorCount, "error")];
  if (!opts.quiet) parts.push(plural(r.warningCount, "warning"), `${r.infoCount} info`);
  const summary = parts.join(" · ");
  console.log(`${r.valid ? "✔" : red("✖")} ${r.issues.length ? "" : bold(name) + " "}${summary}`);
  if (r.urlChecks) {
    console.log(`  streams: ${r.urlChecks.reachable}/${r.urlChecks.checked} reachable`);
  }
  if (r.stats) {
    const s = r.stats;
    console.log(`  live ${s.live} · vod ${s.vod} · logos ${s.logoCoverage}% · tvg-id ${s.tvgIdCoverage}%`);
    const groups = Object.entries(s.groups).sort((a, b) => b[1] - a[1]);
    console.log(`  groups (${groups.length}): ` + groups.slice(0, 10).map(([g, n]) => `${g} ${n}`).join(", ") + (groups.length > 10 ? ", …" : ""));
  }
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`m3u-validate: ${err.message}\nRun m3u-validate --help for usage.`);
    return 2;
  }

  if (opts.help) {
    console.log(HELP);
    return 0;
  }
  if (opts.version) {
    const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
    console.log(pkg.version);
    return 0;
  }
  if (opts.rules) {
    for (const [code, rule] of Object.entries(RULES)) console.log(`${code.padEnd(24)} ${rule.severity.padEnd(8)} ${rule.description}`);
    return 0;
  }
  if (opts.files.length === 0) {
    if (process.stdin.isTTY) {
      console.log(HELP);
      return 2;
    }
    opts.files.push("-");
  }

  let failed = false;
  const all = [];
  for (const src of opts.files) {
    let result;
    try {
      result = await run(src, opts);
    } catch (err) {
      console.error(`m3u-validate: cannot read ${src}: ${err.code === "ENOENT" ? "file not found" : err.message}`);
      return 2;
    }
    if (!result.valid) failed = true;
    if (opts.json) all.push({ file: src === "-" ? "<stdin>" : src, ...result });
    else printHuman(src, result, opts);
  }

  if (opts.json) console.log(JSON.stringify(all.length === 1 ? all[0] : all, null, 2));
  else if (failed) console.log(dim("\nFix guide: https://m3u.codes/guides/m3u-errors/"));
  return failed ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(err);
    process.exitCode = 2;
  },
);
