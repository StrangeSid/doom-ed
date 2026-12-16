import type { DrillSummaryResponse } from "../../../src/types.ts";
import {
  computeDateStreak,
  getUserSubjects,
  mapQuestionStateRow,
  mapTopicClarityRow,
  requireUser,
  type QuestionStateDbRow,
  type TopicClarityDbRow,
} from "../../lib/db.ts";
import { jsonResponse, type AppContext } from "../../lib/env.ts";

export const onRequestGet = async (context: AppContext): Promise<Response> => {
  const user = await requireUser(context);
  if (user instanceof Response) return user;

  const { env } = context;
  const nowMs = Date.now();
  const todayUtcStart = Date.UTC(
    new Date(nowMs).getUTCFullYear(),
    new Date(nowMs).getUTCMonth(),
    new Date(nowMs).getUTCDate()
  );

  const [subjects, qStatesRes, clarityRes, attemptsTodayRow, attemptDaysRes] =
    await Promise.all([
      getUserSubjects(env, user.id),
      env.DB.prepare(
        `SELECT question_id, subject_id, topic_code, difficulty, status,
                last_classification, stability_days, streak, attempts_count,
                miss_count, next_due_at, last_attempted_at
         FROM question_states
         WHERE user_id = ?
         ORDER BY next_due_at ASC`
      )
        .bind(user.id)
        .all<QuestionStateDbRow>(),
      env.DB.prepare(
        `SELECT subject_id, topic_code, clarity_score, attempts_count,
                correct_count, concept_gaps, careless_count,
                command_term_misses, last_practiced_at
         FROM topic_clarity
         WHERE user_id = ?
         ORDER BY clarity_score ASC`
      )
        .bind(user.id)
        .all<TopicClarityDbRow>(),
      env.DB.prepare(
        `SELECT COUNT(*) AS cnt
         FROM attempts
         WHERE user_id = ? AND created_at >= ?`
      )
        .bind(user.id, todayUtcStart)
        .first<{ cnt: number }>(),
      env.DB.prepare(
        `SELECT DISTINCT strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') AS day
         FROM attempts
         WHERE user_id = ?
         ORDER BY day DESC
         LIMIT 90`
      )
        .bind(user.id)
        .all<{ day: string }>(),
    ]);

  const questionStates = qStatesRes.results.map(mapQuestionStateRow);
  const topicClarity = clarityRes.results.map(mapTopicClarityRow);

  const dueCount = questionStates.filter((q) => q.nextDueAt <= nowMs).length;
  const weakTopicsCount = topicClarity.filter(
    (t) => t.attemptsCount > 0 && t.clarityScore < 60
  ).length;
  const streakDays = computeDateStreak(
    attemptDaysRes.results.map((r) => r.day).filter(Boolean),
    nowMs
  );

  const payload: DrillSummaryResponse = {
    subjects,
    questionStates,
    topicClarity,
    stats: {
      attemptsToday: Number(attemptsTodayRow?.cnt ?? 0),
      dueCount,
      streakDays,
      weakTopicsCount,
    },
  };

  return jsonResponse(payload);
};
