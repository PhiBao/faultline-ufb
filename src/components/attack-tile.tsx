// One attack = one tile. States: generating → ready/running → survived |
// broken | preexisting | errored. State-change flips only (120ms).

import type { Attack } from "@/lib/types";

const ROLE_LABEL: Record<string, string> = {
  boundary: "BND",
  contract: "CTR",
  invariants: "INV",
  chaos: "CHA",
  repair: "RPR",
  challenge: "CHL",
};

function modelTag(a: Attack): string {
  const m = (a.servedModel ?? a.model).toLowerCase();
  if (m.includes("ultrafast")) return "UF";
  if (m.includes("glm")) return "GLM";
  if (m.includes("kimi")) return "KIMI";
  if (m.includes("deepseek")) return "DS";
  return "auto";
}

function stateOf(a: Attack): "queued" | "running" | "survived" | "broken" | "preexisting" | "errored" {
  if (a.verdict === "regression") return "broken";
  if (a.verdict === "survived") return "survived";
  if (a.verdict === "preexisting") return "preexisting";
  if (a.verdict === "errored") return "errored";
  if (a.phase === "generating" || a.phase === "repairing") return "running";
  return "queued";
}

export function AttackTile({ attack, executing }: { attack: Attack; executing: boolean }) {
  const st = stateOf(attack);
  const color =
    st === "broken"
      ? "var(--break)"
      : st === "survived"
        ? "var(--survive)"
        : st === "preexisting"
          ? "var(--fault-deep)"
          : st === "errored"
            ? "var(--text-faint)"
            : executing || st === "running"
              ? "var(--fault)"
              : "var(--line-strong)";

  const glyph =
    st === "broken" ? "✕" : st === "survived" ? "✓" : st === "preexisting" ? "≈" : st === "errored" ? "!" : st === "running" ? "…" : "·";

  return (
    <div
      className="border px-2 py-1.5 transition-colors duration-150 min-w-0"
      style={{
        borderColor: st === "queued" ? "var(--line)" : color,
        background: st === "broken" ? "rgba(255,92,77,0.06)" : st === "survived" ? "rgba(61,214,140,0.04)" : "var(--bg-raised)",
        borderRadius: 2,
      }}
      title={attack.hypothesis}
    >
      <div className="flex items-center justify-between gap-1.5">
        <span className="label-mono !text-[9px] !text-text-faint">
          {ROLE_LABEL[attack.role] ?? attack.role.slice(0, 3).toUpperCase()}
          <span className="text-text-faint/60"> · {modelTag(attack)}</span>
        </span>
        <span className="num text-[11px]" style={{ color }}>
          {glyph}
          {attack.head?.ms ? ` ${attack.head.ms}ms` : ""}
        </span>
      </div>
      <div className="text-[11px] leading-tight mt-1 text-text-dim truncate">{attack.name}</div>
    </div>
  );
}
