import { NextResponse } from "next/server";
import { newId, parsePrUrl } from "@/lib/types";
import * as store from "@/lib/store";
import { startRun } from "@/lib/orchestrator";
import { ipOf, tryAcquireRunSlot } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: { prUrl?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const prUrl = typeof body.prUrl === "string" ? body.prUrl.trim() : "";
  const parsed = parsePrUrl(prUrl);
  if (!parsed) {
    return NextResponse.json(
      { error: "Enter a public PR URL: github.com/owner/repo/pull/N" },
      { status: 400 },
    );
  }

  const ip = ipOf(req);
  const slot = tryAcquireRunSlot(ip);
  if (!slot.ok) {
    return NextResponse.json({ error: slot.reason }, { status: 429 });
  }

  const id = newId("run");
  const now = Date.now();
  const normalized = prUrl.startsWith("http") ? prUrl : `https://${prUrl}`;
  store.createRun(id, normalized, parsed.repo, parsed.prNumber, now);
  const run = store.getRun(id);
  if (!run) {
    return NextResponse.json({ error: "failed to create run" }, { status: 500 });
  }
  startRun(run, ip);
  return NextResponse.json({ runId: id }, { status: 201 });
}
