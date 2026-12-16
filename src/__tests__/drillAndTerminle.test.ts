import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type {
  QuestionRecord,
  QuestionStateRow,
  TopicClarityRow,
  UserSubject,
} from "../types.ts";
import { buildDailyQueue, filterQuestions } from "../lib/drillPlanner.ts";
import {
  evaluateTerminleGuess,
  getDailyPuzzleIndex,
  MAX_ATTEMPTS,
} from "../lib/terminle.ts";

function makeQuestion(
  id: string,
  subject: string,
  topic: string,
  difficulty: QuestionRecord["difficulty"] = "core",
): QuestionRecord {
  return {
    id,
    subject,
    topic,
    topicCodes: [topic],
    level: "HL",
    era: "2024",
    prov: `May 2023 · TZ2 · Paper 1 · ${id}`,
    session: "May",
    tz: "TZ2",
    paper: "1",
    paperLabel: "Paper 1",
    qNo: id,
    type: "structured",
    typeLabel: "Structured",
    ao: ["AO1"],
    difficulty,
    total: 4,
    stem: `Question ${id} in ${subject} ${topic}`,
    parts: [["a", "Solve it.", 4, ["M1 A1"]]],
  };
}

describe("buildDailyQueue", () => {
  const now = 1_700_000_000_000;
  const subjects: UserSubject[] = [
    {
      subjectId: "math_aa",
      level: "HL",
      focusTopics: [],
      dailyGoal: 6,
      includeLegacyEras: false,
    },
    {
      subjectId: "cs",
      level: "HL",
      focusTopics: [],
      dailyGoal: 6,
      includeLegacyEras: false,
    },
  ];

  it("prioritizes due retests by severity (no_clue > concept_gap > command_term > careless) and oldest due first", () => {
    const questions = [
      makeQuestion("q-careless", "math_aa", "1.1"),
      makeQuestion("q-gap-newer", "math_aa", "1.2"),
      makeQuestion("q-gap-older", "math_aa", "1.3"),
      makeQuestion("q-noclue", "math_aa", "1.4"),
      makeQuestion("q-future", "math_aa", "1.5"),
    ];

    const states: QuestionStateRow[] = [
      {
        questionId: "q-careless",
        subjectId: "math_aa",
        topicCode: "1.1",
        difficulty: "core",
        status: "review",
        lastClassification: "careless",
        stabilityDays: 2,
        streak: 0,
        attemptsCount: 1,
        missCount: 1,
        nextDueAt: now - 50_000,
        lastAttemptedAt: now - 100_000,
      },
      {
        questionId: "q-gap-newer",
        subjectId: "math_aa",
        topicCode: "1.2",
        difficulty: "core",
        status: "learning",
        lastClassification: "concept_gap",
        stabilityDays: 1,
        streak: 0,
        attemptsCount: 1,
        missCount: 1,
        nextDueAt: now - 5_000,
        lastAttemptedAt: now - 50_000,
      },
      {
        questionId: "q-gap-older",
        subjectId: "math_aa",
        topicCode: "1.3",
        difficulty: "core",
        status: "learning",
        lastClassification: "concept_gap",
        stabilityDays: 1,
        streak: 0,
        attemptsCount: 1,
        missCount: 1,
        nextDueAt: now - 20_000,
        lastAttemptedAt: now - 80_000,
      },
      {
        questionId: "q-noclue",
        subjectId: "math_aa",
        topicCode: "1.4",
        difficulty: "core",
        status: "learning",
        lastClassification: "no_clue",
        stabilityDays: 0.5,
        streak: 0,
        attemptsCount: 1,
        missCount: 1,
        nextDueAt: now - 1_000,
        lastAttemptedAt: now - 20_000,
      },
      {
        questionId: "q-future",
        subjectId: "math_aa",
        topicCode: "1.5",
        difficulty: "core",
        status: "mastered",
        lastClassification: "got_it",
        stabilityDays: 10,
        streak: 3,
        attemptsCount: 3,
        missCount: 0,
        nextDueAt: now + 86_400_000,
        lastAttemptedAt: now - 10_000,
      },
    ];

    const result = buildDailyQueue({
      questions,
      userSubjects: subjects,
      questionStates: states,
      topicClarity: [],
      now,
      dailyGoal: 4,
    });

    assert.deepEqual(
      result.items.map((i) => i.question.id),
      ["q-noclue", "q-gap-older", "q-gap-newer", "q-careless"],
    );
    assert.equal(result.counts.dueRetests, 4);
  });

  it("prioritizes low-clarity topics (< 65%) ahead of fresh unseen topics", () => {
    const questions = [
      makeQuestion("q-fresh", "math_aa", "2.1", "core"),
      makeQuestion("q-weak-55", "math_aa", "2.2", "core"),
      makeQuestion("q-weak-35", "math_aa", "2.3", "core"),
    ];

    const clarity: TopicClarityRow[] = [
      {
        subjectId: "math_aa",
        topicCode: "2.2",
        clarityScore: 55,
        attemptsCount: 3,
        correctCount: 1,
        conceptGaps: 2,
        carelessCount: 0,
        commandTermMisses: 0,
        lastPracticedAt: now - 1000,
      },
      {
        subjectId: "math_aa",
        topicCode: "2.3",
        clarityScore: 35,
        attemptsCount: 4,
        correctCount: 1,
        conceptGaps: 3,
        carelessCount: 0,
        commandTermMisses: 0,
        lastPracticedAt: now - 1000,
      },
    ];

    const result = buildDailyQueue({
      questions,
      userSubjects: subjects,
      questionStates: [],
      topicClarity: clarity,
      now,
      dailyGoal: 3,
    });

    assert.deepEqual(
      result.items.map((i) => i.question.id),
      ["q-weak-35", "q-weak-55", "q-fresh"],
    );
    assert.equal(result.counts.weakTopic, 2);
    assert.equal(result.counts.fresh, 1);
  });

  it("interleaves questions across enrolled subjects and respects dailyGoal", () => {
    const questions = [
      makeQuestion("m1", "math_aa", "1.1"),
      makeQuestion("m2", "math_aa", "1.2"),
      makeQuestion("m3", "math_aa", "1.3"),
      makeQuestion("c1", "cs", "B2.1"),
      makeQuestion("c2", "cs", "B2.2"),
      makeQuestion("c3", "cs", "B2.3"),
    ];

    const result = buildDailyQueue({
      questions,
      userSubjects: subjects,
      questionStates: [],
      topicClarity: [],
      now,
      dailyGoal: 4,
    });

    assert.equal(result.items.length, 4);
    assert.deepEqual(
      result.items.map((i) => i.question.subject),
      ["math_aa", "cs", "math_aa", "cs"],
    );
  });

  it("filters questions by search and difficulty cleanly", () => {
    const questions = [
      makeQuestion("q1", "math_aa", "1.1", "core"),
      makeQuestion("q2", "cs", "B2.1", "hard"),
    ];
    const filtered = filterQuestions(questions, {
      search: "B2.1",
      difficulty: "hard",
    });
    assert.deepEqual(
      filtered.map((q) => q.id),
      ["q2"],
    );
  });
});

