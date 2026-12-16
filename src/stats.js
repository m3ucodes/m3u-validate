import { parse } from "./parse.js";

/**
 * Summary numbers for a playlist: groups, logo/EPG coverage, live vs VOD.
 * @param {string | import("../index").ParseResult} input
 * @returns {import("../index").PlaylistStats}
 */
export function getStats(input) {
  const { entries } = typeof input === "string" ? parse(input) : input;
  /** @type {Record<string, number>} */
  const groups = {};
  let withLogo = 0;
  let withTvgId = 0;
  let live = 0;
  let http = 0;
  let https = 0;
  let other = 0;

  for (const e of entries) {
    const g = e.groupTitle || "(no group)";
    groups[g] = (groups[g] ?? 0) + 1;
    if (e.tvgLogo) withLogo++;
    if (e.tvgId) withTvgId++;
    if (e.duration < 0) live++;
    if (/^https:\/\//i.test(e.url)) https++;
    else if (/^http:\/\//i.test(e.url)) http++;
    else other++;
  }

  const pct = (n) => (entries.length ? Math.round((n / entries.length) * 100) : 0);
  return {
    entries: entries.length,
    groups,
    live,
    vod: entries.length - live,
    http,
    https,
    other,
    logoCoverage: pct(withLogo),
    tvgIdCoverage: pct(withTvgId),
  };
}
