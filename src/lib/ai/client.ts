import Anthropic from "@anthropic-ai/sdk";

export const MODEL = process.env.COPILOT_MODEL?.trim() || "claude-opus-5-5";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";
const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

function effortFrom(value: string | undefined, fallback: Effort): Effort {
  return EFFORTS.includes(value as Effort) ? (value as Effort) : fallback;
}

export const ANALYSIS_EFFORT = effortFrom(process.env.COPILOT_ANALYSIS_EFFORT, "low");
export const CHAT_EFFORT = effortFrom(process.env.COPILOT_CHAT_EFFORT, "medium");

/** Models that accept the server-side refusal fallback parameter. */
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-opus-5", "claude-fable-5-2", "claude-fable-5-1", "claude-sonnet-5-5"]);

/**
 * Extra request fields that let the API re-run a request on a fallback model if
 * the primary model's safety classifier declines it (e.g. an unusual screenshot).
 */
export function fallbackParams(): { betas?: Anthropic.Beta.AnthropicBeta[]; fallbacks?: "default" } {
  if (!FALLBACK_MODELS.has(MODEL)) return {};
  return { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };
}

const globalForAi = globalThis as unknown as { __copilotAnthropic?: Anthropic };

export function getAnthropic(): Anthropic {
  if (!globalForAi.__copilotAnthropic) {
    globalForAi.__copilotAnthropic = new Anthropic({ maxRetries: 2, timeout: 120_000 });
  }
  return globalForAi.__copilotAnthropic;
}

/** Convert an SDK error into a safe, human-readable message and HTTP status. */
export function describeAiError(err: unknown): { status: number; message: string } {
  if (err instanceof Anthropic.AuthenticationError) {
    return { status: 503, message: "The AI service is not configured correctly (invalid or missing ANTHROPIC_API_KEY)." };
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return { status: 503, message: "The configured API key does not have access to the selected model." };
  }
  if (err instanceof Anthropic.RateLimitError) {
    return { status: 429, message: "The AI service is rate limited right now. Analysis will resume shortly." };
  }
  if (err instanceof Anthropic.BadRequestError) {
    return { status: 400, message: `The AI service rejected the request: ${err.message}` };
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return { status: 503, message: "Could not reach the AI service. Check the server's network connection." };
  }
  if (err instanceof Anthropic.APIError) {
    return { status: 502, message: `AI service error (${err.status ?? "unknown"}). Please try again.` };
  }
  if (err instanceof Anthropic.AnthropicError) {
    // Raised by the SDK before any request when no credentials are configured.
    return { status: 503, message: "The AI service is not configured. Set ANTHROPIC_API_KEY on the server." };
  }
  return { status: 500, message: "Unexpected error while contacting the AI service." };
}

/** Log token counts (never content) so administrators can monitor cost in the server logs. */
export function logUsage(
  kind: "analyze" | "chat",
  usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null } | undefined,
): void {
  if (!usage) return;
  console.info(
    `[usage] ${kind} input=${usage.input_tokens} cache_read=${usage.cache_read_input_tokens ?? 0} cache_write=${usage.cache_creation_input_tokens ?? 0} output=${usage.output_tokens}`,
  );
}
