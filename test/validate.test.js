import { test } from "node:test";
import assert from "node:assert/strict";
import { validate, getStats, checkUrls, RULES } from "../src/index.js";

const codes = (text, opts) => validate(text, opts).issues.map((i) => i.code);

test("a clean playlist is valid with no issues", () => {
  const r = validate('#EXTM3U\n#EXTINF:-1 tvg-id="a" group-title="News",A\nhttps://a.example/1.m3u8\n');
  assert.equal(r.valid, true);
  assert.equal(r.entryCount, 1);
  assert.deepEqual(r.issues, []);
});

const cases = [
  ["empty-playlist", "#EXTM3U\n# just a comment\n"],
  ["extinf-missing-comma", "#EXTM3U\n#EXTINF:-1 tvg-id=\"a\" A\nhttps://a/1\n"],
  ["extinf-invalid-duration", "#EXTM3U\n#EXTINF:live,A\nhttps://a/1\n"],
  ["extinf-unclosed-quote", "#EXTM3U\n#EXTINF:-1 tvg-id=\"a,A\nhttps://a/1\n"],
  ["extinf-without-url", "#EXTM3U\n#EXTINF:-1,A\n"],
  ["smart-quotes", "#EXTM3U\n#EXTINF:-1 tvg-id=“a”,A\nhttps://a/1\n"],
  ["url-whitespace", "#EXTM3U\n#EXTINF:-1,A\nhttps://a/my stream.m3u8\n"],
  ["url-invalid", "#EXTM3U\n#EXTINF:-1,A\nhttp://exa[mple/1\n"],
  ["missing-header", "#EXTINF:-1,A\nhttps://a/1\n"],
  ["header-not-first", "# comment\n#EXTM3U\n#EXTINF:-1,A\nhttps://a/1\n"],
  ["duplicate-header", "#EXTM3U\n#EXTINF:-1,A\nhttps://a/1\n#EXTM3U\n#EXTINF:-1,B\nhttps://a/2\n"],
  ["missing-title", "#EXTM3U\n#EXTINF:-1,\nhttps://a/1\n"],
  ["duplicate-url", "#EXTM3U\n#EXTINF:-1,A\nhttps://a/1\n#EXTINF:-1,B\nHTTPS://A/1\n"],
  ["no-extinf", "#EXTM3U\nhttps://a/1\n"],
  ["insecure-http", "#EXTM3U\n#EXTINF:-1,A\nhttp://a/1\n"],
  ["utf8-bom", "﻿#EXTM3U\n#EXTINF:-1,A\nhttps://a/1\n"],
  ["hls-media-playlist", "#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.0,\nseg1.ts\n"],
];

for (const [code, text] of cases) {
  test(`rule ${code}`, () => {
    const r = validate(text);
    const issue = r.issues.find((i) => i.code === code);
    assert.ok(issue, `expected ${code}, got ${r.issues.map((i) => i.code).join(", ")}`);
    assert.equal(issue.severity, RULES[code].severity);
    assert.equal(typeof issue.line, "number");
    assert.equal(r.valid, !r.issues.some((i) => i.severity === "error"));
  });
}

test("every rule has a test case", () => {
  assert.deepEqual(new Set(cases.map(([c]) => c)), new Set(Object.keys(RULES)));
});

test("issues point at the right line", () => {
  const r = validate("#EXTM3U\n\n#EXTINF:-1 A\nhttps://a/1\n#EXTINF:-1,B\nhttps://a/1\n");
  assert.equal(r.issues.find((i) => i.code === "extinf-missing-comma").line, 3);
  assert.equal(r.issues.find((i) => i.code === "duplicate-url").line, 6);
});

test("ignore skips rules", () => {
  const text = "#EXTINF:-1,A\nhttp://a/1\n";
  assert.deepEqual(codes(text).sort(), ["insecure-http", "missing-header"]);
  assert.deepEqual(codes(text, { ignore: ["insecure-http", "missing-header"] }), []);
});

test("HLS manifests are not reported as empty or broken", () => {
  const r = validate("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.0,\nseg1.ts\n#EXT-X-ENDLIST\n");
  assert.equal(r.valid, true);
});

test("getStats counts groups and coverage", () => {
  const s = getStats(
    '#EXTM3U\n#EXTINF:-1 tvg-id="a" tvg-logo="l" group-title="News",A\nhttps://a/1\n#EXTINF:120 group-title="News",B\nhttp://a/2\n#EXTINF:-1,C\n/local/c.ts\n',
  );
  assert.deepEqual(s.groups, { News: 2, "(no group)": 1 });
  assert.equal(s.live, 2);
  assert.equal(s.vod, 1);
  assert.equal(s.https, 1);
  assert.equal(s.http, 1);
  assert.equal(s.other, 1);
  assert.equal(s.logoCoverage, 33);
  assert.equal(getStats("").logoCoverage, 0);
});

test("checkUrls uses HEAD, falls back to GET, dedupes and skips non-http", async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push(`${init.method} ${url}`);
    if (url.includes("nohead")) return { status: init.method === "HEAD" ? 405 : 206 };
    if (url.includes("cdn404")) return { status: init.method === "HEAD" ? 404 : 200 };
    if (url.includes("dead")) return { status: 404 };
    if (url.includes("down")) throw Object.assign(new Error("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    return { status: 200 };
  };
  const results = await checkUrls(
    ["https://a/ok", "https://a/ok", "https://a/nohead", "https://a/cdn404", "https://a/dead", "https://a/down", "/local/file.ts", "udp://239.0.0.1:1234"],
    { fetch: fakeFetch, concurrency: 2 },
  );
  const byUrl = Object.fromEntries(results.map((r) => [r.url, r]));
  assert.equal(results.length, 5);
  assert.equal(byUrl["https://a/cdn404"].ok, true);
  assert.ok(calls.includes("GET https://a/dead"));
  assert.equal(byUrl["https://a/ok"].ok, true);
  assert.equal(byUrl["https://a/nohead"].status, 206);
  assert.equal(byUrl["https://a/dead"].ok, false);
  assert.equal(byUrl["https://a/down"].error, "ECONNREFUSED");
  assert.ok(calls.includes("GET https://a/nohead"));
  assert.equal(calls.filter((c) => c.endsWith("/ok")).length, 1);
});
