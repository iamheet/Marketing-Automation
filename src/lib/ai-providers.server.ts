// Swappable AI provider layer. One call shape in, one call shape out (raw text expected to be
// JSON) — draftWithAI (generate.server.ts) owns prompt-building and schema validation; this file
// only knows how to reach each provider's API and classify a rate limit, nothing else.
//
// Never logs an API key or a full prompt: callers only ever see a status code and a short,
// provider-agnostic message from here, never request/response bodies.
import Anthropic from "@anthropic-ai/sdk";

export type AIProvider = "anthropic" | "openai-compatible" | "gemini";

export type AIConfig = {
  provider: AIProvider;
  apiKey: string;
  model: string;
  baseUrl?: string | undefined;
};

export class AIProviderError extends Error {
  status: number | undefined;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "AIProviderError";
    this.status = status;
  }
}

const DEFAULT_PROVIDER: AIProvider = "anthropic";
const DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-5-5";
const RATE_LIMIT_BACKOFF_MS = 1500;
// 90s, not 30s: a reasoning-style model (confirmed with NVIDIA's own Nemotron models during
// testing — real draft prompts took ~35s and over 2,000 hidden reasoning tokens before writing
// the actual answer) needs real wall-clock room, not just a bigger token budget.
const REQUEST_TIMEOUT_MS = 90_000;

function isAIProvider(value: string): value is AIProvider {
  return value === "anthropic" || value === "openai-compatible" || value === "gemini";
}

/** Reads AI_PROVIDER / AI_BASE_URL / AI_MODEL / AI_API_KEY. Throws AIProviderError on a missing
 * or invalid combination — never on a bad network call, only on bad configuration. */
