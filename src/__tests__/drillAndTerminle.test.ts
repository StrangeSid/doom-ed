import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type {
  QuestionRecord,
  QuestionStateRow,
  TopicClarityRow,
  UserSubject,
} from "../types.ts";
import {
  buildDailyQueue,
  buildTopicQueue,
  filterQuestions,
  getQuestionMarks,
  resolveDailyMarkBudget,
} from "../lib/drillPlanner.ts";
import {
  DAILY_PUZZLE_COUNT,
  evaluateTerminleGuess,
  getDailyPuzzleIndex,
  getDailyPuzzleIndices,
  isTerminleMatch,
  MAX_ATTEMPTS,
  normalizeTerminleAnswer,
  tokenizePythonLine,
} from "../lib/terminle.ts";
import {
  buildDefaultAnswerTable,
  buildTableHtml,
  CLASSIFICATION_META,
  cleanStemWithParts,
  compareTopicCodes,
  compareUnitKeys,
  extractAudioTranscript,
  formatCaseStudyBlocks,
  formatCsStructuredBlocks,
  formatMarkschemeBlocks,
  formatVraiFauxAnswer,
  getAllowedPartInputModes,
  getAudioAssets,
  getClassificationMeta,
  getCompactTopicLabel,
  getTopicColorTier,
  getTopicStatus,
  getUnitInfo,
  inferDefaultPartInputMode,
  isAudioMissingQuestion,
  isGenericEnglishPlaceholderQuestion,
  isListeningQuestion,
  isMissingCaseStudyQuestion,
  isSketchingQuestion,
  isTopicHlOnly,
  isTopicVisibleForLevel,
  organizePartsForDisplay,
  parseMarkdownTable,
  parseMcqPart,
  parseVraiFauxAnswer,
  parseVraiFauxPart,
  pruneFocusTopicsForLevel,
  quillHtmlToStudentAnswer,
  resolveMcqOptions,
  resolveQuestionPromptFallback,
  sanitizeExtractedText,
  serializeMarkdownTable,
  splitMathSegments,
  stripAudioTranscriptFromStem,
  studentAnswerToQuillHtml,
} from "../lib/format.ts";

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

  it("budgets daily drills by total marks, skips oversized items, and prefers topic diversity", () => {
    const withMarks = (id: string, subject: string, topic: string, total: number): QuestionRecord => ({
      ...makeQuestion(id, subject, topic),
      total,
      parts: total > 0 ? [["a", "Answer.", total, ["M1"]]] : [],
    });

    assert.equal(getQuestionMarks(withMarks("z", "cs", "B1.1", 0)), 4);
    assert.equal(
      resolveDailyMarkBudget([{ subjectId: "cs", level: "HL", focusTopics: [], dailyGoal: 5, includeLegacyEras: false }]),
      15,
    );
    assert.equal(
      resolveDailyMarkBudget([{ subjectId: "cs", level: "HL", focusTopics: [], dailyGoal: 8, includeLegacyEras: false }]),
      30,
    );
    assert.equal(
      resolveDailyMarkBudget([{ subjectId: "cs", level: "HL", focusTopics: [], dailyGoal: 12, includeLegacyEras: false }]),
      40,
    );
    assert.equal(
      resolveDailyMarkBudget([{ subjectId: "cs", level: "HL", focusTopics: [], dailyGoal: 20, includeLegacyEras: false }]),
      20,
    );

    const bmSubjects: UserSubject[] = [
      { subjectId: "bm", level: "HL", focusTopics: [], dailyGoal: 20, includeLegacyEras: false },
      { subjectId: "cs", level: "HL", focusTopics: [], dailyGoal: 20, includeLegacyEras: false },
    ];
    const mixed = [
      withMarks("bm-14-a", "bm", "1.4", 10),
      withMarks("bm-14-b", "bm", "1.4", 10),
      withMarks("cs-huge", "cs", "A1.1", 15),
      withMarks("cs-fit", "cs", "A1.2", 6),
      withMarks("bm-15", "bm", "1.5", 4),
    ];

    const res = buildDailyQueue({
      questions: mixed,
      userSubjects: bmSubjects,
      questionStates: [],
      topicClarity: [],
      now,
      markBudget: 20,
    });
    assert.equal(res.counts.markBudget, 20);
    assert.equal(res.counts.totalMarks, 20);
    // Picks bm-14-a (10), skips cs-huge (10+15>20), picks cs-fit (6 -> 16), skips bm-14-b (same topic 1.4 in primary pass), picks bm-15 (4 -> 20)
    assert.deepEqual(
      res.items.map((i) => i.question.id),
      ["bm-14-a", "cs-fit", "bm-15"],
    );

    // Always includes at least 1 question even when it exceeds markBudget
    const singleOversized = buildDailyQueue({
      questions: [withMarks("math-22", "math_aa", "1.1", 22)],
      userSubjects: subjects,
      questionStates: [],
      topicClarity: [],
      now,
      markBudget: 20,
    });
    assert.equal(singleOversized.items.length, 1);
    assert.equal(singleOversized.counts.totalMarks, 22);
  });
});

