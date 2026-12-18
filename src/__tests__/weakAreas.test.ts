import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type {
  Manifest,
  QuestionRecord,
  QuestionStateRow,
} from "../types.ts";
import {
  buildWeakAreaItems,
  detectCommandTerm,
  extractWeakAreaFocus,
  filterAndSortWeakAreas,
  summarizeWeakAreas,
} from "../lib/weakAreas.ts";

function makeQuestion(
  overrides: Partial<QuestionRecord> & { id: string; subject: string; topic: string },
): QuestionRecord {
  return {
    topicCodes: [overrides.topic],
    level: "HL",
    era: "2024",
    prov: `May 2024 · TZ2 · Paper 1 · ${overrides.id}`,
    session: "May",
    tz: "TZ2",
    paper: "1",
    paperLabel: "Paper 1",
    qNo: overrides.id,
    type: "structured",
    typeLabel: "Structured",
    ao: ["AO1"],
    difficulty: "core",
    total: 4,
    stem: "Default stem",
    parts: [],
    ...overrides,
  };
}

function makeState(
  overrides: Partial<QuestionStateRow> & {
    questionId: string;
    subjectId: string;
    topicCode: string;
  },
): QuestionStateRow {
  return {
    difficulty: "core",
    status: "review",
    lastClassification: "concept_gap",
    stabilityDays: 1,
    streak: 0,
    attemptsCount: 1,
    missCount: 1,
    nextDueAt: 1_700_000_000_000,
    lastAttemptedAt: 1_699_900_000_000,
    ...overrides,
  };
}

const TEST_MANIFEST: Manifest = {
  version: 1,
  generatedAt: "2026-12-18",
  subjects: [
    {
      id: "business",
      name: "Business Management",
      levels: ["SL", "HL"],
      questions: 10,
      liveEras: ["2024"],
      chunks: [],
      topics: [
        { code: "1.2", title: "Types of business entities", hl: false, total: 4 },
        { code: "1.10", title: "Multinational companies", hl: true, total: 3 },
        { code: "3.4", title: "Final accounts", hl: false, total: 3 },
      ],
    },
    {
      id: "cs",
      name: "Computer Science",
      levels: ["SL", "HL"],
      questions: 8,
      liveEras: ["2024"],
      chunks: [],
      topics: [
        { code: "A1.2", title: "Logic gates and truth tables", hl: false, total: 4 },
        { code: "B2.1", title: "Trace tables and algorithms", hl: false, total: 4 },
      ],
    },
    {
      id: "english-a",
      name: "English A",
      levels: ["SL", "HL"],
      questions: 5,
      liveEras: ["2026"],
      chunks: [],
      topics: [
        {
          code: "en.all.sl.p1.tt-advertisement.01",
          title: "SL · Paper 1 · Advertisement — Text 1",
          hl: false,
          total: 5,
        },
      ],
    },
  ],
};

