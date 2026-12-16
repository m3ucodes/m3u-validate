/**
 * Check which stream URLs respond. Only http(s) URLs are checked; duplicates once.
 * Sends a HEAD request; if that fails, confirms with a 1-byte ranged GET,
 * because many stream servers reject HEAD.
 * @param {Array<{ url: string }> | string[]} entries
 * @param {import("../index").CheckUrlsOptions} [options]
 * @returns {Promise<import("../index").UrlCheck[]>}
 */
export async function checkUrls(entries, options = {}) {
  const { concurrency = 8, timeout = 8000, fetch: fetchImpl = globalThis.fetch, onResult } = options;
  if (typeof fetchImpl !== "function") throw new Error("checkUrls needs fetch (Node 18+ or pass options.fetch)");

  const urls = [...new Set(entries.map((e) => (typeof e === "string" ? e : e.url)))].filter((u) =>
    /^https?:\/\//i.test(u),
  );
  /** @type {import("../index").UrlCheck[]} */
  const results = new Array(urls.length);
  let next = 0;

  const request = async (url, method, headers) => {
    const res = await fetchImpl(url, { method, headers, redirect: "follow", signal: AbortSignal.timeout(timeout) });
    try {
      await res.body?.cancel();
    } catch {
      /* body already consumed or not cancellable */
    }
    return res.status;
  };

  const checkOne = async (url) => {
    try {
      let status = await request(url, "HEAD");
      // Many streaming CDNs answer HEAD with 404/405/403 even when GET works,
      // so only trust a failure that GET confirms.
      if (status >= 400) status = await request(url, "GET", { Range: "bytes=0-0" });
      return { url, ok: status < 400, status };
    } catch (err) {
      const reason = err?.name === "TimeoutError" ? `timeout after ${timeout} ms` : err?.cause?.code || err?.message || String(err);
      return { url, ok: false, status: null, error: reason };
    }
  };

  const worker = async () => {
    while (next < urls.length) {
      const i = next++;
      results[i] = await checkOne(urls[i]);
      onResult?.(results[i]);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
  return results;
}
