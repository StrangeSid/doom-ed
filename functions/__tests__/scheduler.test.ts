import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeNextQuestionState,
  computeTopicClarity,
  computeUrgencyScore,
  DAY_MS,
  HOUR_MS,
} from "../lib/scheduler.ts";
import { hasValidQuestionContent } from "../lib/llm.ts";
import type { Classification } from "../../src/types.ts";

const NOW = 1_750_000_000_000;

describe("computeNextQuestionState", () => {
  it("schedules initial got_it as review with 3d stability and streak 1", () => {
    const state = computeNextQuestionState(
      null,
      "got_it",
      NOW,
      "math_aa",
      "Topic 1",
      "core",
      "q1"
    );

    assert.equal(state.questionId, "q1");
    assert.equal(state.streak, 1);
    assert.equal(state.stabilityDays, 3);
    assert.equal(state.status, "review");
    assert.equal(state.attemptsCount, 1);
    assert.equal(state.missCount, 0);
    assert.equal(state.nextDueAt, NOW + 3 * DAY_MS);
  });

  it("promotes to mastered on second consecutive got_it and caps stability at 90d", () => {
    const first = computeNextQuestionState(
      null,
      "got_it",
      NOW,
      "math_aa",
      "Topic 1",
      "core",
      "q1"
    );
    const second = computeNextQuestionState(
      first,
      "got_it",
      NOW + 3 * DAY_MS,
      "math_aa",
      "Topic 1",
      "core",
      "q1"
    );

    assert.equal(second.streak, 2);
    assert.equal(second.status, "mastered");
    assert.ok(Math.abs(second.stabilityDays - 6.6) < 1e-9);
    assert.equal(second.nextDueAt, Math.round(NOW + 3 * DAY_MS + 6.6 * DAY_MS));

    const highStability = computeNextQuestionState(
      { ...second, stabilityDays: 60, streak: 5 },
      "got_it",
      NOW,
      "math_aa",
      "Topic 1",
      "core",
      "q1"
    );
    assert.equal(highStability.stabilityDays, 90);
    assert.equal(highStability.nextDueAt, NOW + 90 * DAY_MS);
  });

  it("handles careless by decrementing streak and setting 1.5d review", () => {
    const prev = computeNextQuestionState(
      null,
      "got_it",
      NOW,
      "phys",
      "A.1",
      "hard",
      "q2"
    );
    const masteredPrev = { ...prev, streak: 3, status: "mastered" as const };
    const next = computeNextQuestionState(
      masteredPrev,
      "careless",
      NOW + DAY_MS,
      "phys",
      "A.1",
      "hard",
      "q2"
    );

    assert.equal(next.streak, 2);
    assert.equal(next.stabilityDays, 1.5);
    assert.equal(next.status, "review");
    assert.equal(next.missCount, 1);
    assert.equal(next.nextDueAt, Math.round(NOW + DAY_MS + 1.5 * DAY_MS));

    const fromZero = computeNextQuestionState(
      null,
      "careless",
      NOW,
      "phys",
      "A.1",
      "hard",
      "q3"
    );
    assert.equal(fromZero.streak, 0);
  });

  it("handles command_term with streak 0, 2d stability, review status", () => {
    const next = computeNextQuestionState(
      null,
      "command_term",
      NOW,
      "chem",
      "S1",
      "core",
      "q4"
    );
    assert.equal(next.streak, 0);
    assert.equal(next.stabilityDays, 2.0);
    assert.equal(next.status, "review");
    assert.equal(next.missCount, 1);
    assert.equal(next.nextDueAt, NOW + 2 * DAY_MS);
  });

  it("handles concept_gap with streak 0, 1d stability, learning status", () => {
    const next = computeNextQuestionState(
      null,
      "concept_gap",
      NOW,
      "cs",
      "4.1",
      "core",
      "q5"
    );
    assert.equal(next.streak, 0);
    assert.equal(next.stabilityDays, 1.0);
    assert.equal(next.status, "learning");
    assert.equal(next.missCount, 1);
    assert.equal(next.nextDueAt, NOW + DAY_MS);
  });

  it("handles no_clue with streak 0, 0.5d (12h) stability, learning status", () => {
    const next = computeNextQuestionState(
      null,
      "no_clue",
      NOW,
      "cs",
      "4.1",
      "core",
      "q6"
    );
    assert.equal(next.streak, 0);
    assert.equal(next.stabilityDays, 0.5);
    assert.equal(next.status, "learning");
    assert.equal(next.missCount, 1);
    assert.equal(next.nextDueAt, NOW + 12 * HOUR_MS);
  });
});