describe("terminle helpers", () => {
  it("uses Daviderbb 5-puzzle daily run and 3-try defaults", () => {
    assert.equal(DAILY_PUZZLE_COUNT, 5);
    assert.equal(MAX_ATTEMPTS, 3);
  });

  it("evaluates exact match and trimmed whitespace properly", () => {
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

  it("normalizes quotes, whitespace, and punctuation spacing for Daviderbb matching", () => {
    assert.equal(normalizeTerminleAnswer("[15, 23]"), "[15,23]");
    assert.equal(normalizeTerminleAnswer("  [ 15 ,   23 ]  "), "[15,23]");
    assert.equal(isTerminleMatch("[15,23]", "[15, 23]"), true);
    assert.equal(isTerminleMatch('"a"', "'a'"), true);
    assert.equal(isTerminleMatch("“hi”", "'hi'"), true);
    assert.equal(isTerminleMatch("{'x': 1, 'y': 2}", "{'x':1,'y':2}"), true);
    assert.equal(isTerminleMatch("hello   world", "hello world"), true);
    assert.equal(isTerminleMatch("10", "20"), false);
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

  it("computes deterministic daily puzzle index and 5 distinct daily indices from UTC date", () => {
    const idxA = getDailyPuzzleIndex(25, "2026-12-16");
    const idxB = getDailyPuzzleIndex(25, "2026-12-16");
    assert.equal(idxA, idxB);
    assert.ok(idxA >= 0 && idxA < 25);
    assert.equal(getDailyPuzzleIndex(0, "2026-12-16"), 0);

    const indicesA = getDailyPuzzleIndices(36, "2026-12-17");
    const indicesB = getDailyPuzzleIndices(36, "2026-12-17");
    assert.deepEqual(indicesA, indicesB);
    assert.equal(indicesA.length, 5);
    assert.equal(new Set(indicesA).size, 5);
    assert.ok(indicesA.every((i) => i >= 0 && i < 36));
    assert.equal(getDailyPuzzleIndices(3, "2026-12-17").length, 3);
    assert.deepEqual(getDailyPuzzleIndices(0, "2026-12-17"), []);
  });

  it("tokenizes Python lines with keywords, builtins, strings, numbers, calls, and comments", () => {
    const tokens = tokenizePythonLine('def calc(n): return len("hi") + 42 # ok');
    assert.ok(tokens.some((t) => t.kind === "keyword" && t.text === "def"));
    assert.ok(tokens.some((t) => t.kind === "function" && t.text === "calc"));
    assert.ok(tokens.some((t) => t.kind === "keyword" && t.text === "return"));
    assert.ok(tokens.some((t) => t.kind === "builtin" && t.text === "len"));
    assert.ok(tokens.some((t) => t.kind === "string" && t.text === '"hi"'));
    assert.ok(tokens.some((t) => t.kind === "number" && t.text === "42"));
    assert.ok(tokens.some((t) => t.kind === "comment" && t.text === "# ok"));
  });
});

describe("unit & case study formatters", () => {
  it("resolves getUnitInfo cleanly across all IB topic code formats", () => {
    assert.deepEqual(getUnitInfo("SL 2.11"), { unitKey: "2", unitLabel: "Unit 2" });
    assert.deepEqual(getUnitInfo("AHL 1.10"), { unitKey: "1", unitLabel: "Unit 1" });
    assert.deepEqual(getUnitInfo("SL 1"), { unitKey: "1", unitLabel: "Unit 1" });
    assert.deepEqual(getUnitInfo("A1.2"), { unitKey: "A1", unitLabel: "A1" });
    assert.deepEqual(getUnitInfo("2.1"), { unitKey: "2", unitLabel: "Unit 2" });
    assert.deepEqual(getUnitInfo("A.3"), { unitKey: "A", unitLabel: "A" });
    assert.deepEqual(getUnitInfo("R2.2"), { unitKey: "R2", unitLabel: "R2" });
    assert.deepEqual(getUnitInfo("g11.C1.2"), { unitKey: "g11.C1", unitLabel: "g11.C1" });
    assert.deepEqual(getUnitInfo("CORE-BIO"), { unitKey: "CORE", unitLabel: "CORE" });
    assert.deepEqual(getUnitInfo("OPT-ABNORMAL"), { unitKey: "OPT", unitLabel: "OPT" });
  });

  it("sorts units and subtopic codes in natural ascending order", () => {
    assert.deepEqual(
      ["10", "2", "General", "1", "A2", "A1"].sort(compareUnitKeys),
      ["1", "2", "10", "A1", "A2", "General"],
    );
    assert.deepEqual(
      ["1.10", "1.2", "AHL 1.11", "SL 1.1", "2.1", "A2.1", "A1.10", "A1.2"].sort(
        compareTopicCodes,
      ),
      ["SL 1.1", "1.2", "1.10", "AHL 1.11", "2.1", "A1.2", "A1.10", "A2.1"],
    );
  });

  it("structures zero-newline case studies, headings, and numbered texts into blocks", () => {
    const raw =
      "[Case Study] ## Background Text A: Global Motors Ltd. manufactures electric scooters in Berlin. Sales increased by 18% in 2025 after launching two commuter models. However, battery supply costs rose sharply in Q3. Management is now considering vertical integration to stabilize margins. 1. Define vertical integration. 2. Evaluate the proposed strategy.";
    const blocks = formatCaseStudyBlocks(raw);

    assert.equal(blocks[0]?.kind, "heading");
    assert.equal(blocks[0]?.text, "Case Study");
    assert.ok(blocks.some((b) => b.kind === "heading" && b.text === "Background"));
    assert.ok(blocks.some((b) => b.kind === "heading" && b.text === "Text A"));
    assert.ok(
      blocks.some(
        (b) => b.kind === "list_item" && b.text.startsWith("1. Define"),
      ),
    );
    assert.ok(
      blocks.some(
        (b) => b.kind === "list_item" && b.text.startsWith("2. Evaluate"),
      ),
    );

    // Long prose without newlines (> 420 chars) splits into multiple readable paragraphs
    const longProse =
      "Sentence one introduces the firm and its core market position in Europe. " +
      "Sentence two explains that revenue grew steadily over three consecutive quarters. " +
      "Sentence three notes that operating expenses increased due to energy prices. " +
      "Sentence four describes the CFO proposing a debt restructuring plan in June. " +
      "Sentence five highlights employee concerns regarding shift scheduling changes. " +
      "Sentence six concludes with the board scheduling an extraordinary general meeting.";
    assert.ok(longProse.length > 420);
    const proseBlocks = formatCaseStudyBlocks(longProse);
    assert.ok(proseBlocks.length >= 2);
    assert.ok(proseBlocks.every((b) => b.kind === "paragraph"));

    const tableMd =
      "## Economic Data\n\n| Year | GDP |\n| --- | --- |\n| 2024 | 4.4 |\n| 2025 | 6.0 |";
    const tableBlocks = formatCaseStudyBlocks(tableMd);
    assert.equal(tableBlocks[0]?.kind, "heading");
    assert.equal(tableBlocks[1]?.kind, "table");
    assert.deepEqual(tableBlocks[1]?.rows, [
      ["Year", "GDP"],
      ["2024", "4.4"],
      ["2025", "6.0"],
    ]);
  });

  it("maps topic clarity scores cleanly to colour tiers", () => {
    const baseRow = (clarityScore: number, attemptsCount = 3): TopicClarityRow => ({
      subjectId: "econ",
      topicCode: "2.2",
      clarityScore,
      attemptsCount,
      correctCount: 2,
      conceptGaps: 0,
      carelessCount: 0,
      commandTermMisses: 0,
      lastPracticedAt: 1_700_000_000_000,
    });
    assert.equal(getTopicColorTier(undefined), "unseen");
    assert.equal(getTopicColorTier(baseRow(90, 0)), "unseen");
    assert.equal(getTopicColorTier(baseRow(78)), "mastered");
    assert.equal(getTopicColorTier(baseRow(62)), "reviewing");
    assert.equal(getTopicColorTier(baseRow(45)), "needs_work");
    assert.equal(getTopicStatus(baseRow(45), false).label, "Needs work");
  });

  it("formats verbose dotted language codes into concise human labels", () => {
    const manifest = {
      version: 1,
      generatedAt: "2026-12-18",
      subjects: [
        {
          id: "english-a",
          name: "English A",
          levels: ["SL", "HL"] as ("SL" | "HL")[],
          questions: 1,
          liveEras: ["eng-2026"],
          chunks: [],
          topics: [
            {
              code: "en.all.sl.p1.tt-advertisement.01",
              title: "SL · Paper 1 · Advertisement — Text 1",
              hl: false,
              total: 1,
            },
          ],
        },
        {
          id: "french-b",
          name: "French B",
          levels: ["SL", "HL"] as ("SL" | "HL")[],
          questions: 1,
          liveEras: ["lang2020"],
          chunks: [],
          topics: [
            {
              code: "fr.b.sl.p2.lis.D.01",
              title: "SL · Paper 2 · Listening · Theme D Social organization — Text 1",
              hl: false,
              total: 1,
            },
          ],
        },
      ],
    };

    assert.equal(
      getCompactTopicLabel(manifest, "english-a", "en.all.sl.p1.tt-advertisement.01"),
      "P1 · Advertisement (1)",
    );
    const frLabel = getCompactTopicLabel(manifest, "french-b", "fr.b.sl.p2.lis.D.01");
    assert.ok(!frLabel.includes("fr.b.sl."));
    assert.ok(frLabel.startsWith("P2"));
    assert.equal(getCompactTopicLabel(manifest, "cs", "B2.3"), "B2.3");
  });

  it("extracts CS pseudocode across blank lines into indented code blocks", () => {
    const csStem = [
      "Consider the following recursive method, where N is a positive integer",
      "",
      "mystery(N)",
      "",
      "if (N > 0) AND (N mod 2 = 0) then",
      "",
      "mystery(N-2)",
      "",
      "end if",
      "",
      "output N",
      "",
      "end mystery",
    ].join("\n");

    const blocks = formatCsStructuredBlocks(csStem);
    assert.equal(blocks.length, 2);
    assert.equal(blocks[0]?.kind, "paragraph");
    assert.equal(blocks[1]?.kind, "code");
    assert.ok(blocks[1]?.text.includes("  if (N > 0) AND (N mod 2 = 0) then"));
    assert.ok(blocks[1]?.text.includes("    mystery(N-2)"));
    assert.ok(blocks[1]?.text.includes("end mystery"));
  });

  it("sanitizes replacement-diamond lines and structures hierarchical question parts cleanly", () => {
    const dirtyFrench = "Pour quelle raison Jade doit-elle travailler ? \ufffd\ufffd\ufffd\ufffd\n\nNotes/Notas:";
    assert.equal(
      sanitizeExtractedText(dirtyFrench),
      "Pour quelle raison Jade doit-elle travailler ?",
    );

    const organized = organizePartsForDisplay([
      ["(a)", "Write down the value of", null, []],
      ["(i)", "$\\(f(2)\\)$", null, ["A1"]],
      ["(i(ii)))", "$(f \\circ f)(2)$", 2, ["A1"]],
      ["(b)", "Sketch the graph of $g$.", 3, ["M1 A2"]],
    ]);
    assert.equal(organized[0]?.isHeaderOnly, true);
    assert.equal(organized[1]?.isSubpart, true);
    assert.equal(organized[1]?.labelDisplay, "(a)(i)");
    assert.equal(organized[2]?.isSubpart, true);
    assert.equal(organized[2]?.labelDisplay, "(a)(ii)");
    assert.equal(organized[3]?.isSubpart, false);
    assert.equal(organized[3]?.labelDisplay, "(b)");

    const rawStem =
      "[Maximum mark: 5]\n\nThe graph of for is shown in the following diagram. (a) Write down the value of (i) ; (ii) . [2] (b) Let for . On the axes above, sketch the graph of . [3]";
    const trimmed = cleanStemWithParts(rawStem, [
      ["(a)", "Write down the value of", null, []],
      ["(i)", "$f(2)$", null, []],
      ["(ii)", "$(f \\circ f)(2)$", 2, []],
      ["(b)", "Sketch $g$.", 3, []],
    ]);
    assert.ok(!trimmed.includes("(a) Write down"));
    assert.ok(trimmed.includes("[Maximum mark: 5]"));
  });

  it("caps default buildTopicQueue length and parses normal vs degenerate MCQ options", () => {
    const many = Array.from({ length: 25 }, (_, i) =>
      makeQuestion(`econ-3.3-${i}`, "economics", "3.3"),
    );
    const topicQueue = buildTopicQueue({
      questions: many,
      subjectId: "economics",
      topicCode: "3.3",
      questionStates: [],
      topicClarity: [],
    });
    assert.equal(topicQueue.length, 10);

    const normalMcq = parseMcqPart(
      "Which gas turns limewater milky?\nA. Oxygen\nB. Nitrogen\nC. Carbon dioxide\nD. Hydrogen",
    );
    assert.ok(normalMcq);
    assert.equal(normalMcq.optionsDegenerate, false);
    assert.equal(normalMcq.options[2]?.text, "Carbon dioxide");

    const degenMcq = parseMcqPart(
      "Which row correctly shows the shape of s and p atomic orbitals?\nA. s p\nB. s p\nC. s p\nD. s p",
    );
    assert.ok(degenMcq);
    assert.equal(degenMcq.optionsDegenerate, true);
  });

  it("keeps currency dollar amounts readable while rendering genuine LaTeX math", () => {
    const bmText =
      "The mayor has offered BON a $5 million fee and 50% at $50 a ticket, while setup costs of \\$6 million apply and $x^2 + y$ holds.";
    const segs = splitMathSegments(bmText);
    assert.deepEqual(segs, [
      {
        kind: "text",
        value:
          "The mayor has offered BON a $5 million fee and 50% at $50 a ticket, while setup costs of $6 million apply and ",
      },
      { kind: "math", value: "x^2 + y", display: false },
      { kind: "text", value: " holds." },
    ]);

    const edgeCases = [
      {
        input: "Values $50, $80, $x$.",
        math: ["x"],
        textMustContain: "$50, $80",
      },
      {
        input: "$pV=nRT$ and $xy + yz$ and $2 lambda$",
        math: ["pV=nRT", "xy + yz", "2 lambda"],
        textMustContain: "and",
      },
      {
        input: "$24 000$180 000=13.33 % and $ 500 - $ 50 3 = $ 450 3 = $ 150 per year",
        math: [],
        textMustContain: "$24 000$180 000",
      },
      {
        input: "Compare US$50 / CA$65 and $5–$10 and $50+$20.",
        math: [],
        textMustContain: "US$50 / CA$65",
      },
    ];
    for (const tc of edgeCases) {
      const parsed = splitMathSegments(tc.input);
      const mathVals = parsed.filter((s) => s.kind === "math").map((s) => s.value);
      const joinedText = parsed.filter((s) => s.kind === "text").map((s) => s.value).join("");
      assert.deepEqual(mathVals, tc.math);
      assert.ok(joinedText.includes(tc.textMustContain));
    }
  });

  it("resolves fallback prompts for English A empty parts and skips audio-missing listening tasks in daily queues", () => {
    const engP1 = {
      ...makeQuestion("eng-p1", "english-a", "en.all.sl.p1.tt-advertisement.01"),
      paper: "1",
      total: 20,
      stem: "Advertisement body copy.\n\nGuiding question: – How do image and text persuade the reader?",
      parts: [],
    };
    const res1 = resolveQuestionPromptFallback(engP1, engP1.stem);
    assert.equal(res1.displayStem, "Advertisement body copy.");
    assert.equal(
      res1.fallbackPart?.text,
      "How do image and text persuade the reader?",
    );
    assert.equal(res1.fallbackPart?.marks, 20);

    const engMissing = {
      ...makeQuestion("eng-miss", "english-a", "en.all.sl.p1.tt-advertisement.01"),
      paper: "1",
      total: 20,
      stem: "Discover your ultimate sanctuary!",
      parts: [],
      flags: ["no_guiding_question"],
    };
    const resMissing = resolveQuestionPromptFallback(engMissing, engMissing.stem);
    assert.ok(resMissing.fallbackPart?.text.includes("Guided textual analysis"));
    assert.ok(resMissing.fallbackHint);

    const engP2 = {
      ...makeQuestion("eng-p2", "english-a", "en.all.sl.p2.01"),
      paper: "2",
      total: 30,
      stem: "How and to what effect do two works explore memory?",
      parts: [],
    };
    const resP2 = resolveQuestionPromptFallback(engP2, engP2.stem);
    assert.equal(resP2.fallbackPart?.labelDisplay, "Essay");
    assert.equal(resP2.fallbackPart?.marks, 30);

    const listeningNoAudio = {
      ...makeQuestion("FRENCHB-SL-2025-05-TZ0-P2L-textA", "french-b", "fr.b.sl.p2.lis.D.01"),
      flags: ["audio_missing"],
      assets: [],
    };
    const readingPlayable = makeQuestion("FRENCHB-SL-2025-05-TZ0-P2R-textA", "french-b", "fr.b.sl.p2.D.01");
    assert.equal(isAudioMissingQuestion(listeningNoAudio), true);
    assert.equal(isAudioMissingQuestion(readingPlayable), false);

    const daily = buildDailyQueue({
      questions: [listeningNoAudio, readingPlayable],
      userSubjects: [{ subjectId: "french-b", level: "SL", focusTopics: [], dailyGoal: 5, includeLegacyEras: false }],
      questionStates: [],
      topicClarity: [],
    });
    assert.deepEqual(
      daily.items.map((x) => x.question.id),
      ["FRENCHB-SL-2025-05-TZ0-P2R-textA"],
    );
  });

  it("hides and unselects HL-only topics automatically when subject level is SL", () => {
    const subject = {
      topics: [
        { code: "A1.1", title: "Computer fundamentals", hl: false, total: 10 },
        { code: "A3.4", title: "Data warehouses (HL only)", hl: false, total: 5 },
        { code: "P3.Op1.S1", title: "Paper 3 Africa", hl: false, total: 12 },
        { code: "g11.H1", title: "HL extension topic 1", hl: false, total: 3 },
        { code: "AHL 1.10", title: "Complex numbers", hl: true, total: 8 },
        { code: "SL 4.11", title: "Conditional probability", hl: false, total: 6 },
      ],
    };

    assert.equal(isTopicHlOnly(subject.topics[0]), false);
    assert.equal(isTopicHlOnly(subject.topics[1]), true);
    assert.equal(isTopicHlOnly(subject.topics[2]), true);
    assert.equal(isTopicHlOnly(subject.topics[3]), true);
    assert.equal(isTopicHlOnly(subject.topics[4]), true);
    assert.equal(isTopicHlOnly(subject.topics[5]), false);

    assert.equal(isTopicVisibleForLevel(subject.topics[1], "SL"), false);
    assert.equal(isTopicVisibleForLevel(subject.topics[1], "HL"), true);

    assert.deepEqual(
      pruneFocusTopicsForLevel(subject, "SL", ["A1.1", "A3.4", "P3.Op1.S1", "AHL 1.10", "SL 4.11"]),
      ["A1.1", "SL 4.11"],
    );
  });

  it("strips French Image non essentielle supprimée and parses Vrai/Faux justification parts", () => {
    const rawStem =
      "Texte A — Astronaute\n\nImage non essentielle supprimée\n\n1 Elle a la tête dans les étoiles.";
    assert.equal(
      sanitizeExtractedText(rawStem),
      "Texte A — Astronaute\n\n1 Elle a la tête dans les étoiles.",
    );

    const vf1 = parseVraiFauxPart(
      "Ioana possède des autographes de spationaute. Vrai Justification : Faux",
    );
    assert.deepEqual(vf1, {
      statement: "Ioana possède des autographes de spationaute.",
      trueLabel: "Vrai",
      falseLabel: "Faux",
    });

    const vf2 = parseVraiFauxPart(
      "Les murs du couloir venaient d’être tapissés. Vrai Justification: Faux Répondez aux questions suivantes.",
    );
    assert.deepEqual(vf2, {
      statement: "Les murs du couloir venaient d’être tapissés.",
      trueLabel: "Vrai",
      falseLabel: "Faux",
    });

    const vf3 = parseVraiFauxPart("The experiment confirmed the hypothesis. True Justification : False");
    assert.deepEqual(vf3, {
      statement: "The experiment confirmed the hypothesis.",
      trueLabel: "True",
      falseLabel: "False",
    });

    assert.equal(parseVraiFauxPart("Quelle expression montre que les étudiants ont faim ?"), null);

    // Round-trip serialization/parsing preserves toggle and justification independently
    const s1 = formatVraiFauxAnswer("Vrai", "milieu majoritairement masculin ");
    assert.equal(s1, "Vrai — Justification: milieu majoritairement masculin ");
    assert.deepEqual(parseVraiFauxAnswer(s1, "Vrai", "Faux"), {
      choice: "Vrai",
      justification: "milieu majoritairement masculin ",
    });
    assert.equal(formatVraiFauxAnswer("Faux", ""), "Faux");
    assert.deepEqual(parseVraiFauxAnswer("Faux", "Vrai", "Faux"), {
      choice: "Faux",
      justification: "",
    });
  });

  it("excludes sketching questions from queues and filters while keeping truth/trace tables", () => {
    const sketchMath = {
      ...makeQuestion("math-sketch", "maths-aa", "2.1"),
      stem: "Let f(x) = x^2 - 4.",
      parts: [["(a)", "On the axes above, sketch the graph of y = f(x).", 3, []]] as QuestionRecord["parts"],
    };
    const sketchPhysics = {
      ...makeQuestion("phys-fbd", "physics", "A.2"),
      stem: "A block rests on an incline.",
      parts: [["(a)", "Draw and label a free-body diagram for the block.", 2, []]] as QuestionRecord["parts"],
    };
    const truthTableQ = {
      ...makeQuestion("PESTLE-CS-17N.1.SL.TZ0.5", "cs", "A1.2"),
      stem: "Copy and complete the following truth table.\n\n[image]",
      parts: [["(a)", "Copy and complete the following truth table.\n\n[image]", 3, []]] as QuestionRecord["parts"],
    };
    const traceTableQ = {
      ...makeQuestion("PESTLE-CS-21N.1.SL.TZ0.8", "cs", "B2.1"),
      stem: "Construct a trace table for the following algorithm:\n\nI = 0\nloop while 6 > I\nK = K + I\nI = I + 2\nend loop\noutput(K)",
      parts: [["(a)", "Construct a trace table for the following algorithm.", 4, []]] as QuestionRecord["parts"],
    };
    const drawTruthQ = {
      ...makeQuestion("PESTLE-CS-22M.1.SL.TZ0.6", "cs", "A1.2"),
      stem: "Draw the truth table for the following logic circuit.\n\n[image]",
      parts: [["(a)", "Draw the truth table for the following logic circuit.", 3, []]] as QuestionRecord["parts"],
    };

    assert.equal(isSketchingQuestion(sketchMath), true);
    assert.equal(isSketchingQuestion(sketchPhysics), true);
    assert.equal(isSketchingQuestion(truthTableQ), false);
    assert.equal(isSketchingQuestion(traceTableQ), false);
    assert.equal(isSketchingQuestion(drawTruthQ), false);

    const daily = buildDailyQueue({
      questions: [sketchMath, sketchPhysics, truthTableQ, traceTableQ, drawTruthQ],
      userSubjects: [
        { subjectId: "maths-aa", level: "HL", focusTopics: [], dailyGoal: 10, includeLegacyEras: false },
        { subjectId: "physics", level: "HL", focusTopics: [], dailyGoal: 10, includeLegacyEras: false },
        { subjectId: "cs", level: "SL", focusTopics: [], dailyGoal: 10, includeLegacyEras: false },
      ],
      questionStates: [],
      topicClarity: [],
    });
    assert.deepEqual(
      daily.items.map((x) => x.question.id),
      ["PESTLE-CS-17N.1.SL.TZ0.5", "PESTLE-CS-21N.1.SL.TZ0.8", "PESTLE-CS-22M.1.SL.TZ0.6"],
    );

    const topicQ = buildTopicQueue({
      questions: [sketchMath, makeQuestion("math-ok", "maths-aa", "2.1")],
      subjectId: "maths-aa",
      topicCode: "2.1",
      questionStates: [],
      topicClarity: [],
    });
    assert.deepEqual(
      topicQ.map((x) => x.question.id),
      ["math-ok"],
    );

    assert.deepEqual(
      filterQuestions([sketchMath, truthTableQ], {}).map((q) => q.id),
      ["PESTLE-CS-17N.1.SL.TZ0.5"],
    );

    const missingCs = makeQuestion("PESTLE-BM-18N.1.SL.TZ0.2", "bm", "1.4");
    missingCs.stem =
      "Refer to the As Fair As case study (SL/HL paper 1 Nov 2018).\n\nDescribe two external stakeholders of AFA.";
    missingCs.parts = [
      ["(a)", "Refer to the As Fair As case study (SL/HL paper 1 Nov 2018).\n\nDescribe two external stakeholders.", 4, ["M1"]],
    ];
    const completeCs = makeQuestion("BM-HL-2018-11-TZ0-P1-Q02", "bm", "1.4");
    completeCs.stem = "[Case Study]\n\n## As Fair As (AFA)\n\n" + "Full case study text. ".repeat(30);
    const pdfCs = makeQuestion("BM-PDF-1", "bm", "1.4");
    pdfCs.stem = "Refer to the As Fair As case study (Nov 2018).";
    pdfCs.assets = [{ kind: "statement", url: "/img/afa.pdf" }];

    assert.equal(isMissingCaseStudyQuestion(missingCs), true);
    assert.equal(isMissingCaseStudyQuestion(completeCs), false);
    assert.equal(isMissingCaseStudyQuestion(pdfCs), false);
    assert.deepEqual(
      filterQuestions([missingCs, completeCs, pdfCs], {}).map((q) => q.id),
      ["BM-HL-2018-11-TZ0-P1-Q02", "BM-PDF-1"],
    );
  });

  it("parses, serializes, infers mode, and seeds starter tables cleanly", () => {
    const md = "| A | B | Output |\n| --- | --- | --- |\n| FALSE | TRUE | TRUE |";
    const parsed = parseMarkdownTable(md);
    assert.deepEqual(parsed, {
      headers: ["A", "B", "Output"],
      rows: [["FALSE", "TRUE", "TRUE"]],
    });
    assert.equal(serializeMarkdownTable(parsed.headers, parsed.rows), md);
    assert.equal(parseMarkdownTable("plain prose notes without pipes"), null);

    // Truth table with expressions inferred
    const truthExpr = buildDefaultAnswerTable(
      "Complete the truth table for A NOR B and (A NOR B) OR A.",
      "Copy and complete the following truth table.",
    );
    assert.deepEqual(truthExpr.headers, ["A", "B", "A NOR B", "(A NOR B) OR A"]);
    assert.equal(truthExpr.rows.length, 4);
    assert.deepEqual(truthExpr.rows[0], ["FALSE", "FALSE", "", ""]);
    assert.deepEqual(truthExpr.rows[3], ["TRUE", "TRUE", "", ""]);

    // Truth table with [image] hiding column expressions (PESTLE-CS-17N.1.SL.TZ0.5)
    const truthImg = buildDefaultAnswerTable(
      "Copy and complete the following truth table.\n\n[image]",
      "Copy and complete the following truth table.\n\n[image]",
    );
    assert.deepEqual(truthImg.headers, ["A", "B", "Col 3", "Col 4"]);
    assert.equal(truthImg.rows.length, 4);

    // Trace table inferred from algorithm assignments
    const traceSeed = buildDefaultAnswerTable(
      "Construct a trace table for:\nI = 0\nloop while 6 > I\nK = K + I\nI = I + 2\nend loop\noutput(K)",
      "Construct a trace table for the following algorithm.",
    );
    assert.deepEqual(traceSeed.headers, ["I", "K", "Output"]);
    assert.equal(traceSeed.rows.length, 4);

    // Embedded Markdown pipe table in prompt
    const chemSeed = buildDefaultAnswerTable(
      "Complete the following table.\n\n| Species | Protons | Neutrons |\n| --- | --- | --- |\n| 27Al | | |",
      "Complete the table.",
    );
    assert.deepEqual(chemSeed, {
      headers: ["Species", "Protons", "Neutrons"],
      rows: [["27Al", "", ""]],
    });

    // General table fallback
    const generalSeed = buildDefaultAnswerTable("Compare two fuels.", "Summarize in a table.");
    assert.equal(generalSeed.headers.length, 3);
    assert.equal(generalSeed.rows.length, 3);

    // Mode inference
    assert.equal(
      inferDefaultPartInputMode(
        "I = 0\nK = 1\noutput(K)",
        "Construct a trace table for the following algorithm.",
        true,
      ),
      "table",
    );
    assert.equal(
      inferDefaultPartInputMode("Write a method in Java.", "Implement linearSearch(arr, target).", true),
      "code",
    );
    assert.equal(
      inferDefaultPartInputMode("Explain inflation.", "Discuss two causes of demand-pull inflation.", false),
      "text",
    );

    // Non-table math bars must not parse as a table; backslash/pipe escaping & body "---" preserve intact
    assert.equal(parseMarkdownTable("|a| = |b|\n|c| = |d|"), null);
    const serialized = serializeMarkdownTable(["Expr \\ path", "A | B"], [["a\\|b", "---"]]);
    const parsedBack = parseMarkdownTable(serialized);
    assert.deepEqual(parsedBack, {
      headers: ["Expr \\ path", "A | B"],
      rows: [["a\\|b", "---"]],
    });

    // Multi-part stem saying "complete the following table" does not force later essay parts into table mode
    assert.equal(
      inferDefaultPartInputMode(
        "Complete the following table for Period 3 oxides.",
        "Explain why SiO2 has a high melting point.",
        false,
      ),
      "text",
    );

    // Truth table dedupes X/Y/Z outputs across stem + partText
    const dedupTruth = buildDefaultAnswerTable(
      "X = A XOR B\nY = A NOR C\nZ = X OR NOT Y",
      "Copy and complete the truth table where:\nX = A XOR B\nY = A NOR C\nZ = X OR NOT Y",
    );
    assert.deepEqual(dedupTruth.headers, ["A", "B", "C", "X", "Y", "Z"]);

    // HL/SL badge must not hide core topics for SL
    assert.equal(
      isTopicHlOnly({ code: "1.1", displayCode: "HL/SL 1.1", title: "Core intro", hl: false }),
      false,
    );

    // Sketch plural graphs & Lewis structures
    assert.equal(
      isSketchingQuestion({
        ...makeQuestion("s-lewis", "chemistry", "S2.2"),
        parts: [["(a)", "Sketch a Lewis (electron dot) structure for CO2.", 2, []]],
      }),
      true,
    );
    assert.equal(
      isSketchingQuestion({
        ...makeQuestion("s-plurals", "maths-aa", "2.1"),
        parts: [["(a)", "Sketch the graphs of f and g on the following axes.", 4, []]],
      }),
      true,
    );

    // P2L with only [Audio Transcript] (no real audio file yet) is audio_missing, and hides transcript during task
    const transcriptP2L = {
      ...makeQuestion("FRENCHB-HL-2026-05-TZ0-P2L-textA", "french-b", "P2.HL.List-E-1"),
      stem: "Texte A — Introduction\n\n[Audio Transcript]\n\nAngela: Salut Julien.",
      flags: ["junk_parts_removed"],
      assets: [],
    };
    assert.equal(isListeningQuestion(transcriptP2L), true);
    assert.equal(isAudioMissingQuestion(transcriptP2L), true);
    assert.equal(stripAudioTranscriptFromStem(transcriptP2L.stem), "Texte A — Introduction");
    assert.equal(extractAudioTranscript(transcriptP2L.stem), "Angela: Salut Julien.");

    // Once a real audio asset is attached (e.g. matched MP3), P2L is playable
    const matchedAudioP2L = {
      ...transcriptP2L,
      assets: [{ kind: "audio", url: "/assets/french-b/2026-05-textA.mp3" }],
    };
    assert.equal(getAudioAssets(matchedAudioP2L).length, 1);
    assert.equal(isAudioMissingQuestion(matchedAudioP2L), false);

    // Currency unit headers like "$m $m" stay plain text instead of KaTeX italic math
    const unitSegs = splitMathSegments("$m $m");
    assert.deepEqual(unitSegs, [{ kind: "text", value: "$m $m" }]);
    assert.deepEqual(splitMathSegments("Mass $m$ is 5 kg."), [
      { kind: "text", value: "Mass " },
      { kind: "math", value: "m", display: false },
      { kind: "text", value: " is 5 kg." },
    ]);

    // formatMarkschemeBlocks structures bullets (stripping raw prefixes), financial tables, and rubrics
    const bmBlocks = formatMarkschemeBlocks([
      "Students may state any relevant stakeholder:",
      "- Shareholders / investors – to assess performance",
      "· Banks / lenders – to assess creditworthiness",
      "N.B. No description is required.",
      "Statement of financial position as at 31 December 2025",
      "\\$m \\$m",
      "Non-current assets 10",
      "Current assets",
      "Cash 7",
      "Total assets 45",
      "Award [4] for a fully accurate balance sheet.",
    ]);
    assert.equal(bmBlocks[0]?.kind, "paragraph");
    assert.equal(bmBlocks[1]?.kind, "list");
    assert.deepEqual(bmBlocks[1]?.items, [
      "Shareholders / investors – to assess performance",
      "Banks / lenders – to assess creditworthiness",
    ]);
    assert.equal(bmBlocks[2]?.kind, "paragraph");
    assert.equal(bmBlocks[3]?.kind, "heading");
    assert.equal(bmBlocks[4]?.kind, "table");
    assert.equal(bmBlocks[4]?.numericRight, true);
    assert.deepEqual(bmBlocks[4]?.rows, [
      ["Item", "\\$m"],
      ["Non-current assets", "10"],
      ["**Current assets**", ""],
      ["Cash", "7"],
      ["**Total assets**", "**45**"],
    ]);
    assert.equal(bmBlocks[5]?.kind, "paragraph");

    // Visual-only MCQ (including Paper 1A records marked "structured" with single-letter markscheme) renders clickable Option A-D cards when figure present
    const bareVisualMcq = {
      ...makeQuestion("CHEM-SL-2025-05-TZ1-P1A-Q05", "chemistry", "S1.3"),
      type: "structured",
      paper: "1A",
      paperLabel: "P1A",
      parts: [["(a)", "Which row correctly shows the shape of s and p atomic orbitals?", 1, ["D"]]] as QuestionRecord["parts"],
    };
    const [visualPart] = organizePartsForDisplay(bareVisualMcq.parts);
    const resolvedMcq = resolveMcqOptions(bareVisualMcq, visualPart, 1);
    assert.ok(resolvedMcq);
    assert.equal(resolvedMcq.optionsDegenerate, true);
    assert.equal(resolvedMcq.options.length, 4);
    assert.equal(resolveMcqOptions(bareVisualMcq, visualPart, 0), null);

    // Exclude synthetic generic English P1 placeholder while keeping authentic guiding questions
    const genericEng = {
      ...makeQuestion("ENLL-SL-2025-05-TZ1-P1-text1", "english-a", "P1.Adv-1"),
      parts: [["(a)", "Write a guided analysis of the text, choosing a formal or technical aspect on which to focus your analysis.", 20, []]] as QuestionRecord["parts"],
    };
    const realEng = {
      ...makeQuestion("ENLL-SL-2026-05-TZ1-P1-text1", "english-a", "P1.Article-1"),
      parts: [["(a)", "How and to what effect does the writer use voice in this text?", 20, []]] as QuestionRecord["parts"],
    };
    assert.equal(isGenericEnglishPlaceholderQuestion(genericEng), true);
    assert.equal(isGenericEnglishPlaceholderQuestion(realEng), false);
    const engQueue = buildDailyQueue({
      questions: [genericEng, realEng],
      userSubjects: [{ subjectId: "english-a", level: "SL", focusTopics: [], dailyGoal: 5, includeLegacyEras: true }],
      questionStates: [],
      topicClarity: [],
    });
    assert.deepEqual(
      engQueue.items.map((x) => x.question.id),
      ["ENLL-SL-2026-05-TZ1-P1-text1"],
    );

    // Answer mode tabs hide Code/Table on essay & language subjects while keeping CS/Science options
    assert.deepEqual(getAllowedPartInputModes("english-a", "Article...", "How does the writer use voice?"), ["text"]);
    assert.deepEqual(getAllowedPartInputModes("french-b", "Texte...", "Pour quelle raison..."), ["text"]);
    assert.deepEqual(getAllowedPartInputModes("history", "Source...", "Compare and contrast..."), ["text"]);
    assert.deepEqual(getAllowedPartInputModes("chemistry", "Table...", "Complete the table"), ["text", "table"]);
    assert.deepEqual(getAllowedPartInputModes("cs", "Algorithm...", "Write pseudocode"), ["text", "code", "table"]);
  });
});

describe("Quill answer serialization and hydration", () => {
  it("normalizes empty Quill HTML states to an empty string", () => {
    assert.equal(quillHtmlToStudentAnswer(""), "");
    assert.equal(quillHtmlToStudentAnswer("<p><br></p>"), "");
    assert.equal(quillHtmlToStudentAnswer("<p>&nbsp;  </p><p><br></p>"), "");
  });

  it("converts inline formatting, scripts, entities, lists, code blocks, and tables to Markdown", () => {
    const html = [
      "<p><strong>Force</strong>&nbsp;=&nbsp;<em>m</em>&nbsp;*&nbsp;<u>a</u>&nbsp;+&nbsp;<s>err</s>&nbsp;+&nbsp;H<sub>2</sub>O&nbsp;+&nbsp;x<sup>2</sup>&nbsp;+&nbsp;<code>x &lt; y &amp; z &gt; 0</code></p>",
      "<p>Literal&nbsp;&lt;b&gt;tag&lt;/b&gt;&nbsp;&quot;quoted&quot;&#39;s</p>",
      "<ol><li>First</li><li>Second<ul><li>Sub&nbsp;bullet</li></ul></li></ol>",
      "<pre>\nfor i in range(3):\n    print(i)\n</pre>",
      "<table><tbody><tr><td>A</td><td>B</td><td>A AND B</td></tr><tr><td>FALSE</td><td>TRUE</td><td>FALSE</td></tr></tbody></table>",
    ].join("");

    const md = quillHtmlToStudentAnswer(html);
    assert.equal(
      md,
      [
        "**Force** = *m* * <u>a</u> + ~~err~~ + H<sub>2</sub>O + x<sup>2</sup> + `x < y & z > 0`",
        "",
        "Literal <b>tag</b> \"quoted\"'s",
        "",
        "1. First",
        "2. Second",
        "  - Sub bullet",
        "",
        "```",
        "for i in range(3):",
        "    print(i)",
        "```",
        "",
        "| A | B | A AND B |",
        "| --- | --- | --- |",
        "| FALSE | TRUE | FALSE |",
      ].join("\n"),
    );

    // Supports ql-code-block-container DOM and thead/single-row tables
    const containerHtml =
      '<div class="ql-code-block-container"><select class="ql-ui"></select><div class="ql-code-block">x := 1</div><div class="ql-code-block">output x</div></div>' +
      "<table><thead><tr><th>Input</th><th>Out</th></tr></thead><tbody><tr><td>1</td><td>0</td></tr></tbody></table>" +
      "<table><tbody><tr><td>OnlyHeaderA</td><td>OnlyHeaderB</td></tr></tbody></table>";
    assert.equal(
      quillHtmlToStudentAnswer(containerHtml),
      [
        "```",
        "x := 1",
        "output x",
        "```",
        "",
        "| Input | Out |",
        "| --- | --- |",
        "| 1 | 0 |",
        "",
        "| OnlyHeaderA | OnlyHeaderB |",
        "| --- | --- |",
      ].join("\n"),
    );
  });

  it("escapes unsafe HTML while round-tripping Markdown, lists, code blocks, and pipe tables", () => {
    assert.equal(studentAnswerToQuillHtml(""), "");

    const raw = [
      "Check `a < b & **literal**` and **bold** + *italic* + <u>under</u> + H<sub>2</sub>O + x<sup>2</sup> + 2 * 3 < 7 <script>alert(1)</script>",
      "",
      "- Alpha",
      "- Beta",
      "",
      "1. One",
      "2. Two",
      "",
      "```",
      "if (x < 5 && y > 0) {",
      "  return x;",
      "}",
      "```",
      "",
      "| A | B | A NOR B |",
      "| --- | --- | --- |",
      "| FALSE | FALSE | TRUE |",
    ].join("\n");

    const html = studentAnswerToQuillHtml(raw);
    assert.ok(!html.includes("<script>"));
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(html.includes("<code>a &lt; b &amp; **literal**</code>"));
    assert.ok(html.includes("<strong>bold</strong>"));
    assert.ok(html.includes("<em>italic</em>"));
    assert.ok(html.includes("2 * 3 &lt; 7"));
    assert.ok(html.includes("<u>under</u>"));
    assert.ok(html.includes("H<sub>2</sub>O"));
    assert.ok(html.includes("x<sup>2</sup>"));
    assert.ok(html.includes("<pre>if (x &lt; 5 &amp;&amp; y &gt; 0) {\n  return x;\n}</pre>"));
    assert.ok(html.includes("<table><tbody><tr><td>A</td><td>B</td><td>A NOR B</td></tr><tr><td>FALSE</td><td>FALSE</td><td>TRUE</td></tr></tbody></table>"));

    // Round-trip back to student Markdown preserves structure cleanly
    assert.equal(quillHtmlToStudentAnswer(html), raw);

    // buildTableHtml escapes special characters cleanly
    assert.equal(
      buildTableHtml(["x < 5", "a & b"], [["1", '"hi"']]),
      "<table><tbody><tr><td>x &lt; 5</td><td>a &amp; b</td></tr><tr><td>1</td><td>&quot;hi&quot;</td></tr></tbody></table>",
    );
  });

  it("handles nested inline formatting, formatted/escaped table cells, backtick fences, tag attributes, and entities", () => {
    // Nested / crossing inline formatting
    const nestedMd = "**<u>bold</u>** and <u>`code`</u> and <u>a <u>b</u></u> and **bold *italic***";
    const nestedHtml = studentAnswerToQuillHtml(nestedMd);
    assert.equal(
      nestedHtml,
      "<p><strong><u>bold</u></strong> and <u><code>code</code></u> and <u>a <u>b</u></u> and <strong>bold <em>italic</em></strong></p>",
    );
    assert.equal(quillHtmlToStudentAnswer(nestedHtml), nestedMd);

    // Formatted table cells + escaped pipes round-trip
    const tableMd = [
      "| **Term** | Formula | A \\| B |",
      "| --- | --- | --- |",
      "| `val` | H<sub>2</sub>O | **1** |",
    ].join("\n");
    const tableHtml = studentAnswerToQuillHtml(tableMd);
    assert.ok(tableHtml.includes("<td><strong>Term</strong></td>"));
    assert.ok(tableHtml.includes("<td><code>val</code></td>"));
    assert.ok(tableHtml.includes("<td>H<sub>2</sub>O</td>"));
    assert.ok(tableHtml.includes("<td>A | B</td>"));
    assert.equal(quillHtmlToStudentAnswer(tableHtml), tableMd);

    // Code blocks containing ``` and interior ```ts lines, plus inline code containing ``
    const fenceMd = [
      "Inline ```a `` b``` test",
      "",
      "````",
      "```ts",
      "const x = 1;",
      "```",
      "````",
    ].join("\n");
    const fenceHtml = studentAnswerToQuillHtml(fenceMd);
    assert.equal(
      fenceHtml,
      "<p>Inline <code>a `` b</code> test</p><pre>```ts\nconst x = 1;\n```</pre>",
    );
    assert.equal(quillHtmlToStudentAnswer(fenceHtml), fenceMd);

    // '>' inside HTML attributes, <script>/<style> skipping, and numeric/hex entities
    const weirdHtml =
      '<style>.x{color:red}</style><script>bad()</script>' +
      '<p><span title="a > b">&#169; 2026</span> &amp; x &#x2264; 5</p>';
    assert.equal(quillHtmlToStudentAnswer(weirdHtml), "© 2026 & x ≤ 5");
  });
});

describe("CLASSIFICATION_META", () => {
  it("defines clear labels, shortLabels, and descriptions for all 5 classifications", () => {
    const expectedValues = [
      "got_it",
      "careless",
      "concept_gap",
      "command_term",
      "no_clue",
    ] as const;

    assert.equal(CLASSIFICATION_META.length, expectedValues.length);
    for (const value of expectedValues) {
      const meta = getClassificationMeta(value);
      assert.equal(meta.value, value);
      assert.ok(meta.label.trim().length > 0, `${value} label missing`);
      assert.ok(meta.shortLabel.trim().length > 0, `${value} shortLabel missing`);
      assert.ok(meta.description.trim().length > 0, `${value} description missing`);
    }

    assert.equal(getClassificationMeta("got_it").label, "Fully understood");
    assert.equal(getClassificationMeta("got_it").needsReviewPrompt, false);
    assert.equal(getClassificationMeta("careless").label, "Minor slip");
    assert.equal(getClassificationMeta("careless").needsReviewPrompt, false);
    assert.equal(getClassificationMeta("command_term").label, "Missed what was asked");
    assert.equal(getClassificationMeta("command_term").needsReviewPrompt, true);
    assert.equal(getClassificationMeta("concept_gap").label, "Concept gap");
    assert.equal(getClassificationMeta("concept_gap").needsReviewPrompt, true);
    assert.equal(getClassificationMeta("no_clue").label, "Stuck / Couldn't start");
    assert.equal(getClassificationMeta("no_clue").needsReviewPrompt, true);
  });
});
