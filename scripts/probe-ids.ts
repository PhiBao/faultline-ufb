// Probe which router/model IDs this Nexus-plan key accepts, what model each
// serves, and measured tok/s. Provenance for the runtime model decision.
// Run: pnpm exec tsx scripts/probe-ids.ts

import "dotenv/config";
import { fw } from "../src/lib/fireworks";

async function tryId(id: string) {
  try {
    const t0 = Date.now();
    const s = await fw().chat.completions.create({
      model: id,
      messages: [{ role: "user", content: "Reply with exactly: pong" }],
      max_tokens: 8,
      temperature: 0,
      stream: true,
      stream_options: { include_usage: true },
    });
    let text = "";
    let model = "";
    let usage: { prompt_tokens?: number; completion_tokens?: number } | null = null;
    let firstAt: number | null = null;
    for await (const c of s as AsyncIterable<{
      model?: string;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      choices?: { delta?: { content?: string } }[];
    }>) {
      const d = c.choices?.[0]?.delta?.content ?? "";
      if (d) {
        if (firstAt === null) firstAt = Date.now() - t0;
        text += d;
      }
      if (c.model) model = c.model;
      if (c.usage) usage = c.usage;
    }
    const ms = Date.now() - t0;
    const tokPerSec =
      usage?.completion_tokens && firstAt !== null && ms > firstAt
        ? (usage.completion_tokens / ((ms - firstAt) / 1000)).toFixed(0)
        : "?";
    console.log(
      id.padEnd(48),
      "→ served:", model.padEnd(28),
      "ttft:", firstAt, "ms",
      "total:", ms + "ms",
      "tok/s:", tokPerSec,
      "text:", JSON.stringify(text.trim()),
    );
  } catch (e: unknown) {
    console.log(id.padEnd(48), "→ FAIL", String((e as Error).message ?? e).slice(0, 110));
  }
}

async function main() {
  for (const id of [
    "auto",
    "accounts/fireworks/routers/nexus",
    "nexus",
    "firerouter",
    "accounts/fireworks/routers/auto",
  ]) {
    await tryId(id);
  }
}
main();
