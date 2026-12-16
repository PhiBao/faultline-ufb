# BUILD.md — Faultline build entry point

**One-sentence identity**: Faultline is the adversarial verifier for AI-written code — the second machine tries to break what the first one wrote, and only shows you crashes it can prove, as failing tests you can run yourself.

**Event**: Fireworks Ultra-fast Buildathon · Indie track (registered + approved) · **Open-weight-only model option** · submissions due **Mon Dec 21, 2026, 07:59 UTC** (Sun Dec 20, 11:59 PM PST) on HackerSquad.

**Team**: solo founder + coding agent. The build agent runs on Nexus Auto through OpenCode, restricted to Fireworks open models only.

## Package files

- `BUILD.md` (this file) — entry point, rules, build loop.
- `ARCHITECTURE.md` — components, data flow, stack, layout, env vars, deploy.
- `DECISIONS.md` — every settled decision and rejected alternative.
- `DESIGN.md` — design direction, tokens, key screens, anti-slop rules.
- `TASKS.md` — ordered task list (one task = one commit, with verify commands).

## Rules that can disqualify us (from event rules + AGENTS.md §23)

1. **Nexus use is verified**: every commit is made through the Nexus-connected agent (OpenCode on Nexus Auto, open-models-only). Keep usage continuous through Dec 21. Save redacted Analytics + Savings dashboard screenshots at the end (private submission channel).
2. **New project during the window** (started Dec 16 — inside Dec 14–20). Repo is created at T01; no pre-written project code exists before that.
3. **One submission**: Indie track, open-weight-only, submitted once, by the founder only (agent never submits).
4. **Public GitHub repo** with meaningful commit history; small commits per task (`T<id>: <goal>`).
5. **Demo video required** at submission, self-recorded (AI video/voice prohibited); 4 required beats (problem, walkthrough incl. how Nexus was used, real-input demo, "My favorite feature about Fireworks Nexus is…"). **Founder decision at Gate 3** — the build does not plan, script, or record video.
6. **Honest evidence**: measured vs estimated always labeled; no fabricated usage/results; no credentials in public links; keep a timestamped copy of the submission.
7. **Links must stay accessible** through judging: deployed app, repo, run pages — all checked logged-out before submission.
8. Never print, log, or commit secrets. `.env` gitignored; `.env.example` with names only.

## Build loop (per task, in order)

1. Check the task's dependencies are done (marked `[x]` in TASKS.md).
2. Implement only what the task describes, in the listed files. Follow `DECISIONS.md`, `ARCHITECTURE.md`, `DESIGN.md`.
3. Run the task's `Verify` commands; check every `Done when` assertion.
4. Commit as `T<id>: <goal>`.
5. Mark the task done in TASKS.md with a one-line note.

Escalate to the founder (stop and ask, with what was tried, the exact error, and options) when: a verify command still fails after 3 genuine attempts; an SDK/API differs from what ARCHITECTURE.md assumed; a task needs a decision/schema/dependency change; anything touches keys or money beyond the planned budget. Do not add dependencies a task does not name. Do not stub the core claim or the Fireworks integration.

**Highest-risk unknowns first**: T03 (Fireworks runtime + router IDs) and T04 (E2B execution) are spikes with pass/fail gates and named fallbacks (DECISIONS.md D9/D10). The critical path is T03 → T07 → T10 → T18.

## Cost guardrail

Fireworks inference budget: **≤ $40** for the whole build (attack runs are Flash-class; Ultra-fast router costs more than Standard — watch the account meter; if the $40 event credits apply, spend them first). E2B: within the $100 Hobby credit. Fly.io: smallest machine, ~$0–5. If a meter passes 70% of its budget, stop and tell the founder.
