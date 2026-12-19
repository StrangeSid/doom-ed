import type {
  Classification,
  Difficulty,
  QuestionRecord,
  QuestionStateRow,
  TopicClarityRow,
  UserSubject,
} from "../types.ts";
import { isAudioMissingQuestion, isQuestionExcludedFromPractice } from "./format.ts";

export type QueueBucket = "due_retest" | "weak_topic" | "fresh";

export interface PlannedQuestion {
  question: QuestionRecord;
  bucket: QueueBucket;
  reason: string;
}

export const DAILY_MARK_TARGETS = [15, 20, 30, 40] as const;
export const DEFAULT_DAILY_MARK_BUDGET = 20;
const DEFAULT_UNMARKED_QUESTION_MARKS = 4;

export interface DailyQueueResult {
  items: PlannedQuestion[];
  counts: {
    dueRetests: number;
    weakTopic: number;
    fresh: number;
    total: number;
    totalMarks: number;
    markBudget?: number;
  };
}

export interface BuildDailyQueueInput {
  questions: QuestionRecord[];
  userSubjects: UserSubject[];
  questionStates: QuestionStateRow[];
  topicClarity: TopicClarityRow[];
  now?: number;
  /** Legacy max question-count cap (used when explicitly passed). */
  dailyGoal?: number;
  /** Target total marks for the daily drill session (e.g. 15, 20, 30, 40). */
  markBudget?: number;
}

/**
 * Returns the effective mark value for a question, summing part marks when
 * `total` is missing and falling back to a small baseline for unparsed items.
 */
export function getQuestionMarks(q: QuestionRecord): number {
  if (Number.isFinite(q.total) && q.total > 0) {
    return Math.round(q.total);
  }
  const partSum = (q.parts ?? []).reduce((sum, p) => {
    const m = Number(p?.[2]);
    return Number.isFinite(m) && m > 0 ? sum + m : sum;
  }, 0);
  if (partSum > 0) {
    return Math.round(partSum);
  }
  return DEFAULT_UNMARKED_QUESTION_MARKS;
}

/**
 * Resolves a daily mark budget from enrolled subjects, seamlessly mapping
 * legacy question-count targets (`< 15`, e.g. 5 / 8 / 12) to mark budgets.
 */
export function resolveDailyMarkBudget(userSubjects: UserSubject[]): number {
  if (userSubjects.length === 0) return DEFAULT_DAILY_MARK_BUDGET;
  const rawGoals = userSubjects
    .map((s) => Number(s.dailyGoal))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (rawGoals.length === 0) return DEFAULT_DAILY_MARK_BUDGET;
  const highest = Math.max(...rawGoals);
  if (highest >= 15) return Math.min(100, Math.round(highest));
  if (highest <= 5) return 15;
  if (highest <= 8) return 20;
  return 30;
}

export interface BuildTopicQueueInput {
  questions: QuestionRecord[];
  subjectId: string;
  topicCode: string;
  questionStates: QuestionStateRow[];
  topicClarity: TopicClarityRow[];
  now?: number;
  limit?: number;
}

export interface QuestionFilterOptions {
  search?: string;
  subjectId?: string;
  topic?: string;
  level?: string;
  paper?: string;
  difficulty?: Difficulty | "all";
  classification?: Classification | "unseen" | "due" | "all";
  questionStates?: QuestionStateRow[];
  now?: number;
}

const CLASSIFICATION_SEVERITY: Record<Classification, number> = {
  no_clue: 4,
  concept_gap: 3,
  command_term: 2,
  careless: 1,
  got_it: 0,
};

const WEAK_CLARITY_THRESHOLD = 65;

export function topicKey(subjectId: string, topicCode: string): string {
  return `${subjectId}::${topicCode}`;
}

function difficultyRankForClarity(difficulty: Difficulty, clarityScore: number): number {
  if (clarityScore >= 80) {
    return difficulty === "enrichment" ? 0 : difficulty === "hard" ? 1 : 2;
  }
  if (clarityScore >= 60) {
    return difficulty === "hard" ? 0 : difficulty === "core" ? 1 : 2;
  }
  return difficulty === "core" ? 0 : difficulty === "hard" ? 1 : 2;
}

/**
 * Interleaves per-subject candidate arrays in round-robin order so daily drills span enrolled subjects.
 */
