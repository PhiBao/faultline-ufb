import * as store from "@/lib/store";
import { subscribe } from "@/lib/orchestrator";
import { releaseSse, tryAcquireSse } from "@/lib/ratelimit";
import type { SSEEvent } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const run = store.getRun(id);
  if (!run) return new Response("run not found", { status: 404 });

  if (!tryAcquireSse()) {
    return new Response("too many live listeners — retry shortly", { status: 429 });
  }

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (event: SSEEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          cleanup?.();
        }
      };

      // Snapshot first so late subscribers see full state.
      const snapRun = store.getRun(id);
      if (snapRun) {
        send({
          type: "snapshot",
          run: snapRun,
          attacks: store.getAttacks(id),
          findings: store.getFindings(id),
          logs: store.getLogs(id),
        });
      }

      const unsubscribe = subscribe(id, (event) => {
        send(event);
        if (event.type === "run:done" || event.type === "run:error") {
          // Keep the connection briefly so the last events flush, then close.
          setTimeout(() => cleanup?.(), 250);
        }
      });

      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: heartbeat\n\n`));
        } catch {
          cleanup?.();
        }
      }, 15_000);

      cleanup = () => {
        if (!cleanup) return;
        clearInterval(heartbeat);
        unsubscribe();
        releaseSse();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
        cleanup = null;
      };

      req.signal.addEventListener("abort", () => cleanup?.());
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