describe("computeTopicClarity", () => {
  it("updates clarityScore proportionally and tracks per-classification counters", () => {
    let clarity = computeTopicClarity(null, "got_it", NOW, "cs", "4.1");
    assert.equal(clarity.attemptsCount, 1);
    assert.equal(clarity.correctCount, 1);
    assert.ok(clarity.clarityScore > 50 && clarity.clarityScore <= 95);

    clarity = computeTopicClarity(clarity, "careless", NOW + 1000, "cs", "4.1");
    assert.equal(clarity.attemptsCount, 2);
    assert.equal(clarity.carelessCount, 1);

    clarity = computeTopicClarity(
      clarity,
      "command_term",
      NOW + 2000,
      "cs",
      "4.1"
    );
    assert.equal(clarity.attemptsCount, 3);
    assert.equal(clarity.commandTermMisses, 1);

    clarity = computeTopicClarity(
      clarity,
      "concept_gap",
      NOW + 3000,
      "cs",
      "4.1"
    );
    assert.equal(clarity.attemptsCount, 4);
    assert.equal(clarity.conceptGaps, 1);

    const afterGap = clarity.clarityScore;
    clarity = computeTopicClarity(clarity, "no_clue", NOW + 4000, "cs", "4.1");
    assert.equal(clarity.attemptsCount, 5);
    assert.ok(clarity.clarityScore < afterGap);
  });

  it("orders single-step clarity targets got_it > careless > command_term > concept_gap > no_clue", () => {
    const order: Classification[] = [
      "got_it",
      "careless",
      "command_term",
      "concept_gap",
      "no_clue",
    ];
    const scores = order.map(
      (c) => computeTopicClarity(null, c, NOW, "math_aa", "T1").clarityScore
    );
    for (let i = 0; i < scores.length - 1; i++) {
      assert.ok(
        scores[i] > scores[i + 1],
        `Expected ${order[i]} (${scores[i]}) > ${order[i + 1]} (${scores[i + 1]})`
      );
    }
  });

  it("stays clamped between 0 and 100", () => {
    let high = computeTopicClarity(null, "got_it", NOW);
    let low = computeTopicClarity(null, "no_clue", NOW);
    for (let i = 0; i < 40; i++) {
      high = computeTopicClarity(high, "got_it", NOW + i);
      low = computeTopicClarity(low, "no_clue", NOW + i);
    }
    assert.ok(high.clarityScore <= 100 && high.clarityScore >= 90);
    assert.ok(low.clarityScore >= 0 && low.clarityScore <= 15);
  });
});

describe("computeUrgencyScore", () => {
  it("ranks overdue no_clue/concept_gap above got_it and future items", () => {
    const noClueDue = computeNextQuestionState(
      null,
      "no_clue",
      NOW - 24 * HOUR_MS,
      "cs",
      "1.1",
      "core",
      "q-noc"
    );
    const conceptGapDue = computeNextQuestionState(
      null,
      "concept_gap",
      NOW - 36 * HOUR_MS,
      "cs",
      "1.1",
      "core",
      "q-gap"
    );
    const gotItDue = computeNextQuestionState(
      null,
      "got_it",
      NOW - 4 * DAY_MS,
      "cs",
      "1.1",
      "core",
      "q-got"
    );
    const notDueYet = computeNextQuestionState(
      null,
      "no_clue",
      NOW,
      "cs",
      "1.1",
      "core",
      "q-future"
    );

    const uNoClue = computeUrgencyScore(noClueDue, NOW);
    const uGap = computeUrgencyScore(conceptGapDue, NOW);
    const uGotIt = computeUrgencyScore(gotItDue, NOW);
    const uFuture = computeUrgencyScore(notDueYet, NOW);

    assert.ok(uNoClue > uGap);
    assert.ok(uGap > uGotIt);
    assert.ok(uGotIt > uFuture);
  });
});

describe("hasValidQuestionContent", () => {
  it("accepts part-only questions with empty stem and rejects completely empty payloads", () => {
    assert.equal(
      hasValidQuestionContent({
        id: "BM-HLSL-2024-05-TZ1-P1-Q01",
        subject: "bm",
        stem: "",
        parts: [["(a)", "Define the term pressure group (line 33).", 2, ["Award marks"]]],
      }),
      true
    );
    assert.equal(
      hasValidQuestionContent({
        id: "EMPTY",
        subject: "bm",
        stem: "   ",
        parts: [["(a)", "   ", 2, []]],
      }),
      false
    );
  });
});
