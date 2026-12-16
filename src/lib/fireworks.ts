// Fireworks runtime layer — the product's entire intelligence runs here.
// OpenAI-compatible SDK pointed at Fireworks serverless (open-weight models only).
// Server-side only: this module reads FIREWORKS_API_KEY and must never be
// imported from client components.

import OpenAI from "openai";

const BASE_URL = "https://api.fireworks.ai/inference/v1";

export interface ModelSpec {
  id: string;
  label: string; // short display label
  /** fallback chain: tried in order on 404/403/timeout */
  fallbacks: string[];
  /** USD per 1M tokens: [input, cachedInput, output] — source: serverless pricing page, Dec 2026 */
  price: [number, number, number];
}

// Runtime model access (T03 spike finding): this Nexus-plan key accepts ONLY
// the Nexus router IDs via the API — direct open-model IDs return 403 ("Your
// Nexus plan includes the Nexus router (firerouter, nexus or auto)...").
// With no closed-provider credentials attached to our requests, `auto` can
// only serve Fireworks-hosted open models (open-weight-only by construction),
// and it is currently routing easy turns to deepseek-v4p1-flash-1214-ultrafast
// (the account's Ultra-fast boost is live). The served model is recorded per
// call and displayed in the UI. Provenance: eval/results/models.json.

// Attack-generation fleet: three adversarial personas, one `auto` turn each.
// Persona + focus diversity decorrelates the attack sets (DECISIONS D3/D4);
// `auto` adds task-aware model diversity on top, visible per call.
export interface GenerationRole extends ModelSpec {
  key: string;
  persona: string; // system-prompt fragment
  focus: string; // instruction fragment
}

export const GENERATION_ROLES: GenerationRole[] = [
  {
    key: "boundary",
    id: "auto",
    label: "auto · boundary",
    fallbacks: ["firerouter"],
    price: [0.375, 0.0075, 1.5],
    persona:
      "You are a regression hunter specializing in boundary conditions: you find the exact inputs where the NEW code behaves differently from the OLD code — empty, huge, negative, unicode, malformed, off-by-one.",
    focus:
      "Focus on boundary values and malformed inputs where the OLD implementation (the '-' lines / base file) handled an input one way and the NEW implementation (the '+' lines / head file) may handle it differently: empty/null/undefined, zero/negative/huge numbers, unicode and control characters, legacy formats the old code accepted, off-by-one edges.",
  },
  {
    key: "contract",
    id: "auto",
    label: "auto · contract",
    fallbacks: ["firerouter"],
    price: [0.375, 0.0075, 1.5],
    persona:
      "You are a regression hunter specializing in API contracts: callers of the old code relied on specific types, return shapes, ordering, accepted input formats, and invariants; you write tests that catch the PR silently breaking them.",
    focus:
      "Focus on contracts the OLD implementation actually guaranteed (read the base file, not just the diff): accepted input formats, return shapes and types, ordering/serialization, idempotence, error behavior, and invariants the old code kept. Write tests asserting those old guarantees still hold after the PR.",
  },
  {
    key: "invariants",
    id: "auto",
    label: "auto · invariants",
    fallbacks: ["firerouter"],
    price: [0.375, 0.0075, 1.5],
    persona:
      "You are a regression hunter specializing in invariants: round-trips, idempotence, ordering, state consistency across repeated calls, and agreement between sibling functions or options.",
    focus:
      "Focus on invariants that held BEFORE the PR: operations that should round-trip (serialize/parse, encode/decode, set/get), idempotence (calling twice equals calling once), ordering of attributes/keys/items, state carried between calls, and consistency between sibling functions or options touched by the same diff.",
  },
  {
    key: "chaos",
    id: "auto",
    label: "auto · chaos",
    fallbacks: ["firerouter"],
    price: [0.375, 0.0075, 1.5],
    persona:
      "You are a regression hunter specializing in error paths and state: you provoke the error paths, resource limits, and state-dependent behaviors where the NEW code fails a case the OLD code handled.",
    focus:
      "Focus on error paths, repeated calls, and state where old and new diverge: inputs that threw a specific error before and now behave differently (or vice versa), error handling that swallows or misclassifies, state carried between calls, resource limits (huge inputs, long loops) the old code survived.",
  },
];

