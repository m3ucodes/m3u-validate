export type Severity = "error" | "warning" | "info";

export type RuleCode =
  | "empty-playlist"
  | "extinf-missing-comma"
  | "extinf-invalid-duration"
  | "extinf-unclosed-quote"
  | "extinf-without-url"
  | "smart-quotes"
  | "url-whitespace"
  | "url-invalid"
  | "missing-header"
  | "header-not-first"
  | "duplicate-header"
  | "missing-title"
  | "duplicate-url"
  | "no-extinf"
  | "insecure-http"
  | "utf8-bom"
  | "hls-media-playlist";

export interface Entry {
  /** Display name (text after the first unquoted comma in #EXTINF). */
  title: string;
  /** Stream URL or file path. */
  url: string;
  /** Duration in seconds; -1 for live streams. */
  duration: number;
  /** Every key="value" attribute on the #EXTINF line, keys lower-cased. */
  attributes: Record<string, string>;
  tvgId: string;
  tvgName: string;
  tvgLogo: string;
  /** group-title attribute, or the #EXTGRP value. */
  groupTitle: string;
  /** #EXTVLCOPT and #KODIPROP lines that belong to this entry. */
  options: string[];
  /** Raw #EXTINF line, or null for a bare URL. */
  extinf: string | null;
  /** 1-based line number of the #EXTINF line. */
  extinfLine: number | null;
  /** 1-based line number of the URL. */
  line: number;
}

export interface ParseResult {
  /** The #EXTM3U line, or null when missing. */
  header: string | null;
  headerLine: number | null;
  /** First non-empty line number. */
  firstLine: number | null;
  /** Attributes on the #EXTM3U line, e.g. url-tvg / x-tvg-url. */
  attributes: Record<string, string>;
  duplicateHeaderLines: number[];
  entries: Entry[];
  /** #EXTINF lines that never got a URL. */
  orphanExtinfLines: number[];
  /** True when the file contains #EXT-X- (HLS) tags. */
  isHls: boolean;
  hasBom: boolean;
  lineCount: number;
}

export interface ExtinfInfo {
  duration: number;
  durationValid: boolean;
  title: string;
  attributes: Record<string, string>;
  missingComma: boolean;
  unclosedQuote: boolean;
  smartQuotes: boolean;
}

export interface Issue {
  code: RuleCode | "stream-unreachable";
  severity: Severity;
  message: string;
  /** 1-based line number. */
  line?: number;
  /** Title or URL of the entry the issue belongs to. */
  entry?: string;
}

export interface ValidationResult {
  valid: boolean;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  entryCount: number;
  issues: Issue[];
}

export interface ValidateOptions {
  /** Rule codes to skip. */
  ignore?: RuleCode[];
}

export interface PlaylistStats {
  entries: number;
  /** Entry count per group-title ("(no group)" for none). */
  groups: Record<string, number>;
  live: number;
  vod: number;
  http: number;
  https: number;
  /** Local paths and other schemes (rtmp, udp, ...). */
  other: number;
  /** Percent of entries with tvg-logo. */
  logoCoverage: number;
  /** Percent of entries with tvg-id. */
  tvgIdCoverage: number;
}

export interface UrlCheck {
  url: string;
  ok: boolean;
  status: number | null;
  error?: string;
}

export interface CheckUrlsOptions {
  /** Parallel requests (default 8). */
  concurrency?: number;
  /** Per-request timeout in ms (default 8000). */
  timeout?: number;
  /** Custom fetch implementation (defaults to globalThis.fetch). */
  fetch?: typeof globalThis.fetch;
  /** Called as each URL finishes. */
  onResult?: (result: UrlCheck) => void;
}

export const RULES: Record<RuleCode, { severity: Severity; description: string }>;

export function parse(text: string): ParseResult;
export function parseAttributes(text: string): Record<string, string>;
export function parseExtinf(line: string): ExtinfInfo;
export function validate(input: string | ParseResult, options?: ValidateOptions): ValidationResult;
export function getStats(input: string | ParseResult): PlaylistStats;
export function serialize(input: Entry[] | ParseResult, options?: { attributes?: Record<string, string> }): string;
export function checkUrls(entries: Array<{ url: string }> | string[], options?: CheckUrlsOptions): Promise<UrlCheck[]>;