describe("detectCommandTerm", () => {
  it("detects multi-word IB command terms longest-first and normalizes to Title Case", () => {
    assert.equal(
      detectCommandTerm("to what extent do fiscal policies reduce inflation?"),
      "To what extent",
    );
    assert.equal(
      detectCommandTerm("Compare and contrast aerobic and anaerobic respiration."),
      "Compare and contrast",
    );
    assert.equal(
      detectCommandTerm("Compare aerobic and anaerobic respiration."),
      "Compare",
    );
    assert.equal(
      detectCommandTerm("Account for the sharp rise in youth unemployment."),
      "Account for",
    );
    assert.equal(
      detectCommandTerm("Comment on the validity of the student's conclusion."),
      "Comment on",
    );
    assert.equal(
      detectCommandTerm("(b) show that $x^2 + 1 > 0$ for all real $x$."),
      "Show that",
    );
  });

  it("detects single-word command terms at prompt or sentence starts", () => {
    assert.equal(detectCommandTerm("evaluate the effectiveness of monetary policy."), "Evaluate");
    assert.equal(detectCommandTerm("**Explain** two causes of inflation."), "Explain");
    assert.equal(
      detectCommandTerm("A car accelerates from rest at $2\\text{ m s}^{-2}$. Calculate the distance."),
      "Calculate",
    );
    assert.equal(
      detectCommandTerm("Hence, determine the coordinates of the stationary point."),
      "Determine",
    );
    assert.equal(
      detectCommandTerm("Hence find the coordinates of the point of inflexion."),
      "Find",
    );
    assert.equal(
      detectCommandTerm("Hence or otherwise solve the inequality."),
      "Solve",
    );
    assert.equal(
      detectCommandTerm("Using the graph, deduce the half-life of the sample."),
      "Deduce",
    );
    assert.equal(
      detectCommandTerm("Revenue grew by $4.2 million in 2024. Explain two reasons."),
      "Explain",
    );
  });

  it("returns null for non-matching prose, hyphenated compounds, and mid-sentence occurrences", () => {
    assert.equal(
      detectCommandTerm("The company expanded rapidly in 2023 and opened three new warehouses."),
      null,
    );
    assert.equal(
      detectCommandTerm("Students should evaluate both sides of the argument carefully."),
      null,
    );
    assert.equal(
      detectCommandTerm("Statement of financial position as at 31 December 2024."),
      null,
    );
    assert.equal(
      detectCommandTerm("From 2020 to 2024, state subsidies increased steadily."),
      null,
    );
    assert.equal(
      detectCommandTerm("State-owned enterprises face distinct governance pressures."),
      null,
    );
  });
});

