import type { ClarityTrendPoint, DrillSummaryResponse } from "../../../src/types.ts";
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
import { DAY_MS } from "../../lib/scheduler.ts";

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const CLASSIFICATION_SCORE: Record<string, number> = {
  got_it: 95,
  careless: 72,
  command_term: 52,
  concept_gap: 35,
  no_clue: 18,
};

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

  const sevenDaysAgo = todayUtcStart - 6 * DAY_MS;

  const [subjects, qStatesRes, clarityRes, attemptsTodayRow, attemptDaysRes, recentAttemptsRes] =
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
      env.DB.prepare(
        `SELECT strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') AS day,
                classification
         FROM attempts
         WHERE user_id = ? AND created_at >= ?`
      )
        .bind(user.id, sevenDaysAgo)
        .all<{ day: string; classification: string }>(),
    ]);

  const byDay = new Map<string, { sum: number; count: number }>();
  for (const row of recentAttemptsRes.results) {
    if (!row.day) continue;
    const val = CLASSIFICATION_SCORE[row.classification] ?? 50;
    const prev = byDay.get(row.day) ?? { sum: 0, count: 0 };
    prev.sum += val;
    prev.count += 1;
    byDay.set(row.day, prev);
  }

  const clarityTrend: ClarityTrendPoint[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(todayUtcStart - offset * DAY_MS);
    const dayStr = d.toISOString().slice(0, 10);
    const label = WEEKDAY_NAMES[d.getUTCDay()];
    const agg = byDay.get(dayStr);
    clarityTrend.push({
      day: dayStr,
      label,
      score: agg ? Math.round(agg.sum / agg.count) : null,
      attempts: agg?.count ?? 0,
    });
  }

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
    clarityTrend,
    stats: {
      attemptsToday: Number(attemptsTodayRow?.cnt ?? 0),
      dueCount,
      streakDays,
      weakTopicsCount,
    },
  };

  return jsonResponse(payload);
};