function interleaveBySubject<T extends { question: QuestionRecord }>(
  grouped: Map<string, T[]>,
  subjectOrder: string[],
): T[] {
  const orderedKeys = [
    ...subjectOrder.filter((id) => (grouped.get(id)?.length ?? 0) > 0),
    ...Array.from(grouped.keys()).filter(
      (id) => !subjectOrder.includes(id) && (grouped.get(id)?.length ?? 0) > 0,
    ),
  ];

  const out: T[] = [];
  let idx = 0;
  let pushed = true;
  while (pushed) {
    pushed = false;
    for (const subId of orderedKeys) {
      const list = grouped.get(subId);
      if (list && idx < list.length) {
        out.push(list[idx]);
        pushed = true;
      }
    }
    idx += 1;
  }
  return out;
}

function groupBySubject<T extends { question: QuestionRecord }>(items: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const list = map.get(item.question.subject) ?? [];
    list.push(item);
    map.set(item.question.subject, list);
  }
  return map;
}

/**
 * Deterministic daily drill planner:
 * 1) Due retests (severity no_clue > concept_gap > command_term > careless, oldest due first)
 * 2) Low-clarity topics (< 65% clarity, lowest clarity first)
 * 3) Fresh unseen topics/questions (difficulty stepped up as topic clarity rises)
 * Interleaves across enrolled subjects. When `dailyGoal` is passed explicitly it caps
 * by question count; otherwise it caps by total mark budget (`markBudget` or resolved
 * from `userSubjects`), always including at least 1 question when eligible items exist.
 */
