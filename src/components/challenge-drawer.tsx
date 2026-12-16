"use client";

// Challenge drawer: slide-over panel to dispute a finding. The model defends
// with code evidence, withdraws, or runs a focused re-attack (may take ~2 min
// — the UI says so honestly).

import { useState } from "react";
import type { Finding } from "@/lib/types";

export function ChallengeDrawer({
  finding,
  runId,
  onClose,
  onUpdate,
}: {
  finding: Finding;
  runId: string;
  onClose: () => void;
  onUpdate: (f: Finding) => void;
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    const text = message.trim();
    if (!text || busy) return;
    setError(null);
    setBusy(true);
    // optimistic: show the user's message immediately
    const optimistic: Finding = {
      ...finding,
      challenge: {
        messages: [...(finding.challenge?.messages ?? []), { role: "user", text }],
        reAttackId: finding.challenge?.reAttackId,
        withdrawn: finding.challenge?.withdrawn,
      },
    };
    onUpdate(optimistic);
    setMessage("");
    try {
      const res = await fetch(`/api/runs/${runId}/findings/${finding.id}/challenge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      const body = (await res.json()) as { finding?: Finding; error?: string };
      if (!res.ok || !body.finding) {
        setError(body.error ?? `challenge failed (${res.status})`);
        onUpdate(finding);
      } else {
        onUpdate(body.finding);
      }
    } catch {
      setError("network error — try again");
      onUpdate(finding);
    } finally {
      setBusy(false);
    }
  }

  const msgs = finding.challenge?.messages ?? [];

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <button
        aria-label="close challenge drawer"
        onClick={onClose}
        className="flex-1 bg-black/50 cursor-default"
      />
      <div className="w-full max-w-md bg-bg border-l border-line-strong flex flex-col h-full">
        <header className="hairline-b px-4 py-3 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="label-mono !text-fault">challenge finding</div>
            <div className="text-sm text-text mt-1 truncate">{finding.title}</div>
          </div>
          <button onClick={onClose} className="label-mono !text-text-faint hover:!text-fault cursor-pointer shrink-0">
            close ✕
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {msgs.length === 0 && (
            <p className="text-xs text-text-dim leading-relaxed">
              Disagree with this finding? Say why. The author either defends it with code evidence,
              concedes, or writes a focused re-attack and <span className="text-text">executes it for real</span> to settle the question.
              A finding can be withdrawn — and withdrawals stay visible.
            </p>
          )}
          {msgs.map((m, i) => (
            <div key={i} className={`border p-2.5 ${m.role === "user" ? "border-line-strong bg-bg-raised" : "border-line bg-bg-sunken"}`}>
              <div className="label-mono !text-[9px] !text-text-faint mb-1">
                {m.role === "user" ? "you" : "faultline"}
              </div>
              <p className="text-xs text-text leading-relaxed whitespace-pre-wrap">{m.text}</p>
            </div>
          ))}
          {busy && (
            <div className="label-mono !text-fault normal-case tracking-normal text-xs">
              checking the claim… a re-attack boots fresh sandboxes (~2 min) — honest latency
            </div>
          )}
          {error && <div className="text-xs text-break">{error}</div>}
        </div>

        <footer className="hairline-t p-3 flex gap-2">
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
            }}
            rows={2}
            placeholder="This finding is wrong because…"
            disabled={busy}
            className="flex-1 bg-bg-sunken border border-line px-2.5 py-2 text-xs text-text placeholder:text-text-faint focus:border-fault outline-none resize-none"
          />
          <button
            onClick={send}
            disabled={busy || !message.trim()}
            className="label-mono !text-fault border border-fault px-3 hover:bg-fault/10 disabled:opacity-40 cursor-pointer"
          >
            {busy ? "…" : "SEND"}
          </button>
        </footer>
      </div>
    </div>
  );
}
