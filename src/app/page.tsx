import { Wordmark } from "@/components/wordmark";
import { RunForm } from "@/components/run-form";

export default function Home() {
  return (
    <main className="min-h-screen flex flex-col">
      {/* header hairline band */}
      <header className="hairline-b flex items-center justify-between px-6 py-3">
        <Wordmark />
        <span className="label-mono">adversarial verifier</span>
      </header>

      {/* hero */}
      <section className="flex-1 flex flex-col items-center justify-center gap-8 px-6 py-16">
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
        <RunForm />
        <p className="label-mono !text-text-faint normal-case tracking-normal text-xs">
          scope: public Node/TS repos with a runnable test script · nothing else
          is claimed
        </p>
      </section>

      {/* 3-step strip */}
      <section className="hairline-t">
        <div className="max-w-4xl mx-auto grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-x divide-line">
          {[
            {
              n: "01",
              k: "GENERATE",
              d: "~18 attack tests across three adversarial personas, routed through Nexus Auto at up to 1,200+ tok/s.",
            },
            {
              n: "02",
              k: "EXECUTE",
              d: "Every attack runs in isolation against the PR head and the base branch in a live sandbox.",
            },
            {
              n: "03",
              k: "PROVE",
              d: "Only differential failures are reported: fails on the PR, passes on main. The crash output is the finding.",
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

      <footer className="hairline-t px-6 py-4 flex items-center justify-between">
        <span className="label-mono !text-text-faint">
          Fireworks Ultra-fast Buildathon · indie · open weights only
        </span>
        <span className="label-mono !text-text-faint normal-case tracking-normal">
          built with Nexus Auto
        </span>
      </footer>
    </main>
  );
}
