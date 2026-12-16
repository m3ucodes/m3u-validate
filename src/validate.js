import { parse, parseExtinf, hasScheme } from "./parse.js";

/**
 * Every check the validator runs. Codes are stable and can be passed to
 * `options.ignore` or the CLI `--ignore` flag.
 * @type {Record<string, { severity: "error" | "warning" | "info", description: string }>}
 */
export const RULES = {
  "empty-playlist": { severity: "error", description: "The file has no stream entries." },
  "extinf-missing-comma": { severity: "error", description: "#EXTINF has no comma before the display title." },
  "extinf-invalid-duration": { severity: "error", description: "#EXTINF duration is not a number (use -1 for live streams)." },
  "extinf-unclosed-quote": { severity: "error", description: "An attribute value in #EXTINF is missing its closing quote." },
  "extinf-without-url": { severity: "error", description: "#EXTINF is not followed by a stream URL." },
  "smart-quotes": { severity: "error", description: "Curly quotes (“ ”) are used instead of straight quotes (\")." },
  "url-whitespace": { severity: "error", description: "The stream URL contains spaces." },
  "url-invalid": { severity: "error", description: "The stream URL cannot be parsed." },
  "missing-header": { severity: "warning", description: "The file does not start with #EXTM3U." },
  "header-not-first": { severity: "warning", description: "#EXTM3U is present but not on the first line." },
  "duplicate-header": { severity: "warning", description: "#EXTM3U appears more than once." },
  "missing-title": { severity: "warning", description: "#EXTINF has an empty display title." },
  "duplicate-url": { severity: "warning", description: "The same stream URL appears more than once." },
  "no-extinf": { severity: "info", description: "Entry has no #EXTINF line, so players show no name or logo." },
  "insecure-http": { severity: "info", description: "Stream uses http:// (some devices block insecure streams)." },
  "utf8-bom": { severity: "info", description: "File starts with a UTF-8 byte order mark." },
  "hls-media-playlist": { severity: "info", description: "File is an HLS stream manifest (#EXT-X- tags), not a channel list." },
};

const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 };

/**
 * Validate an M3U playlist.
 * @param {string | import("../index").ParseResult} input playlist text, or the result of `parse()`
 * @param {import("../index").ValidateOptions} [options]
 * @returns {import("../index").ValidationResult}
 */
export function validate(input, options = {}) {
  const parsed = typeof input === "string" ? parse(input) : input;
  const ignore = new Set(options.ignore ?? []);
  /** @type {import("../index").Issue[]} */
  const issues = [];

  const add = (code, message, line, extra = {}) => {
    if (ignore.has(code)) return;
    const rule = RULES[code];
    issues.push({ code, severity: rule.severity, message: message ?? rule.description, line, ...extra });
  };

  // ── File-level checks ──────────────────────────────────────────────────────
  if (parsed.hasBom) add("utf8-bom", undefined, 1);
  if (parsed.isHls) {
    add(
      "hls-media-playlist",
      "This is an HLS stream manifest (#EXT-X- tags), not a channel list. Load its URL as a single stream instead.",
      parsed.firstLine ?? 1,
    );
  }
  if (parsed.header === null) {
    add("missing-header", "Missing #EXTM3U header on line 1. Many IPTV players refuse the file without it.", parsed.firstLine ?? 1);
  } else if (parsed.headerLine !== parsed.firstLine) {
    add("header-not-first", "#EXTM3U must be the first line of the file.", parsed.headerLine);
  }
  for (const line of parsed.duplicateHeaderLines) {
    add("duplicate-header", "#EXTM3U appears again here. Merged playlists should keep only the first one.", line);
  }
  if (parsed.entries.length === 0 && !parsed.isHls) {
    add("empty-playlist", "No stream entries found. The file is empty or only contains comments.", parsed.firstLine ?? 1);
  }
  for (const line of parsed.orphanExtinfLines) {
    add("extinf-without-url", "#EXTINF is not followed by a stream URL, so this channel is skipped.", line);
  }

  // ── Entry-level checks ─────────────────────────────────────────────────────
  /** @type {Map<string, number>} */
  const seenUrls = new Map();

  for (const entry of parsed.entries) {
    const name = entry.title || entry.url;

    if (entry.extinf) {
      const ext = parseExtinf(entry.extinf);
      const at = entry.extinfLine ?? entry.line;
      if (ext.smartQuotes) {
        add("smart-quotes", "Curly quotes found. Replace “ ” with straight quotes (\").", at, { entry: name });
      }
      if (ext.unclosedQuote) {
        add("extinf-unclosed-quote", "An attribute value is missing its closing quote (\").", at, { entry: name });
      }
      if (ext.missingComma) {
        add("extinf-missing-comma", "#EXTINF is missing the comma before the display title.", at, { entry: name });
      } else if (!ext.title) {
        add("missing-title", "Empty display title after the comma in #EXTINF.", at, { entry: name });
      }
      if (!ext.durationValid) {
        add("extinf-invalid-duration", "#EXTINF must start with a duration, e.g. #EXTINF:-1 for live streams.", at, { entry: name });
      }
    } else if (parsed.header !== null) {
      add("no-extinf", undefined, entry.line, { entry: name });
    }

    if (/\s/.test(entry.url)) {
      add("url-whitespace", "Stream URL contains spaces. Encode them as %20 or remove them.", entry.line, { entry: name });
    } else if (hasScheme(entry.url)) {
      try {
        new URL(entry.url);
      } catch {
        add("url-invalid", "Stream URL cannot be parsed.", entry.line, { entry: name });
      }
    }

    if (/^http:\/\//i.test(entry.url)) {
      add("insecure-http", undefined, entry.line, { entry: name });
    }

    const key = entry.url.trim().toLowerCase();
    const first = seenUrls.get(key);
    if (first !== undefined) {
      add("duplicate-url", `Duplicate stream URL (first seen on line ${first}).`, entry.line, { entry: name });
    } else {
      seenUrls.set(key, entry.line);
    }
  }

  issues.sort((a, b) => (a.line ?? 0) - (b.line ?? 0) || SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  for (const issue of issues) {
    if (issue.severity === "error") errorCount++;
    else if (issue.severity === "warning") warningCount++;
    else infoCount++;
  }

  return { valid: errorCount === 0, errorCount, warningCount, infoCount, entryCount: parsed.entries.length, issues };
}
