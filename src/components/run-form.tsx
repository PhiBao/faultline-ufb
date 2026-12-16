"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const PR_URL_RE =
  /^(https:\/\/)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/\d+\/?$/;

export function RunForm() {
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const normalized = url.trim().replace(/^https:\/\//, "https://");
    if (!PR_URL_RE.test(normalized)) {
      setError("Enter a public PR URL: github.com/owner/repo/pull/N");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prUrl: normalized }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(body.error ?? `Run rejected (${res.status})`);
        setBusy(false);
        return;
      }
      const { runId } = (await res.json()) as { runId: string };
      router.push(`/run/${runId}`);
    } catch {
      setError("Network error — is the app reachable?");
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-2xl">
      <form onSubmit={submit} className="flex gap-2">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="github.com/owner/repo/pull/123"
          aria-label="GitHub pull request URL"
          spellCheck={false}
          className="num flex-1 bg-bg-sunken border border-line px-3 py-2.5 text-sm text-text placeholder:text-text-faint rounded-xs focus:border-fault outline-none"
        />
        <button
          type="submit"
          disabled={busy}
          className="label-mono !text-fault border border-fault px-5 py-2.5 rounded-xs hover:bg-fault/10 disabled:opacity-40 cursor-pointer"
        >
          {busy ? "STARTING…" : "RUN"}
        </button>
      </form>
      {error && (
        <p className="label-mono !text-break mt-2 normal-case tracking-normal text-xs">
          {error}
        </p>
      )}
    </div>
  );
}
