import type {
  Classification,
  Difficulty,
  Level,
  QuestionStateRow,
  TopicClarityRow,
  User,
  UserSubject,
} from "../../src/types.ts";
import {
  buildSessionCookie,
  getCookie,
  randomId,
  randomToken,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SEC,
  sha256Hex,
} from "./crypto.ts";
import { jsonError, jsonResponse, type AppContext, type Env } from "./env.ts";
import { DAY_MS } from "./scheduler.ts";

const SESSION_TTL_MS = SESSION_TTL_SEC * 1000;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface UserDbRow {
  id: string;
  email: string;
  name: string;
  password_hash?: string | null;
  google_sub?: string | null;
  email_verified: number;
  created_at?: number;
}

/** Normalize an email address for lookup and storage. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Basic email format check. */
export function isValidEmail(email: string): boolean {
  return email.length <= 254 && EMAIL_REGEX.test(email);
}

/** Map a D1 user row into the public User shape. */
export function mapUserRow(row: UserDbRow): User {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    emailVerified: Boolean(row.email_verified),
  };
}

/** Look up the currently authenticated user from the `doom_session` cookie. */
export async function getSessionUser(
  request: Request,
  env: Env
): Promise<User | null> {
  const rawToken = getCookie(request, SESSION_COOKIE_NAME);
  if (!rawToken) return null;

  const tokenHash = await sha256Hex(rawToken);
  const now = Date.now();
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.email_verified
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?
     LIMIT 1`
  )
    .bind(tokenHash, now)
    .first<UserDbRow>();

  return row ? mapUserRow(row) : null;
}

/** Create a 30-day session row in D1 and return the raw cookie token. */
export async function createSession(env: Env, userId: string): Promise<string> {
  const id = randomId();
  const rawToken = randomToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  await env.DB.batch([
    env.DB.prepare(`DELETE FROM sessions WHERE expires_at <= ?`).bind(now),
    env.DB.prepare(
      `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).bind(id, userId, tokenHash, expiresAt, now),
  ]);

  return rawToken;
}

