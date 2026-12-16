// E2B execution engine: dual sandboxes (PR head + base), baseline test gate,
// isolated per-attack runs with timeouts. All model-generated code executes
// ONLY inside these sandboxes. Server-side only (reads E2B_API_KEY).

import { Sandbox, CommandExitError } from "e2b";
import os from "node:os";
import type { ExecResult } from "./types";

export interface CmdResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  ms: number;
}

const REPO_DIR = "/home/user/repo";
const NODE22_DIR = "/home/user/node22";
const NODE22_VERSION = "v22.14.0";
// Sandboxes are tagged with the owning instance so a boot on one machine
// (e.g. a Fly deploy) never reaps another machine's live sandboxes.
const INSTANCE_ID = process.env.FLY_MACHINE_ID ?? os.hostname();

export class ExecSandbox {
  private sbx: Sandbox;
  readonly id: string;
  private pathPrefix = "";

  private constructor(sbx: Sandbox) {
    this.sbx = sbx;
    this.id = sbx.sandboxId;
  }

  static async create(timeoutMs = 300_000): Promise<ExecSandbox> {
    const apiKey = process.env.E2B_API_KEY;
    if (!apiKey) throw new Error("E2B_API_KEY is not set");
    // code-interpreter-v1 ships node 20 + npm 10 + git + 2 GiB RAM.
    // (The 512 MiB base template OOMs during npm install — T04 finding.)
    const sbx = await Sandbox.create({
      apiKey,
      timeoutMs,
      template: process.env.E2B_TEMPLATE ?? "code-interpreter-v1",
      metadata: { app: "faultline", host: INSTANCE_ID },
    });
    return new ExecSandbox(sbx);
  }

  /** Run a fixed shell command; never throws on non-zero exit. */
  async run(cmd: string, opts?: { timeoutMs?: number; cwd?: string }): Promise<CmdResult> {
    const t0 = Date.now();
    const fullCmd = this.pathPrefix ? `${this.pathPrefix}${cmd}` : cmd;
    try {
      const r = await this.sbx.commands.run(fullCmd, {
        timeoutMs: opts?.timeoutMs ?? 60_000,
        cwd: opts?.cwd ?? REPO_DIR,
      });
      return {
        exitCode: r.exitCode,
        stdout: r.stdout ?? "",
        stderr: r.stderr ?? "",
        ms: Date.now() - t0,
      };
    } catch (e) {
      if (e instanceof CommandExitError) {
        return {
          exitCode: e.exitCode ?? 1,
          stdout: e.stdout ?? "",
          stderr: e.stderr ?? "",
          ms: Date.now() - t0,
        };
      }
      return {
        exitCode: null,
        stdout: "",
        stderr: e instanceof Error ? e.message : String(e),
        ms: Date.now() - t0,
      };
    }
  }

  /**
   * Ensure Node 22 is the active node (the E2B template ships Node 20; modern
   * repos require >=22). Downloads the official tarball once per sandbox.
   */
  async ensureNode22(): Promise<void> {
    const v = await this.run("node --version", { timeoutMs: 10_000, cwd: "/home/user" });
    const major = Number((v.stdout.match(/v(\d+)/) ?? [])[1] ?? 0);
    if (major >= 22) {
      return; // already on node 22 (keep any existing PATH prefix)
    }
    const cmd = `curl -fsSL https://nodejs.org/dist/${NODE22_VERSION}/node-${NODE22_VERSION}-linux-x64.tar.xz | tar -xJ -C /home/user && rm -rf ${NODE22_DIR} && mv /home/user/node-${NODE22_VERSION}-linux-x64 ${NODE22_DIR}`;
    const r = await this.run(cmd, { timeoutMs: 120_000, cwd: "/home/user" });
    if (r.exitCode !== 0) {
      throw new Error(`node 22 install failed: ${(r.stderr || r.stdout).slice(0, 200)}`);
    }
    this.pathPrefix = `export PATH="${NODE22_DIR}/bin:$PATH"; `;
    const check = await this.run("node --version", { timeoutMs: 10_000, cwd: "/home/user" });
    if (!check.stdout.includes("v22")) {
      throw new Error(`node 22 activation failed: ${check.stdout.slice(0, 80)}`);
    }
  }