export function buildDailyQueue(input: BuildDailyQueueInput): DailyQueueResult {
  const now = input.now ?? Date.now();
  const useCountCap = typeof input.dailyGoal === "number";
  const countGoal = useCountCap ? Math.max(0, input.dailyGoal!) : Infinity;
  const markBudget = useCountCap
    ? undefined
    : typeof input.markBudget === "number" && Number.isFinite(input.markBudget) && input.markBudget > 0
      ? Math.round(input.markBudget)
      : resolveDailyMarkBudget(input.userSubjects);

  const subjectOrder = input.userSubjects.map((s) => s.subjectId);
  const stateMap = new Map(input.questionStates.map((s) => [s.questionId, s]));
  const clarityMap = new Map(
    input.topicClarity.map((c) => [topicKey(c.subjectId, c.topicCode), c]),
  );

  const enrolledSet = new Set(subjectOrder);
  const enrolledPool =
    enrolledSet.size > 0
      ? input.questions.filter((q) => enrolledSet.has(q.subject))
      : input.questions;
  const nonSketchingPool = enrolledPool.filter((q) => !isQuestionExcludedFromPractice(q));
  const playablePool = nonSketchingPool.filter((q) => !isAudioMissingQuestion(q));
  // Exclude audio-less Paper 2 Listening items from automatic daily queues whenever playable items exist
  const eligible = playablePool.length > 0 ? playablePool : nonSketchingPool;

  const pickedIds = new Set<string>();
  const pickedTopics = new Map<string, number>();
  const items: PlannedQuestion[] = [];
  let dueRetests = 0;
  let weakTopic = 0;
  let fresh = 0;
  let totalMarks = 0;

  const isFull = (): boolean =>
    useCountCap ? items.length >= countGoal : totalMarks >= (markBudget ?? 0);

  const pushLimited = (
    candidates: PlannedQuestion[],
    maxPerTopic?: number,
  ): void => {
    for (const item of candidates) {
      if (isFull()) break;
      if (pickedIds.has(item.question.id)) continue;

      const tk = topicKey(item.question.subject, item.question.topic);
      if (maxPerTopic !== undefined && (pickedTopics.get(tk) ?? 0) >= maxPerTopic) {
        continue;
      }

      const qMarks = getQuestionMarks(item.question);
      if (!useCountCap && markBudget !== undefined) {
        // Always allow at least 1 question even if it exceeds the budget;
        // afterwards skip oversized candidates so smaller items can fill the budget.
        if (items.length > 0 && totalMarks + qMarks > markBudget) {
          continue;
        }
      }

      pickedIds.add(item.question.id);
      pickedTopics.set(tk, (pickedTopics.get(tk) ?? 0) + 1);
      items.push(item);
      totalMarks += qMarks;
      if (item.bucket === "due_retest") dueRetests += 1;
      else if (item.bucket === "weak_topic") weakTopic += 1;
      else fresh += 1;
    }
  };

  // In mark-budget mode, prefer 1 question per topic across Stages 1-3 before allowing repeats
  const primaryTopicCap = useCountCap ? undefined : 1;

  // 1. Due retests grouped by severity tier, oldest due first, interleaved per tier across subjects
  const dueItems = eligible
    .map((q) => ({ question: q, state: stateMap.get(q.id) }))
    .filter((entry): entry is { question: QuestionRecord; state: QuestionStateRow } =>
      Boolean(entry.state && entry.state.nextDueAt <= now),
    );

  const severities: Classification[] = [
    "no_clue",
    "concept_gap",
    "command_term",
    "careless",
    "got_it",
  ];
  for (const sev of severities) {
    if (isFull()) break;
    const tier = dueItems
      .filter((e) => e.state.lastClassification === sev)
      .sort(
        (a, b) =>
          a.state.nextDueAt - b.state.nextDueAt ||
          a.question.id.localeCompare(b.question.id),
      )
      .map<PlannedQuestion>((e) => ({
        question: e.question,
        bucket: "due_retest",
        reason: `Priority review (${e.state.lastClassification.replace("_", " ")})`,
      }));
    pushLimited(interleaveBySubject(groupBySubject(tier), subjectOrder), primaryTopicCap);
  }

  // 2. Low-clarity topics (< 65%), lowest clarity first, preferring unseen questions
  if (!isFull()) {
    const weakCandidates = eligible
      .filter((q) => !pickedIds.has(q.id))
      .map((q) => {
        const clarity = clarityMap.get(topicKey(q.subject, q.topic));
        return { q, clarity, state: stateMap.get(q.id) };
      })
      .filter(
        (entry): entry is {
          q: QuestionRecord;
          clarity: TopicClarityRow;
          state: QuestionStateRow | undefined;
        } => Boolean(entry.clarity && entry.clarity.clarityScore < WEAK_CLARITY_THRESHOLD),
      )
      .sort((a, b) => {
        const scoreDiff = a.clarity.clarityScore - b.clarity.clarityScore;
        if (scoreDiff !== 0) return scoreDiff;
        const aUnseen = a.state ? 1 : 0;
        const bUnseen = b.state ? 1 : 0;
        if (aUnseen !== bUnseen) return aUnseen - bUnseen;
        const diffRank =
          difficultyRankForClarity(a.q.difficulty, a.clarity.clarityScore) -
          difficultyRankForClarity(b.q.difficulty, b.clarity.clarityScore);
        if (diffRank !== 0) return diffRank;
        return a.q.id.localeCompare(b.q.id);
      })
      .map<PlannedQuestion>((entry) => ({
        question: entry.q,
        bucket: "weak_topic",
        reason: `Weak topic (${Math.round(entry.clarity.clarityScore)}% clarity)`,
      }));

    const interleavedWeak = interleaveBySubject(groupBySubject(weakCandidates), subjectOrder);
    if (useCountCap) {
      const topicCounts = new Map<string, number>();
      const primaryWeak: PlannedQuestion[] = [];
      for (const item of interleavedWeak) {
        const tk = topicKey(item.question.subject, item.question.topic);
        const c = topicCounts.get(tk) ?? 0;
        if (c < 2) {
          topicCounts.set(tk, c + 1);
          primaryWeak.push(item);
        }
      }
      pushLimited(primaryWeak);
    } else {
      pushLimited(interleavedWeak, primaryTopicCap);
    }
  }

  // 3. Fresh unseen questions: unseen topics first, stepping difficulty up by topic clarity
  if (!isFull()) {
    const freshCandidates = eligible
      .filter((q) => !pickedIds.has(q.id) && !stateMap.has(q.id))
      .map((q) => {
        const clarity = clarityMap.get(topicKey(q.subject, q.topic));
        const attempts = clarity?.attemptsCount ?? 0;
        const clarityScore = clarity?.clarityScore ?? 50;
        return { q, attempts, clarityScore };
      })
      .sort((a, b) => {
        const aUnseenTopic = a.attempts === 0 ? 0 : 1;
        const bUnseenTopic = b.attempts === 0 ? 0 : 1;
        if (aUnseenTopic !== bUnseenTopic) return aUnseenTopic - bUnseenTopic;
        const diffRank =
          difficultyRankForClarity(a.q.difficulty, a.clarityScore) -
          difficultyRankForClarity(b.q.difficulty, b.clarityScore);
        if (diffRank !== 0) return diffRank;
        return a.q.id.localeCompare(b.q.id);
      })
      .map<PlannedQuestion>((entry) => ({
        question: entry.q,
        bucket: "fresh",
        reason: entry.attempts === 0 ? "Unseen topic" : "Fresh practice",
      }));

    pushLimited(interleaveBySubject(groupBySubject(freshCandidates), subjectOrder), primaryTopicCap);
  }

  // 4. Backfill from remaining items if still under goal/budget (lifts topic cap)
  if (!isFull()) {
    const remaining = eligible
      .filter((q) => !pickedIds.has(q.id))
      .map<PlannedQuestion>((q) => ({
        question: q,
        bucket: "fresh",
        reason: "Extra practice",
      }));
    pushLimited(interleaveBySubject(groupBySubject(remaining), subjectOrder));
  }

  return {
    items,
    counts: {
      dueRetests,
      weakTopic,
      fresh,
      total: items.length,
      totalMarks,
      markBudget,
    },
  };
}

