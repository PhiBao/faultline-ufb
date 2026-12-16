"use client";

// Findings dock: verdict panel + finding list. T11 ships the dock shell and
// verdict states; T12 replaces the rows with full crash cards + challenge.

import type { Attack, Finding, Run } from "@/lib/types";

export function FindingsDock({
  run,
  attacks,
  findings,
  onFindingUpdate,
}: {
  run: Run;
  attacks: Attack[];
  findings: Finding[];
  onFindingUpdate: (f: Finding) => void;
}) {
  const broken = attacks.filter((a) => a.verdict === "regression").length;
  const survived = attacks.filter((a) => a.verdict === "survived").length;
  const preexisting = attacks.filter((a) => a.verdict === "preexisting").length;
  const errored = attacks.filter((a) => a.verdict === "errored").length;
  const done = run.status === "done";

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="px-4 py-2 hairline-b flex items-center justify-between">
        <span className="label-mono">findings</span>
        <span className="num text-[11px] text-text-faint">{findings.length}</span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {done && (
          <div
            className="border p-4"
            style={{
              borderColor: broken > 0 ? "var(--break)" : "var(--survive)",
              background: broken > 0 ? "rgba(255,92,77,0.05)" : "rgba(61,214,140,0.04)",
            }}
          >
            {broken > 0 ? (
              <>
                <div className="font-display text-2xl" style={{ color: "var(--break)" }}>
                  {findings.length} BROKEN
                </div>
                <div className="num text-xs text-text-dim mt-1">
                  {survived} survived · {preexisting} preexisting · {errored} errored
                </div>
                <p className="text-xs text-text-dim mt-2">
                  Each finding failed on the PR head and passed on base. The crash output is the proof.
                </p>
              </>
            ) : (
              <>
                <div className="font-display text-2xl" style={{ color: "var(--survive)" }}>
                  {attacks.length} ATTACKS · 0 SURVIVORS
                </div>
                <div className="num text-xs text-text-dim mt-1">
                  {survived} survived · {preexisting} preexisting · {errored} errored
                </div>
                <p className="text-xs text-text-dim mt-2">
                  No differential failures — every attack that ran passed on the PR or failed identically on base.
                </p>
              </>
            )}
            <div className="num text-[10px] text-text-faint mt-3">
              {run.stats.wallMs ? `${(run.stats.wallMs / 1000).toFixed(1)}s wall` : ""} · est $
              {run.stats.estCostUsd.toFixed(3)}
              {run.stats.tokensOut > 0 && ` · ${run.stats.tokensOut} tok out`}
            </div>
          </div>
        )}

        {!done && findings.length === 0 && (
          <p className="text-xs text-text-dim">
            Findings appear here only after a generated attack fails on the PR and passes on base.
          </p>
        )}

        {findings.map((f) => (
          <div key={f.id} className="border border-line bg-bg-raised p-3" style={{ borderLeft: "2px solid var(--break)" }}>
            <div className="flex items-start justify-between gap-2">
              <span className="text-sm text-text leading-snug">{f.title}</span>
              <span className="label-mono !text-[9px] !text-break shrink-0">{f.severity}</span>
            </div>
            <p className="text-xs text-text-dim mt-1">{f.hypothesis}</p>
            <button
              className="hidden"
              onClick={() => onFindingUpdate(f)}
              aria-hidden="true"
            />
          </div>
        ))}
      </div>
    </div>
  );
}
