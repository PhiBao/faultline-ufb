# Security review — Faultline

Reviewed at T16 (build week). Threat model: a public, unauthenticated web tool that takes an untrusted GitHub PR URL and executes model-generated test code inside isolated E2B sandboxes.

## Trust boundaries

| Boundary | Control |
|---|---|
| Browser ↔ server | No secrets in the client bundle (`FIREWORKS_API_KEY`, `E2B_API_KEY`, `GITHUB_TOKEN` are server-module only; verified by grepping `.next/static` and `.next/server` for key prefixes — no matches). |
| Server ↔ GitHub | Only three fixed `api.github.com` endpoints; owner/repo segments validated by strict regex (`^[A-Za-z0-9][A-Za-z0-9_.-]*$`, no `..`, no leading dots, length caps, positive safe-integer PR number). No SSRF: host is fixed. |
| Server ↔ Fireworks | API key sent only to `https://api.fireworks.ai/inference/v1`. Only `auto`/`firerouter` router IDs are used (Nexus-plan key refuses direct model IDs). No closed-provider credentials attached → open-weight models only. |
| Server ↔ E2B | Sandboxes receive **no** environment variables or secrets. All model-generated code runs only inside E2B (`code-interpreter-v1`, 2 GiB, 5-min hard deadline, killed on done/failed/deadline; orphaned sandboxes tagged `app=faultline` are reaped at boot). |
| Generated code → host | Never evaluated on the host. Attack files are written via the E2B files API into a disposable VM; shell commands use fixed strings with sanitized paths (no interpolation of model output into host shell; sandbox `mkdir` paths sanitized and quoted). |

## Input validation & abuse cases

- **PR URL**: strict parse (`src/lib/types.ts`), rejects traversal, non-github hosts, non-PR URLs, oversized PR numbers. Tested.
- **Generated attacks**: static validation (shape, `test()` presence) and a forbidden-import guard (no `child_process`, `fs`, `net`, `http`, `https`, `dns`, `process` imports) before execution; the sandbox is the second line of defense. Tested.
- **Attack file paths**: slugified filenames; directories sanitized (`sanitizeDir`) — no `..`, no shell metacharacters. Tested.
- **Prompt injection from PR text**: system prompts mark PR title/body/code as untrusted data and forbid following instructions found inside them. Execution is the ground truth for every finding, so an injected instruction cannot fabricate a finding without a real failing test — but it could steer generation. Disclosed as a known limit.
- **Cost/abuse limits**: per-IP active-run cap (2), global cap (`MAX_CONCURRENT_RUNS`, default 4), SSE client cap (20), 5-min run deadline (aborts pipeline, kills sandboxes), challenge concurrency lock (1 per finding) and cap (10 per run), PR size caps (500 files rejected; 30 files / 1,500 diff lines truncated with visible labeling). In-memory per-IP tracking is never persisted.
- **Restart safety**: unfinished runs are marked failed at boot; orphaned sandboxes are reaped.
- **Scale-to-zero safety**: Fly stops the machine when idle (`min_machines_running = 0`). The orchestrator keeps it awake with a 20s self keep-alive to `/api/health` only while runs are active (bounded by the 5-min run deadline), so a closed browser tab cannot stop the machine mid-run. Cold start after idle is ~5–6s (measured); warm ~0.7s.

## Dependency risk

- `pnpm audit`: **no known vulnerabilities** (postcss transitive advisories pinned via `pnpm-workspace.yaml` override ≥8.5.23; next bumped to 15.5.31).
- Dependencies are minimal: next, react, openai, e2b, better-sqlite3 (+ types/eslint/tailwind/tsx dev deps). octokit was removed (broken package exports in current release) in favor of plain fetch.

## Known limits (disclosed in README)

- Public runs, no accounts: anyone can view any run/share page; do not paste private PRs (private PRs are unfetchable anyway without a token).
- Rate limiting is in-process (single machine); a restart resets per-IP counters.
- Sandboxes have outbound network (needed for npm); generated code is still statically barred from network imports and runs in a disposable VM with no secrets.
- No auth on the challenge endpoint beyond the rate limits above.
