"use client";

// Findings dock: verdict panel + full finding cards.
// Each card: title, severity, hypothesis, crash output (sunken, red rule,
// expandable), failing test code (collapsed, downloadable), repro commands
// with copy buttons, origin model, duplicate count, CHALLENGE (T13).

import { useState } from "react";
import type { Attack, Finding, Run } from "@/lib/types";

function CopyButton({ text, label = "copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        } catch {
          /* clipboard blocked */
        }
      }}
      className="label-mono !text-[9px] !text-text-faint hover:!text-fault cursor-pointer shrink-0"
    >
      {copied ? "copied ✓" : label}
    </button>
  );
}

function FindingCard({
  finding,
  runId,
  onChallenge,
}: {
  finding: Finding;
  runId: string;
  onChallenge: (f: Finding) => void;
}) {
  const [showTest, setShowTest] = useState(false);
  const [showFullCrash, setShowFullCrash] = useState(false);
  const crashLines = finding.crashOutput.split("\n");
  const crashShown = showFullCrash ? finding.crashOutput : crashLines.slice(0, 8).join("\n");
  const withdrawn = !!finding.challenge?.withdrawn;

  return (
    <article
      className="border border-line bg-bg-raised"
      style={{ borderLeft: `2px solid ${withdrawn ? "var(--text-faint)" : "var(--break)"}` }}
    >
      <div className="p-3 space-y-2.5">
        <header className="flex items-start justify-between gap-2">
          <h3 className="text-sm text-text leading-snug break-words">{finding.title}</h3>
          <div className="flex items-center gap-1.5 shrink-0">
            {finding.duplicateCount && finding.duplicateCount > 1 && (
              <span className="label-mono !text-[9px] !text-fault border border-fault-deep px-1 py-0.5">
                ×{finding.duplicateCount}
              </span>
            )}
            <span
              className="label-mono !text-[9px] px-1 py-0.5 border"
              style={{
                color: finding.severity === "high" ? "var(--break)" : finding.severity === "medium" ? "var(--fault)" : "var(--text-dim)",
                borderColor: finding.severity === "high" ? "var(--break)" : finding.severity === "medium" ? "var(--fault-deep)" : "var(--line-strong)",
              }}
            >
              {finding.severity}
            </span>
          </div>
        </header>

        {withdrawn && (
          <div className="label-mono !text-[9px] !text-text-dim border border-line-strong px-1.5 py-1">
            withdrawn after challenge — kept visible, no longer counted as a finding
          </div>
        )}
        {finding.unresolvedBaseline && (
          <div className="label-mono !text-[9px] !text-fault border border-fault-deep px-1.5 py-1">
            unresolved-baseline: base suite did not pass — attribution uncertain
          </div>
        )}

        <p className="text-xs text-text-dim leading-relaxed">{finding.hypothesis}</p>

        {/* THE CRASH */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="label-mono !text-[9px] !text-break">crash output</span>
            {crashLines.length > 8 && (
              <button
                onClick={() => setShowFullCrash((v) => !v)}
                className="label-mono !text-[9px] !text-text-faint hover:!text-fault cursor-pointer"
              >
                {showFullCrash ? "collapse" : `expand (${crashLines.length} lines)`}
              </button>
            )}
          </div>
          <pre
            className="bg-bg-sunken border-l-2 border-break px-2.5 py-2 num text-[10px] leading-relaxed text-text overflow-x-auto max-h-72 overflow-y-auto whitespace-pre-wrap break-words"
          >
            {crashShown}
          </pre>
        </div>

        {/* repro */}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="label-mono !text-[9px]">repro</span>
            <CopyButton text={finding.reproCmd} label="copy command" />
          </div>
          <code className="block bg-bg-sunken border border-line px-2 py-1.5 num text-[10px] text-text-dim break-all">
            {finding.reproCmd}
          </code>
        </div>

        {/* test code */}
        <div>
          <div className="flex items-center justify-between">
            <button
              onClick={() => setShowTest((v) => !v)}
              className="label-mono !text-[9px] !text-text-faint hover:!text-fault cursor-pointer"
            >
              {showTest ? "hide failing test" : "show failing test"}
            </button>
            <a
              href={`/api/runs/${runId}/attacks/${finding.attackId}/test-file`}
              className="label-mono !text-[9px] !text-text-faint hover:!text-fault"
              download
            >
              download .test.ts
            </a>
          </div>
          {showTest && (
            <pre className="mt-1 bg-bg-sunken border border-line px-2.5 py-2 num text-[10px] leading-relaxed text-text overflow-x-auto max-h-56 overflow-y-auto whitespace-pre-wrap break-words">
              {finding.testCode}
            </pre>
          )}
        </div>

        <footer className="flex items-center justify-between pt-1 hairline-t">
          <span className="num text-[9px] text-text-faint truncate">
            {finding.originModel}
            {finding.targetFile ? ` · ${finding.targetFile}` : ""}
          </span>
          <button
            onClick={() => onChallenge(finding)}
            className="label-mono !text-[9px] !text-fault border border-fault-deep px-2 py-1 hover:bg-fault/10 cursor-pointer shrink-0"
          >
            challenge
          </button>
        </footer>

        {finding.challenge && finding.challenge.messages.length > 0 && (
          <div className="hairline-t pt-2 space-y-1.5">
            {finding.challenge.messages.map((m, i) => (
              <div key={i} className="text-[11px] leading-relaxed">
                <span className="label-mono !text-[9px] mr-1.5 !text-text-faint">
                  {m.role === "user" ? "you" : "quorum"}
                </span>
                <span className={m.role === "user" ? "text-text" : "text-text-dim"}>{m.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

export function FindingsDock({
  run,
  attacks,
  findings,
  onFindingUpdate,
  onChallenge,
}: {
  run: Run;
  attacks: Attack[];
  findings: Finding[];
  onFindingUpdate: (f: Finding) => void;
  onChallenge: (f: Finding) => void;
}) {
  void onFindingUpdate;
  const withdrawnCount = findings.filter((x) => x.challenge?.withdrawn).length;
  const activeFindings = findings.filter((x) => !x.challenge?.withdrawn);
  const broken = activeFindings.length;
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
                  {broken} BROKEN
                </div>
                <div className="num text-xs text-text-dim mt-1">
                  {survived} survived · {preexisting} preexisting · {errored} errored
                  {withdrawnCount > 0 && ` · ${withdrawnCount} withdrawn`}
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
            <div className="flex items-center justify-between mt-3">
              <div className="num text-[10px] text-text-faint">
                {run.stats.wallMs ? `${(run.stats.wallMs / 1000).toFixed(1)}s wall` : ""} · est $
                {run.stats.estCostUsd.toFixed(3)}
                {run.stats.tokensOut > 0 && ` · ${run.stats.tokensOut} tok out`}
              </div>
              <span className="flex items-center gap-2">
                <CopyButton text={`https://faultline-ufb.fly.dev/r/${run.id}`} label="copy share link" />
                <a href={`/r/${run.id}`} className="label-mono !text-[9px] !text-fault hover:underline">
                  share page →
                </a>
              </span>
            </div>
          </div>
        )}

        {!done && findings.length === 0 && (
          <p className="text-xs text-text-dim">
            Findings appear here only after a generated attack fails on the PR and passes on base.
          </p>
        )}

        {findings.map((f) => (
          <FindingCard key={f.id} finding={f} runId={run.id} onChallenge={onChallenge} />
        ))}
      </div>
    </div>
  );
}