describe("terminle helpers", () => {
  it("evaluates exact match and trimmed whitespace properly", () => {
    assert.equal(MAX_ATTEMPTS, 6);
    const res = evaluateTerminleGuess("  [2, 4]  ", "[2, 4]");
    assert.equal(res.isExactMatch, true);
    assert.deepEqual(res.tiles, [
      "exact",
      "exact",
      "exact",
      "exact",
      "exact",
      "exact",
    ]);
  });

  it("handles duplicate characters accurately using two-pass Wordle logic", () => {
    // target = "aab", guess = "aba" -> [exact, present, present]
    const dup1 = evaluateTerminleGuess("aba", "aab");
    assert.equal(dup1.isExactMatch, false);
    assert.deepEqual(dup1.tiles, ["exact", "present", "present"]);

    // target = "abc", guess = "aaa" -> only index 0 is exact, extras are absent
    const dup2 = evaluateTerminleGuess("aaa", "abc");
    assert.deepEqual(dup2.tiles, ["exact", "absent", "absent"]);

    // target = "abbb", guess = "bbaa" -> 'b' at 0 (present), 'b' at 1 (exact), 'a' at 2 (present), 'a' at 3 (absent)
    const dup3 = evaluateTerminleGuess("bbaa", "abbb");
    assert.deepEqual(dup3.tiles, ["present", "exact", "present", "absent"]);
  });

  it("computes deterministic daily puzzle index from UTC date", () => {
    const idxA = getDailyPuzzleIndex(25, "2026-12-16");
    const idxB = getDailyPuzzleIndex(25, "2026-12-16");
    assert.equal(idxA, idxB);
    assert.ok(idxA >= 0 && idxA < 25);
    assert.equal(getDailyPuzzleIndex(0, "2026-12-16"), 0);
  });
});
