// SQLite run store. Repository functions only, no ORM.
// DB file location: $DATA_DIR/faultline.db (default ./data, /data on Fly).

import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { EMPTY_STATS, type Attack, type Finding, type LogLine, type Run, type RunStats } from "./types";

const dataDir = process.env.DATA_DIR ?? path.join(process.cwd(), "data");
mkdirSync(dataDir, { recursive: true });

// Open with a busy timeout FIRST: Next.js build workers and the server can
// open a fresh DB concurrently (SQLITE_BUSY / "database is locked").
const db = new Database(path.join(dataDir, "faultline.db"), { timeout: 15000 });
db.pragma("busy_timeout = 15000");
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  pr_url TEXT NOT NULL,
  repo TEXT NOT NULL,
  pr_number INTEGER NOT NULL,
  head_sha TEXT NOT NULL DEFAULT '',
  base_sha TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  error TEXT,
  truncated INTEGER NOT NULL DEFAULT 0,
  baseline_passed INTEGER,
  baseline_summary TEXT,
  stats_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS attacks (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  role TEXT NOT NULL,
  name TEXT NOT NULL,
  hypothesis TEXT NOT NULL,
  target_file TEXT,
  test_file TEXT NOT NULL,
  test_code TEXT NOT NULL,
  model TEXT NOT NULL,
  served_model TEXT,
  phase TEXT NOT NULL,
  head_json TEXT,
  base_json TEXT,
  verdict TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attacks_run ON attacks(run_id);
CREATE TABLE IF NOT EXISTS findings (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  attack_id TEXT NOT NULL,
  title TEXT NOT NULL,
  severity TEXT NOT NULL,
  hypothesis TEXT NOT NULL,
  test_code TEXT NOT NULL,
  crash_output TEXT NOT NULL,
  repro_cmd TEXT NOT NULL,
  origin_model TEXT NOT NULL,
  target_file TEXT,
  verdict TEXT NOT NULL,
  challenge_json TEXT,
  unresolved_baseline INTEGER NOT NULL DEFAULT 0,
  duplicate_count INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_findings_run ON findings(run_id);
CREATE TABLE IF NOT EXISTS logs (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  level TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_logs_run ON logs(run_id);
`);

try {
  db.exec(`ALTER TABLE findings ADD COLUMN unresolved_baseline INTEGER NOT NULL DEFAULT 0`);
} catch {
  // column already exists
}
try {
  db.exec(`ALTER TABLE runs ADD COLUMN baseline_summary TEXT`);
} catch {
  // column already exists
}
try {
  db.exec(`ALTER TABLE findings ADD COLUMN duplicate_count INTEGER NOT NULL DEFAULT 1`);
} catch {
  // column already exists
}

// ---- runs ----

const insRun = db.prepare(
  `INSERT INTO runs (id, created_at, pr_url, repo, pr_number, status, stats_json)
   VALUES (?, ?, ?, ?, ?, 'queued', '{}')`,
);
const updRun = db.prepare(
  `UPDATE runs SET status=?, error=?, head_sha=?, base_sha=?, truncated=?, baseline_passed=?, baseline_summary=?, stats_json=? WHERE id=?`,
);
const getRunRow = db.prepare(`SELECT * FROM runs WHERE id = ?`);
const countActive = db.prepare(
  `SELECT COUNT(*) AS n FROM runs WHERE status NOT IN ('done','failed')`,
);

// Per-IP limiting is in-memory (ratelimit.ts) — never persisted; see README.

export function createRun(id: string, prUrl: string, repo: string, prNumber: number, createdAt: number): void {
  insRun.run(id, createdAt, prUrl, repo, prNumber);
}

export function updateRun(
  id: string,
  patch: Partial<Pick<Run, "status" | "error" | "headSha" | "baseSha" | "truncated" | "baselinePassed" | "baselineSummary" | "stats">>,
): void {
  const cur = getRunRow.get(id) as Record<string, unknown> | undefined;
  if (!cur) return;
  updRun.run(
    patch.status ?? (cur.status as string),
    patch.error ?? (cur.error as string | null),
    patch.headSha ?? (cur.head_sha as string),
    patch.baseSha ?? (cur.base_sha as string),
    patch.truncated === undefined ? (cur.truncated as number) : patch.truncated ? 1 : 0,
    patch.baselinePassed === undefined
      ? (cur.baseline_passed as number | null)
      : patch.baselinePassed === null
        ? null
        : patch.baselinePassed
          ? 1
          : 0,
    patch.baselineSummary ?? (cur.baseline_summary as string | null),
    JSON.stringify(patch.stats ?? JSON.parse(cur.stats_json as string)),
    id,
  );
}

/** Normalize persisted stats so older/partial rows always have full shape. */
function normalizeStats(raw: unknown): RunStats {
  let parsed: Partial<RunStats> = {};
  try {
    parsed = typeof raw === "string" ? (JSON.parse(raw || "{}") as Partial<RunStats>) : ((raw as Partial<RunStats>) ?? {});
  } catch {
    parsed = {};
  }
  return {
    ...EMPTY_STATS,
    ...parsed,
    models: Array.isArray(parsed.models) ? parsed.models : [],
  };
}

function rowToRun(r: Record<string, unknown>): Run {
  return {
    id: r.id as string,
    createdAt: r.created_at as number,
    prUrl: r.pr_url as string,
    repo: r.repo as string,
    prNumber: r.pr_number as number,
    headSha: r.head_sha as string,
    baseSha: r.base_sha as string,
    status: r.status as Run["status"],
    error: (r.error as string | null) ?? undefined,
    truncated: !!r.truncated,
    baselinePassed: r.baseline_passed === null ? null : !!r.baseline_passed,
    baselineSummary: (r.baseline_summary as string | null) ?? undefined,
    stats: normalizeStats(r.stats_json),
  };
}

export function getRun(id: string): Run | null {
  const r = getRunRow.get(id) as Record<string, unknown> | undefined;
  return r ? rowToRun(r) : null;
}

export interface RecentRun {
  id: string;
  repo: string;
  prNumber: number;
  createdAt: number;
  attacks: number;
  findings: number;
  survived: number;
  wallMs: number;
  estCostUsd: number;
}

/** Recent finished runs for the landing page (public run pages). */
export function getRecentRuns(limit = 6): RecentRun[] {
  const rows = db
    .prepare(`SELECT * FROM runs WHERE status = 'done' ORDER BY created_at DESC LIMIT ?`)
    .all(limit) as Record<string, unknown>[];
  return rows.map((r) => {
    const st = normalizeStats(r.stats_json);
    return {
      id: r.id as string,
      repo: r.repo as string,
      prNumber: r.pr_number as number,
      createdAt: r.created_at as number,
      attacks: st.attacksRun ?? st.attacksGenerated ?? 0,
      findings: st.findings ?? 0,
      survived: st.survivors ?? 0,
      wallMs: st.wallMs ?? 0,
      estCostUsd: st.estCostUsd ?? 0,
    };
  });
}

export function failStaleRuns(reason: string): number {
  const r = db
    .prepare(`UPDATE runs SET status='failed', error=? WHERE status NOT IN ('done','failed')`)
    .run(reason);
  return r.changes;
}

export function activeRunCount(): number {
  return (countActive.get() as { n: number }).n;
}

// ---- attacks ----

const insAttack = db.prepare(
  `INSERT INTO attacks (id, run_id, role, name, hypothesis, target_file, test_file, test_code, model, served_model, phase, head_json, base_json, verdict, created_at)
   VALUES (@id, @runId, @role, @name, @hypothesis, @targetFile, @testFile, @testCode, @model, @servedModel, @phase, NULL, NULL, NULL, @createdAt)`,
);
const updAttack = db.prepare(
  `UPDATE attacks SET phase=@phase, head_json=@head, base_json=@base, verdict=@verdict, served_model=@servedModel, test_code=@testCode WHERE id=@id`,
);
const getAttacksByRun = db.prepare(`SELECT * FROM attacks WHERE run_id = ? ORDER BY created_at`);

export function insertAttack(a: Attack, createdAt: number): void {
  insAttack.run({
    id: a.id, runId: a.runId, role: a.role, name: a.name, hypothesis: a.hypothesis,
    targetFile: a.targetFile ?? null, testFile: a.testFile, testCode: a.testCode,
    model: a.model, servedModel: a.servedModel ?? null, phase: a.phase, createdAt,
  });
}

export function updateAttack(a: Attack): void {
  updAttack.run({
    id: a.id, phase: a.phase,
    head: a.head ? JSON.stringify(a.head) : null,
    base: a.base ? JSON.stringify(a.base) : null,
    verdict: a.verdict ?? null,
    servedModel: a.servedModel ?? null,
    testCode: a.testCode,
  });
}

export function getAttacks(runId: string): Attack[] {
  return (getAttacksByRun.all(runId) as Record<string, unknown>[]).map(rowToAttack);
}

function rowToAttack(r: Record<string, unknown>): Attack {
  return {
    id: r.id as string,
    runId: r.run_id as string,
    role: r.role as string,
    name: r.name as string,
    hypothesis: r.hypothesis as string,
    targetFile: (r.target_file as string | null) ?? undefined,
    testFile: r.test_file as string,
    testCode: r.test_code as string,
    model: r.model as string,
    servedModel: (r.served_model as string | null) ?? undefined,
    phase: r.phase as Attack["phase"],
    head: r.head_json ? JSON.parse(r.head_json as string) : undefined,
    base: r.base_json ? JSON.parse(r.base_json as string) : undefined,
    verdict: (r.verdict as Attack["verdict"]) ?? undefined,
  };
}

// ---- findings ----

const insFinding = db.prepare(
  `INSERT INTO findings (id, run_id, attack_id, title, severity, hypothesis, test_code, crash_output, repro_cmd, origin_model, target_file, verdict, challenge_json, unresolved_baseline, duplicate_count, created_at)
   VALUES (@id, @runId, @attackId, @title, @severity, @hypothesis, @testCode, @crashOutput, @reproCmd, @originModel, @targetFile, @verdict, @challenge, @unresolved, @dupCount, @createdAt)`,
);
const updFinding = db.prepare(`UPDATE findings SET challenge_json = ? WHERE id = ?`);
const getFindingsByRun = db.prepare(`SELECT * FROM findings WHERE run_id = ? ORDER BY created_at`);
const getFinding = db.prepare(`SELECT * FROM findings WHERE id = ?`);

export function insertFinding(f: Finding, createdAt: number): void {
  insFinding.run({
    id: f.id, runId: f.runId, attackId: f.attackId, title: f.title, severity: f.severity,
    hypothesis: f.hypothesis, testCode: f.testCode, crashOutput: f.crashOutput,
    reproCmd: f.reproCmd, originModel: f.originModel, targetFile: f.targetFile ?? null,
    verdict: f.verdict, challenge: f.challenge ? JSON.stringify(f.challenge) : null,
    unresolved: f.unresolvedBaseline ? 1 : 0,
    dupCount: f.duplicateCount ?? 1, createdAt,
  });
}

export function updateFindingChallenge(id: string, challenge: Finding["challenge"]): void {
  updFinding.run(challenge ? JSON.stringify(challenge) : null, id);
}

export function getFindings(runId: string): Finding[] {
  return (getFindingsByRun.all(runId) as Record<string, unknown>[]).map(rowToFinding);
}

export function getFindingById(id: string): Finding | null {
  const r = getFinding.get(id) as Record<string, unknown> | undefined;
  return r ? rowToFinding(r) : null;
}

function rowToFinding(r: Record<string, unknown>): Finding {
  return {
    id: r.id as string,
    runId: r.run_id as string,
    attackId: r.attack_id as string,
    title: r.title as string,
    severity: r.severity as Finding["severity"],
    hypothesis: r.hypothesis as string,
    testCode: r.test_code as string,
    crashOutput: r.crash_output as string,
    reproCmd: r.repro_cmd as string,
    originModel: r.origin_model as string,
    targetFile: (r.target_file as string | null) ?? undefined,
    verdict: r.verdict as Finding["verdict"],
    challenge: r.challenge_json ? JSON.parse(r.challenge_json as string) : undefined,
    ...(r.unresolved_baseline ? { unresolvedBaseline: true } : {}),
    ...(r.duplicate_count && Number(r.duplicate_count) > 1 ? { duplicateCount: Number(r.duplicate_count) } : {}),
  };
}

// ---- logs ----

const insLog = db.prepare(`INSERT INTO logs (run_id, ts, level, text) VALUES (?, ?, ?, ?)`);
const getLogsByRun = db.prepare(`SELECT ts, level, text FROM logs WHERE run_id = ? ORDER BY seq LIMIT 500`);

export function insertLog(runId: string, line: LogLine): void {
  insLog.run(runId, line.ts, line.level, line.text);
}

export function getLogs(runId: string): LogLine[] {
  return getLogsByRun.all(runId) as LogLine[];
}
