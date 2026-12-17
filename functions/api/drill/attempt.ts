import type { Classification, Difficulty } from "../../../src/types.ts";
import { randomId } from "../../lib/crypto.ts";
import {
  buildUpsertTopicClarityStmt,
  fetchTopicClarity,
  mapQuestionStateRow,
  requireUser,
  type QuestionStateDbRow,
} from "../../lib/db.ts";
import {
  jsonError,
  jsonResponse,
  readJsonBody,
  type AppContext,
} from "../../lib/env.ts";
import {
  computeNextQuestionState,
  computeTopicClarity,
} from "../../lib/scheduler.ts";

const VALID_CLASSIFICATIONS = new Set<Classification>([
  "got_it",
  "careless",
  "concept_gap",
  "command_term",
  "no_clue",
]);

const VALID_DIFFICULTIES = new Set<Difficulty>(["core", "hard", "enrichment"]);

interface AttemptBody {
  questionId?: unknown;
  sourceQuestionId?: unknown;
  subjectId?: unknown;
  topicCode?: unknown;
  difficulty?: unknown;
  classification?: unknown;
  selfScore?: unknown;
  timeSpentSec?: unknown;
  isVariant?: unknown;
}

export const onRequestPost = async (context: AppContext): Promise<Response> => {
  const user = await requireUser(context);
  if (user instanceof Response) return user;

  const body = await readJsonBody<AttemptBody>(context.request);
  if (!body) {
    return jsonError("Invalid JSON body", 400);
  }

  const questionId =
    typeof body.questionId === "string" ? body.questionId.trim() : "";
  const sourceQuestionId =
    typeof body.sourceQuestionId === "string" ? body.sourceQuestionId.trim() : "";
  const trackedQuestionId = sourceQuestionId || questionId;
  const subjectId =
    typeof body.subjectId === "string" ? body.subjectId.trim() : "";
  const topicCode =
    typeof body.topicCode === "string" ? body.topicCode.trim() : "";
  const classification = body.classification as Classification;
  const difficulty: Difficulty = VALID_DIFFICULTIES.has(
    body.difficulty as Difficulty
  )
    ? (body.difficulty as Difficulty)
    : "core";

  if (!questionId || !subjectId || !topicCode) {
    return jsonError(
      "questionId, subjectId, and topicCode are required",
      400
    );
  }
  if (!VALID_CLASSIFICATIONS.has(classification)) {
    return jsonError("Invalid classification value", 400);
  }

  const selfScore =
    typeof body.selfScore === "number" && Number.isFinite(body.selfScore)
      ? body.selfScore
      : null;
  const timeSpentSec =
    typeof body.timeSpentSec === "number" && Number.isFinite(body.timeSpentSec)
      ? Math.max(0, Math.round(body.timeSpentSec))
      : null;
  const isVariant = body.isVariant ? 1 : 0;

  const { env } = context;
  const nowMs = Date.now();

  const [prevStateRow, prevClarity] = await Promise.all([
    env.DB.prepare(
      `SELECT question_id, subject_id, topic_code, difficulty, status,
              last_classification, stability_days, streak, attempts_count,
              miss_count, next_due_at, last_attempted_at
       FROM question_states
       WHERE user_id = ? AND question_id = ?
       LIMIT 1`
    )
      .bind(user.id, trackedQuestionId)
      .first<QuestionStateDbRow>(),
    fetchTopicClarity(env, user.id, subjectId, topicCode),
  ]);

  const prevState = prevStateRow ? mapQuestionStateRow(prevStateRow) : null;
  const nextState = computeNextQuestionState(
    prevState,
    classification,
    nowMs,
    subjectId,
    topicCode,
    difficulty,
    trackedQuestionId
  );
  const nextClarity = computeTopicClarity(
    prevClarity,
    classification,
    nowMs,
    subjectId,
    topicCode
  );

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO attempts (
         id, user_id, question_id, subject_id, topic_code, classification,
         self_score, time_spent_sec, is_variant, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      randomId(),
      user.id,
      questionId,
      subjectId,
      topicCode,
      classification,
      selfScore,
      timeSpentSec,
      isVariant,
      nowMs
    ),
    env.DB.prepare(
      `INSERT INTO question_states (
         user_id, question_id, subject_id, topic_code, difficulty, status,
         last_classification, stability_days, streak, attempts_count, miss_count,
         next_due_at, last_attempted_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, question_id) DO UPDATE SET
         subject_id = excluded.subject_id,
         topic_code = excluded.topic_code,
         difficulty = excluded.difficulty,
         status = excluded.status,
         last_classification = excluded.last_classification,
         stability_days = excluded.stability_days,
         streak = excluded.streak,
         attempts_count = excluded.attempts_count,
         miss_count = excluded.miss_count,
         next_due_at = excluded.next_due_at,
         last_attempted_at = excluded.last_attempted_at`
    ).bind(
      user.id,
      nextState.questionId,
      nextState.subjectId,
      nextState.topicCode,
      nextState.difficulty,
      nextState.status,
      nextState.lastClassification,
      nextState.stabilityDays,
      nextState.streak,
      nextState.attemptsCount,
      nextState.missCount,
      nextState.nextDueAt,
      nextState.lastAttemptedAt
    ),
    buildUpsertTopicClarityStmt(env, user.id, nextClarity),
  ]);

  return jsonResponse({
    ok: true,
    questionState: nextState,
    topicClarity: nextClarity,
  });
};
