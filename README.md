# m3u-validate

Parse and validate **M3U / M3U8 IPTV playlists** from Node or the command line.
It catches the mistakes that make players reject a playlist or skip channels:
a missing `#EXTM3U` header, broken `#EXTINF` lines, curly quotes, spaces in URLs,
duplicates and dead streams.

- Zero dependencies, 12 KB
- Correct `#EXTINF` parsing: commas inside quoted attributes and titles like `Inception, Part 1` work
- Reads every attribute (`tvg-id`, `tvg-logo`, `group-title`, `catchup`, …), plus `#EXTGRP`, `#EXTVLCOPT` and `#KODIPROP`
- Stable rule codes you can ignore one by one
- Optional dead-stream check (`--check-urls`)

Prefer a browser? The same checks run in the free online
[M3U Validator](https://m3u.codes/tools/m3u-validator/) at m3u.codes.

## Install

```sh
npm install github:m3ucodes/m3u-validate        # library
npx github:m3ucodes/m3u-validate playlist.m3u   # CLI, no install
```

Node 18 or newer. The package is ESM (`import`).

## CLI

```sh
m3u-validate playlist.m3u
m3u-validate https://example.com/list.m3u --check-urls
cat playlist.m3u | m3u-validate --json
m3u-validate *.m3u --quiet --ignore insecure-http,no-extinf
```

```
playlist.m3u
  1  error    #EXTINF is missing the comma before the display title.  extinf-missing-comma
  1  warning  Missing #EXTM3U header on line 1. Many IPTV players refuse the file without it.  missing-header
  3  error    Curly quotes found. Replace “ ” with straight quotes (").  smart-quotes
  6  warning  Duplicate stream URL (first seen on line 2).  duplicate-url
✖ 3 entries · 2 errors · 2 warnings · 0 info
```

| Option | What it does |
| --- | --- |
| `--json` | Machine-readable output |
| `--quiet` | Errors only |
| `--stats` | Groups, live vs VOD, logo and `tvg-id` coverage |
| `--check-urls` | Check that every http(s) stream responds (`--timeout`, `--concurrency`) |
| `--ignore <codes>` | Skip rules, comma-separated |
| `--rules` | List every rule code |

Exit code `0` = valid, `1` = errors found, `2` = bad usage or unreadable input,
so it works as a CI step for playlist repositories.

## API

```js
import { parse, validate, getStats, serialize, checkUrls } from "m3u-validate";

const text = await fs.promises.readFile("playlist.m3u", "utf8");

const result = validate(text, { ignore: ["insecure-http"] });
// { valid, errorCount, warningCount, infoCount, entryCount, issues: [{ code, severity, message, line, entry }] }

const playlist = parse(text);
playlist.entries[0];
// { title, url, duration, attributes, tvgId, tvgName, tvgLogo, groupTitle, options, extinf, extinfLine, line }
playlist.attributes["x-tvg-url"]; // EPG URL from the #EXTM3U line

getStats(playlist);           // { entries, groups, live, vod, logoCoverage, tvgIdCoverage, ... }
serialize(playlist);          // back to M3U text
await checkUrls(playlist.entries, { concurrency: 8, timeout: 8000 }); // [{ url, ok, status, error? }]
```

TypeScript types are included.

## Rules

| Code | Severity | Problem |
| --- | --- | --- |
| `empty-playlist` | error | No stream entries |
| `extinf-missing-comma` | error | No comma before the display title |
| `extinf-invalid-duration` | error | Duration is not a number (use `-1` for live) |
| `extinf-unclosed-quote` | error | An attribute value has no closing quote |
| `extinf-without-url` | error | `#EXTINF` not followed by a URL |
| `smart-quotes` | error | Curly quotes instead of `"` |
| `url-whitespace` | error | Spaces in the stream URL |
| `url-invalid` | error | URL cannot be parsed |
| `missing-header` | warning | No `#EXTM3U` header |
| `header-not-first` | warning | `#EXTM3U` not on the first line |
| `duplicate-header` | warning | `#EXTM3U` repeated (merged files) |
| `missing-title` | warning | Empty display title |
| `duplicate-url` | warning | Same stream twice |
| `no-extinf` | info | Bare URL with no name or logo |
| `insecure-http` | info | `http://` stream |
| `utf8-bom` | info | File starts with a byte order mark |
| `hls-media-playlist` | info | File is an HLS stream manifest, not a channel list |

With `--check-urls` the CLI also reports `stream-unreachable` (error).

## Learn the format

- [M3U file format: syntax, tags and examples](https://m3u.codes/guides/m3u-format/)
- [#EXTINF explained](https://m3u.codes/guides/extinf-explained/)
- [Common M3U errors and how to fix them](https://m3u.codes/guides/m3u-errors/)

## License

MIT © [M3U.codes](https://m3u.codes)
