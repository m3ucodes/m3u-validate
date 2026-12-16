import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, parseExtinf, serialize } from "../src/index.js";

const SAMPLE = `#EXTM3U x-tvg-url="https://epg.example/guide.xml"
#EXTINF:-1 tvg-id="bbc1.uk" tvg-name="BBC One" tvg-logo="https://x/bbc.png" group-title="UK, News",BBC One HD
#EXTVLCOPT:http-user-agent=VLC
https://example.com/bbc1.m3u8
#EXTINF:5400 group-title="Movies",Inception, Part 1
https://example.com/vod/inception.mp4
#EXTGRP:Radio
#EXTINF:-1,Radio One
http://example.com/radio1.mp3
`;

test("parses header attributes and entries", () => {
  const p = parse(SAMPLE);
  assert.equal(p.header?.startsWith("#EXTM3U"), true);
  assert.equal(p.attributes["x-tvg-url"], "https://epg.example/guide.xml");
  assert.equal(p.entries.length, 3);
});

test("keeps commas inside quoted attributes and titles", () => {
  const [bbc, movie] = parse(SAMPLE).entries;
  assert.equal(bbc.title, "BBC One HD");
  assert.equal(bbc.groupTitle, "UK, News");
  assert.equal(movie.title, "Inception, Part 1");
  assert.equal(movie.duration, 5400);
});

test("reads all attributes, options and #EXTGRP", () => {
  const [bbc, , radio] = parse(SAMPLE).entries;
  assert.equal(bbc.tvgId, "bbc1.uk");
  assert.equal(bbc.tvgLogo, "https://x/bbc.png");
  assert.deepEqual(bbc.options, ["#EXTVLCOPT:http-user-agent=VLC"]);
  assert.equal(bbc.extinfLine, 2);
  assert.equal(bbc.line, 4);
  assert.equal(radio.groupTitle, "Radio");
  assert.deepEqual(radio.options, []);
});

test("bare URLs get a filename title", () => {
  const p = parse("#EXTM3U\nhttps://example.com/path/song.mp3\nC:\\Music\\track.flac\n");
  assert.equal(p.entries[0].title, "song.mp3");
  assert.equal(p.entries[1].title, "track.flac");
  assert.equal(p.entries[0].extinf, null);
});

test("handles BOM, CRLF and HLS manifests", () => {
  const p = parse("﻿#EXTM3U\r\n#EXTINF:-1,A\r\nhttp://a/1\r\n");
  assert.equal(p.hasBom, true);
  assert.equal(p.entries[0].url, "http://a/1");
  assert.equal(parse("#EXTM3U\n#EXT-X-TARGETDURATION:6\nseg1.ts\n").isHls, true);
});

test("records #EXTINF lines with no URL", () => {
  const p = parse("#EXTM3U\n#EXTINF:-1,A\n#EXTINF:-1,B\nhttp://b\n#EXTINF:-1,C\n");
  assert.deepEqual(p.orphanExtinfLines, [2, 5]);
  assert.equal(p.entries.length, 1);
});

test("parseExtinf flags syntax problems", () => {
  assert.equal(parseExtinf('#EXTINF:-1 tvg-id="x" BBC').missingComma, true);
  assert.equal(parseExtinf('#EXTINF:-1 tvg-id="x,BBC').unclosedQuote, true);
  assert.equal(parseExtinf("#EXTINF:abc,BBC").durationValid, false);
  assert.equal(parseExtinf("#EXTINF:-1 tvg-id=“x”,BBC").smartQuotes, true);
  assert.deepEqual(parseExtinf("#EXTINF:-1 tvg-id='a' catchup=default,T").attributes, { "tvg-id": "a", catchup: "default" });
});

test("serialize round-trips", () => {
  const p = parse(SAMPLE);
  const again = parse(serialize(p));
  assert.equal(again.attributes["x-tvg-url"], p.attributes["x-tvg-url"]);
  assert.deepEqual(
    again.entries.map((e) => [e.title, e.url, e.duration, e.groupTitle, e.options]),
    p.entries.map((e) => [e.title, e.url, e.duration, e.groupTitle, e.options]),
  );
});
