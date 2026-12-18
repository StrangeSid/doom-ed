import type {
  Classification,
  Manifest,
  QuestionRecord,
  QuestionStateRow,
} from "../types.ts";
import {
  compareTopicCodes,
  escapeRegExp,
  getCompactTopicLabel,
  getSubjectName,
  getTopicTitle,
  organizePartsForDisplay,
  parseMcqPart,
  resolveQuestionPromptFallback,
  sanitizeExtractedText,
  splitIntoSentences,
} from "./format.ts";

export type WeakAreaFilter =
  | "active"
  | "no_clue"
  | "concept_gap"
  | "command_term"
  | "careless"
  | "recovered";

export type WeakAreaSort = "priority" | "most_missed" | "recent" | "topic";

export interface WeakAreaPartDetail {
  label: string;
  text: string;
  marks: number | null;
  markschemeLines: string[];
  commandTerm: string | null;
}

export interface WeakAreaFocus {
  headline: string;
  parts: WeakAreaPartDetail[];
  commandTerms: string[];
}

export interface WeakAreaItem {
  state: QuestionStateRow;
  question: QuestionRecord | null;
  subjectId: string;
  subjectName: string;
  topicCode: string;
  compactTopic: string;
  topicTitle: string;
  paperLabel: string;
  focus: WeakAreaFocus;
  isActiveWeak: boolean;
  isRecovered: boolean;
  isDue: boolean;
  severity: number;
}

export interface WeakAreaSummary {
  activeTotal: number;
  recoveredTotal: number;
  dueCount: number;
  byClassification: Record<Exclude<Classification, "got_it">, number>;
}

export interface BuildWeakAreaItemsInput {
  questionStates: QuestionStateRow[];
  questions: QuestionRecord[];
  manifest: Manifest | null;
  now?: number;
}

export interface FilterWeakAreasOptions {
  filter?: WeakAreaFilter;
  subjectId?: string;
  search?: string;
  sort?: WeakAreaSort;
}

const CLASSIFICATION_SEVERITY: Record<Classification, number> = {
  no_clue: 4,
  concept_gap: 3,
  command_term: 2,
  careless: 1,
  got_it: 0,
};

// Ordered longest-first so multi-word IB command terms win over single-word prefixes
// (e.g. "Compare and contrast" before "Compare").
const COMMAND_TERMS: string[] = [
  "Compare and contrast",
  "To what extent",
  "Account for",
  "Comment on",
  "Show that",
  "Distinguish",
  "Construct",
  "Calculate",
  "Determine",
  "Annotate",
  "Describe",
  "Evaluate",
  "Identify",
  "Estimate",
  "Contrast",
  "Outline",
  "Explain",
  "Compare",
  "Analyse",
  "Analyze",
  "Discuss",
  "Examine",
  "Justify",
  "Predict",
  "Suggest",
  "Define",
  "Deduce",
  "Sketch",
  "State",
  "Prove",
  "Solve",
  "Write",
  "Label",
  "Trace",
  "List",
  "Draw",
  "Find",
];

const COMMAND_TERM_MAP = new Map(
  COMMAND_TERMS.map((term) => [term.toLowerCase(), term]),
);

const COMMAND_TERM_START_RE = new RegExp(
  `^(${COMMAND_TERMS.map(escapeRegExp).join("|")})(?=$|[\\s,.:;?!()\\]])`,
  "i",
);

const LEAD_IN_CLAUSE_RE =
  /^(?:Hence(?:\s+or\s+otherwise)?(?:\s*,\s*|\s+)|(?:With\s+reference\s+to\s+[^,]+|Using\s+(?:the\s+)?(?:above|below|diagram|graph|table|data|equation|formula|part\s+\([a-z0-9]+\)|your\s+answers?))\s*,\s+)/i;

const HEADLINE_MAX_LENGTH = 220;

