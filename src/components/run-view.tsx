"use client";

// Live run view: SSE-driven state + instrument layout.
// Layout: header band (repo/PR/status + HUD) · pipeline rail · main band
// (attack wall + console | findings dock).

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { Attack, Finding, LogLine, Run, RunStatus } from "@/lib/types";
import { PipelineRail } from "./pipeline-rail";
import { Hud } from "./hud";
import { AttackTile } from "./attack-tile";
import { ConsoleStrip } from "./console";
import { FindingsDock } from "./findings-dock";
import { ChallengeDrawer } from "./challenge-drawer";
import { SeismoMark } from "./wordmark";

export interface RunSnapshot {
  run: Run;
  attacks: Attack[];
  findings: Finding[];
  logs: LogLine[];
}

const STATUS_LABEL: Record<RunStatus, string> = {
  queued: "QUEUED",
  fetching: "FETCHING",
  generating: "GENERATING",
  sandbox_prep: "SANDBOX",
  baseline: "BASELINE",
  executing: "EXECUTING",
  verdicting: "VERDICT",
  done: "DONE",
  failed: "FAILED",
};

export function RunView({ initial }: { initial: RunSnapshot }) {
  const [run, setRun] = useState<Run>(initial.run);
  const [attacks, setAttacks] = useState<Attack[]>(initial.attacks);
  const [findings, setFindings] = useState<Finding[]>(initial.findings);
  const [logs, setLogs] = useState<LogLine[]>(initial.logs);
  const [challengeFinding, setChallengeFinding] = useState<Finding | null>(null);
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    if (initial.run.status === "done" || initial.run.status === "failed") return;
    const es = new EventSource(`/api/runs/${initial.run.id}/events`);
    esRef.current = es;

    es.onmessage = (msg) => {
      let ev: { type: string; [k: string]: unknown };
      try {
        ev = JSON.parse(msg.data);
      } catch {
        return;
      }
      switch (ev.type) {
        case "snapshot": {
          const s = ev as unknown as RunSnapshot & { type: string };
          setRun(s.run);
          setAttacks(s.attacks);
          setFindings(s.findings);
          setLogs(s.logs);
          break;
        }
        case "run:status": {
          setRun((r) => ({
            ...r,
            status: ev.status as RunStatus,
            error: (ev.error as string | undefined) ?? r.error,
            baselinePassed:
              ev.baselinePassed === undefined ? r.baselinePassed : (ev.baselinePassed as boolean | null),
            baselineSummary:
              ev.baselineSummary === undefined ? r.baselineSummary : (ev.baselineSummary as string | undefined),
            truncated: ev.truncated === undefined ? r.truncated : (ev.truncated as boolean),
          }));
          break;
        }
        case "stats": {
          setRun((r) => {
            const st = ev.stats as Partial<Run["stats"]>;
            return { ...r, stats: { ...r.stats, ...st, models: Array.isArray(st.models) ? st.models : r.stats.models ?? [] } };
          });
          break;
        }
        case "attack:created": {
          const a = ev.attack as Attack;
          setAttacks((list) => (list.some((x) => x.id === a.id) ? list.map((x) => (x.id === a.id ? a : x)) : [...list, a]));
          break;
        }
        case "attack:update": {
          const a = ev.attack as Attack;
          setAttacks((list) => list.map((x) => (x.id === a.id ? a : x)));
          break;
        }
        case "finding:new": {
          const f = ev.finding as Finding;
          setFindings((list) => (list.some((x) => x.id === f.id) ? list.map((x) => (x.id === f.id ? f : x)) : [...list, f]));
          break;
        }
        case "log": {
          setLogs((list) => [...list.slice(-499), ev.line as LogLine]);
          break;
        }
        case "run:done": {
          setRun(ev.run as Run);
          es.close();
          break;
        }
        case "run:error": {
          setRun((r) => ({ ...r, status: "failed", error: ev.error as string }));
          break;
        }
      }
    };
    es.onerror = () => {
      // browser auto-reconnects; nothing else to do
    };
    return () => es.close();
  }, [initial.run.id, initial.run.status]);

  const executing = run.status === "executing" || run.status === "verdicting";
  const sortedAttacks = useMemo(() => attacks, [attacks]);

  const broken = attacks.filter((a) => a.verdict === "regression").length;
  const survived = attacks.filter((a) => a.verdict === "survived").length;
  const preexisting = attacks.filter((a) => a.verdict === "preexisting").length;
  const errored = attacks.filter((a) => a.verdict === "errored").length;

  return (
    <div className="min-h-screen flex flex-col">
      {/* header band */}
      <header className="hairline-b px-4 sm:px-6 py-2.5 flex items-center gap-4">
        <Link href="/" className="flex items-center gap-2 shrink-0" aria-label="Faultline home">
          <SeismoMark width={22} height={14} live={run.status !== "done" && run.status !== "failed"} />
          <span className="font-display text-sm tracking-wider hidden sm:inline">FAULTLINE</span>
        </Link>
        <div className="flex items-center gap-2 min-w-0">
          <span className="num text-xs text-text truncate">
            {run.repo}#{run.prNumber}
          </span>
          <span
            className="label-mono !text-[10px] px-1.5 py-0.5 border"
            style={{
              borderColor:
                run.status === "failed" ? "var(--break)" : run.status === "done" ? "var(--survive)" : "var(--fault)",
              color:
                run.status === "failed" ? "var(--break)" : run.status === "done" ? "var(--survive)" : "var(--fault)",
            }}
          >
            {STATUS_LABEL[run.status]}
          </span>
          {run.truncated && (
            <span className="label-mono !text-[10px] !text-fault border border-fault-deep px-1.5 py-0.5">
              TRUNCATED (D6)
            </span>
          )}
        </div>
        <div className="ml-auto">
          <Hud run={run} />
        </div>
      </header>

      <PipelineRail status={run.status} failed={run.status === "failed" ? "RUN FAILED" : undefined} />

      {run.baselinePassed === false && (
        <div className="px-4 sm:px-6 py-2 bg-fault/10 hairline-b">
          <span className="label-mono !text-fault !text-[10px]">
            baseline suite did not fully pass on the base ref
            {run.baselineSummary ? ` (${run.baselineSummary})` : ""} — findings are labeled unresolved-baseline
          </span>
        </div>
      )}

      {/* main band */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-[1fr_400px] min-h-0">
        {/* left: attack wall + console */}
        <section className="flex flex-col min-w-0 hairline-r">
          <div className="flex-1 p-4 sm:p-5 overflow-y-auto">
            <div className="flex items-center justify-between mb-3">
              <span className="label-mono">attack wall</span>
              <span className="num text-[11px] text-text-faint">
                {attacks.length} attacks
                {run.status === "done" && (
                  <>
                    {" · "}
                    <span className="text-break">{broken} attacks broken</span>
                    {" · "}
                    <span className="text-survive">{survived} survived</span>
                    {preexisting > 0 && <> · {preexisting} preexisting</>}
                    {errored > 0 && <> · {errored} errored</>}
                  </>
                )}
              </span>
            </div>

            {attacks.length === 0 && run.status !== "failed" && (
              <div className="border border-line bg-bg-raised p-6 text-center">
                <SeismoMark width={80} height={22} live className="mx-auto" />
                <p className="label-mono mt-4 normal-case tracking-normal text-xs">
                  {run.status === "fetching" || run.status === "generating"
                    ? "reading the diff, drafting attacks…"
                    : "shaking the code…"}
                </p>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-1.5">
              {sortedAttacks.map((a) => (
                <AttackTile key={a.id} attack={a} executing={executing} />
              ))}
            </div>

            {run.status === "failed" && (
              <div className="mt-4 border border-fault p-4 bg-fault/5">
                <div className="label-mono !text-fault">run failed</div>
                <p className="mt-2 text-sm text-text break-words">{run.error ?? "unknown error"}</p>
                <p className="mt-2 text-xs text-text-dim">
                  Faultline reports failures honestly — nothing was invented to fill the gap.
                </p>
              </div>
            )}
          </div>
          <ConsoleStrip logs={logs} />
        </section>

        {/* right: findings dock */}
        <aside className="min-w-0 flex flex-col">
          <FindingsDock
            run={run}
            attacks={attacks}
            findings={findings}
            onFindingUpdate={(f) =>
              setFindings((list) => list.map((x) => (x.id === f.id ? f : x)))
            }
            onChallenge={(f) => setChallengeFinding(f)}
          />
        </aside>
      </main>

      {challengeFinding && (
        <ChallengeDrawer
          finding={challengeFinding}
          runId={run.id}
          onClose={() => setChallengeFinding(null)}
          onUpdate={(f) => {
            setFindings((list) => list.map((x) => (x.id === f.id ? f : x)));
            setChallengeFinding(f);
          }}
        />
      )}
    </div>
  );
}
