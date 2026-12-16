import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Lightweight liveness endpoint used by the orchestrator keep-alive while a
// run is active (so Fly auto-stop does not stop the machine mid-run).
export async function GET() {
  return NextResponse.json({ ok: true });
}
