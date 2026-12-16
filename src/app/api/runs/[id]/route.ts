import { NextResponse } from "next/server";
import * as store from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const run = store.getRun(id);
  if (!run) return NextResponse.json({ error: "run not found" }, { status: 404 });
  return NextResponse.json({
    run,
    attacks: store.getAttacks(id),
    findings: store.getFindings(id),
    logs: store.getLogs(id),
  });
}
