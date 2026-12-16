import type {
  Classification,
  Difficulty,
  QuestionStateRow,
  TopicClarityRow,
} from "../../src/types.ts";

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

const CLARITY_ALPHA = 0.3;
const INITIAL_CLARITY = 50;

const CLARITY_TARGETS: Record<Classification, number> = {
  got_it: 95,
  careless: 65,
  command_term: 55,
  concept_gap: 25,
  no_clue: 10,
};

const URGENCY_CLASSIFICATION_WEIGHT: Record<Classification, number> = {
  no_clue: 50,
  concept_gap: 40,
  command_term: 25,
  careless: 20,
  got_it: 0,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Compute the next spaced-retest state for a question after an attempt.
 */
export function computeNextQuestionState(
  prev: QuestionStateRow | null,
  classification: Classification,
  nowMs: number,
  subjectId: string,
  topicCode: string,
  difficulty: Difficulty,
  questionId?: string
): QuestionStateRow {
  const prevStreak = prev?.streak ?? 0;
  const attemptsCount = (prev?.attemptsCount ?? 0) + 1;
  const missCount =
    (prev?.missCount ?? 0) + (classification === "got_it" ? 0 : 1);

  let streak = 0;
  let stabilityDays = 1.0;
  let status: QuestionStateRow["status"] = "learning";
  let nextDueAt = nowMs + DAY_MS;

  switch (classification) {
    case "got_it": {
      streak = prevStreak + 1;
      stabilityDays = prev
        ? Math.min(
            90,
            Math.max(3, prev.stabilityDays * (streak >= 2 ? 2.2 : 1.7))
          )
        : 3;
      status = streak >= 2 ? "mastered" : "review";
      nextDueAt = Math.round(nowMs + stabilityDays * DAY_MS);
      break;
    }
    case "careless": {
      streak = Math.max(0, prevStreak - 1);
      stabilityDays = 1.5;
      status = "review";
      nextDueAt = Math.round(nowMs + 1.5 * DAY_MS);
      break;
    }
    case "command_term": {
      streak = 0;
      stabilityDays = 2.0;
      status = "review";
      nextDueAt = Math.round(nowMs + 2 * DAY_MS);
      break;
    }
    case "concept_gap": {
      streak = 0;
      stabilityDays = 1.0;
      status = "learning";
      nextDueAt = Math.round(nowMs + DAY_MS);
      break;
    }
    case "no_clue": {
      streak = 0;
      stabilityDays = 0.5;
      status = "learning";
      nextDueAt = Math.round(nowMs + 12 * HOUR_MS);
      break;
    }
  }

  return {
    questionId: questionId ?? prev?.questionId ?? "",
    subjectId,
    topicCode,
    difficulty,
    status,
    lastClassification: classification,
    stabilityDays,
    streak,
    attemptsCount,
    missCount,
    nextDueAt,
    lastAttemptedAt: nowMs,
  };
}

/**
 * Compute updated topic clarity score (0..100) and diagnostic counters.
 */
export function computeTopicClarity(
  prev: TopicClarityRow | null,
  classification: Classification,
  nowMs: number,
  subjectId = prev?.subjectId ?? "",
  topicCode = prev?.topicCode ?? ""
): TopicClarityRow {
  const prevClarity = prev?.clarityScore ?? INITIAL_CLARITY;
  const target = CLARITY_TARGETS[classification];
  const blended = prevClarity * (1 - CLARITY_ALPHA) + target * CLARITY_ALPHA;
  const clarityScore = Math.round(clamp(blended, 0, 100) * 100) / 100;

  return {
    subjectId,
    topicCode,
    clarityScore,
    attemptsCount: (prev?.attemptsCount ?? 0) + 1,
    correctCount:
      (prev?.correctCount ?? 0) + (classification === "got_it" ? 1 : 0),
    conceptGaps:
      (prev?.conceptGaps ?? 0) + (classification === "concept_gap" ? 1 : 0),
    carelessCount:
      (prev?.carelessCount ?? 0) + (classification === "careless" ? 1 : 0),
    commandTermMisses:
      (prev?.commandTermMisses ?? 0) +
      (classification === "command_term" ? 1 : 0),
    lastPracticedAt: nowMs,
  };
}

/**
 * Compute urgency score for ordering due retests (higher = more urgent).
 */
export function computeUrgencyScore(
  state: QuestionStateRow,
  nowMs: number
): number {
  const overdueHours = (nowMs - state.nextDueAt) / HOUR_MS;
  const dueComponent =
    overdueHours >= 0 ? 100 + overdueHours * 2 : overdueHours * 2;
  const classificationWeight =
    URGENCY_CLASSIFICATION_WEIGHT[state.lastClassification] ?? 0;
  const statusWeight =
    state.status === "learning" ? 15 : state.status === "review" ? 5 : 0;
  const missWeight = Math.min(30, state.missCount * 5);

  return dueComponent + classificationWeight + statusWeight + missWeight;
}