export function buildTopicQueue(input: BuildTopicQueueInput): PlannedQuestion[] {
  const now = input.now ?? Date.now();
  const stateMap = new Map(input.questionStates.map((s) => [s.questionId, s]));
  const clarity = input.topicClarity.find(
    (c) => c.subjectId === input.subjectId && c.topicCode === input.topicCode,
  );
  const clarityScore = clarity?.clarityScore ?? 50;

  const rawMatching = input.questions.filter(
    (q) =>
      !isQuestionExcludedFromPractice(q) &&
      q.subject === input.subjectId &&
      (q.topic === input.topicCode || q.topicCodes.includes(input.topicCode)),
  );
  const playableMatching = rawMatching.filter((q) => !isAudioMissingQuestion(q));
  const matching = playableMatching.length > 0 ? playableMatching : rawMatching;

  const scored = matching.map((q) => {
    const st = stateMap.get(q.id);
    const isDue = Boolean(st && st.nextDueAt <= now);
    let tier = 1;
    if (isDue) tier = 0;
    else if (!st) tier = 1;
    else tier = 2;

    return { q, st, tier };
  });

  scored.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.tier === 0 && a.st && b.st) {
      const sevDiff =
        CLASSIFICATION_SEVERITY[b.st.lastClassification] -
        CLASSIFICATION_SEVERITY[a.st.lastClassification];
      if (sevDiff !== 0) return sevDiff;
      return a.st.nextDueAt - b.st.nextDueAt;
    }
    if (a.tier === 1) {
      const diffRank =
        difficultyRankForClarity(a.q.difficulty, clarityScore) -
        difficultyRankForClarity(b.q.difficulty, clarityScore);
      if (diffRank !== 0) return diffRank;
    }
    if (a.tier === 2 && a.st && b.st) {
      return a.st.lastAttemptedAt - b.st.lastAttemptedAt;
    }
    return a.q.id.localeCompare(b.q.id);
  });

  const mapped: PlannedQuestion[] = scored.map(({ q, st, tier }) => ({
    question: q,
    bucket: tier === 0 ? "due_retest" : clarityScore < WEAK_CLARITY_THRESHOLD ? "weak_topic" : "fresh",
    reason:
      tier === 0 && st
        ? `Priority review (${st.lastClassification.replace("_", " ")})`
        : !st
          ? "Unseen in topic"
          : "Topic review",
  }));

  const maxItems = typeof input.limit === "number" ? input.limit : 10;
  return maxItems > 0 ? mapped.slice(0, maxItems) : mapped;
}

export function filterQuestions(
  questions: QuestionRecord[],
  options: QuestionFilterOptions,
): QuestionRecord[] {
  const now = options.now ?? Date.now();
  const stateMap = options.questionStates
    ? new Map(options.questionStates.map((s) => [s.questionId, s]))
    : null;
  const search = options.search?.trim().toLowerCase() ?? "";

  return questions.filter((q) => {
    if (isQuestionExcludedFromPractice(q)) return false;
    if (options.subjectId && options.subjectId !== "all" && q.subject !== options.subjectId) {
      return false;
    }
    if (
      options.topic &&
      options.topic !== "all" &&
      q.topic !== options.topic &&
      !q.topicCodes.includes(options.topic)
    ) {
      return false;
    }
    if (options.level && options.level !== "all") {
      if (!q.level.toUpperCase().includes(options.level.toUpperCase())) return false;
    }
    if (options.paper && options.paper !== "all" && q.paper !== options.paper) {
      return false;
    }
    if (options.difficulty && options.difficulty !== "all" && q.difficulty !== options.difficulty) {
      return false;
    }
    if (options.classification && options.classification !== "all" && stateMap) {
      const st = stateMap.get(q.id);
      if (options.classification === "unseen") {
        if (st) return false;
      } else if (options.classification === "due") {
        if (!st || st.nextDueAt > now) return false;
      } else if (!st || st.lastClassification !== options.classification) {
        return false;
      }
    }
    if (search) {
      const haystack = [
        q.stem,
        q.prov,
        q.topic,
        q.qNo,
        q.paperLabel,
        ...q.parts.map((p) => p[1]),
      ]
        .join("\n")
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });
}
