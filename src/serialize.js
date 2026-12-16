/**
 * Write entries back out as an extended M3U playlist.
 * @param {import("../index").Entry[] | import("../index").ParseResult} input
 * @param {{ attributes?: Record<string, string> }} [options] attributes for the #EXTM3U header line
 * @returns {string}
 */
export function serialize(input, options = {}) {
  const entries = Array.isArray(input) ? input : input.entries;
  const headerAttrs = options.attributes ?? (Array.isArray(input) ? {} : input.attributes);
  const fmt = (attrs) =>
    Object.entries(attrs ?? {})
      .filter(([, v]) => v !== undefined && v !== null)
      .map(([k, v]) => `${k}="${String(v).replace(/"/g, "'")}"`)
      .join(" ");

  const head = fmt(headerAttrs);
  const lines = [head ? `#EXTM3U ${head}` : "#EXTM3U"];

  for (const e of entries) {
    const attrs = { ...e.attributes };
    // Keep the convenience fields authoritative if someone edited them.
    if (e.tvgId) attrs["tvg-id"] = e.tvgId;
    if (e.tvgName) attrs["tvg-name"] = e.tvgName;
    if (e.tvgLogo) attrs["tvg-logo"] = e.tvgLogo;
    if (e.groupTitle) attrs["group-title"] = e.groupTitle;
    const a = fmt(attrs);
    lines.push(`#EXTINF:${e.duration ?? -1}${a ? " " + a : ""},${e.title ?? ""}`);
    for (const opt of e.options ?? []) lines.push(opt);
    lines.push(e.url);
  }
  return lines.join("\n") + "\n";
}
