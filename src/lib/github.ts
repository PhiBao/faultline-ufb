// GitHub PR ingest: metadata, unified diff, changed-file contents, runner
// detection, and the truncation policy (DECISIONS D6). Server-side only.
// Unauthenticated fallback works (60 req/hr per IP); GITHUB_TOKEN raises it.
//
// Uses plain fetch against the GitHub REST API (3 endpoints) instead of
// octokit — the current octokit release ships a dependency with broken
// package exports (recorded in AGENTS-PLAN/DECISIONS.md D21).

export class GithubError extends Error {
  code: "not_found" | "too_large" | "rate_limited" | "unsupported" | "fetch_failed";
  constructor(code: GithubError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

export interface PrFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string; // per-file diff hunks (from the files endpoint)
  content?: string; // full file content at head, size-capped
  baseContent?: string; // full file content at base, size-capped
}

export interface PrContext {
  owner: string;
  repo: string; // full owner/name
  prNumber: number;
  title: string;
  body: string;
  author: string;
  headSha: string;
  baseSha: string;
  files: PrFile[];
  totalFiles: number;
  totalDiffLines: number;
  truncated: boolean;
  runner: "vitest" | "jest" | "node:test" | null;
  testScript: string | null;
}

// Truncation policy (D6)
export const MAX_FILES = 30;
export const MAX_DIFF_LINES = 1500;
export const MAX_FILE_CONTENT_CHARS = 40_000;
export const MAX_TOTAL_CONTENT_CHARS = 120_000;

const API = "https://api.github.com";

function headers(raw: boolean): Record<string, string> {
  const h: Record<string, string> = {
    Accept: raw ? "application/vnd.github.raw" : "application/vnd.github+json",
    "User-Agent": "faultline",
  };
  if (process.env.GITHUB_TOKEN) h.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return h;
}

async function gh<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, { headers: headers(false), signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    throw new GithubError("fetch_failed", `network error: ${(e as Error).message}`);
  }
  if (res.status === 404) throw new GithubError("not_found", "not found (or private)");
  if (res.status === 403 || res.status === 429) {
    const remaining = res.headers.get("x-ratelimit-remaining");
    throw new GithubError(
      "rate_limited",
      remaining === "0"
        ? "GitHub rate limit reached — retry in a few minutes"
        : `GitHub refused the request (${res.status})`,
    );
  }
  if (!res.ok) {
    throw new GithubError("fetch_failed", `GitHub ${res.status} on ${path}`);
  }
  return (await res.json()) as T;
}

/**
 * Raw file content from raw.githubusercontent.com — no GitHub API quota used.
 * (Contents API costs 1 call per file; raw costs zero.)
 */
