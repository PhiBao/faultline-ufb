import { Wordmark } from "@/components/wordmark";
import { RunForm } from "@/components/run-form";
import * as store from "@/lib/store";

export const dynamic = "force-dynamic";

const EXAMPLES = [
  { label: "hono#4293 · clean PR", url: "github.com/honojs/hono/pull/4293" },
  { label: "hono#5199 · finds issues", url: "github.com/honojs/hono/pull/5199" },
  { label: "cookie#300 · fresh open PR", url: "github.com/jshttp/cookie/pull/300" },
];

const REPO_URL = "https://github.com/PhiBao/faultline-ufb";

export default function Home() {
  const recent = store.getRecentRuns(5);

  return (
    <main className="min-h-screen flex flex-col">
      {/* header hairline band */}
      <header className="hairline-b flex items-center justify-between px-6 py-3">
        <Wordmark />
        <div className="flex items-center gap-4">
          <a
            href={`${REPO_URL}#gold-set-eval`}
            className="label-mono hover:!text-fault"
          >
            eval
          </a>
          <a href={REPO_URL} className="label-mono hover:!text-fault">
            repo
          </a>
        </div>
      </header>

      {/* hero */}
      <section className="flex-1 flex flex-col items-center justify-center gap-8 px-6 py-14">
        <h1
          className="font-display text-3xl sm:text-4xl text-center max-w-3xl"
          style={{ lineHeight: 1.2 }}
        >
          The second machine tries to break what the first one wrote.
        </h1>
        <p className="text-text-dim text-center max-w-xl text-base">
          Paste any public pull request. Faultline generates adversarial tests
          across open models, executes them against the PR and its base, and
          reports only crashes it can <span className="text-text">prove</span> —
          as failing tests you can run yourself.
        </p>
        <RunForm examples={EXAMPLES} />
        <p className="label-mono !text-text-faint normal-case tracking-normal text-xs text-center">
          scope: public Node/TS repos with a runnable test script · ~2 min per
          run · every finding is a failing test + repro, never an opinion
        </p>
      </section>

      {/* proof strip */}
      <section className="hairline-t">
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-line">
          {/* finished runs */}
          <div className="px-6 py-5">
            <div className="flex items-baseline justify-between">
              <span className="label-mono !text-fault">finished runs</span>
              <span className="num text-[10px] text-text-faint">live records</span>
            </div>
            <div className="mt-3 space-y-1.5">
              {recent.length === 0 && (
                <p className="text-xs text-text-dim">
                  no finished runs yet — run one above.
                </p>
              )}
              {recent.map((r) => (
                <a
                  key={r.id}
                  href={`/r/${r.id}`}
                  className="flex items-center justify-between gap-3 py-1 group"
                >
                  <span className="num text-xs text-text truncate group-hover:text-fault">
                    {r.repo}#{r.prNumber}
                  </span>
                  <span className="num text-[11px] shrink-0">
                    {r.findings > 0 ? (
                      <span className="text-break">{r.findings} broken</span>
                    ) : (
                      <span className="text-survive">0 findings</span>
                    )}
                    <span className="text-text-faint">
                      {" "}
                      · {r.attacks} attacks · {(r.wallMs / 1000).toFixed(0)}s →
                    </span>
                  </span>
                </a>
              ))}
            </div>
          </div>

          {/* measured on real history */}
          <div className="px-6 py-5">
            <div className="flex items-baseline justify-between">
              <span className="label-mono !text-fault">measured on real history</span>
              <a
                href={`${REPO_URL}#gold-set-eval`}
                className="label-mono !text-[9px] hover:!text-fault"
              >
                eval table →
              </a>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
              <div>
                <div className="font-display text-xl text-text">16 / 16</div>
                <div className="label-mono !text-[9px] normal-case tracking-normal">
                  historical bugs reproduced · 24 attacks each (3/3 blind)
                </div>
              </div>
              <div>
                <div className="font-display text-xl text-text">1,150–2,085</div>
                <div className="label-mono !text-[9px] normal-case tracking-normal">
                  tok/s measured · Nexus Auto open models
                </div>
              </div>
              <div>
                <div className="font-display text-xl text-text">~$0.03</div>
                <div className="label-mono !text-[9px] normal-case tracking-normal">
                  est. per run · generation + execution
                </div>
              </div>
              <div>
                <div className="font-display text-xl text-text">0</div>
                <div className="label-mono !text-[9px] normal-case tracking-normal">
                  unverified claims — findings require fail(head)+pass(base)
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3-step strip */}
      <section className="hairline-t">
        <div className="max-w-4xl mx-auto grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-x divide-line">
          {[
            {
              n: "01",
              k: "GENERATE",
              d: "~24 attack tests across four adversarial personas, routed through Nexus Auto at up to 2,000 tok/s.",
            },
            {
              n: "02",
              k: "EXECUTE",
              d: "Every attack runs in isolation against the PR head and the base branch in a live sandbox.",
            },
            {
              n: "03",
              k: "PROVE",
              d: "Only differential failures are reported: fails on the PR, passes on main. The crash output is the finding — challenge it and it must prove itself again.",
            },
          ].map((s) => (
            <div key={s.n} className="px-6 py-6">
              <div className="flex items-baseline justify-between">
                <span className="label-mono !text-fault">{s.k}</span>
                <span className="num text-xs text-text-faint">{s.n}</span>
              </div>
              <p className="mt-3 text-sm text-text-dim leading-relaxed">
                {s.d}
              </p>
            </div>
          ))}
        </div>
      </section>

      <footer className="hairline-t px-6 py-4 flex items-center justify-between gap-4">
        <span className="label-mono !text-text-faint">
          Fireworks Ultra-fast Buildathon · indie · open weights only
        </span>
        <a href={REPO_URL} className="label-mono !text-text-faint hover:!text-fault normal-case tracking-normal">
          built with Nexus Auto · github.com/PhiBao/faultline-ufb
        </a>
      </footer>
    </main>
  );
}
