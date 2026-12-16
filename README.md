# FAULTLINE

**The second machine tries to break what the first one wrote — and only shows you crashes it can prove, as failing tests you can run yourself.**

Faultline is the adversarial verifier for AI-written code. Paste any public GitHub pull request; it generates adversarial attack tests in parallel across open models on Fireworks, executes them against the PR and its base branch in isolated sandboxes, and reports only **differential failures** — a test that fails on the PR and passes on main, with the crash output and a repro command you can run yourself.

- Live app: (deployed link lands here)
- Built for the [Fireworks Ultra-fast Buildathon](https://ultra-fast-buildathon.fireworks.ai/) — Indie track, open-weight-only models.

> README is expanded to the full submission-quality document later in the build (task T19). The planning package for this build lives in [`AGENTS-PLAN/`](./AGENTS-PLAN).