describe("extractWeakAreaFocus", () => {
  it("extracts concise multi-part focus, skips header-only rows, strips [image], and deduplicates command terms", () => {
    const q = makeQuestion({
      id: "math-multi",
      subject: "business",
      topic: "3.4",
      stem: "[Case Study]\n\nAcme Ltd operates across three continents.\n\n[image]",
      parts: [
        ["(a)", "Outline the role of a balance sheet.\n\n[image]", 2, ["Award 1 mark per point."]],
        ["(b)", "Calculate the following ratios:", 0, []],
        ["(i)", "$\\text{Current ratio}$", 1, ["A1"]],
        ["(ii)", "$\\text{Acid test ratio}$", 1, ["A1"]],
        ["(c)", "Outline one limitation of ratio analysis.", 2, ["Static snapshot."]],
      ],
    });

    const focus = extractWeakAreaFocus(q);
    assert.equal(focus.parts.length, 4);
    assert.equal(focus.parts[0]?.label, "(a)");
    assert.equal(focus.parts[0]?.text, "Outline the role of a balance sheet.");
    assert.equal(focus.parts[0]?.commandTerm, "Outline");
    assert.equal(focus.parts[1]?.label, "(b)(i)");
    assert.equal(focus.parts[1]?.commandTerm, "Calculate");
    assert.equal(focus.parts[2]?.label, "(b)(ii)");
    assert.equal(focus.parts[2]?.commandTerm, "Calculate");
    assert.equal(focus.parts[3]?.label, "(c)");
    assert.deepEqual(focus.commandTerms, ["Outline", "Calculate"]);
    assert.ok(!focus.headline.includes("[Case Study]"));
    assert.ok(!focus.headline.includes("[image]"));
    assert.ok(focus.headline.includes("(a) Outline the role of a balance sheet"));
    assert.ok(focus.headline.includes("(b)(i)"));
  });

  it("caps long multi-part headlines cleanly while preserving full part details", () => {
    const q = makeQuestion({
      id: "long-multi",
      subject: "business",
      topic: "1.10",
      stem: "Context stem.",
      parts: [
        [
          "(a)",
          "Explain two advantages for a multinational enterprise of operating a decentralized organizational structure across regional subsidiaries.",
          4,
          ["M1 A1"],
        ],
        [
          "(b)",
          "Evaluate whether the multinational enterprise should relocate its primary manufacturing plant to a lower-wage emerging economy.",
          8,
          ["AO3"],
        ],
      ],
    });

    const focus = extractWeakAreaFocus(q);
    assert.ok(focus.headline.length <= 220);
    assert.ok(focus.headline.endsWith("..."));
    assert.equal(focus.parts.length, 2);
    assert.ok(focus.parts[1]?.text.includes("lower-wage emerging economy"));
    assert.deepEqual(focus.commandTerms, ["Explain", "Evaluate"]);
  });

  it("extracts the embedded question from a long [Case Study] stem when parts are empty", () => {
    const q = makeQuestion({
      id: "bm-case-0",
      subject: "business",
      topic: "1.10",
      stem: [
        "[Case Study]",
        "",
        "## Background",
        "NovaSolar is a social enterprise founded in 2018 in Nairobi. Over the past five years, the company expanded its solar microgrid business across rural Kenya, employing 140 staff and raising $4.2 million in impact investment.",
        "",
        "[image]",
        "",
        "---",
        "",
        "## Financial Snapshot",
        "Revenue grew by 35% in 2024, though operating costs also increased due to battery supply chain delays.",
        "",
        "To what extent should NovaSolar transition from debt financing to equity financing?",
      ].join("\n"),
      parts: [],
    });

    const focus = extractWeakAreaFocus(q);
    assert.equal(
      focus.headline,
      "To what extent should NovaSolar transition from debt financing to equity financing?",
    );
    assert.deepEqual(focus.parts, []);
    assert.deepEqual(focus.commandTerms, ["To what extent"]);
  });

  it("handles CS truth/trace table prompts and strips [image] markers cleanly", () => {
    const truthTableQ = makeQuestion({
      id: "cs-truth",
      subject: "cs",
      topic: "A1.2",
      stem: "Copy and complete the following truth table.\n\n[image]",
      parts: [["(a)", "Copy and complete the following truth table.\n\n[image]", 3, ["A1 A1 A1"]]],
    });
    const truthFocus = extractWeakAreaFocus(truthTableQ);
    assert.equal(truthFocus.headline, "Copy and complete the following truth table.");
    assert.equal(truthFocus.parts[0]?.text, "Copy and complete the following truth table.");
    assert.ok(!truthFocus.headline.includes("[image]"));

    const traceTableQ = makeQuestion({
      id: "cs-trace",
      subject: "cs",
      topic: "B2.1",
      stem: "Consider the following pseudocode:\nI = 0\nloop while 6 > I\nI = I + 2\nend loop",
      parts: [["(a)", "Construct a trace table for the following algorithm.", 4, ["M1 A3"]]],
    });
    const traceFocus = extractWeakAreaFocus(traceTableQ);
    assert.equal(traceFocus.headline, "Construct a trace table for the following algorithm.");
    assert.deepEqual(traceFocus.commandTerms, ["Construct"]);
  });

  it("uses Guiding question fallback when parts are empty on English A passages (trailing and stem-only)", () => {
    const engQ = makeQuestion({
      id: "eng-p1",
      subject: "english-a",
      topic: "en.all.sl.p1.tt-advertisement.01",
      paper: "1",
      total: 20,
      stem: "Advertisement copy about sustainable travel.\n\nGuiding question: – How do visual and linguistic choices persuade the target audience?",
      parts: [],
    });
    const focus = extractWeakAreaFocus(engQ);
    assert.equal(
      focus.headline,
      "How do visual and linguistic choices persuade the target audience?",
    );

    const stemOnlyGuiding = makeQuestion({
      id: "eng-p1-only",
      subject: "english-a",
      topic: "en.all.sl.p1.tt-advertisement.01",
      paper: "1",
      total: 20,
      stem: "Guiding question: — Evaluate how layout and colour appeal to young readers.",
      parts: [],
    });
    const stemOnlyFocus = extractWeakAreaFocus(stemOnlyGuiding);
    assert.equal(
      stemOnlyFocus.headline,
      "Evaluate how layout and colour appeal to young readers.",
    );
    assert.deepEqual(stemOnlyFocus.commandTerms, ["Evaluate"]);
  });

  it("strips MCQ options cleanly and falls back to stem when an MCQ part has option-only text", () => {
    const mcqWithPrompt = makeQuestion({
      id: "mcq-prompt",
      subject: "cs",
      topic: "A1.2",
      stem: "Logic gate circuit.",
      parts: [
        [
          "(a)",
          "Which Boolean expression represents the circuit?\nA. X AND Y\nB. X OR Y\nC. X NAND Y\nD. X XOR Y",
          1,
          ["C"],
        ],
      ],
    });
    const promptFocus = extractWeakAreaFocus(mcqWithPrompt);
    assert.equal(promptFocus.headline, "Which Boolean expression represents the circuit?");
    assert.equal(promptFocus.parts[0]?.text, "Which Boolean expression represents the circuit?");
    assert.ok(!promptFocus.headline.includes("A. X AND Y"));

    const mcqOptionOnly = makeQuestion({
      id: "mcq-opts-only",
      subject: "cs",
      topic: "A1.2",
      stem: "Calculate the equivalent binary value of $25_{10}$.",
      parts: [["(a)", "A. 11000\nB. 11001\nC. 10101\nD. 11100", 1, ["B"]]],
    });
    const optOnlyFocus = extractWeakAreaFocus(mcqOptionOnly);
    assert.equal(optOnlyFocus.parts[0]?.text, "");
    assert.equal(
      optOnlyFocus.headline,
      "Calculate the equivalent binary value of $25_{10}$.",
    );
    assert.deepEqual(optOnlyFocus.commandTerms, ["Calculate"]);
  });

  it("handles [Case Study] ending in a period command sentence, unpaired currency $, and prose-only fallback", () => {
    const periodCmdCase = makeQuestion({
      id: "bm-period-cmd",
      subject: "business",
      topic: "1.10",
      stem: "[Case Study]\n\n## **Overview**\nRevenue grew by $4.2 million in 2024. Explain two reasons for this growth.",
      parts: [],
    });
    const periodFocus = extractWeakAreaFocus(periodCmdCase);
    assert.equal(periodFocus.headline, "Explain two reasons for this growth.");
    assert.deepEqual(periodFocus.commandTerms, ["Explain"]);

    const proseOnly = makeQuestion({
      id: "bm-prose-only",
      subject: "business",
      topic: "1.2",
      stem: "[Case Study]\n\nBackground paragraph about founding.\n\nConsider the strategic trade-offs facing the partners.",
      parts: [],
    });
    const proseFocus = extractWeakAreaFocus(proseOnly);
    assert.equal(
      proseFocus.headline,
      "Consider the strategic trade-offs facing the partners.",
    );
  });

  it("prepends header-only parent text for single subpart and falls back to stem when all parts are empty", () => {
    const singleSubpart = makeQuestion({
      id: "math-single-sub",
      subject: "business",
      topic: "3.4",
      stem: "Let $f(x) = 3x + 2$.",
      parts: [
        ["(a)", "Write down the value of", 0, []],
        ["(i)", "$f(4)$", 1, ["A1"]],
      ],
    });
    const subFocus = extractWeakAreaFocus(singleSubpart);
    assert.equal(subFocus.parts.length, 1);
    assert.equal(subFocus.headline, "Write down the value of $f(4)$");
    assert.deepEqual(subFocus.commandTerms, ["Write"]);

    const emptyPartsQ = makeQuestion({
      id: "empty-parts-q",
      subject: "cs",
      topic: "A1.2",
      stem: "Determine the output of the logic gate.\n\n[image]",
      parts: [["(a)", "[image]", 2, ["A2"]]],
    });
    const emptyPartsFocus = extractWeakAreaFocus(emptyPartsQ);
    assert.equal(emptyPartsFocus.parts[0]?.text, "");
    assert.equal(emptyPartsFocus.headline, "Determine the output of the logic gate.");
    assert.deepEqual(emptyPartsFocus.commandTerms, ["Determine"]);
  });
});

