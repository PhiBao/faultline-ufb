"use client";

// Instrument HUD: served models with live tok/s, tokens, cost estimate,
// wall time. Everything here is measured or explicitly labeled an estimate.

import { useEffect, useState } from "react";
import type { Run } from "@/lib/types";

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1) + "k";
  return String(n);
}

function shortModel(id: string): string {
  return id
    .replace("deepseek-v4p1-flash-1214-ultrafast", "deepseek-flash-1214·UF")
    .replace("deepseek-v4p1-flash-1214", "deepseek-flash-1214")
    .replace("glm-5p3-flash", "glm-5.3-flash")
    .replace("kimi-k3", "kimi-k3")
    .replace("auto", "auto");
}

export function Hud({ run }: { run: Run }) {
  const [elapsed, setElapsed] = useState(0);
  const active = run.status !== "done" && run.status !== "failed";

  useEffect(() => {
    if (!active) return;
    const t0 = Date.now() - run.stats.wallMs;
    const iv = setInterval(() => setElapsed(Date.now() - t0), 500);
    return () => clearInterval(iv);
  }, [active, run.stats.wallMs]);

  const s = run.stats;
  const wallSec = active ? elapsed / 1000 : s.wallMs / 1000;
  const models = [...(s.models ?? [])].sort((a, b) => b.calls - a.calls);
  const shown = models.slice(0, 2);
  const more = models.length - shown.length;

  return (
    <div className="flex items-center gap-3 sm:gap-5 num text-[11px] text-text-dim whitespace-nowrap">
      {shown.length > 0 && (
        <span className="hidden md:inline">
          {shown.map((m, i) => (
            <span key={m.id}>
              {i > 0 && <span className="text-text-faint"> + </span>}
              <span className="text-text">{shortModel(m.id)}</span>
              {m.tokPerSec && (
                <span className="text-fault"> {Math.round(m.tokPerSec)} tok/s</span>
              )}
            </span>
          ))}
          {more > 0 && <span className="text-text-faint"> +{more}</span>}
        </span>
      )}
      <span className="hidden sm:inline">
        <span className="text-text-faint">tok </span>
        {fmtTokens(s.tokensIn)}↓ {fmtTokens(s.tokensOut)}↑
      </span>
      <span>
        <span className="text-text-faint">est </span>${s.estCostUsd.toFixed(3)}
      </span>
      <span className="text-text">{wallSec.toFixed(0)}s</span>
    </div>
  );
}
