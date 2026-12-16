// Pipeline phase rail: FETCH → GENERATE → SANDBOX → BASELINE → ATTACK → VERDICT
// Hairline-connected nodes; current node pulses amber; done nodes dim green.

import type { RunStatus } from "@/lib/types";

const PHASES: { key: string; label: string; statuses: RunStatus[] }[] = [
  { key: "fetch", label: "FETCH", statuses: ["fetching"] },
  { key: "generate", label: "GENERATE", statuses: ["generating"] },
  { key: "sandbox", label: "SANDBOX", statuses: ["sandbox_prep"] },
  { key: "baseline", label: "BASELINE", statuses: ["baseline"] },
  { key: "attack", label: "ATTACK", statuses: ["executing"] },
  { key: "verdict", label: "VERDICT", statuses: ["verdicting", "done"] },
];

const ORDER: RunStatus[] = [
  "queued",
  "fetching",
  "generating",
  "sandbox_prep",
  "baseline",
  "executing",
  "verdicting",
  "done",
];

export function PipelineRail({ status, failed }: { status: RunStatus; failed?: string }) {
  const currentIdx = ORDER.indexOf(status);
  return (
    <div className="hairline-b px-4 sm:px-6 py-2 flex items-center gap-0 overflow-x-auto">
      {PHASES.map((p, i) => {
        const idx = ORDER.indexOf(p.statuses[0]);
        const state =
          status === "failed"
            ? idx < currentIdx
              ? "done"
              : idx === currentIdx || i === PHASES.length - 1
                ? "failed"
                : "pending"
            : idx < currentIdx || (status === "done" && p.key === "verdict")
              ? "done"
              : p.statuses.includes(status) || (status === "verdicting" && p.key === "verdict")
                ? "active"
                : "pending";
        return (
          <div key={p.key} className="flex items-center shrink-0">
            {i > 0 && (
              <div
                className="w-5 sm:w-8 h-px mx-1"
                style={{
                  background:
                    state === "done" ? "var(--fault-deep)" : state === "active" ? "var(--fault)" : "var(--line-strong)",
                }}
              />
            )}
            <span
              className={`label-mono !text-[10px] px-1.5 py-0.5 ${
                state === "active"
                  ? "!text-fault"
                  : state === "done"
                    ? "!text-survive"
                    : state === "failed"
                      ? "!text-break"
                      : "!text-text-faint"
              }`}
            >
              {p.label}
              {state === "active" && <span className="animate-pulse"> ▸</span>}
              {state === "done" && " ✓"}
            </span>
          </div>
        );
      })}
      {failed && <span className="label-mono !text-break !text-[10px] ml-4">{failed}</span>}
    </div>
  );
}