export const REASONING_MODEL: ModelSpec = {
  id: "auto", // Nexus Auto: the same router that built this app
  label: "nexus auto",
  fallbacks: ["firerouter"],
  // Auto routes across Fireworks open models; currently ultra-fast DeepSeek
  // Flash rates — an estimate, labeled as such in the UI.
  price: [0.375, 0.0075, 1.5],
};

// Published serverless rates per 1M tokens [input, cached, output] for models
// Nexus Auto actually serves (so cost estimates track the SERVED model).
const SERVED_PRICES: Record<string, [number, number, number]> = {
  "deepseek-v4p1-flash-1214-ultrafast": [0.375, 0.0075, 1.5],
  "deepseek-v4p1-flash-1214": [0.15, 0.003, 0.6],
  "deepseek-v4p1-flash-1017-ultrafast": [1.2, 0.024, 4.8],
  "deepseek-v4p1-flash-1017": [0.3, 0.006, 1.2],
  "glm-5p3-flash": [0.15, 0.03, 0.5],
  "glm-5p3": [1.4, 0.26, 4.4],
  "kimi-k3": [3.0, 0.3, 15.0],
  "kimi-k3p1-pro": [2.0, 0.2, 10.0],
};

export function priceOf(modelId: string, servedModel?: string): [number, number, number] {
  if (servedModel) {
    const key = servedModel.replace(/^accounts\/fireworks\/(?:models|routers)\//, "");
    if (SERVED_PRICES[key]) return SERVED_PRICES[key];
    for (const [k, v] of Object.entries(SERVED_PRICES)) {
      if (key.startsWith(k)) return v;
    }
  }
  const all: ModelSpec[] = [...GENERATION_ROLES, REASONING_MODEL];
  for (const m of all) {
    if (m.id === modelId) return m.price;
    if (m.fallbacks.includes(modelId)) return m.price;
  }
  return [0.5, 0.05, 2.0];
}

let client: OpenAI | null = null;
export function fw(): OpenAI {
  const apiKey = process.env.FIREWORKS_API_KEY;
  if (!apiKey) throw new Error("FIREWORKS_API_KEY is not set");
  if (!client) {
    client = new OpenAI({ apiKey, baseURL: BASE_URL, timeout: 90_000, maxRetries: 1 });
  }
  return client;
}

export interface CallUsage {
  modelId: string; // the ID that actually served (or last tried)
  tokensIn: number;
  tokensOut: number;
  msFirstToken: number | null;
  msTotal: number;
  tokPerSec: number | null; // measured from stream deltas
  estCostUsd: number;
  servedModel?: string; // response.model if provided
}

export class UsageSink {
  byModel = new Map<string, { calls: number; tokensIn: number; tokensOut: number; ms: number; tokPerSec: number | null; estCostUsd: number }>();
  add(u: CallUsage) {
    const cur = this.byModel.get(u.modelId) ?? { calls: 0, tokensIn: 0, tokensOut: 0, ms: 0, tokPerSec: null, estCostUsd: 0 };
    cur.calls += 1;
    cur.tokensIn += u.tokensIn;
    cur.tokensOut += u.tokensOut;
    cur.ms += u.msTotal;
    cur.tokPerSec = u.tokPerSec; // latest measured rate
    cur.estCostUsd += u.estCostUsd;
    this.byModel.set(u.modelId, cur);
  }
  get totals() {
    let tokensIn = 0, tokensOut = 0, estCostUsd = 0;
    for (const v of this.byModel.values()) {
      tokensIn += v.tokensIn;
      tokensOut += v.tokensOut;
      estCostUsd += v.estCostUsd;
    }
    return { tokensIn, tokensOut, estCostUsd };
  }
  get models() {
    return [...this.byModel.entries()].map(([id, v]) => ({ id, ...v }));
  }
}

/** Thrown when a latency-critical call lands on a known-slow route. */
export class SlowRouteError extends Error {
  servedModel: string;
  constructor(servedModel: string) {
    super(`slow route: ${servedModel}`);
    this.name = "SlowRouteError";
    this.servedModel = servedModel;
  }
}

// Observed slow for long JSON generation (~80–150 tok/s): glm-5p3-flash.
const SLOW_ROUTE_RE = /glm-5p3-flash/i;

export interface StreamOptions {
  messages: { role: "system" | "user" | "assistant"; content: string }[];
  maxTokens?: number;
  temperature?: number;
  jsonMode?: boolean;
  /** "none" | "low" | "medium" | "high" — caps reasoning depth on thinking models */
  reasoningEffort?: "none" | "low" | "medium" | "high";
  /** Abort early if the served route is a known-slow model (re-roll via router). */
  rejectSlowRoutes?: boolean;
  signal?: AbortSignal;
}

export interface StreamResult {
  text: string;
  usage: CallUsage;
}

/** Streaming chat completion with measured tok/s and cost accounting. */
export async function streamChat(
  modelId: string,
  opts: StreamOptions,
): Promise<StreamResult> {
  const t0 = Date.now();
  let firstTokenAt: number | null = null;
  let text = "";
  let tokensOut = 0;
  let tokensIn = 0;
  let servedModel: string | undefined;

  const stream = await fw().chat.completions.create({
    model: modelId,
    messages: opts.messages,
    max_tokens: opts.maxTokens ?? 4096,
    temperature: opts.temperature ?? 0.7,
    stream: true,
    stream_options: { include_usage: true },
    ...(opts.reasoningEffort ? { reasoning_effort: opts.reasoningEffort } : {}),
    ...(opts.jsonMode ? { response_format: { type: "json_object" as const } } : {}),
  }, { signal: opts.signal });

  let reasoningChars = 0;
  for await (const chunk of stream) {
    if (chunk.model) servedModel = chunk.model;
    if (opts.rejectSlowRoutes && servedModel && SLOW_ROUTE_RE.test(servedModel) && text.length < 40) {
      try {
        (stream as unknown as { controller?: AbortController }).controller?.abort();
      } catch {
        /* already closed */
      }
      throw new SlowRouteError(servedModel);
    }
    const choice = chunk.choices?.[0] as
      | { delta?: { content?: string | null; reasoning_content?: string | null } }
      | undefined;
    const delta = choice?.delta?.content ?? "";
    // DeepSeek-style reasoning models emit reasoning_content before content.
    const reasoning = choice?.delta?.reasoning_content ?? "";
    if (reasoning) {
      if (firstTokenAt === null) firstTokenAt = Date.now();
      reasoningChars += reasoning.length;
    }
    if (delta) {
      if (firstTokenAt === null) firstTokenAt = Date.now();
      text += delta;
    }
    if (chunk.usage) {
      tokensIn = chunk.usage.prompt_tokens ?? tokensIn;
      tokensOut = chunk.usage.completion_tokens ?? tokensOut;
    }
    if (chunk.model) servedModel = chunk.model;
  }

  const msTotal = Date.now() - t0;
  // Fallback estimates when usage isn't reported: ~4 chars per token.
  if (!tokensOut) tokensOut = Math.ceil((text.length + reasoningChars) / 4);
  if (!tokensIn) tokensIn = Math.ceil(opts.messages.reduce((a, m) => a + m.content.length, 0) / 4);
  // tok/s counts ALL generated tokens (reasoning + content) once content starts
  // arriving; reasoning tokens are real generated tokens and real cost.
  const genMs = firstTokenAt !== null ? msTotal - (firstTokenAt - t0) : null;
  const tokPerSec = genMs && genMs > 0 ? Number((tokensOut / (genMs / 1000)).toFixed(1)) : null;

  const [pin, , pout] = priceOf(modelId, servedModel);
  const usage: CallUsage = {
    modelId,
    tokensIn,
    tokensOut,
    msFirstToken: firstTokenAt !== null ? firstTokenAt - t0 : null,
    msTotal,
    tokPerSec,
    estCostUsd: (tokensIn * pin + tokensOut * pout) / 1_000_000,
    servedModel,
  };
  return { text, usage };
}

/** Model call with fallback chain on 404/403/model-unavailable errors. */
export async function streamChatWithFallback(
  spec: ModelSpec,
  opts: StreamOptions,
): Promise<StreamResult & { usedId: string }> {
  const ids = [spec.id, ...spec.fallbacks];
  let lastErr: unknown = null;
  for (const id of ids) {
    try {
      const r = await streamChat(id, opts);
      return { ...r, usedId: id };
    } catch (e: unknown) {
      const err = e as { status?: number; message?: string };
      const fatal = err.status && ![403, 404, 429, 500, 503].includes(err.status);
      lastErr = e;
      if (fatal) throw e; // validation/credit errors: don't retry with fallback
    }
  }
  throw lastErr ?? new Error("all model IDs failed");
}

/**
 * JSON-strict call: prompt instructs JSON; parse-validate; on failure retry
 * once with the parse error fed back. Tolerates markdown fences.
 */
export async function callJson<T>(
  modelId: string,
  opts: StreamOptions,
  validate: (parsed: unknown) => T,
): Promise<{ data: T; usage: CallUsage; raw: string }> {
  let lastRaw = "";
  let lastError = "";

  for (let attempt = 0; attempt < 2; attempt++) {
    const messages =
      attempt === 0
        ? opts.messages
        : [
            ...opts.messages,
            { role: "assistant" as const, content: lastRaw || "(empty)" },
            {
              role: "user" as const,
              content:
                `Your previous output was not valid JSON for the required schema: ${lastError}\n` +
                `Return ONLY the corrected JSON. No prose, no markdown fences.`,
            },
          ];
    const r = await streamChat(modelId, {
      ...opts,
      messages,
      // First attempt uses JSON mode; retry falls back to prompt-only JSON
      // (some reasoning-model routes return empty content with json_object).
      jsonMode: attempt === 0,
      temperature: attempt === 0 ? opts.temperature : 0.2,
      // Empty output usually means reasoning consumed the token budget:
      // retry with reasoning OFF and a larger budget (fast + reliable).
      reasoningEffort: attempt === 0 ? opts.reasoningEffort : "none",
      maxTokens: attempt === 0 ? opts.maxTokens : Math.min(20000, Math.round((opts.maxTokens ?? 4096) * 1.6)),
    });
    lastRaw = r.text;
    const stripped = r.text
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/```\s*$/, "");
    if (!stripped) {
      lastError = "empty output (reasoning likely consumed the token budget)";
      continue;
    }
    try {
      const parsed = JSON.parse(stripped);
      return { data: validate(parsed), usage: r.usage, raw: r.text };
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(`model did not return valid JSON after retry: ${lastError}`);
}

/**
 * JSON call with a router fallback chain: if every attempt on spec.id fails
 * (e.g. `auto` routed to a model that returns empty content for this prompt),
 * try the fallback router IDs (firerouter serves deepseek-v4p1-flash-1214).
 */
export async function callJsonWithFallback<T>(
  spec: ModelSpec,
  opts: StreamOptions,
  validate: (parsed: unknown) => T,
): Promise<{ data: T; usage: CallUsage; raw: string; usedId: string }> {
  // Router (`auto`) is a per-turn lottery: try twice rejecting known-slow
  // routes (cheap early abort), then accept ANY route so attacks still land,
  // then the fallback router (also accepts any route). Abort signals stop all.
  const attempts: { id: string; reject: boolean }[] = opts.rejectSlowRoutes
    ? [
        { id: spec.id, reject: true },
        { id: spec.id, reject: true },
        { id: spec.id, reject: false },
        ...spec.fallbacks.map((id) => ({ id, reject: false })),
      ]
    : [spec.id, ...spec.fallbacks].map((id) => ({ id, reject: false }));

  let lastErr: unknown = null;
  for (const a of attempts) {
    if (opts.signal?.aborted) throw new Error("Request was aborted.");
    try {
      const r = await callJson(a.id, { ...opts, rejectSlowRoutes: a.reject }, validate);
      return { ...r, usedId: a.id };
    } catch (e) {
      lastErr = e;
      if (opts.signal?.aborted) throw e;
    }
  }
  throw lastErr ?? new Error("all router IDs failed");
}
