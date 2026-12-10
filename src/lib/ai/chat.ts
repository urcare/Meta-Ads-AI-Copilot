import type Anthropic from "@anthropic-ai/sdk";
import type { Expert } from "@/lib/experts";
import type { SessionUser } from "@/lib/auth";
import { type CopilotSession, recentChat, recentObservations, recentSuggestions } from "@/lib/copilot";
import { formatAttachments, listAttachments } from "@/lib/attachments";
import { formatKnowledge, retrieveKnowledge, uniqueSourceTitles } from "@/lib/rag/knowledge";
import { CHAT_EFFORT, MODEL, fallbackParams, getAnthropic, logUsage } from "./client";
import { buildSystemPrompt, relativeTime, xmlText } from "./prompts";

export interface ChatStreamSetup {
  stream: AsyncIterable<string>;
  sources: string[];
}

/**
 * Prepare a streamed answer. History is sent as plain turns so the prefix stays
 * stable; per-turn context (screen memory, knowledge, screenshot) is attached
 * to the newest user turn only.
 */
export async function streamChatAnswer(args: {
  user: SessionUser;
  expert: Expert;
  session: CopilotSession;
  question: string;
  image: { data: string; mediaType: "image/jpeg" | "image/png" | "image/webp" } | null;
  signal: AbortSignal;
}): Promise<ChatStreamSetup> {
  const { user, expert, session, question } = args;
  const mode = session.mode === "mentor" ? "mentor" : "chat";

  // History excludes the question just stored by the caller.
  const history = (await recentChat(session.id, 17)).slice(0, -1);
  const attachments = await listAttachments(session.id);
  const [observations, suggestions] =
    mode === "chat" ? await Promise.all([recentObservations(session.id, 3), recentSuggestions(session.id, 4)]) : [[], []];

  const last = observations[observations.length - 1];
  const chunks = await retrieveKnowledge(expert.id, [question, last?.summary ?? "", session.goal].filter(Boolean).join("\n"), 6);
  const now = new Date();

  const context: string[] = [];
  context.push(`<employee name="${xmlText(user.name)}" job_title="${xmlText(user.jobTitle || "not specified")}" />`);
  if (session.goal) context.push(`<employee_goal>${xmlText(session.goal)}</employee_goal>`);
  if (mode === "chat") {
    context.push(
      `<screen_memory>\n${
        observations.length
          ? observations.map((o) => `- (${relativeTime(o.created_at, now)}) ${xmlText(o.summary)}`).join("\n")
          : "No screen observations yet."
      }\n</screen_memory>`,
    );
    if (suggestions.length) {
      context.push(
        `<recent_recommendations>\n${suggestions
          .map((s) => `- ${xmlText(s.title)}: ${xmlText(s.message)}`)
          .join("\n")}\n</recent_recommendations>`,
      );
    }
    context.push(
      args.image
        ? "<screen_status>The attached image is the employee's shared screen at the moment they asked.</screen_status>"
        : "<screen_status>No screen is being shared right now.</screen_status>",
    );
  }
  context.push(formatKnowledge(chunks));

  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  for (const m of history) {
    messages.push({ role: m.role, content: m.content });
  }
  // The API requires the first message to be from the user.
  while (messages.length && messages[0].role !== "user") messages.shift();

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (args.image) {
    content.push({ type: "image", source: { type: "base64", media_type: args.image.mediaType, data: args.image.data } });
  }
  content.push({
    type: "text",
    text: `${context.join("\n\n")}\n\n<employee_question>\n${question}\n</employee_question>`,
  });
  messages.push({ role: "user", content });

  const client = getAnthropic();
  const stream = client.beta.messages.stream(
    {
      model: MODEL,
      max_tokens: 16000,
      ...fallbackParams(),
      output_config: { effort: CHAT_EFFORT },
      system: [
        { type: "text", text: buildSystemPrompt(expert, mode), cache_control: { type: "ephemeral" } },
        // Attached files change rarely within a session, so they get their own cache breakpoint.
        ...(attachments.length
          ? [{ type: "text" as const, text: formatAttachments(attachments, xmlText), cache_control: { type: "ephemeral" as const } }]
          : []),
      ],
      messages,
    },
    { signal: args.signal },
  );

  async function* textChunks(): AsyncIterable<string> {
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        yield event.delta.text;
      }
    }
    const final = await stream.finalMessage();
    logUsage("chat", final.usage);
    if (final.stop_reason === "refusal") {
      yield "\n\nI can't help with that request.";
    } else if (final.stop_reason === "max_tokens") {
      yield "\n\n_(Answer truncated — ask me to continue.)_";
    }
  }

  return { stream: textChunks(), sources: uniqueSourceTitles(chunks) };
}
