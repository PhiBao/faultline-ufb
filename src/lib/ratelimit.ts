// In-memory rate limiting. No accounts in v1: public runs, per-IP caps,
// global cap, and an SSE client cap. Runs are public — an IP is tracked only
// in memory for abuse control, never persisted (see README privacy note).

const PER_IP_ACTIVE = 2;
const GLOBAL_ACTIVE = Number(process.env.MAX_CONCURRENT_RUNS ?? 4);
const SSE_CLIENT_CAP = 20;

const activeByIp = new Map<string, number>();

export function ipOf(req: Request): string {
  const fwd = req.headers.get("fly-client-ip") ?? req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return "local";
}

export function tryAcquireRunSlot(ip: string): { ok: boolean; reason?: string } {
  pruneDone(); // counts recomputed from the store each call via callback set by orchestrator
  if (activeCount && activeCount() >= GLOBAL_ACTIVE) {
    return { ok: false, reason: "server busy: too many concurrent runs — retry in a minute" };
  }
  const cur = activeByIp.get(ip) ?? 0;
  if (cur >= PER_IP_ACTIVE) {
    return { ok: false, reason: `limit: ${PER_IP_ACTIVE} concurrent runs per visitor` };
  }
  activeByIp.set(ip, cur + 1);
  return { ok: true };
}

export function releaseRunSlot(ip: string): void {
  const cur = activeByIp.get(ip) ?? 0;
  if (cur <= 1) activeByIp.delete(ip);
  else activeByIp.set(ip, cur - 1);
}

// The orchestrator registers a callback that returns the global active count
// from the store (source of truth), so restarts reclaim slots correctly.
let activeCount: (() => number) | null = null;
export function registerActiveCounter(fn: () => number): void {
  activeCount = fn;
}

function pruneDone(): void {
  // Nothing to do here: the global count comes from the store callback.
  // Per-IP entries decay below.
  if (activeByIp.size > 1000) activeByIp.clear();
}

// SSE client cap
let sseClients = 0;
export function tryAcquireSse(): boolean {
  if (sseClients >= SSE_CLIENT_CAP) return false;
  sseClients++;
  return true;
}
export function releaseSse(): void {
  sseClients = Math.max(0, sseClients - 1);
}