  async writeFile(path: string, content: string): Promise<void> {
    await this.sbx.files.write(path, content);
  }

  async kill(): Promise<void> {
    try {
      await this.sbx.kill();
    } catch {
      // already dead
    }
  }
}

/** Clone a public repo at an exact commit SHA and install dependencies. */
export async function prepareRepo(
  sbx: ExecSandbox,
  repo: string,
  sha: string,
): Promise<{ ok: true; installMs: number } | { ok: false; reason: string }> {
  try {
    await sbx.ensureNode22();
  } catch (e) {
    return { ok: false, reason: String(e).slice(0, 200) };
  }
  const clone = await sbx.run(
    `mkdir -p ${REPO_DIR} && cd ${REPO_DIR} && (git rev-parse --git-dir >/dev/null 2>&1 || git init -q) && (git remote get-url origin >/dev/null 2>&1 || git remote add origin https://github.com/${repo}.git) && git fetch --depth 1 origin ${sha} --quiet && git checkout -q FETCH_HEAD && git log -1 --format=%h`,
    { timeoutMs: 90_000, cwd: "/home/user" },
  );
  if (clone.exitCode !== 0) {
    return { ok: false, reason: `clone/checkout failed: ${(clone.stderr || clone.stdout).slice(0, 300)}` };
  }

  const t0 = Date.now();
  // Lockfile-aware install: pnpm-lock → corepack pnpm; package-lock → npm ci;
  // otherwise npm install. Each has one fallback (npm --legacy-peer-deps).
  const lock = await sbx.run(
    `test -f ${REPO_DIR}/pnpm-lock.yaml && echo pnpm || (test -f ${REPO_DIR}/package-lock.json && echo npm || echo none)`,
    { timeoutMs: 10_000 },
  );
  const kind = lock.stdout.trim();
  const primary =
    kind === "pnpm"
      ? "COREPACK_ENABLE_DOWNLOAD_PROMPT=0 corepack pnpm install --frozen-lockfile --reporter=silent"
      : kind === "npm"
        ? "npm ci --no-audit --no-fund --loglevel=error"
        : "npm install --no-audit --no-fund --loglevel=error";
  let install = await sbx.run(primary, { timeoutMs: 240_000 });
  if (install.exitCode !== 0) {
    const fallback = "npm install --legacy-peer-deps --no-audit --no-fund --loglevel=error";
    install = await sbx.run(fallback, { timeoutMs: 240_000 });
    if (install.exitCode !== 0) {
      return {
        ok: false,
        reason: `dependency install failed (${primary} → ${fallback}): ${(install.stderr || install.stdout).slice(-400)}`,
      };
    }
  }
  return { ok: true, installMs: Date.now() - t0 };
}

/** Command that runs the repo's own test suite with its detected runner. */
export function baselineCommand(runner: string | null): string {
  switch (runner) {
    case "jest":
      return "npx jest --ci --silent";
    case "node:test":
      return "node --test";
    default:
      return "npx vitest run --reporter=dot --coverage.enabled=false";
  }
}

/** Command that runs one attack file in isolation. */
export function attackCommand(testFile: string, runner: string | null): string {
  switch (runner) {
    case "jest":
      return `npx jest ${testFile}`;
    case "node:test":
      return `node --experimental-strip-types --test ${testFile}`;
    default:
      return `npx vitest run ${testFile} --reporter=basic --coverage.enabled=false`;
  }
}

export async function runBaseline(
  sbx: ExecSandbox,
  runner: string | null,
): Promise<{ result: ExecResult; cmd: string }> {
  const cmd = baselineCommand(runner);
  const r = await sbx.run(cmd, { timeoutMs: 150_000 });
  return {
    cmd,
    result: {
      status: r.exitCode === 0 ? "pass" : r.exitCode === null ? "error" : "fail",
      exitCode: r.exitCode,
      output: (r.stdout + "\n" + r.stderr).trim(),
      ms: r.ms,
    },
  };
}

