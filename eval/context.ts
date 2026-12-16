// Eval context builder: turn a real bug-fix commit into a differential pair
// for Faultline — head = buggy state (fix parent), base = fixed state (fix
// commit), with the maintainers' fix/tests hidden from the model.
// Uses LOCAL git mirrors (no GitHub API rate limits); clones on demand.
// Titles are neutral (no leak of the fix message).

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { PrContext, PrFile } from "../src/lib/github";
import { detectRunnerFromPackageJson } from "../src/lib/github";

const MIRROR_DIR = process.env.EVAL_REPO_DIR ?? "/tmp/opencode/goldrepos";
const MAX_SOURCE_FILES = 6;
const MAX_CONTENT_CHARS = 40_000;

const SOURCE_RE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const TEST_RE = /(test|spec|__tests__|__mocks__|fixture|bench|example|demo|docs)/i;

function git(dir: string, args: string[]): string {
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
}

function mirrorOf(repo: string): string {
  const name = repo.split("/")[1];
  const dir = path.join(MIRROR_DIR, name);
  if (!existsSync(path.join(dir, ".git"))) {
    mkdirSync(MIRROR_DIR, { recursive: true });
    execFileSync("git", ["clone", "-q", "--depth", "200", `https://github.com/${repo}.git`, dir], {
      stdio: "ignore",
    });
  }
  return dir;
}

interface NumstatFile {
  filename: string;
  additions: number;
  deletions: number;
}

export async function buildPairContext(repo: string, fixSha: string): Promise<PrContext> {
  const dir = mirrorOf(repo);
  // ensure the fix commit exists in the shallow mirror (fetch deeper if not)
  try {
    git(dir, ["cat-file", "-e", `${fixSha}^{commit}`]);
  } catch {
    git(dir, ["fetch", "-q", "--deepen", "200", "origin"]);
  }
  const buggySha = git(dir, ["rev-parse", `${fixSha}^`]).trim();

  const numstat = git(dir, ["show", "--numstat", "--format=", fixSha])
    .split("\n")
    .map((l) => l.split("\t"))
    .filter((p) => p.length === 3 && /^\d+$/.test(p[0]))
    .map((p) => ({ additions: Number(p[0]), deletions: Number(p[1]), filename: p[2] }));

  const files: NumstatFile[] = numstat
    .filter((f) => SOURCE_RE.test(f.filename) && !TEST_RE.test(f.filename))
    .sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions))
    .slice(0, MAX_SOURCE_FILES);
  if (files.length === 0) throw new Error(`no source files in ${repo}@${fixSha}`);

  const prFiles: PrFile[] = [];
  for (const f of files) {
    let content: string | undefined;
    let baseContent: string | undefined;
    try {
      const headRaw = git(dir, ["show", `${buggySha}:${f.filename}`]);
      if (headRaw.length <= MAX_CONTENT_CHARS) content = headRaw;
    } catch {
      // file added by the fix — not in buggy state
    }
    try {
      const baseRaw = git(dir, ["show", `${fixSha}:${f.filename}`]);
      if (baseRaw.length <= MAX_CONTENT_CHARS) baseContent = baseRaw;
    } catch {
      // file removed by the fix
    }
    if (content === undefined || baseContent === undefined) continue;
    prFiles.push({
      filename: f.filename,
      status: "modified",
      additions: f.additions,
      deletions: f.deletions,
      // no patch: the model compares the two full snapshots (no fix-test leak)
      content,
      baseContent,
    });
  }
  if (prFiles.length === 0) throw new Error(`no readable source files in ${repo}@${fixSha}`);

  let pkgRaw: string | null = null;
  try {
    pkgRaw = git(dir, ["show", `${buggySha}:package.json`]);
  } catch {
    pkgRaw = null;
  }
  const { runner, testScript } = detectRunnerFromPackageJson(pkgRaw);

  const names = prFiles.map((f) => f.filename.split("/").pop()).join(", ");
  return {
    owner: repo.split("/")[0],
    repo,
    prNumber: 0,
    title: `Update ${names}`,
    body: "Behavioral change under review.",
    author: "eval",
    headSha: buggySha,
    baseSha: fixSha,
    files: prFiles,
    totalFiles: prFiles.length,
    totalDiffLines: prFiles.reduce((a, f) => a + f.additions + f.deletions, 0),
    truncated: false,
    runner,
    testScript,
  };
}