describe("buildWeakAreaItems, filterAndSortWeakAreas, and summarizeWeakAreas", () => {
  const now = 1_700_000_000_000;

  const questions: QuestionRecord[] = [
    makeQuestion({
      id: "q-noclue-due",
      subject: "cs",
      topic: "B2.1",
      paperLabel: "Paper 1",
      stem: "Trace the algorithm.",
      parts: [["(a)", "Construct a trace table for the algorithm.", 4, ["A4"]]],
    }),
    makeQuestion({
      id: "q-gap-due",
      subject: "business",
      topic: "1.10",
      paperLabel: "Paper 2",
      stem: "[Case Study]\n\nNarrative.\n\nEvaluate MNC expansion.",
      parts: [],
    }),
    makeQuestion({
      id: "q-cmd-future",
      subject: "business",
      topic: "1.2",
      paperLabel: "Paper 1",
      stem: "Distinguish between a partnership and a cooperative.",
      parts: [["(a)", "Distinguish between a partnership and a cooperative.", 4, ["A4"]]],
    }),
    makeQuestion({
      id: "q-careless-due",
      subject: "cs",
      topic: "A1.2",
      paperLabel: "Paper 1",
      stem: "Copy and complete the truth table.\n\n[image]",
      parts: [["(a)", "Copy and complete the truth table.\n\n[image]", 3, ["A3"]]],
    }),
    makeQuestion({
      id: "q-variant-1",
      sourceQuestionId: "q-recovered-source",
      subject: "business",
      topic: "3.4",
      paperLabel: "Paper 2",
      stem: "Calculate gross profit margin.",
      parts: [["(a)", "Calculate the gross profit margin.", 2, ["M1 A1"]]],
    }),
    makeQuestion({
      id: "q-mastered-clean",
      subject: "cs",
      topic: "A1.2",
      stem: "State one logic gate.",
      parts: [["(a)", "State one logic gate.", 1, ["A1"]]],
    }),
  ];

  const states: QuestionStateRow[] = [
    makeState({
      questionId: "q-mastered-clean",
      subjectId: "cs",
      topicCode: "A1.2",
      status: "mastered",
      lastClassification: "got_it",
      missCount: 0,
      nextDueAt: now + 500_000,
      lastAttemptedAt: now - 10_000,
    }),
    makeState({
      questionId: "q-recovered-source",
      subjectId: "business",
      topicCode: "3.4",
      status: "review",
      lastClassification: "got_it",
      missCount: 2,
      nextDueAt: now + 300_000,
      lastAttemptedAt: now - 5_000,
    }),
    makeState({
      questionId: "q-careless-due",
      subjectId: "cs",
      topicCode: "A1.2",
      lastClassification: "careless",
      missCount: 4,
      nextDueAt: now - 20_000,
      lastAttemptedAt: now - 40_000,
    }),
    makeState({
      questionId: "q-cmd-future",
      subjectId: "business",
      topicCode: "1.2",
      lastClassification: "command_term",
      missCount: 1,
      nextDueAt: now + 200_000,
      lastAttemptedAt: now - 1_000,
    }),
    makeState({
      questionId: "q-gap-due",
      subjectId: "business",
      topicCode: "1.10",
      lastClassification: "concept_gap",
      missCount: 2,
      nextDueAt: now - 5_000,
      lastAttemptedAt: now - 20_000,
    }),
    makeState({
      questionId: "q-noclue-due",
      subjectId: "cs",
      topicCode: "B2.1",
      lastClassification: "no_clue",
      missCount: 3,
      nextDueAt: now - 10_000,
      lastAttemptedAt: now - 30_000,
    }),
  ];

  it("builds weak-area items with sourceQuestionId fallback, skips clean got_it, and sorts by priority", () => {
    const items = buildWeakAreaItems({
      questionStates: states,
      questions,
      manifest: TEST_MANIFEST,
      now,
    });

    assert.deepEqual(
      items.map((item) => item.state.questionId),
      [
        "q-noclue-due",
        "q-gap-due",
        "q-careless-due",
        "q-cmd-future",
        "q-recovered-source",
      ],
    );

    const recovered = items.find((i) => i.state.questionId === "q-recovered-source");
    assert.ok(recovered);
    assert.equal(recovered.isRecovered, true);
    assert.equal(recovered.isActiveWeak, false);
    assert.equal(recovered.question?.id, "q-variant-1");
    assert.equal(recovered.focus.headline, "Calculate the gross profit margin.");
    assert.equal(recovered.subjectName, "Business Management");
    assert.equal(recovered.topicTitle, "Final accounts");
  });

  it("filters by classification tabs, recovered, subjectId, and search without mutating input", () => {
    const items = buildWeakAreaItems({
      questionStates: states,
      questions,
      manifest: TEST_MANIFEST,
      now,
    });
    const originalOrder = items.map((i) => i.state.questionId);

    const active = filterAndSortWeakAreas(items, { filter: "active" });
    assert.equal(active.length, 4);
    assert.ok(active.every((i) => i.isActiveWeak));

    const conceptGaps = filterAndSortWeakAreas(items, { filter: "concept_gap" });
    assert.deepEqual(
      conceptGaps.map((i) => i.state.questionId),
      ["q-gap-due"],
    );

    const recoveredOnly = filterAndSortWeakAreas(items, { filter: "recovered" });
    assert.deepEqual(
      recoveredOnly.map((i) => i.state.questionId),
      ["q-recovered-source"],
    );

    const csActive = filterAndSortWeakAreas(items, {
      filter: "active",
      subjectId: "cs",
    });
    assert.deepEqual(
      csActive.map((i) => i.state.questionId),
      ["q-noclue-due", "q-careless-due"],
    );

    const searchTrace = filterAndSortWeakAreas(items, {
      filter: "active",
      search: "trace table",
    });
    assert.deepEqual(
      searchTrace.map((i) => i.state.questionId),
      ["q-noclue-due"],
    );

    const searchCommand = filterAndSortWeakAreas(items, {
      filter: "active",
      search: "distinguish",
    });
    assert.deepEqual(
      searchCommand.map((i) => i.state.questionId),
      ["q-cmd-future"],
    );

    assert.deepEqual(
      items.map((i) => i.state.questionId),
      originalOrder,
    );

    const allSubjectsWhitespaceSearch = filterAndSortWeakAreas(items, {
      filter: "active",
      subjectId: "all",
      search: "   ",
    });
    assert.equal(allSubjectsWhitespaceSearch.length, 4);

    const searchByMarkscheme = filterAndSortWeakAreas(items, {
      filter: "recovered",
      search: "M1 A1",
    });
    assert.deepEqual(
      searchByMarkscheme.map((i) => i.state.questionId),
      ["q-recovered-source"],
    );

    const searchByProv = filterAndSortWeakAreas(items, {
      filter: "active",
      search: "q-gap-due",
    });
    assert.deepEqual(
      searchByProv.map((i) => i.state.questionId),
      ["q-gap-due"],
    );

    const searchByStem = filterAndSortWeakAreas(items, {
      filter: "active",
      search: "trace the algorithm",
    });
    assert.deepEqual(
      searchByStem.map((i) => i.state.questionId),
      ["q-noclue-due"],
    );
  });

  it("supports most_missed, recent, and natural topic sort orders", () => {
    const items = buildWeakAreaItems({
      questionStates: states,
      questions,
      manifest: TEST_MANIFEST,
      now,
    });

    const mostMissed = filterAndSortWeakAreas(items, {
      filter: "active",
      sort: "most_missed",
    });
    assert.deepEqual(
      mostMissed.map((i) => i.state.questionId),
      ["q-careless-due", "q-noclue-due", "q-gap-due", "q-cmd-future"],
    );

    const recent = filterAndSortWeakAreas(items, {
      filter: "active",
      sort: "recent",
    });
    assert.deepEqual(
      recent.map((i) => i.state.questionId),
      ["q-cmd-future", "q-gap-due", "q-noclue-due", "q-careless-due"],
    );

    const byTopic = filterAndSortWeakAreas(items, {
      filter: "active",
      sort: "topic",
    });
    // Business Management (1.2 before 1.10) then Computer Science (A1.2 before B2.1)
    assert.deepEqual(
      byTopic.map((i) => i.state.questionId),
      ["q-cmd-future", "q-gap-due", "q-careless-due", "q-noclue-due"],
    );
  });

  it("summarizes active, recovered, due (excluding recovered items), and per-classification counts", () => {
    const recoveredDueStates: QuestionStateRow[] = [
      ...states,
      makeState({
        questionId: "q-recovered-due",
        subjectId: "business",
        topicCode: "1.2",
        status: "review",
        lastClassification: "got_it",
        missCount: 1,
        nextDueAt: now - 10_000,
        lastAttemptedAt: now - 20_000,
      }),
    ];
    const items = buildWeakAreaItems({
      questionStates: recoveredDueStates,
      questions,
      manifest: TEST_MANIFEST,
      now,
    });

    const recoveredDueItem = items.find((i) => i.state.questionId === "q-recovered-due");
    assert.equal(recoveredDueItem?.isDue, true);
    assert.equal(recoveredDueItem?.isRecovered, true);

    const summary = summarizeWeakAreas(items);
    assert.deepEqual(summary, {
      activeTotal: 4,
      recoveredTotal: 2,
      dueCount: 3,
      byClassification: {
        no_clue: 1,
        concept_gap: 1,
        command_term: 1,
        careless: 1,
      },
    });
  });

  it("handles NaN/non-finite timestamps, missCount, and nextDueAt stably without breaking sort", () => {
    const nanStates: QuestionStateRow[] = [
      makeState({
        questionId: "q-nan",
        subjectId: "cs",
        topicCode: "A1.2",
        lastClassification: "concept_gap",
        missCount: Number.NaN,
        nextDueAt: Number.NaN,
        lastAttemptedAt: Number.NaN,
      }),
      makeState({
        questionId: "q-valid-a",
        subjectId: "cs",
        topicCode: "A1.2",
        lastClassification: "concept_gap",
        missCount: 2,
        nextDueAt: now + 50_000,
        lastAttemptedAt: now - 5_000,
      }),
      makeState({
        questionId: "q-valid-b",
        subjectId: "cs",
        topicCode: "A1.2",
        lastClassification: "concept_gap",
        missCount: 2,
        nextDueAt: now + 50_000,
        lastAttemptedAt: now - 5_000,
      }),
    ];

    const items = buildWeakAreaItems({
      questionStates: nanStates,
      questions: [],
      manifest: TEST_MANIFEST,
      now,
    });

    const nanItem = items.find((i) => i.state.questionId === "q-nan");
    assert.equal(nanItem?.isDue, false);
    assert.deepEqual(
      items.map((i) => i.state.questionId),
      ["q-valid-a", "q-valid-b", "q-nan"],
    );

    const byMostMissed = filterAndSortWeakAreas(items, { sort: "most_missed" });
    assert.deepEqual(
      byMostMissed.map((i) => i.state.questionId),
      ["q-valid-a", "q-valid-b", "q-nan"],
    );

    const byRecent = filterAndSortWeakAreas(items, { sort: "recent" });
    assert.deepEqual(
      byRecent.map((i) => i.state.questionId),
      ["q-valid-a", "q-valid-b", "q-nan"],
    );
  });

  it("handles missing question records gracefully with manifest and null-manifest verbose topic fallbacks", () => {
    const items = buildWeakAreaItems({
      questionStates: [
        makeState({
          questionId: "unloaded-q-1",
          subjectId: "business",
          topicCode: "1.2",
          lastClassification: "no_clue",
          nextDueAt: now - 1_000,
        }),
      ],
      questions: [],
      manifest: TEST_MANIFEST,
      now,
    });

    assert.equal(items.length, 1);
    assert.equal(items[0]?.question, null);
    assert.equal(items[0]?.paperLabel, "");
    assert.equal(items[0]?.focus.headline, "1.2: Types of business entities");
    assert.deepEqual(items[0]?.focus.parts, []);
    assert.deepEqual(items[0]?.focus.commandTerms, []);

    const nullManifestItems = buildWeakAreaItems({
      questionStates: [
        makeState({
          questionId: "unloaded-eng",
          subjectId: "english-a",
          topicCode: "en.all.sl.p1.tt-advertisement.01",
          lastClassification: "concept_gap",
          nextDueAt: now - 1_000,
        }),
      ],
      questions: [],
      manifest: null,
      now,
    });

    assert.equal(nullManifestItems[0]?.subjectName, "english-a");
    assert.equal(nullManifestItems[0]?.compactTopic, "P1 · Advertisement (1)");
    assert.equal(nullManifestItems[0]?.topicTitle, "en.all.sl.p1.tt-advertisement.01");
    assert.equal(nullManifestItems[0]?.focus.headline, "P1 · Advertisement (1)");
  });
});