export function getAIConfig(): AIConfig {
  const providerRaw = (process.env["AI_PROVIDER"] ?? "").trim();
  const provider: AIProvider =
    providerRaw === ""
      ? DEFAULT_PROVIDER
      : (() => {
          if (!isAIProvider(providerRaw)) {
            throw new AIProviderError(
              `AI_PROVIDER must be one of "openai-compatible", "gemini" or "anthropic" (got "${providerRaw}").`,
            );
          }
          return providerRaw;
        })();

  const apiKey = (process.env["AI_API_KEY"] ?? "").trim();
  if (!apiKey) throw new AIProviderError("AI_API_KEY is not set.");

  const modelRaw = (process.env["AI_MODEL"] ?? "").trim();
  const model = modelRaw || (provider === "anthropic" ? DEFAULT_ANTHROPIC_MODEL : "");
  if (!model) throw new AIProviderError(`AI_MODEL is required for provider "${provider}".`);

  const baseUrl = (process.env["AI_BASE_URL"] ?? "").trim() || undefined;
  if (provider === "openai-compatible" && !baseUrl) {
    throw new AIProviderError('AI_BASE_URL is required for AI_PROVIDER="openai-compatible".');
  }

  return { provider, apiKey, model, baseUrl };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toProviderError(error: unknown, status?: number): AIProviderError {
  if (error instanceof AIProviderError) return error;
  const message = error instanceof Error ? error.message : "AI provider request failed.";
  return new AIProviderError(message, status);
}

/** One backoff-and-retry on a 429 from an API that throws on a non-2xx status (the Anthropic
 * SDK). Anything else is thrown as-is, wrapped only to a plain AIProviderError. */
async function withOneRetryOn429Thrown<T>(
  attempt: () => Promise<T>,
  statusOf: (error: unknown) => number | undefined,
): Promise<T> {
  try {
    return await attempt();
  } catch (error) {
    if (statusOf(error) !== 429) throw toProviderError(error, statusOf(error));
    await sleep(RATE_LIMIT_BACKOFF_MS);
    try {
      return await attempt();
    } catch (retryError) {
      throw toProviderError(retryError, statusOf(retryError));
    }
  }
}

/** Same, for an API reached by fetch, which never throws on a non-2xx status — the retry
 * decision is made on the Response itself instead of on a caught exception. */
async function withOneRetryOn429Fetched(doFetch: () => Promise<Response>): Promise<Response> {
  let res: Response;
  try {
    res = await doFetch();
  } catch (error) {
    throw toProviderError(error);
  }
  if (res.status !== 429) return res;
  await sleep(RATE_LIMIT_BACKOFF_MS);
  try {
    return await doFetch();
  } catch (error) {
    throw toProviderError(error);
  }
}

const TOOL_NAME = "write_post_draft";

let _anthropicClient: { key: string; client: Anthropic } | undefined;
function anthropicClient(apiKey: string): Anthropic {
  if (_anthropicClient?.key !== apiKey) {
    _anthropicClient = {
      key: apiKey,
      client: new Anthropic({ apiKey, timeout: REQUEST_TIMEOUT_MS }),
    };
  }
  return _anthropicClient.client;
}

async function callAnthropic(
  config: AIConfig,
  system: string,
  user: string,
  schema: Record<string, unknown>,
): Promise<string> {
  const client = anthropicClient(config.apiKey);
  const attempt = () =>
    client.messages.create({
      model: config.model,
      max_tokens: 1024,
      system,
      messages: [{ role: "user", content: user }],
      tools: [
        {
          name: TOOL_NAME,
          description: "Submit the finished post draft.",
          input_schema: schema as Anthropic.Tool["input_schema"],
        },
      ],
      tool_choice: { type: "tool", name: TOOL_NAME },
    });
  const response = await withOneRetryOn429Thrown(attempt, (e) =>
    e instanceof Anthropic.APIError ? e.status : undefined,
  );
  const toolUse = response.content.find((block) => block.type === "tool_use");
  return JSON.stringify(toolUse?.input ?? {});
}

/** response_format: json_object, not a strict provider-enforced schema: "openai-compatible"
 * covers arbitrary backends (NVIDIA NIM, OpenRouter, and whatever else speaks the OpenAI chat
 * completions shape), and schema-enforcement support varies wildly across them. json_object is
 * the one structured-output mode almost all of them share; the schema itself is spelled out in
 * the prompt text (generate.server.ts), and draftWithAI's own validate-and-retry is what actually
 * guarantees the shape, not this provider's API. */
async function callOpenAICompatible(
  config: AIConfig,
  system: string,
  user: string,
): Promise<string> {
  const url = `${(config.baseUrl ?? "").replace(/\/+$/, "")}/chat/completions`;
  const doFetch = () =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        response_format: { type: "json_object" },
        // Configurable, not fixed: a plain instruct model (Claude, most of them) never needs more
        // than a few hundred tokens for a short post, but a reasoning-style backend (Nemotron
        // among them) spends thousands of tokens of hidden chain-of-thought before ever writing
        // the actual answer, and max_tokens counts that against the same budget. Default is sized
        // for a plain model; raise AI_MAX_TOKENS if a reasoning model is configured instead — a
        // real draft prompt measured over 2,000 reasoning tokens before the answer, in testing.
        max_tokens: Number(process.env["AI_MAX_TOKENS"] ?? 2000),
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  const res = await withOneRetryOn429Fetched(doFetch);
  if (!res.ok)
    throw new AIProviderError(`openai-compatible request failed (${res.status}).`, res.status);
  const json = (await res.json().catch(() => ({}))) as {
    choices?: { message?: { content?: string } }[];
  };
  const text = json.choices?.[0]?.message?.content;
  if (typeof text !== "string")
    throw new AIProviderError("openai-compatible: no content in the response.");
  return text;
}

function toGeminiType(type: unknown): string {
  if (type === "object") return "OBJECT";
  if (type === "array") return "ARRAY";
  if (type === "string") return "STRING";
  if (type === "number") return "NUMBER";
  if (type === "boolean") return "BOOLEAN";
  return "STRING";
}

/** Gemini's responseSchema is a different dialect of the same idea (uppercase type names, no
 * additionalProperties) — translated here so generate.server.ts only ever writes one schema. */
function toGeminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { type: toGeminiType(schema["type"]) };
  if (schema["properties"] && typeof schema["properties"] === "object") {
    out["properties"] = Object.fromEntries(
      Object.entries(schema["properties"] as Record<string, Record<string, unknown>>).map(
        ([key, value]) => [key, toGeminiSchema(value)],
      ),
    );
  }
  if (schema["items"] && typeof schema["items"] === "object") {
    out["items"] = toGeminiSchema(schema["items"] as Record<string, unknown>);
  }
  if (Array.isArray(schema["required"])) out["required"] = schema["required"];
  return out;
}

async function callGemini(
  config: AIConfig,
  system: string,
  user: string,
  schema: Record<string, unknown>,
): Promise<string> {
  const base = config.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta";
  const url = `${base.replace(/\/+$/, "")}/models/${config.model}:generateContent?key=${config.apiKey}`;
  const doFetch = () =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: toGeminiSchema(schema),
        },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  const res = await withOneRetryOn429Fetched(doFetch);
  if (!res.ok) throw new AIProviderError(`gemini request failed (${res.status}).`, res.status);
  const json = (await res.json().catch(() => ({}))) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== "string") throw new AIProviderError("gemini: no content in the response.");
  return text;
}

/** The one entry point generate.server.ts calls. Returns raw text expected to be JSON matching
 * `schema` — it is not guaranteed to be valid; the caller validates and may call this again with
 * a corrected prompt. */
export async function callAIProvider(
  config: AIConfig,
  system: string,
  user: string,
  schema: Record<string, unknown>,
): Promise<string> {
  if (config.provider === "anthropic") return callAnthropic(config, system, user, schema);
  if (config.provider === "gemini") return callGemini(config, system, user, schema);
  return callOpenAICompatible(config, system, user);
}