/** Delete the active session identified by the request cookie, if any. */
export async function deleteSessionByRequest(
  request: Request,
  env: Env
): Promise<void> {
  const rawToken = getCookie(request, SESSION_COOKIE_NAME);
  if (!rawToken) return;
  const tokenHash = await sha256Hex(rawToken);
  await env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`)
    .bind(tokenHash)
    .run();
}

/** Require an authenticated user, returning a 401 Response if unauthenticated. */
export async function requireUser(context: AppContext): Promise<User | Response> {
  const user = await getSessionUser(context.request, context.env);
  if (!user) {
    return jsonError("Authentication required", 401);
  }
  return user;
}

/** Return a JSON response with a freshly issued `doom_session` Set-Cookie header. */
export function sessionJsonResponse(
  data: unknown,
  token: string,
  request: Request,
  status = 200
): Response {
  return jsonResponse(data, status, {
    "Set-Cookie": buildSessionCookie(token, request),
  });
}

export interface UserSubjectDbRow {
  subject_id: string;
  level: string;
  focus_topics_json: string;
  daily_goal: number;
  include_legacy_eras: number;
}

export interface QuestionStateDbRow {
  question_id: string;
  subject_id: string;
  topic_code: string;
  difficulty: string;
  status: string;
  last_classification: string;
  stability_days: number;
  streak: number;
  attempts_count: number;
  miss_count: number;
  next_due_at: number;
  last_attempted_at: number;
}

export interface TopicClarityDbRow {
  subject_id: string;
  topic_code: string;
  clarity_score: number;
  attempts_count: number;
  correct_count: number;
  concept_gaps: number;
  careless_count: number;
  command_term_misses: number;
  last_practiced_at: number;
}

export function safeParseStringArray(json: string): string[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.map((v) => String(v)) : [];
  } catch {
    return [];
  }
}

/** Fetch configured subjects for a user. */
export async function getUserSubjects(
  env: Env,
  userId: string
): Promise<UserSubject[]> {
  const { results } = await env.DB.prepare(
    `SELECT subject_id, level, focus_topics_json, daily_goal, include_legacy_eras
     FROM user_subjects
     WHERE user_id = ?
     ORDER BY updated_at ASC`
  )
    .bind(userId)
    .all<UserSubjectDbRow>();

  return results.map((row) => ({
    subjectId: row.subject_id,
    level: (row.level === "HL" ? "HL" : "SL") as Level,
    focusTopics: safeParseStringArray(row.focus_topics_json),
    dailyGoal: Number(row.daily_goal) || 8,
    includeLegacyEras: Boolean(row.include_legacy_eras),
  }));
}

/** Map a D1 question_states row into QuestionStateRow. */
export function mapQuestionStateRow(
  row: QuestionStateDbRow
): QuestionStateRow {
  return {
    questionId: row.question_id,
    subjectId: row.subject_id,
    topicCode: row.topic_code,
    difficulty: row.difficulty as Difficulty,
    status: row.status as QuestionStateRow["status"],
    lastClassification: row.last_classification as Classification,
    stabilityDays: Number(row.stability_days),
    streak: Number(row.streak),
    attemptsCount: Number(row.attempts_count),
    missCount: Number(row.miss_count),
    nextDueAt: Number(row.next_due_at),
    lastAttemptedAt: Number(row.last_attempted_at),
  };
}

/** Map a D1 topic_clarity row into TopicClarityRow. */
export function mapTopicClarityRow(row: TopicClarityDbRow): TopicClarityRow {
  return {
    subjectId: row.subject_id,
    topicCode: row.topic_code,
    clarityScore: Number(row.clarity_score),
    attemptsCount: Number(row.attempts_count),
    correctCount: Number(row.correct_count),
    conceptGaps: Number(row.concept_gaps),
    carelessCount: Number(row.careless_count),
    commandTermMisses: Number(row.command_term_misses),
    lastPracticedAt: Number(row.last_practiced_at),
  };
}

/** Fetch existing topic_clarity row for a user/subject/topic, or null. */
export async function fetchTopicClarity(
  env: Env,
  userId: string,
  subjectId: string,
  topicCode: string
): Promise<TopicClarityRow | null> {
  const row = await env.DB.prepare(
    `SELECT subject_id, topic_code, clarity_score, attempts_count, correct_count,
            concept_gaps, careless_count, command_term_misses, last_practiced_at
     FROM topic_clarity
     WHERE user_id = ? AND subject_id = ? AND topic_code = ?
     LIMIT 1`
  )
    .bind(userId, subjectId, topicCode)
    .first<TopicClarityDbRow>();

  return row ? mapTopicClarityRow(row) : null;
}

/** Prepare a D1 upsert statement for topic_clarity. */
export function buildUpsertTopicClarityStmt(
  env: Env,
  userId: string,
  clarity: TopicClarityRow
): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO topic_clarity (
       user_id, subject_id, topic_code, clarity_score, attempts_count,
       correct_count, concept_gaps, careless_count, command_term_misses, last_practiced_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, subject_id, topic_code) DO UPDATE SET
       clarity_score = excluded.clarity_score,
       attempts_count = excluded.attempts_count,
       correct_count = excluded.correct_count,
       concept_gaps = excluded.concept_gaps,
       careless_count = excluded.careless_count,
       command_term_misses = excluded.command_term_misses,
       last_practiced_at = excluded.last_practiced_at`
  ).bind(
    userId,
    clarity.subjectId,
    clarity.topicCode,
    clarity.clarityScore,
    clarity.attemptsCount,
    clarity.correctCount,
    clarity.conceptGaps,
    clarity.carelessCount,
    clarity.commandTermMisses,
    clarity.lastPracticedAt
  );
}

/** Compute consecutive UTC day streak ending today or yesterday. */
export function computeDateStreak(
  isoDates: Iterable<string>,
  nowMs = Date.now()
): number {
  const dates = new Set(isoDates);
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);
  const yesterdayIso = new Date(nowMs - DAY_MS).toISOString().slice(0, 10);

  let cursorMs: number;
  if (dates.has(todayIso)) {
    cursorMs = Date.parse(`${todayIso}T00:00:00Z`);
  } else if (dates.has(yesterdayIso)) {
    cursorMs = Date.parse(`${yesterdayIso}T00:00:00Z`);
  } else {
    return 0;
  }

  let streak = 0;
  while (dates.has(new Date(cursorMs).toISOString().slice(0, 10))) {
    streak++;
    cursorMs -= DAY_MS;
  }
  return streak;
}
