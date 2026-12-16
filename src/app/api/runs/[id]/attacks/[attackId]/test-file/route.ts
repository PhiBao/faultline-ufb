import * as store from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string; attackId: string }> },
) {
  const { id, attackId } = await params;
  const attack = store.getAttacks(id).find((a) => a.id === attackId);
  if (!attack) return new Response("attack not found", { status: 404 });
  const filename = attack.testFile.split("/").pop() ?? "attack.faultline.test.ts";
  return new Response(attack.testCode, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename.replace(/[^a-zA-Z0-9._-]/g, "_")}"`,
      "Cache-Control": "public, max-age=3600",
    },
  });
}
