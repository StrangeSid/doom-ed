import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeNextQuestionState,
  computeTopicClarity,
  computeUrgencyScore,
  DAY_MS,
  HOUR_MS,
} from "../lib/scheduler.ts";
import { hasValidQuestionContent, parseAnswerReviewResponse } from "../lib/llm.ts";
import type { Classification, QuestionRecord } from "../../src/types.ts";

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

describe("parseAnswerReviewResponse", () => {
  const sampleQuestion: QuestionRecord = {
    id: "PHY-HL-2024-05-TZ1-P2-Q01",
    subject: "physics",
    topic: "A.2",
    topicCodes: ["A.2"],
    level: "HL",
    era: "2024",
    prov: "May 2024 · TZ1 · Paper 2 · Q1",
    session: "May",
    tz: "TZ1",
    paper: "2",
    paperLabel: "Paper 2",
    qNo: "1",
    type: "structured",
    typeLabel: "Structured",
    ao: ["AO2"],
    difficulty: "core",
    total: 4,
    stem: "A block slides down a rough incline.",
    parts: [
      [
        "(a)",
        "Calculate the net acceleration of the block.",
        4,
        [
          "  Resolve weight along slope: mg sin(theta)  ",
          "Subtract friction force f = mu N",
          "Apply F_net = ma to find acceleration",
          "Extra fourth markscheme note",
        ],
      ],
    ],
  };

  it("parses guidancePointers from LLM JSON and caps them at 3 items", () => {
    const res = parseAnswerReviewResponse(
      JSON.stringify({
        summary: "Good start, but missing friction.",
        estimatedMarks: 2,
        verdict: "partial",
        missedPoints: ["Did not subtract friction"],
        guidancePointers: [
          "State F_net = mg sin(theta) - mu mg cos(theta)",
          "Show substitution of g = 9.81 m s^-2",
          "Include units m s^-2 in final answer",
          "Round final answer to 2 sig figs",
          "Fifth pointer should be trimmed",
        ],
        suggestedClassification: "careless",
      }),
      {
        question: sampleQuestion,
        studentAnswer: "a = g sin(theta)",
        maxMarks: 4,
      }
    );

    assert.equal(res.verdict, "partial");
    assert.equal(res.estimatedMarks, 2);
    assert.deepEqual(res.guidancePointers, [
      "State F_net = mg sin(theta) - mu mg cos(theta)",
      "Show substitution of g = 9.81 m s^-2",
      "Include units m s^-2 in final answer",
    ]);
    assert.equal(res.suggestedClassification, "careless");
  });

  it("falls back to up to 3 markscheme lines when guidancePointers missing and verdict is not strong", () => {
    const res = parseAnswerReviewResponse(
      JSON.stringify({
        summary: "Incomplete derivation.",
        estimatedMarks: 1,
        verdict: "needs_work",
        missedPoints: ["Missing force balance"],
      }),
      {
        question: sampleQuestion,
        studentAnswer: "F = ma",
        maxMarks: 4,
      }
    );

    assert.deepEqual(res.guidancePointers, [
      "Resolve weight along slope: mg sin(theta)",
      "Subtract friction force f = mu N",
      "Apply F_net = ma to find acceleration",
    ]);
  });

  it("returns empty guidancePointers when verdict is strong and preserves empty summary", () => {
    const res = parseAnswerReviewResponse(
      JSON.stringify({
        summary: "",
        estimatedMarks: 4,
        verdict: "strong",
        missedPoints: [],
        guidancePointers: [],
        suggestedClassification: "got_it",
      }),
      {
        question: sampleQuestion,
        studentAnswer: "Full working...",
        maxMarks: 4,
      }
    );

    assert.equal(res.summary, "");
    assert.deepEqual(res.guidancePointers, []);
    assert.equal(res.suggestedClassification, "got_it");
  });

  it("falls back to markscheme lines when verdict is partial or whitespace-only guidancePointers are returned", () => {
    const partialRes = parseAnswerReviewResponse(
      JSON.stringify({
        summary: "Partially correct.",
        estimatedMarks: 2,
        verdict: "partial",
        missedPoints: [],
        guidancePointers: ["   ", "\t\n"],
      }),
      {
        question: sampleQuestion,
        studentAnswer: "mg sin(theta)",
        maxMarks: 4,
      }
    );

    assert.equal(partialRes.verdict, "partial");
    assert.deepEqual(partialRes.guidancePointers, [
      "Resolve weight along slope: mg sin(theta)",
      "Subtract friction force f = mu N",
      "Apply F_net = ma to find acceleration",
    ]);
  });

  it("infers verdict when missing/invalid and returns empty fallback when question.parts is empty", () => {
    const noPartsQuestion: QuestionRecord = {
      ...sampleQuestion,
      parts: [],
    };

    const inferredPartial = parseAnswerReviewResponse(
      JSON.stringify({
        summary: "Partial working.",
        estimatedMarks: 2,
        verdict: "bogus_verdict",
      }),
      {
        question: noPartsQuestion,
        studentAnswer: "Some attempt",
        maxMarks: 4,
      }
    );
    assert.equal(inferredPartial.verdict, "partial");
    assert.deepEqual(inferredPartial.guidancePointers, []);

    const inferredStrong = parseAnswerReviewResponse(
      JSON.stringify({
        summary: "Strong answer.",
        estimatedMarks: 3,
      }),
      {
        question: sampleQuestion,
        studentAnswer: "Good attempt",
        maxMarks: 4,
      }
    );
    assert.equal(inferredStrong.verdict, "strong");
    assert.deepEqual(inferredStrong.guidancePointers, []);
  });

  it("filters non-string/number array items and deduplicates guidancePointers internally and against missedPoints", () => {
    const res = parseAnswerReviewResponse(
      JSON.stringify({
        summary: "Needs clearer steps.",
        estimatedMarks: 1,
        verdict: "needs_work",
        missedPoints: [
          null,
          { bad: true },
          "  Subtract friction force f = mu N  ",
          false,
        ],
        guidancePointers: [
          null,
          undefined,
          { nested: "object" },
          "subtract friction force f = mu n",
          "  State F_net = ma clearly  ",
          "state f_net = ma clearly",
          42,
        ],
      }),
      {
        question: sampleQuestion,
        studentAnswer: "F = ma",
        maxMarks: 4,
      }
    );

    assert.deepEqual(res.missedPoints, ["Subtract friction force f = mu N"]);
    assert.deepEqual(res.guidancePointers, ["State F_net = ma clearly", "42"]);

    // Also verifies markscheme fallback filtering + dedupe against missedPoints
    const noisyQuestion: QuestionRecord = {
      ...sampleQuestion,
      parts: [
        [
          "(a)",
          "Calculate acceleration.",
          4,
          [
            null as unknown as string,
            { obj: 1 } as unknown as string,
            "  subtract friction force f = mu n ",
            "Resolve weight along slope: mg sin(theta)",
            "resolve weight along slope: mg sin(theta)",
            "Apply F_net = ma",
          ],
        ],
      ],
    };
    const fallbackRes = parseAnswerReviewResponse(
      JSON.stringify({
        summary: "Missing friction.",
        estimatedMarks: 1,
        verdict: "needs_work",
        missedPoints: ["Subtract friction force f = mu N"],
        guidancePointers: ["  "],
      }),
      {
        question: noisyQuestion,
        studentAnswer: "mg sin(theta)",
        maxMarks: 4,
      }
    );

    assert.deepEqual(fallbackRes.guidancePointers, [
      "Resolve weight along slope: mg sin(theta)",
      "Apply F_net = ma",
    ]);

    // Drops pointers that merely wrap a missedPoint phrase without adding new advice
    const overlapRes = parseAnswerReviewResponse(
      JSON.stringify({
        summary: "Pressure groups are not **unions**.",
        estimatedMarks: 1,
        verdict: "partial",
        missedPoints: ["**external stakeholders**", "**common interest**"],
        guidancePointers: [
          "Include **external stakeholders** in definition",
          "Mention **common interest** or goal",
          "Explain how it differs from a **trade union**",
        ],
      }),
      {
        question: noisyQuestion,
        studentAnswer: "external stakeholders with a common goal that form a union",
        maxMarks: 2,
      }
    );
    assert.deepEqual(overlapRes.guidancePointers, [
      "Explain how it differs from a **trade union**",
    ]);
  });
});
