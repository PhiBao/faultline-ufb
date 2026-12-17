import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import * as store from "@/lib/store";
import { SeismoMark } from "@/components/wordmark";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const run = store.getRun(id);
  if (!run) return { title: "Faultline run" };
  const broken = store.getFindings(id).length;
  const title =
    broken > 0
      ? `Faultline · ${broken} broken on ${run.repo}#${run.prNumber}`
      : `Faultline · ${run.stats.attacksRun} attacks, 0 findings on ${run.repo}#${run.prNumber}`;
  const description = `Adversarial verification of ${run.repo}#${run.prNumber}: ${run.stats.attacksGenerated} generated attacks, ${run.stats.survivors} survived, ${run.stats.findings} broken. Every finding is a failing test you can run yourself.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "article" },
    twitter: { card: "summary_large_image", title, description },
  };
}

function shortModel(id: string): string {
  return id
    .replace("deepseek-v4p1-flash-1214-ultrafast", "deepseek-v4p1-flash-1214-ultrafast")
    .replace("accounts/fireworks/", "");
}

export default async function SharePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const run = store.getRun(id);
  if (!run) notFound();
  const attacks = store.getAttacks(id);
  const findings = store.getFindings(id);
  const broken = attacks.filter((a) => a.verdict === "regression").length;
  const survived = attacks.filter((a) => a.verdict === "survived").length;
  const preexisting = attacks.filter((a) => a.verdict === "preexisting").length;
  const errored = attacks.filter((a) => a.verdict === "errored").length;

  return (
    <main className="min-h-screen">
      <header className="hairline-b px-4 sm:px-6 py-3 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2">
          <SeismoMark width={22} height={14} />
          <span className="font-display text-sm tracking-wider">FAULTLINE</span>
        </Link>
        <span className="label-mono">public run record</span>
      </header>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        <section>
          <div className="label-mono !text-fault">verdict</div>
          <h1 className="font-display text-2xl sm:text-3xl mt-2">
            {run.repo}#{run.prNumber}
          </h1>
          <div className="num text-xs text-text-dim mt-1">
            head {run.headSha.slice(0, 10) || "?"} ← base {run.baseSha.slice(0, 10) || "?"} · {run.status}
            {run.truncated ? " · truncated (D6 caps)" : ""}
          </div>

          <div
            className="border mt-4 p-5"
            style={{
              borderColor: broken > 0 ? "var(--break)" : "var(--survive)",
              background: broken > 0 ? "rgba(255,92,77,0.05)" : "rgba(61,214,140,0.04)",
            }}
          >
            {broken > 0 ? (
              <>
                <div className="font-display text-3xl" style={{ color: "var(--break)" }}>
                  {findings.length} BROKEN
                </div>
                <div className="num text-xs text-text-dim mt-1">
                  {attacks.length} attacks · {survived} survived · {preexisting} preexisting · {errored} errored
                </div>
              </>
            ) : (
              <>
                <div className="font-display text-3xl" style={{ color: "var(--survive)" }}>
                  {attacks.length} ATTACKS · 0 SURVIVORS
                </div>
                <div className="num text-xs text-text-dim mt-1">
                  {survived} survived · {preexisting} preexisting · {errored} errored — no differential failures
                </div>
              </>
            )}
            {run.baselinePassed === false && (
              <div className="label-mono !text-fault !text-[10px] mt-2">
                baseline suite did not fully pass on base{run.baselineSummary ? ` (${run.baselineSummary})` : ""} — findings labeled unresolved-baseline
              </div>
            )}
            {(run.stats.models ?? []).length > 0 && (
              <div className="label-mono !text-[10px] !text-text-dim mt-2 normal-case tracking-normal">
                Nexus Auto routed {(run.stats.models ?? []).reduce((a, m) => a + m.calls, 0)} model turns across{" "}
                {(run.stats.models ?? []).length} open model{(run.stats.models ?? []).length > 1 ? "s" : ""} (
                {(run.stats.models ?? []).map((m) => `${shortModel(m.id)} ×${m.calls}`).join(", ")}) at up to{" "}
                {Math.round(Math.max(0, ...(run.stats.models ?? []).map((m) => m.tokPerSec ?? 0)))} tok/s measured.
              </div>
            )}
          </div>
        </section>

        {findings.length > 0 && (
          <section>
            <div className="label-mono mb-3">findings</div>
            <div className="space-y-4">
              {findings.map((f) => (
                <article key={f.id} className="border border-line bg-bg-raised p-4" style={{ borderLeft: "2px solid var(--break)" }}>
                  <header className="flex items-start justify-between gap-2">
                    <h2 className="text-base text-text">{f.title}</h2>
                    <div className="flex gap-1.5 shrink-0">
                      {f.duplicateCount && f.duplicateCount > 1 && (
                        <span className="label-mono !text-[9px] !text-fault border border-fault-deep px-1 py-0.5">
                          ×{f.duplicateCount}
                        </span>
                      )}
                      <span className="label-mono !text-[9px] !text-break border border-break px-1 py-0.5">{f.severity}</span>
                    </div>
                  </header>
                  <p className="text-sm text-text-dim mt-2">{f.hypothesis}</p>
                  <div className="label-mono !text-[9px] !text-break mt-4 mb-1">crash output</div>
                  <pre className="bg-bg-sunken border-l-2 border-break px-3 py-2 num text-[11px] text-text overflow-x-auto whitespace-pre-wrap break-words">
                    {f.crashOutput}
                  </pre>
                  <div className="label-mono !text-[9px] mt-3 mb-1">repro</div>
                  <code className="block bg-bg-sunken border border-line px-3 py-2 num text-[11px] text-text-dim break-all">
                    {f.reproCmd}
                  </code>
                  <div className="label-mono !text-[9px] mt-3 mb-1">failing test</div>
                  <pre className="bg-bg-sunken border border-line px-3 py-2 num text-[11px] text-text overflow-x-auto whitespace-pre-wrap break-words">
                    {f.testCode}
                  </pre>
                  <div className="num text-[10px] text-text-faint mt-3">
                    origin model: {shortModel(f.originModel)}
                    {f.targetFile ? ` · target: ${f.targetFile}` : ""}
                    {f.challenge?.withdrawn ? " · withdrawn after challenge" : ""}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        <section>
          <div className="label-mono mb-3">all attacks</div>
          <div className="border border-line divide-y divide-line">
            {attacks.map((a) => (
              <div key={a.id} className="px-3 py-2 flex items-center gap-3 text-xs">
                <span
                  className="label-mono !text-[9px] w-16 shrink-0"
                  style={{
                    color:
                      a.verdict === "regression"
                        ? "var(--break)"
                        : a.verdict === "survived"
                          ? "var(--survive)"
                          : "var(--text-dim)",
                  }}
                >
                  {a.verdict ?? a.phase}
                </span>
                <span className="text-text-dim truncate flex-1">{a.name}</span>
                <span className="num text-[10px] text-text-faint shrink-0">
                  head {a.head?.status ?? "—"} · base {a.base?.status ?? "—"} · {a.head?.ms ?? "—"}ms
                </span>
              </div>
            ))}
          </div>
        </section>

        <section>
          <div className="label-mono mb-3">measured stats</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-line border border-line">
            {[
              ["wall time", `${(run.stats.wallMs / 1000).toFixed(1)}s`],
              ["attacks generated", String(run.stats.attacksGenerated)],
              ["attacks executed", String(run.stats.attacksRun)],
              ["est. cost (USD)", `$${run.stats.estCostUsd.toFixed(4)}`],
              ["tokens in", String(run.stats.tokensIn)],
              ["tokens out", String(run.stats.tokensOut)],
              ["peak tok/s (measured)", String(Math.round(Math.max(0, ...run.stats.models.map((m) => m.tokPerSec ?? 0))))],
              ["baseline suite", run.baselinePassed === null ? "—" : run.baselinePassed ? "passed" : "failed"],
            ].map(([k, v]) => (
              <div key={k} className="bg-bg-raised p-3">
                <div className="label-mono !text-[9px] !text-text-faint">{k}</div>
                <div className="num text-sm text-text mt-1">{v}</div>
              </div>
            ))}
          </div>
          <div className="mt-3 space-y-1">
            {(run.stats.models ?? []).map((m) => (
              <div key={m.id} className="num text-[10px] text-text-dim">
                {m.id} · {m.calls} calls · {m.tokensIn}↓ {m.tokensOut}↑ · {m.tokPerSec ?? "—"} tok/s · est $
                {m.estCostUsd.toFixed(4)}
              </div>
            ))}
            <div className="num text-[10px] text-text-faint">
              cost figures are estimates from published per-token rates; tok/s is measured from stream deltas.
            </div>
          </div>
        </section>

        <footer className="hairline-t pt-4 flex items-center justify-between gap-4">
          <span className="label-mono !text-text-faint normal-case tracking-normal text-xs">
            Faultline — the adversarial verifier for AI-written code
          </span>
          <a
            href={`/api/runs/${id}`}
            download={`faultline-${id}.json`}
            className="label-mono !text-fault border border-fault-deep px-2 py-1"
          >
            raw JSON
          </a>
        </footer>
      </div>
    </main>
  );
}
