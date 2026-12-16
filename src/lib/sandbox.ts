// E2B execution engine: dual sandboxes (PR head + base), baseline test gate,
// isolated per-attack runs with timeouts. All model-generated code executes
// ONLY inside these sandboxes. Server-side only (reads E2B_API_KEY).

import { Sandbox, CommandExitError } from "e2b";
import type { ExecResult } from "./types";

export interface CmdResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  ms: number;
}

const REPO_DIR = "/home/user/repo";

export class ExecSandbox {
  private sbx: Sandbox;
  readonly id: string;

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
    });
    return new ExecSandbox(sbx);
  }

  /** Run a fixed shell command; never throws on non-zero exit. */
  async run(cmd: string, opts?: { timeoutMs?: number; cwd?: string }): Promise<CmdResult> {
    const t0 = Date.now();
    try {
      const r = await this.sbx.commands.run(cmd, {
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
  const clone = await sbx.run(
    `mkdir -p ${REPO_DIR} && cd ${REPO_DIR} && git init -q && git remote add origin https://github.com/${repo}.git && git fetch --depth 1 origin ${sha} --quiet && git checkout -q FETCH_HEAD && git log -1 --format=%h`,
    { timeoutMs: 90_000, cwd: "/home/user" },
  );
  if (clone.exitCode !== 0) {
    return { ok: false, reason: `clone/checkout failed: ${(clone.stderr || clone.stdout).slice(0, 300)}` };
  }

  const t0 = Date.now();
  // npm ci when a lockfile exists, else npm install. Both quiet, no audit.
  const hasLock = await sbx.run(`test -f ${REPO_DIR}/package-lock.json && echo lock || echo nolock`, {
    timeoutMs: 10_000,
  });
  const installCmd =
    hasLock.stdout.trim() === "lock"
      ? "npm ci --no-audit --no-fund --loglevel=error"
      : "npm install --no-audit --no-fund --loglevel=error";
  const install = await sbx.run(installCmd, { timeoutMs: 180_000 });
  if (install.exitCode !== 0) {
    return {
      ok: false,
      reason: `dependency install failed (${installCmd}): ${(install.stderr || install.stdout).slice(-400)}`,
    };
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
      return "npx vitest run --reporter=dot";
  }
}

/** Command that runs one attack file in isolation. */
export function attackCommand(testFile: string, runner: string | null): string {
  switch (runner) {
    case "jest":
      return `npx jest ${testFile}`;
    case "node:test":
      return `node --test ${testFile}`;
    default:
      return `npx vitest run ${testFile} --reporter=basic`;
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

// Errors that mean "the attack test itself could not run" (repairable), as
// opposed to "the attack ran and the code failed" (a real verdict).
const EXEC_ERROR_RE =
  /(Failed to load|SyntaxError|Cannot find module|ERR_MODULE_NOT_FOUND|ERR_UNKNOWN_FILE_EXTENSION|No test suite found|Failed to resolve import|Transform failed|Unexpected token|Test Files\s+.*no tests|does not provide an export named)/i;

export function classifyExec(exitCode: number | null, output: string): ExecResult["status"] {
  if (exitCode === 0) return "pass";
  if (exitCode === null) return "error";
  if (EXEC_ERROR_RE.test(output)) return "error";
  return "fail";
}

/** Write one attack file into the sandbox and execute it in isolation. */
export async function runAttack(
  sbx: ExecSandbox,
  testFile: string,
  testCode: string,
  runner: string | null,
): Promise<ExecResult> {
  const path = `${REPO_DIR}/${testFile}`;
  // ensure the faultline-attacks directory exists
  await sbx.run(`mkdir -p ${REPO_DIR}/faultline-attacks`, { timeoutMs: 10_000, cwd: "/home/user" });
  await sbx.writeFile(path, testCode);
  const cmd = attackCommand(testFile, runner);
  const r = await sbx.run(cmd, { timeoutMs: 65_000 });
  const output = (r.stdout + "\n" + r.stderr).trim();
  return {
    status: classifyExec(r.exitCode, output),
    exitCode: r.exitCode,
    output,
    ms: r.ms,
  };
}