// Errors that mean "the attack test itself could not load/run" (repairable).
// IMPORTANT: an exception thrown BY THE CODE UNDER TEST during a test
// (e.g. SyntaxError from new RegExp in the repo) is a legitimate FAILURE,
// not an execution error — so generic error class names must NOT appear here.
const EXEC_ERROR_RE =
  /(Failed to load|Cannot find module|ERR_MODULE_NOT_FOUND|ERR_UNKNOWN_FILE_EXTENSION|ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX|No test suite found|No test files found|Failed to resolve import|Transform failed|Test Files\s+.*no tests|does not provide an export named|ENOENT|Unhandled Error|SyntaxError: The requested module)/i;

export function classifyExec(exitCode: number | null, output: string): ExecResult["status"] {
  if (exitCode === 0) return "pass";
  if (exitCode === null) return "error";
  if (EXEC_ERROR_RE.test(output)) return "error";
  return "fail";
}

// Minimal vitest config used when the repo's own include patterns don't match
// the attack file's location (fallback path only).
const FALLBACK_VITEST_CONFIG = `import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['**/*.faultline.test.ts'], passWithNoTests: false } });
`;

/** Write one attack file into the sandbox and execute it in isolation. */
export async function runAttack(
  sbx: ExecSandbox,
  testFile: string,
  testCode: string,
  runner: string | null,
): Promise<ExecResult> {
  const path = `${REPO_DIR}/${testFile}`;
  const dir = testFile.includes("/") ? testFile.slice(0, testFile.lastIndexOf("/")) : "";
  if (dir) {
    const safeDir = dir.replace(/[^A-Za-z0-9._/-]/g, "_");
    await sbx.run(`mkdir -p '${REPO_DIR}/${safeDir}'`, { timeoutMs: 10_000, cwd: "/home/user" });
  }
  await sbx.writeFile(path, testCode);
  const cmd = attackCommand(testFile, runner);
  let r = await sbx.run(cmd, { timeoutMs: 65_000 });
  let output = (r.stdout + "\n" + r.stderr).trim();

  // Fallback: the repo's include patterns didn't pick up the attack file.
  if (r.exitCode !== 0 && /No test files found/i.test(output)) {
    if (runner === "jest") {
      r = await sbx.run(`npx jest ${testFile} --testMatch "**/*.faultline.test.ts"`, { timeoutMs: 65_000 });
    } else if (runner === "node:test") {
      r = await sbx.run(`node --experimental-strip-types --test ${testFile}`, { timeoutMs: 65_000 });
    } else {
      await sbx.writeFile(`${REPO_DIR}/faultline.vitest.config.mjs`, FALLBACK_VITEST_CONFIG);
      r = await sbx.run(
        `npx vitest run ${testFile} --config faultline.vitest.config.mjs --reporter=dot --coverage.enabled=false`,
        { timeoutMs: 65_000 },
      );
    }
    output = (r.stdout + "\n" + r.stderr).trim();
  }

  return {
    status: classifyExec(r.exitCode, output),
    exitCode: r.exitCode,
    output,
    ms: r.ms,
  };
}

/**
 * Restart safety: kill sandboxes owned by THIS instance (tagged with our
 * host id) plus any untagged legacy ones older than 30 minutes. Called once
 * at server boot — no legitimate runs exist on this instance yet.
 */
export async function reapOrphanSandboxes(): Promise<number> {
  const apiKey = process.env.E2B_API_KEY;
  if (!apiKey) return 0;
  let killed = 0;
  try {
    const paginator = Sandbox.list({ apiKey, query: { metadata: { app: "faultline" } } });
    while (paginator.hasNext) {
      const items = await paginator.nextItems();
      for (const info of items) {
        const ownedByUs = info.metadata?.host === INSTANCE_ID;
        const legacyStale =
          !info.metadata?.host && info.startedAt && Date.now() - new Date(info.startedAt).getTime() > 30 * 60_000;
        if (!ownedByUs && !legacyStale) continue;
        try {
          if (await Sandbox.kill(info.sandboxId, { apiKey })) killed++;
        } catch {
          // already gone
        }
      }
    }
  } catch {
    // E2B unavailable at boot — not fatal
  }
  return killed;
}