async function rawFile(owner: string, repo: string, path: string, ref: string): Promise<string | null> {
  try {
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    const res = await fetch(
      `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${encoded}`,
      { headers: { "User-Agent": "faultline" }, signal: AbortSignal.timeout(20_000) },
    );
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

interface GhPull {
  title?: string;
  body?: string | null;
  changed_files?: number;
  head: { sha: string; repo?: { full_name?: string } | null };
  base: { sha: string };
  user?: { login?: string };
  state?: string;
}

interface GhPullFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
}

export async function fetchPrContext(
  owner: string,
  repoName: string,
  prNumber: number,
): Promise<PrContext> {
  const pr = await gh<GhPull>(`/repos/${owner}/${repoName}/pulls/${prNumber}`).catch(
    (e) => {
      if (e instanceof GithubError) throw e;
      throw new GithubError("fetch_failed", String(e));
    },
  );

  // GitHub-side guard: absurdly large PRs are unsupported outright.
  if ((pr.changed_files ?? 0) > 500) {
    throw new GithubError(
      "too_large",
      `PR changes ${pr.changed_files} files — above the supported ceiling (500)`,
    );
  }

  // Paginate the files list.
  const rawFiles: GhPullFile[] = [];
  for (let page = 1; page <= 10; page++) {
    const batch = await gh<GhPullFile[]>(
      `/repos/${owner}/${repoName}/pulls/${prNumber}/files?per_page=100&page=${page}`,
    );
    rawFiles.push(...batch);
    if (batch.length < 100) break;
  }

  // Binary/renamed-only files can't be attacked textually.
  const textual = rawFiles.filter(
    (f) =>
      typeof f.patch === "string" &&
      /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/.test(f.filename),
  );
  if (textual.length === 0) {
    throw new GithubError(
      "unsupported",
      "no textual code changes in this PR (JS/TS files with diff hunks)",
    );
  }

  const totalDiffLines = textual.reduce((a, f) => a + f.additions + f.deletions, 0);
  const truncatedFiles = textual.length > MAX_FILES || totalDiffLines > MAX_DIFF_LINES;

  const selected = selectChangedFiles(textual, MAX_FILES, MAX_DIFF_LINES);

  // Fetch full content for each selected file at head AND base (the model
  // needs the old behavior to write regression attacks), size-capped.
  const files: PrFile[] = [];
  let totalContent = 0;
  for (const f of selected) {
    const [headRaw, baseRaw] = await Promise.all([
      rawFile(owner, repoName, f.filename, pr.head.sha),
      f.status === "added" ? Promise.resolve(null) : rawFile(owner, repoName, f.filename, pr.base.sha),
    ]);
    let content: string | undefined;
    let baseContent: string | undefined;
    if (headRaw && headRaw.length <= MAX_FILE_CONTENT_CHARS && totalContent + headRaw.length <= MAX_TOTAL_CONTENT_CHARS) {
      content = headRaw;
      totalContent += headRaw.length;
    }
    if (baseRaw && baseRaw.length <= MAX_FILE_CONTENT_CHARS && totalContent + baseRaw.length <= MAX_TOTAL_CONTENT_CHARS) {
      baseContent = baseRaw;
      totalContent += baseRaw.length;
    }
    files.push({
      filename: f.filename,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
      patch: f.patch,
      content,
      baseContent,
    });
  }

  // Runner detection from package.json (fetched even if unchanged).
  const pkgRaw = await rawFile(owner, repoName, "package.json", pr.head.sha);
  const { runner, testScript } = detectRunnerFromPackageJson(pkgRaw);

  return {
    owner,
    repo: `${owner}/${repoName}`,
    prNumber,
    title: pr.title ?? "",
    body: (pr.body ?? "").slice(0, 2000),
    author: pr.user?.login ?? "unknown",
    headSha: pr.head.sha,
    baseSha: pr.base.sha,
    files,
    totalFiles: textual.length,
    totalDiffLines,
    truncated: truncatedFiles || files.length < textual.length,
    runner,
    testScript,
  };
}

/** Pure truncation policy: largest files first, until file-count or line caps. */
export function selectChangedFiles<
  T extends { filename: string; additions: number; deletions: number; patch?: string },
>(files: T[], maxFiles: number, maxDiffLines: number): T[] {
  const sorted = [...files].sort(
    (a, b) => b.additions + b.deletions - (a.additions + a.deletions),
  );
  const kept: T[] = [];
  let lines = 0;
  for (const f of sorted) {
    const n = f.additions + f.deletions;
    if (kept.length >= maxFiles || lines + n > maxDiffLines) break;
    kept.push(f);
    lines += n;
  }
  return kept;
}

export function detectRunnerFromPackageJson(
  pkgRaw: string | null,
): { runner: PrContext["runner"]; testScript: string | null } {
  if (!pkgRaw) return { runner: null, testScript: null };
  try {
    const pkg = JSON.parse(pkgRaw) as {
      scripts?: Record<string, string>;
      devDependencies?: Record<string, string>;
      dependencies?: Record<string, string>;
    };
    const scripts = pkg.scripts ?? {};
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const script = scripts.test ?? null;
    const scriptHas = (tool: string) => script?.includes(tool) ?? false;
    if (deps["vitest"] || scriptHas("vitest")) return { runner: "vitest", testScript: script };
    if (deps["jest"] || scriptHas("jest")) return { runner: "jest", testScript: script };
    if (scriptHas("node --test") || deps["better-node-test"] || scriptHas("bnt "))
      return { runner: "node:test", testScript: script };
    return { runner: null, testScript: script };
  } catch {
    return { runner: null, testScript: null };
  }
}
