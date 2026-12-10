import { query, queryOne, toVector } from "@/lib/db";

export interface CopilotSession {
  id: string;
  user_id: string;
  expert_id: string;
  mode: "screen" | "mentor";
  goal: string;
  started_at: Date;
  ended_at: Date | null;
  last_activity_at: Date;
}

export interface Observation {
  id: string;
  application: string;
  section: string;
  activity: string;
  summary: string;
  observed_facts: string[];
  created_at: Date;
}

export interface Suggestion {
  id: string;
  priority: "info" | "suggestion" | "important";
  title: string;
  message: string;
  steps: string[];
  ui_elements: { label: string; location: string }[];
  rationale: string;
  suggested_message: string | null;
  knowledge_used: string[];
  follow_up_questions: string[];
  created_at: Date;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  used_screen: boolean;
  sources: string[];
  created_at: Date;
}

function retentionDays(): number {
  const n = Number(process.env.OBSERVATION_RETENTION_DAYS ?? 30);
  return Number.isFinite(n) && n >= 0 ? n : 30;
}

export async function createCopilotSession(userId: string, expertId: string, mode: CopilotSession["mode"], goal: string) {
  // Close any session this employee left open with the same expert.
  await query(
    "UPDATE copilot_sessions SET ended_at = now() WHERE user_id = $1 AND expert_id = $2 AND mode = $3 AND ended_at IS NULL",
    [userId, expertId, mode],
  );
  // Privacy: drop screen-derived text older than the retention window.
  const days = retentionDays();
  await query("DELETE FROM copilot_observations WHERE created_at < now() - ($1 || ' days')::interval", [String(days)]);
  await query("DELETE FROM copilot_suggestions WHERE created_at < now() - ($1 || ' days')::interval", [String(days)]);
  return (await queryOne<CopilotSession>(
    "INSERT INTO copilot_sessions (user_id, expert_id, mode, goal) VALUES ($1, $2, $3, $4) RETURNING *",
    [userId, expertId, mode, goal.slice(0, 2000)],
  ))!;
}

/** A session only ever belongs to the employee who started it. */
export async function getOwnedSession(sessionId: string, userId: string): Promise<CopilotSession | null> {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return null;
  return queryOne<CopilotSession>("SELECT * FROM copilot_sessions WHERE id = $1 AND user_id = $2", [sessionId, userId]);
}

export async function touchSession(sessionId: string) {
  await query("UPDATE copilot_sessions SET last_activity_at = now() WHERE id = $1", [sessionId]);
}

export async function updateSession(sessionId: string, patch: { goal?: string; end?: boolean }) {
  if (patch.goal !== undefined) {
    await query("UPDATE copilot_sessions SET goal = $2, last_activity_at = now() WHERE id = $1", [sessionId, patch.goal.slice(0, 2000)]);
  }
  if (patch.end) {
    await query("UPDATE copilot_sessions SET ended_at = COALESCE(ended_at, now()) WHERE id = $1", [sessionId]);
  }
}

export async function recentObservations(sessionId: string, limit = 6): Promise<Observation[]> {
  const rows = await query<Observation>(
    "SELECT id, application, section, activity, summary, observed_facts, created_at FROM copilot_observations WHERE session_id = $1 ORDER BY created_at DESC LIMIT $2",
    [sessionId, limit],
  );
  return rows.reverse();
}

export async function recentSuggestions(sessionId: string, limit = 8): Promise<Suggestion[]> {
  const rows = await query<Suggestion>(
    `SELECT id, priority, title, message, steps, ui_elements, rationale, suggested_message, knowledge_used, follow_up_questions, created_at
       FROM copilot_suggestions WHERE session_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [sessionId, limit],
  );
  return rows.reverse();
}

export async function recentChat(sessionId: string, limit = 16): Promise<ChatMessage[]> {
  const rows = await query<ChatMessage>(
    "SELECT id, role, content, used_screen, sources, created_at FROM chat_messages WHERE session_id = $1 ORDER BY created_at DESC LIMIT $2",
    [sessionId, limit],
  );
  return rows.reverse();
}

export async function insertObservation(sessionId: string, o: Omit<Observation, "id" | "created_at">): Promise<Observation> {
  return (await queryOne<Observation>(
    `INSERT INTO copilot_observations (session_id, application, section, activity, summary, observed_facts)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     RETURNING id, application, section, activity, summary, observed_facts, created_at`,
    [sessionId, o.application, o.section, o.activity, o.summary, JSON.stringify(o.observed_facts)],
  ))!;
}

/** Highest similarity between a candidate and this session's recent suggestions (0 when none). */
export async function maxSimilarityToRecent(sessionId: string, embedding: number[], window = 12): Promise<number> {
  const row = await queryOne<{ sim: number | null }>(
    `SELECT max(1 - (embedding <=> $2::vector)) AS sim FROM (
       SELECT embedding FROM copilot_suggestions
        WHERE session_id = $1 AND embedding IS NOT NULL
        ORDER BY created_at DESC LIMIT $3) recent`,
    [sessionId, toVector(embedding), window],
  );
  return row?.sim == null ? 0 : Number(row.sim);
}

export async function insertSuggestion(
  sessionId: string,
  observationId: string,
  s: Omit<Suggestion, "id" | "created_at">,
  embedding: number[] | null,
): Promise<Suggestion> {
  return (await queryOne<Suggestion>(
    `INSERT INTO copilot_suggestions
       (session_id, observation_id, priority, title, message, steps, ui_elements, rationale, suggested_message, knowledge_used, follow_up_questions, embedding)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10::jsonb, $11::jsonb, $12::vector)
     RETURNING id, priority, title, message, steps, ui_elements, rationale, suggested_message, knowledge_used, follow_up_questions, created_at`,
    [
      sessionId,
      observationId,
      s.priority,
      s.title,
      s.message,
      JSON.stringify(s.steps),
      JSON.stringify(s.ui_elements),
      s.rationale,
      s.suggested_message,
      JSON.stringify(s.knowledge_used),
      JSON.stringify(s.follow_up_questions),
      embedding ? toVector(embedding) : null,
    ],
  ))!;
}

export async function insertChatMessage(
  sessionId: string,
  role: ChatMessage["role"],
  content: string,
  usedScreen = false,
  sources: string[] = [],
): Promise<ChatMessage> {
  return (await queryOne<ChatMessage>(
    `INSERT INTO chat_messages (session_id, role, content, used_screen, sources) VALUES ($1, $2, $3, $4, $5::jsonb)
     RETURNING id, role, content, used_screen, sources, created_at`,
    [sessionId, role, content, usedScreen, JSON.stringify(sources)],
  ))!;
}

export interface SessionListItem {
  id: string;
  mode: "screen" | "mentor";
  goal: string;
  started_at: Date;
  ended_at: Date | null;
  expert_name: string;
  expert_slug: string;
  suggestion_count: number;
  message_count: number;
}

export async function listRecentSessions(userId: string, limit = 6): Promise<SessionListItem[]> {
  return query<SessionListItem>(
    `SELECT s.id, s.mode, s.goal, s.started_at, s.ended_at, e.name AS expert_name, e.slug AS expert_slug,
            (SELECT count(*)::int FROM copilot_suggestions x WHERE x.session_id = s.id) AS suggestion_count,
            (SELECT count(*)::int FROM chat_messages m WHERE m.session_id = s.id) AS message_count
       FROM copilot_sessions s JOIN experts e ON e.id = s.expert_id
      WHERE s.user_id = $1
      ORDER BY s.started_at DESC LIMIT $2`,
    [userId, limit],
  );
}
