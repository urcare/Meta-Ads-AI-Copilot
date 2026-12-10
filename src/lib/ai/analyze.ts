/**
 * Proactive screen analysis: one screenshot + session memory + company
 * knowledge → structured understanding of the screen and, when warranted, a
 * recommendation. Duplicate recommendations are suppressed semantically.
 */
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { Expert } from "@/lib/experts";
import type { SessionUser } from "@/lib/auth";
import {
  type CopilotSession,
  type Observation,
  type Suggestion,
  insertObservation,
  insertSuggestion,
  maxSimilarityToRecent,
  recentChat,
  recentObservations,
  recentSuggestions,
  touchSession,
} from "@/lib/copilot";
import { formatKnowledge, retrieveKnowledge } from "@/lib/rag/knowledge";
import { embedOne } from "@/lib/rag/embeddings";
import { ANALYSIS_EFFORT, MODEL, fallbackParams, getAnthropic, logUsage } from "./client";
import { buildSystemPrompt, relativeTime, xmlText } from "./prompts";

export const ScreenAnalysisSchema = z.object({
  screen: z.object({
    application: z.string().describe("Application or website visible, e.g. 'Meta Ads Manager'"),
    section: z.string().describe("Page, step or panel currently open"),
    activity: z.string().describe("What the employee is doing right now"),
    summary: z.string().describe("1-2 sentence description useful as memory for later screenshots"),
  }),
  observed_facts: z.array(z.string()).describe("Concrete facts readable on screen that matter for the domain"),
  relevant_to_expertise: z.boolean().describe("Whether the screen relates to this expert's domain"),
  recommendation: z.object({
    should_recommend: z.boolean(),
    priority: z.enum(["info", "suggestion", "important"]),
    title: z.string().describe("Short headline, max ~8 words"),
    message: z.string(),
    steps: z.array(z.string()),
    ui_elements: z.array(z.object({ label: z.string(), location: z.string() })),
    rationale: z.string(),
    suggested_message: z.string().nullable(),
    knowledge_sources_used: z.array(z.string()),
  }),
  follow_up_questions: z.array(z.string()),
});

export type ScreenAnalysis = z.infer<typeof ScreenAnalysisSchema>;

export interface AnalyzeResult {
  observation: Observation;
  suggestion: Suggestion | null;
  /** Why a recommendation the model produced was not shown. */
  suppressed: "duplicate" | null;
  relevant: boolean;
  followUpQuestions: string[];
  refused: boolean;
}

const DUPLICATE_THRESHOLD = 0.88;

function buildContextText(args: {
  user: SessionUser;
  session: CopilotSession;
  observations: Observation[];
  suggestions: Suggestion[];
  chat: { role: string; content: string }[];
  knowledge: string;
  changeNote: string;
}): string {
  const now = new Date();
  const obs = args.observations.length
    ? args.observations.map((o) => `- (${relativeTime(o.created_at, now)}) ${xmlText(o.summary)}`).join("\n")
    : "None yet — this is the first screenshot of the session.";
  const recs = args.suggestions.length
    ? args.suggestions.map((s) => `- (${relativeTime(s.created_at, now)}) [${s.priority}] ${xmlText(s.title)}: ${xmlText(s.message)}`).join("\n")
    : "None yet.";
  const asked = args.suggestions.flatMap((s) => s.follow_up_questions);
  const chat = args.chat.length
    ? args.chat.map((m) => `${m.role === "user" ? "Employee" : "You"}: ${xmlText(m.content.slice(0, 600))}`).join("\n")
    : "No chat yet.";

  return `<screen_context>
<employee name="${xmlText(args.user.name)}" job_title="${xmlText(args.user.jobTitle || "not specified")}" />
<employee_goal>${xmlText(args.session.goal || "Not stated yet.")}</employee_goal>
<previous_observations>
${obs}
</previous_observations>
<recent_recommendations>
${recs}
</recent_recommendations>
<questions_already_asked>
${asked.length ? asked.map((q) => `- ${xmlText(q)}`).join("\n") : "None."}
</questions_already_asked>
<recent_chat>
${chat}
</recent_chat>
<change_detection>${args.changeNote}</change_detection>
</screen_context>

${args.knowledge}

The attached image is the employee's shared screen right now. Analyse it as described in <screen_mode> and respond with the structured result.`;
}

