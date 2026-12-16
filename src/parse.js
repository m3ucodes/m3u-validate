/**
 * M3U / M3U8 playlist parser. Zero dependencies, works in Node and browsers.
 * https://m3u.codes/guides/m3u-format/
 */

const ATTR_RE = /([A-Za-z0-9_:.-]+)=(?:"([^"]*)"|'([^']*)'|([^\s,"']+))/g;
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * Parse `key="value"` pairs (double, single or unquoted values).
 * Keys are lower-cased; the first occurrence of a key wins.
 * @param {string} text
 * @returns {Record<string, string>}
 */
export function parseAttributes(text) {
  /** @type {Record<string, string>} */
  const attrs = {};
  for (const m of String(text).matchAll(ATTR_RE)) {
    const key = m[1].toLowerCase();
    if (!(key in attrs)) attrs[key] = (m[2] ?? m[3] ?? m[4] ?? "").trim();
  }
  return attrs;
}

/** Index of the first comma that is not inside double quotes, or -1. */
function findTitleComma(body) {
  let inQuote = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '"') inQuote = !inQuote;
    else if (ch === "," && !inQuote) return i;
  }
  return -1;
}

/**
 * Parse one `#EXTINF:` line.
 * @param {string} line
 */
export function parseExtinf(line) {
  const body = line.replace(/^#EXTINF:?/i, "");
  const quoteCount = (body.match(/"/g) || []).length;
  const unclosedQuote = quoteCount % 2 === 1;

  let idx = findTitleComma(body);
  // An unclosed quote hides every comma; fall back to the last one.
  if (idx === -1 && unclosedQuote) idx = body.lastIndexOf(",");

  const missingComma = idx === -1;
  const head = missingComma ? body : body.slice(0, idx);
  const title = missingComma ? "" : body.slice(idx + 1).trim();

  const durMatch = head.match(/^\s*(-?\d+(?:\.\d+)?)/);
  const durationValid = Boolean(durMatch);
  const duration = durMatch ? parseFloat(durMatch[1]) : -1;
  const attributes = parseAttributes(durMatch ? head.slice(durMatch[0].length) : head);

  return {
    duration,
    durationValid,
    title,
    attributes,
    missingComma,
    unclosedQuote,
    smartQuotes: /[“”„″]/.test(line),
  };
}

/**
 * Parse an M3U or M3U8 playlist.
 * @param {string} input playlist text
 * @returns {import("../index").ParseResult}
 */
export function parse(input) {
  let text = String(input ?? "");
  const hasBom = text.charCodeAt(0) === 0xfeff;
  if (hasBom) text = text.slice(1);

  const lines = text.split(/\r\n|\r|\n/);
  /** @type {import("../index").ParseResult} */
  const result = {
    header: null,
    headerLine: null,
    firstLine: null,
    attributes: {},
    duplicateHeaderLines: [],
    entries: [],
    orphanExtinfLines: [],
    isHls: false,
    hasBom,
    lineCount: lines.length,
  };

  let pending = null; // parsed #EXTINF waiting for its URL
  let options = []; // #EXTVLCOPT / #KODIPROP lines waiting for a URL
  let group = ""; // #EXTGRP waiting for a URL

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const lineNo = i + 1;
    if (!line) continue;
    if (result.firstLine === null) result.firstLine = lineNo;
    const upper = line.toUpperCase();

    if (upper.startsWith("#EXTM3U")) {
      if (result.header === null) {
        result.header = line;
        result.headerLine = lineNo;
        result.attributes = parseAttributes(line.slice(7));
      } else {
        result.duplicateHeaderLines.push(lineNo);
      }
      continue;
    }
    if (upper.startsWith("#EXT-X-")) {
      result.isHls = true;
      continue;
    }
    if (upper.startsWith("#EXTINF")) {
      if (pending) result.orphanExtinfLines.push(pending.line);
      pending = { ...parseExtinf(line), raw: line, line: lineNo };
      continue;
    }
    if (upper.startsWith("#EXTGRP:")) {
      group = line.slice(8).trim();
      continue;
    }
    if (upper.startsWith("#EXTVLCOPT:") || upper.startsWith("#KODIPROP:")) {
      options.push(line);
      continue;
    }
    if (line.startsWith("#")) continue; // comments and unknown tags

    // Anything else is a stream URL or file path.
    const attrs = pending ? pending.attributes : {};
    const fallbackTitle = line.split(/[\\/]/).filter(Boolean).pop() ?? line;
    result.entries.push({
      title: pending ? pending.title : fallbackTitle,
      url: line,
      duration: pending ? pending.duration : -1,
      attributes: attrs,
      tvgId: attrs["tvg-id"] ?? "",
      tvgName: attrs["tvg-name"] ?? "",
      tvgLogo: attrs["tvg-logo"] ?? "",
      groupTitle: attrs["group-title"] || group,
      options,
      extinf: pending ? pending.raw : null,
      extinfLine: pending ? pending.line : null,
      line: lineNo,
    });
    pending = null;
    options = [];
    group = "";
  }

  if (pending) result.orphanExtinfLines.push(pending.line);
  return result;
}

/** True when `url` looks like a remote URL (has a scheme). */
export function hasScheme(url) {
  return SCHEME_RE.test(url);
}