function stripLeadingDecorators(raw: string): string {
  let text = raw.trim();
  let changed = true;
  while (changed) {
    const prev = text;
    text = text
      .replace(/^(?:\([a-z0-9]+\))+[.:]?\s*/i, "")
      .replace(/^(?:\d+|[a-z])[.)]\s+/i, "")
      .replace(/^[-*•]+\s+/, "")
      .replace(/^#{1,6}\s+/, "")
      .replace(/^[“"'*_`]+/, "")
      .trimStart();
    changed = text !== prev;
  }
  return text;
}

function stripBracketMarkers(raw: string): string {
  return raw
    .replace(/\[Case\s+Study\]/gi, "\n\n")
    .replace(/\[Audio\s+Transcript\]/gi, "\n\n")
    .replace(/\[image\]/gi, "\n\n")
    .replace(/\[Maximum\s+mark\s*:\s*\d+\]/gi, "\n\n");
}

function isDividerLine(line: string): boolean {
  return /^[-*_=]{3,}$/.test(line);
}

function cleanInlineFormatting(line: string): string {
  return line
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function cleanPromptSnippet(raw: string): string {
  const sanitized = sanitizeExtractedText(raw);
  if (!sanitized) return "";

  const lines = stripBracketMarkers(sanitized)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => Boolean(line) && !isDividerLine(line))
    .map((line) => cleanInlineFormatting(line.replace(/^#{1,6}\s+/, "")))
    .filter(Boolean);

  return lines.join("\n").trim();
}

function capHeadline(text: string, maxLen = HEADLINE_MAX_LENGTH): string {
  const compact = text.replace(/\s+/g, " ").trim();
  if (!compact || compact.length <= maxLen) return compact;

  const slice = compact.slice(0, maxLen - 3);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(maxLen * 0.55) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[,;:\-\s]+$/, "")}...`;
}

function matchCommandTermAtStart(text: string): string | null {
  const trimmed = stripLeadingDecorators(text);
  if (!trimmed) return null;

  const direct = trimmed.match(COMMAND_TERM_START_RE);
  if (direct) {
    return COMMAND_TERM_MAP.get(direct[1].toLowerCase()) ?? direct[1];
  }

  const leadIn = trimmed.match(LEAD_IN_CLAUSE_RE);
  if (leadIn) {
    const afterLeadIn = stripLeadingDecorators(trimmed.slice(leadIn[0].length));
    const nested = afterLeadIn.match(COMMAND_TERM_START_RE);
    if (nested) {
      return COMMAND_TERM_MAP.get(nested[1].toLowerCase()) ?? nested[1];
    }
  }

  return null;
}

/**
 * Detects an IB command term at the start of a cleaned prompt or sentence,
 * matching longest multi-word phrases first and normalizing to Title Case.
 */
export function detectCommandTerm(text: string): string | null {
  const cleaned = cleanPromptSnippet(text);
  if (!cleaned) return null;

  const lines = cleaned.split("\n").map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    const direct = matchCommandTermAtStart(line);
    if (direct) return direct;

    const sentences = splitIntoSentences(line);
    for (const sentence of sentences) {
      const matched = matchCommandTermAtStart(sentence);
      if (matched) return matched;
    }
  }

  return null;
}

function isQuestionOrCommandSentence(sentence: string): boolean {
  const trimmed = sentence.trim();
  if (!trimmed) return false;
  if (/\?["'”’)\]]*$/.test(trimmed)) return true;
  return matchCommandTermAtStart(trimmed) !== null;
}

function extractStemParagraphs(rawStem: string): string[] {
  const sanitized = sanitizeExtractedText(rawStem);
  if (!sanitized) return [];

  const blocks = stripBracketMarkers(sanitized).split(/\n{2,}/);
  const paragraphs: string[] = [];

  for (const block of blocks) {
    const keptLines: string[] = [];
    for (const rawLine of block.split("\n")) {
      const line = rawLine.trim();
      if (!line || isDividerLine(line)) continue;
      if (/^\|.*\|$/.test(line)) continue;

      const mdHeading = line.match(/^#{1,6}\s+(.+)$/);
      if (mdHeading) {
        const headingText = cleanInlineFormatting(mdHeading[1]);
        if (isQuestionOrCommandSentence(headingText)) {
          keptLines.push(headingText);
        }
        continue;
      }

      keptLines.push(cleanInlineFormatting(line));
    }

    if (keptLines.length > 0) {
      // Preserve line breaks when lines look like numbered questions or distinct prompts
      const allLinesArePrompts =
        keptLines.length > 1 && keptLines.every((l) => isQuestionOrCommandSentence(l));
      paragraphs.push(keptLines.join(allLinesArePrompts ? "\n" : " ").trim());
    }
  }

  return paragraphs;
}

function extractQuestionFromStem(question: QuestionRecord, rawStem: string): string {
  const sanitized = sanitizeExtractedText(rawStem);
  const fallback = resolveQuestionPromptFallback(question, sanitized);

  // Explicit "Guiding question:" extracted by resolveQuestionPromptFallback (both trailing and stem-only)
  if (
    fallback.fallbackPart &&
    (fallback.displayStem !== sanitized ||
      fallback.fallbackPart.labelDisplay === "(a)" ||
      /^Guiding\s+question\s*[:\-–—]/i.test(sanitized))
  ) {
    const guiding = cleanPromptSnippet(
      fallback.fallbackPart.text.replace(/^[:\-–—\s]+/, ""),
    );
    if (guiding) return capHeadline(guiding);
  }

  const paragraphs = extractStemParagraphs(rawStem);

  // Prefer the final paragraph containing an explicit question (?) or IB command term
  for (let i = paragraphs.length - 1; i >= 0; i -= 1) {
    const para = paragraphs[i];
    const subLines = para.split("\n").map((l) => l.trim()).filter(Boolean);
    const matchingSentences: string[] = [];

    for (const line of subLines) {
      for (const sentence of splitIntoSentences(line)) {
        if (isQuestionOrCommandSentence(sentence)) {
          matchingSentences.push(sentence);
        }
      }
    }

    if (matchingSentences.length > 0) {
      return capHeadline(matchingSentences.slice(-2).join(" "));
    }
  }

  const isMissingGuiding =
    question.flags?.includes("no_guiding_question") ||
    question.flags?.includes("guiding_question_not_in_paper_text_layer");
  if (isMissingGuiding && fallback.fallbackPart?.text) {
    return capHeadline(cleanPromptSnippet(fallback.fallbackPart.text));
  }

  if (paragraphs.length > 0) {
    const lastParagraph = paragraphs[paragraphs.length - 1];
    return capHeadline(lastParagraph);
  }

  if (fallback.fallbackPart?.text) {
    return capHeadline(cleanPromptSnippet(fallback.fallbackPart.text));
  }

  return capHeadline(cleanPromptSnippet(rawStem));
}

function trimTrailingPeriodForJoin(text: string): string {
  return text.endsWith(".") && !text.endsWith("...") ? text.slice(0, -1).trimEnd() : text;
}

/**
 * Extracts a concise, student-readable summary of what a question actually asks,
 * stripping case-study boilerplate, `[image]` markers, and markdown headings.
 */
export function extractWeakAreaFocus(question: QuestionRecord): WeakAreaFocus {
  const organized = organizePartsForDisplay(question.parts);
  const headerTexts = new Map<string, string>();
  for (const part of organized) {
    if (part.isHeaderOnly) {
      headerTexts.set(part.labelDisplay, cleanPromptSnippet(part.text));
    }
  }

  const answerable = organized.filter((part) => !part.isHeaderOnly);
  const parts: WeakAreaPartDetail[] = answerable.map((part) => {
    const cleanedPart = cleanPromptSnippet(part.text);
    const mcq = parseMcqPart(cleanedPart);
    const effectiveText = mcq ? cleanPromptSnippet(mcq.prompt) : cleanedPart;
    const parentHeader = part.parentLabel ? headerTexts.get(part.parentLabel) : undefined;
    const commandTerm =
      detectCommandTerm(effectiveText) ??
      (parentHeader ? detectCommandTerm(parentHeader) : null);

    return {
      label: part.labelDisplay,
      text: effectiveText,
      marks: part.marks,
      markschemeLines: part.markschemeLines,
      commandTerm,
    };
  });

  const cleanedStem = cleanPromptSnippet(question.stem);
  let headline = "";

  if (parts.length === 1) {
    const singleText = parts[0].text;
    const parentHeader = answerable[0]?.parentLabel
      ? headerTexts.get(answerable[0].parentLabel)
      : undefined;
    if (!singleText) {
      headline = extractQuestionFromStem(question, question.stem);
    } else if (
      singleText === cleanedStem &&
      (singleText.length > HEADLINE_MAX_LENGTH || singleText.includes("\n"))
    ) {
      headline = extractQuestionFromStem(question, question.stem);
    } else if (parentHeader && !detectCommandTerm(singleText)) {
      headline = capHeadline(`${parentHeader} ${singleText}`);
    } else {
      headline = capHeadline(singleText);
    }
  } else if (parts.length > 1) {
    const joined = parts
      .filter((p) => p.text)
      .map((p, idx, arr) => {
        const body = idx < arr.length - 1 ? trimTrailingPeriodForJoin(p.text) : p.text;
        return `${p.label} ${body}`;
      })
      .join("; ");
    headline = joined ? capHeadline(joined) : extractQuestionFromStem(question, question.stem);
  } else {
    headline = extractQuestionFromStem(question, question.stem);
  }

  const seenCommands = new Set<string>();
  const commandTerms: string[] = [];
  const addCommandTerm = (term: string | null): void => {
    if (!term || seenCommands.has(term)) return;
    seenCommands.add(term);
    commandTerms.push(term);
  };

  for (const part of parts) {
    addCommandTerm(part.commandTerm);
  }
  addCommandTerm(detectCommandTerm(headline));

  return {
    headline,
    parts,
    commandTerms,
  };
}

function compareDescNumber(a: number, b: number): number {
  const normA = Number.isFinite(a) ? a : -Infinity;
  const normB = Number.isFinite(b) ? b : -Infinity;
  if (normA === normB) return 0;
  return normB > normA ? 1 : -1;
}

function comparePriority(a: WeakAreaItem, b: WeakAreaItem): number {
  if (a.isActiveWeak !== b.isActiveWeak) {
    return Number(b.isActiveWeak) - Number(a.isActiveWeak);
  }
  if (a.isDue !== b.isDue) {
    return Number(b.isDue) - Number(a.isDue);
  }
  if (a.severity !== b.severity) {
    return b.severity - a.severity;
  }
  const missDiff = compareDescNumber(a.state.missCount, b.state.missCount);
  if (missDiff !== 0) return missDiff;
  const recentDiff = compareDescNumber(
    a.state.lastAttemptedAt,
    b.state.lastAttemptedAt,
  );
  if (recentDiff !== 0) return recentDiff;
  return a.state.questionId.localeCompare(b.state.questionId);
}

/**
 * Joins user question states with loaded question records and manifest metadata,
 * retaining active weak items and previously-missed recovered items in priority order.
 */
export function buildWeakAreaItems(input: BuildWeakAreaItemsInput): WeakAreaItem[] {
  const now = input.now ?? Date.now();
  const questionMap = new Map<string, QuestionRecord>();
  for (const q of input.questions) {
    questionMap.set(q.id, q);
  }
  for (const q of input.questions) {
    if (q.sourceQuestionId && !questionMap.has(q.sourceQuestionId)) {
      questionMap.set(q.sourceQuestionId, q);
    }
  }

  const items: WeakAreaItem[] = [];

  for (const state of input.questionStates) {
    const isActiveWeak = state.lastClassification !== "got_it";
    const isRecovered = state.lastClassification === "got_it" && state.missCount > 0;
    if (!isActiveWeak && !isRecovered) continue;

    const question = questionMap.get(state.questionId) ?? null;
    const subjectId = state.subjectId;
    const topicCode = state.topicCode || question?.topic || "";
    const subjectName = getSubjectName(input.manifest, subjectId);
    const compactTopic = getCompactTopicLabel(input.manifest, subjectId, topicCode);
    const topicTitle = getTopicTitle(input.manifest, subjectId, topicCode);
    const paperLabel = question?.paperLabel ?? "";

    const focus: WeakAreaFocus = question
      ? extractWeakAreaFocus(question)
      : {
          headline:
            topicTitle && topicTitle !== topicCode
              ? `${compactTopic}: ${topicTitle}`
              : compactTopic || state.questionId,
          parts: [],
          commandTerms: [],
        };

    items.push({
      state,
      question,
      subjectId,
      subjectName,
      topicCode,
      compactTopic,
      topicTitle,
      paperLabel,
      focus,
      isActiveWeak,
      isRecovered,
      isDue: Number.isFinite(state.nextDueAt) && state.nextDueAt <= now,
      severity: CLASSIFICATION_SEVERITY[state.lastClassification],
    });
  }

  items.sort(comparePriority);
  return items;
}

/**
 * Filters weak-area items by classification tab, subject, and search query,
 * then sorts according to the requested ranking mode without mutating the input array.
 */
export function filterAndSortWeakAreas(
  items: WeakAreaItem[],
  options: FilterWeakAreasOptions = {},
): WeakAreaItem[] {
  const filter = options.filter ?? "active";
  const subjectId = options.subjectId;
  const search = options.search?.trim().toLowerCase() ?? "";
  const sort = options.sort ?? "priority";

  const filtered = items.filter((item) => {
    if (filter === "active") {
      if (!item.isActiveWeak) return false;
    } else if (filter === "recovered") {
      if (!item.isRecovered) return false;
    } else if (item.state.lastClassification !== filter) {
      return false;
    }

    if (subjectId && subjectId !== "all" && item.subjectId !== subjectId) {
      return false;
    }

    if (search) {
      const haystack = [
        item.subjectId,
        item.subjectName,
        item.topicCode,
        item.compactTopic,
        item.topicTitle,
        item.paperLabel,
        item.state.questionId,
        item.focus.headline,
        ...item.focus.commandTerms,
        ...item.focus.parts.map((p) => p.text),
        ...item.focus.parts.flatMap((p) => p.markschemeLines),
        item.question?.prov ?? "",
        item.question?.stem ?? "",
      ]
        .join("\n")
        .toLowerCase();

      if (!haystack.includes(search)) return false;
    }

    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (sort === "most_missed") {
      const missDiff = compareDescNumber(a.state.missCount, b.state.missCount);
      if (missDiff !== 0) return missDiff;
      if (a.severity !== b.severity) {
        return b.severity - a.severity;
      }
      const recentDiff = compareDescNumber(
        a.state.lastAttemptedAt,
        b.state.lastAttemptedAt,
      );
      if (recentDiff !== 0) return recentDiff;
      return a.state.questionId.localeCompare(b.state.questionId);
    }

    if (sort === "recent") {
      const recentDiff = compareDescNumber(
        a.state.lastAttemptedAt,
        b.state.lastAttemptedAt,
      );
      if (recentDiff !== 0) return recentDiff;
      if (a.severity !== b.severity) {
        return b.severity - a.severity;
      }
      const missDiff = compareDescNumber(a.state.missCount, b.state.missCount);
      if (missDiff !== 0) return missDiff;
      return a.state.questionId.localeCompare(b.state.questionId);
    }

    if (sort === "topic") {
      const subCmp = a.subjectName.localeCompare(b.subjectName);
      if (subCmp !== 0) return subCmp;
      const topicCmp = compareTopicCodes(a.topicCode, b.topicCode);
      if (topicCmp !== 0) return topicCmp;
      if (a.severity !== b.severity) {
        return b.severity - a.severity;
      }
      return a.state.questionId.localeCompare(b.state.questionId);
    }

    return comparePriority(a, b);
  });

  return sorted;
}

/**
 * Computes active, recovered, due, and per-classification counts across weak-area items.
 */
export function summarizeWeakAreas(items: WeakAreaItem[]): WeakAreaSummary {
  const byClassification: Record<Exclude<Classification, "got_it">, number> = {
    no_clue: 0,
    concept_gap: 0,
    command_term: 0,
    careless: 0,
  };

  let activeTotal = 0;
  let recoveredTotal = 0;
  let dueCount = 0;

  for (const item of items) {
    if (item.isActiveWeak) {
      activeTotal += 1;
      const cls = item.state.lastClassification;
      if (cls !== "got_it") {
        byClassification[cls] += 1;
      }
    } else if (item.isRecovered) {
      recoveredTotal += 1;
    }

    if (item.isActiveWeak && item.isDue) {
      dueCount += 1;
    }
  }

  return {
    activeTotal,
    recoveredTotal,
    dueCount,
    byClassification,
  };
}