export async function analyzeScreen(args: {
  user: SessionUser;
  expert: Expert;
  session: CopilotSession;
  imageBase64: string;
  mediaType: "image/jpeg" | "image/png" | "image/webp";
  trigger: "change" | "manual" | "initial";
}): Promise<AnalyzeResult> {
  const { user, expert, session } = args;
  const [observations, suggestions, chat] = await Promise.all([
    recentObservations(session.id, 6),
    recentSuggestions(session.id, 8),
    recentChat(session.id, 6),
  ]);

  // Retrieval query: what we know about the current context before seeing the new frame.
  const last = observations[observations.length - 1];
  const lastUserMsg = [...chat].reverse().find((m) => m.role === "user");
  const retrievalQuery = [
    session.goal,
    last ? `${last.application} ${last.section} ${last.activity} ${last.summary}` : expert.specialization,
    lastUserMsg?.content ?? "",
  ]
    .filter(Boolean)
    .join("\n");
  const chunks = await retrieveKnowledge(expert.id, retrievalQuery, 6);

  const changeNote =
    args.trigger === "manual"
      ? "The employee pressed “Analyze now” and explicitly wants your view of this screen."
      : args.trigger === "initial"
        ? "Screen sharing just started."
        : "A meaningful visual change was detected since the last analysed screenshot.";

  const client = getAnthropic();
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 8000,
    ...fallbackParams(),
    output_config: { effort: ANALYSIS_EFFORT, format: betaZodOutputFormat(ScreenAnalysisSchema) },
    system: [{ type: "text", text: buildSystemPrompt(expert, "screen"), cache_control: { type: "ephemeral" } }],
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: args.mediaType, data: args.imageBase64 } },
          {
            type: "text",
            text: buildContextText({
              user,
              session,
              observations,
              suggestions,
              chat,
              knowledge: formatKnowledge(chunks),
              changeNote,
            }),
          },
        ],
      },
    ],
  });

  await touchSession(session.id);
  logUsage("analyze", response.usage);

  if (response.stop_reason === "refusal" || !response.parsed_output) {
    const observation = await insertObservation(session.id, {
      application: "",
      section: "",
      activity: "",
      summary: "The screen could not be analysed.",
      observed_facts: [],
    });
    return { observation, suggestion: null, suppressed: null, relevant: false, followUpQuestions: [], refused: true };
  }

  const result = response.parsed_output;
  const observation = await insertObservation(session.id, {
    application: result.screen.application,
    section: result.screen.section,
    activity: result.screen.activity,
    summary: result.screen.summary,
    observed_facts: result.observed_facts.slice(0, 20),
  });

  const followUps = result.follow_up_questions.slice(0, 2);
  const rec = result.recommendation;
  if (!rec.should_recommend || !rec.title.trim() || !rec.message.trim()) {
    return { observation, suggestion: null, suppressed: null, relevant: result.relevant_to_expertise, followUpQuestions: followUps, refused: false };
  }

  // Semantic duplicate check against this session's recent recommendations.
  let embedding: number[] | null = null;
  try {
    embedding = await embedOne(`${rec.title}. ${rec.message}`);
    const similarity = await maxSimilarityToRecent(session.id, embedding);
    if (similarity >= DUPLICATE_THRESHOLD) {
      return { observation, suggestion: null, suppressed: "duplicate", relevant: result.relevant_to_expertise, followUpQuestions: [], refused: false };
    }
  } catch (err) {
    console.error("[analyze] duplicate check skipped:", err);
  }

  const knownTitles = new Set(chunks.map((c) => c.title));
  const suggestion = await insertSuggestion(
    session.id,
    observation.id,
    {
      priority: rec.priority,
      title: rec.title.trim(),
      message: rec.message.trim(),
      steps: rec.steps.filter((s) => s.trim()).slice(0, 8),
      ui_elements: rec.ui_elements.filter((u) => u.label.trim()).slice(0, 8),
      rationale: rec.rationale.trim(),
      suggested_message: rec.suggested_message?.trim() || null,
      // Only cite sources that were really provided to the model.
      knowledge_used: rec.knowledge_sources_used.filter((t) => knownTitles.has(t)),
      follow_up_questions: followUps,
    },
    embedding,
  );
  return { observation, suggestion, suppressed: null, relevant: result.relevant_to_expertise, followUpQuestions: followUps, refused: false };
}
