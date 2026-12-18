import type {
  Classification,
  Difficulty,
  Manifest,
  QuestionRecord,
  TopicClarityRow,
} from "../types.ts";

export interface ClassificationMeta {
  value: Classification;
  label: string;
  shortLabel: string;
  pillClass: string;
  needsReviewPrompt: boolean;
}

export const CLASSIFICATION_META: ClassificationMeta[] = [
  {
    value: "got_it",
    label: "Got it",
    shortLabel: "Got it",
    pillClass: "pill-ok",
    needsReviewPrompt: false,
  },
  {
    value: "careless",
    label: "Careless",
    shortLabel: "Careless",
    pillClass: "pill-warn",
    needsReviewPrompt: false,
  },
  {
    value: "concept_gap",
    label: "Concept gap",
    shortLabel: "Concept gap",
    pillClass: "pill-danger",
    needsReviewPrompt: true,
  },
  {
    value: "command_term",
    label: "Command term",
    shortLabel: "Command term",
    pillClass: "pill-warn",
    needsReviewPrompt: true,
  },
  {
    value: "no_clue",
    label: "No clue",
    shortLabel: "No clue",
    pillClass: "pill-danger",
    needsReviewPrompt: true,
  },
];

export function getClassificationMeta(value: Classification): ClassificationMeta {
  return (
    CLASSIFICATION_META.find((m) => m.value === value) ?? CLASSIFICATION_META[0]
  );
}

export function getDifficultyPillClass(diff: Difficulty): string {
  if (diff === "enrichment") return "pill-accent";
  if (diff === "hard") return "pill-warn";
  return "pill";
}

export type TopicColorTier = "mastered" | "reviewing" | "needs_work" | "unseen";

export function getTopicColorTier(clarity: TopicClarityRow | undefined): TopicColorTier {
  if (!clarity || clarity.attemptsCount === 0) return "unseen";
  if (clarity.clarityScore >= 75) return "mastered";
  if (clarity.clarityScore >= 55) return "reviewing";
  return "needs_work";
}

export function getTopicStatus(
  clarity: TopicClarityRow | undefined,
  hasDue: boolean,
): {
  label: "Needs work" | "Mastered" | "Reviewing" | "Unseen";
  tier: TopicColorTier;
  pillClass: string;
  score: number;
} {
  const score = clarity ? Math.round(clarity.clarityScore) : 0;
  const tier = getTopicColorTier(clarity);
  if (tier === "unseen") {
    return { label: "Unseen", tier, pillClass: "pill", score: 0 };
  }
  if (tier === "needs_work" || (hasDue && score < 65)) {
    return { label: "Needs work", tier: "needs_work", pillClass: "pill-warn", score };
  }
  if (tier === "mastered") {
    return { label: "Mastered", tier, pillClass: "pill-ok", score };
  }
  return { label: "Reviewing", tier, pillClass: "pill-accent", score };
}

export function getSubjectName(manifest: Manifest | null, subjectId: string): string {
  return manifest?.subjects.find((s) => s.id === subjectId)?.name ?? subjectId;
}

export function getTopicTitle(
  manifest: Manifest | null,
  subjectId: string,
  topicCode: string,
): string {
  const sub = manifest?.subjects.find((s) => s.id === subjectId);
  return sub?.topics.find((t) => t.code === topicCode)?.title ?? topicCode;
}

/** True when a topic code is a verbose internal dot-slug (e.g. en.all.sl.p1.tt-advertisement.01). */
export function isVerboseSlugTopicCode(code: string): boolean {
  const trimmed = code.trim();
  if (!trimmed) return false;
  if (/^(?:TOOL|PSY\d+)\./i.test(trimmed)) return true;
  if (/^[a-z]{2,}\./i.test(trimmed) && trimmed.split(".").length >= 3) return true;
  return trimmed.length > 16;
}

/**
 * Turns verbose internal topic codes (Language/Lit, History, BM Toolkit, Psych)
 * into clean short human-readable labels for chips, cards, and scope pills.
 */
export function getCompactTopicLabel(
  manifest: Manifest | null,
  subjectId: string,
  topicCode: string,
): string {
  const topicMeta = manifest?.subjects
    .find((s) => s.id === subjectId)
    ?.topics.find((t) => t.code === topicCode);
  if (topicMeta?.displayCode) {
    return topicMeta.displayCode;
  }
  if (!isVerboseSlugTopicCode(topicCode)) {
    return topicCode;
  }

  const rawTitle = topicMeta?.title ?? getTopicTitle(manifest, subjectId, topicCode);
  if (rawTitle && rawTitle !== topicCode) {
    let cleaned = rawTitle
      .replace(/^(?:HL\/SL|HL|SL|2027|Toolkit)\s*·\s*/i, "")
      .replace(/\bPaper\s+(\d+)(?:\s*\([^)]*\))?\s*/gi, "P$1 ")
      .replace(/\s*·\s*/g, " · ")
      .replace(/\s*—\s*Text\s+(\d+)$/i, " ($1)")
      .replace(/\s*—\s*Task\s+([A-Z0-9]+)$/i, " · Task $1")
      .replace(/\s*—\s*question\s+(\d+)$/i, " Q$1")
      .replace(/\bContent area\s*·\s*/i, "")
      .replace(/\bConcept\s*·\s*/i, "")
      .replace(/\s+/g, " ")
      .trim();
    if (cleaned.length > 34) {
      // Keep the most specific parts when multi-segment
      const parts = cleaned.split(/\s*·\s*/);
      if (parts.length >= 3) {
        cleaned = `${parts[0]} · ${parts[parts.length - 1]}`;
      }
      if (cleaned.length > 34) {
        cleaned = `${cleaned.slice(0, 31).trimEnd()}…`;
      }
    }
    return cleaned || topicCode;
  }

  // Fallback humanization when manifest lacks a title
  let trimmed = topicCode
    .replace(/^(?:en|fr|es|de|hi)\.(?:all|alit|b|ab)\.(?:hl|sl|hs)\./i, "")
    .trim();
  let prefix = "";
  const pMatch = trimmed.match(/^p(\d+)\.(.*)$/i);
  if (pMatch) {
    prefix = `P${pMatch[1]} · `;
    trimmed = pMatch[2];
  }
  const numMatch = trimmed.match(/^(.*?)\.0*(\d+)$/);
  const numSuffix = numMatch ? ` (${numMatch[2]})` : "";
  if (numMatch) trimmed = numMatch[1];

  const words = trimmed
    .replace(/^tt-/i, "")
    .replace(/[-./]+/g, " ")
    .trim()
    .replace(/\b([a-z])([a-z]*)/g, (_, a: string, b: string) => a.toUpperCase() + b);

  return `${prefix}${words}${numSuffix}`.trim() || topicCode;
}

export interface UnitInfo {
  unitKey: string;
  unitLabel: string;
}

export function getUnitInfo(code: string): UnitInfo {
  const trimmed = code.trim();
  if (!trimmed) return { unitKey: "General", unitLabel: "General" };

  // Math AA / AI prefixes: "SL 2.11", "AHL 1.10", "SL 1", "AHL 2"
  const slAhlMatch = trimmed.match(/^(?:SL|AHL)\s+(\d+)(?:\.|$)/i);
  if (slAhlMatch) {
    return { unitKey: slAhlMatch[1], unitLabel: `Unit ${slAhlMatch[1]}` };
  }

  // Numeric units: "2.1", "3.4", "1", "10"
  const numMatch = trimmed.match(/^(\d+)(?:\.|$)/);
  if (numMatch) {
    return { unitKey: numMatch[1], unitLabel: `Unit ${numMatch[1]}` };
  }

  // Geography: "g11.C1.2", "g11.A"
  const geoMatch = trimmed.match(/^(g\d+\.[A-Za-z]+\d*)(?:\.|$)/i);
  if (geoMatch) {
    return { unitKey: geoMatch[1], unitLabel: geoMatch[1] };
  }

  // Psychology: "CORE-BIO", "OPT-ABNORMAL"
  const psychMatch = trimmed.match(/^(CORE|OPT)(?:-|$)/i);
  if (psychMatch) {
    const key = psychMatch[1].toUpperCase();
    return { unitKey: key, unitLabel: key };
  }

  // Language / Literature / History paper-prefixed codes: "fr.b.hl.p1...", "p1.conflict..."
  const paperMatch = trimmed.match(/^(?:[a-z]{2}\.[a-z0-9-]+\.[a-z0-9-]+\.)?(p\d+)(?:\.|$)/i);
  if (paperMatch) {
    const num = paperMatch[1].slice(1);
    return { unitKey: `P${num}`, unitLabel: `Paper ${num}` };
  }

  // Biology / Chemistry / CS theme+unit: "A1.2", "B2.4", "S1.3", "R2.1"
  const alphaNumDotMatch = trimmed.match(/^([A-Za-z]+\d+)(?:\.|$)/);
  if (alphaNumDotMatch) {
    return { unitKey: alphaNumDotMatch[1], unitLabel: alphaNumDotMatch[1] };
  }

  // Physics theme: "A.1", "B.3"
  const alphaDotMatch = trimmed.match(/^([A-Z]+)\./);
  if (alphaDotMatch) {
    return { unitKey: alphaDotMatch[1], unitLabel: alphaDotMatch[1] };
  }

  const dot = trimmed.indexOf(".");
  if (dot > 0) {
    const head = trimmed.slice(0, dot);
    return { unitKey: head, unitLabel: head };
  }

  return { unitKey: "General", unitLabel: "General" };
}

const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

function stripLevelPrefix(code: string): string {
  return code.trim().replace(/^(?:SL|AHL)\s+/i, "");
}

/** Natural ascending sort for unit keys (e.g. 1, 2, 10; A1, A2, B1; General last). */
export function compareUnitKeys(a: string, b: string): number {
  if (a === b) return 0;
  if (a === "General") return 1;
  if (b === "General") return -1;
  const aNum = /^\d+$/.test(a);
  const bNum = /^\d+$/.test(b);
  if (aNum && bNum) return Number(a) - Number(b);
  if (aNum) return -1;
  if (bNum) return 1;
  return naturalCollator.compare(a, b);
}

/** Natural ascending sort for IB topic/subtopic codes (e.g. 1.1, 1.2, 1.10, SL 2.1, AHL 2.12). */
export function compareTopicCodes(a: string, b: string): number {
  const coreDiff = naturalCollator.compare(stripLevelPrefix(a), stripLevelPrefix(b));
  if (coreDiff !== 0) return coreDiff;
  return naturalCollator.compare(a, b);
}

export interface CaseStudyBlock {
  kind: "heading" | "paragraph" | "list_item" | "table" | "code";
  text: string;
  rows?: string[][];
}

const CS_KEYWORDS =
  /^(public|private|protected|static|void|class|def|function|procedure|return|OUTPUT|INPUT|DECLARE|SET|loop|while|for|repeat|until|if|elif|else|end\s+\w+|endif|endwhile|endfor)\b/i;

export function isCsCodeLine(line: string): boolean {
  const t = line.trim();
  if (!t || t === "[image]") return false;
  if (/^\/\//.test(t) || /^#(?!!)/.test(t)) return true;
  if (/^(public|private|protected|static|void|class)\b/.test(t)) return true;
  if (/^(OUTPUT|INPUT|DECLARE|FUNCTION|PROCEDURE|ENDWHILE|ENDIF|ENDFOR|UNTIL)\b/i.test(t)) {
    return true;
  }
  if (/^end\s+[A-Za-z_]\w*$/i.test(t)) return true;
  if (/^else(?:\s+if\b.*)?$/i.test(t) || /^else\s*:$/i.test(t)) return true;
  if (/^loop\s+\w+\s+from\b/i.test(t)) return true;
  if (/^(if|while|for|repeat|elif)\b/i.test(t) && /(\(|then\b|from\b|\[|:\s*$)/.test(t)) {
    return true;
  }
  if (/^SET\s+\w+\s*=/.test(t)) return true;
  if (/System\.out\.|print\s*\(/.test(t)) return true;
  if (t.includes(":=")) return true;
  if (/^\}+;?$/.test(t) || /\{\s*(?:\/\/.*)?$/.test(t)) return true;
  if (/^(def|class)\s+[A-Za-z_]\w*/.test(t)) return true;
  if (/\b(String|int|double|boolean|float|char|void|var)\s+[A-Za-z_]\w*\s*(=|;|\()/.test(t) && /[;()]/.test(t)) {
    return true;
  }
  if (/^return\b/i.test(t)) return true;
  // Short identifier / method header or assignment without prose sentence punctuation
  if (/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*\([^)]*\)\s*;?$/.test(t) && !/\s{2,}/.test(t)) {
    return true;
  }
  if (
    /^[A-Za-z_]\w*(?:\[[^\]]+\])?\s*=\s*.+$/.test(t) &&
    !/[.!?]\s+[A-Za-z]/.test(t)
  ) {
    return true;
  }
  if (t.includes(";") && /(=|\(|\+\+|--|\+=|-=)/.test(t) && t.length < 180 && !/[.!?]\s+[A-Za-z]/.test(t)) {
    return true;
  }
  return false;
}

function autoIndentFlatCsCode(lines: string[]): string[] {
  const alreadyIndented = lines.some((l) => /^\s{2,}/.test(l));
  if (alreadyIndented) return lines;

  const out: string[] = [];
  let depth = 0;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const t = lines[idx].trim();
    const isEnd =
      /^(end\s+\w+|endif|endwhile|endfor|endloop|until\b|\})/i.test(t) ||
      /^\}/.test(t);
    const isElse = /^else(?:\s+if\b.*|\s*:)?$/i.test(t);

    if (isEnd || isElse) {
      depth = Math.max(0, depth - 1);
    }

    out.push(`${"  ".repeat(depth)}${t}`);

    const fnMatch = idx === 0 ? t.match(/^([A-Za-z_]\w*)\([^)]*\)$/) : null;
    const opensFnEndBlock =
      Boolean(fnMatch) &&
      lines.some((later) =>
        new RegExp(`^end\\s+${fnMatch![1]}$`, "i").test(later.trim()),
      );

    const opensBlock =
      isElse ||
      /\{\s*(?:\/\/.*)?$/.test(t) ||
      /:\s*$/.test(t) ||
      /\bthen\s*$/i.test(t) ||
      /^loop\b/i.test(t) ||
      /^repeat\b/i.test(t) ||
      opensFnEndBlock;

    if (opensBlock) {
      depth += 1;
    }
  }
  return out;
}

export function formatCsStructuredBlocks(raw: string): CaseStudyBlock[] {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const lines = normalized.split("\n");
  const blocks: CaseStudyBlock[] = [];
  let i = 0;

  const hasFollowingCodeLine = (startIdx: number): boolean => {
    for (let k = startIdx; k < lines.length; k += 1) {
      const s = lines[k].trim();
      if (!s) continue;
      return isCsCodeLine(s);
    }
    return false;
  };

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    if (isCsCodeLine(lines[i])) {
      const codeLines: string[] = [];
      while (i < lines.length) {
        const cur = lines[i];
        const curTrim = cur.trim();
        if (isCsCodeLine(cur)) {
          codeLines.push(cur);
          i += 1;
        } else if (!curTrim && hasFollowingCodeLine(i + 1)) {
          // Bridge blank lines inside multi-line pseudocode extracts
          i += 1;
        } else {
          break;
        }
      }
      const formatted = autoIndentFlatCsCode(codeLines);
      blocks.push({ kind: "code", text: formatted.join("\n") });
      continue;
    }

    // Group adjacent prose lines into paragraphs split at blank lines or headings/code
    const proseLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (!curTrim || isCsCodeLine(cur)) break;
      proseLines.push(curTrim);
      i += 1;
    }
    const proseText = proseLines.join(" ").trim();
    if (proseText) {
      blocks.push({ kind: "paragraph", text: proseText });
    }
  }

  return blocks;
}

/**
 * Cleans PDF replacement-diamond junk (e.g. dotted answer lines from French B),
 * dangling bilingual Notes/Notas labels, and inline raw Mathpix image URLs.
 */
export function sanitizeExtractedText(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/\s*\ufffd{2,}\s*/g, " ")
    .replace(/\ufffd/g, "")
    .replace(/\\?\[[^\]]*\]?!\[\]\\?\(https:\/\/cdn\.mathpix\.com\/[^)]+\)/gi, "")
    .replace(/!\[\]\(https:\/\/cdn\.mathpix\.com\/[^)]+\)/gi, "")
    .replace(/\n*\bNotes\s*\/\s*Notas\s*:?\s*$/i, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function normalizePartLabelDisplay(label: string, idx: number): string {
  let trimmed = label.trim();
  if (!trimmed) return `(${idx + 1})`;
  trimmed = trimmed.replace(/^\(i\((i+)\)\)\)$/i, "($1)");
  if (trimmed === "(i(ii)))") return "(ii)";
  if (trimmed.startsWith("(") && trimmed.endsWith(")")) return trimmed;
  if (trimmed.endsWith(")")) return `(${trimmed}`;
  return `(${trimmed})`;
}

export interface OrganizedPart {
  index: number;
  labelDisplay: string;
  text: string;
  marks: number | null;
  markschemeLines: string[];
  isHeaderOnly: boolean;
  isSubpart: boolean;
  parentLabel?: string;
}

const ROMAN_PART_RE = /^\((?:i|ii|iii|iv|v|vi|vii|viii)\)$/i;
const LETTER_PART_RE = /^\([a-h]\)$/i;

/**
 * Organizes question parts cleanly so header-only letter parts like
 * "(a) Write down the value of" render distinctly above nested "(i)", "(ii)" subparts
 * without forcing an empty textarea for the parent header.
 */
export function organizePartsForDisplay(
  parts: Array<[string, string, number | null, string[]]>,
): OrganizedPart[] {
  const labels = parts.map(([lbl], i) => normalizePartLabelDisplay(lbl, i));
  let activeParentLetter = "";

  return parts.map(([_, rawText, marks, msLines], idx) => {
    const labelDisplay = labels[idx];
    const cleanText = sanitizeExtractedText(rawText);
    const isRoman = ROMAN_PART_RE.test(labelDisplay);
    const isLetter = LETTER_PART_RE.test(labelDisplay);
    const nextLabel = labels[idx + 1] ?? "";
    const nextIsRoman = ROMAN_PART_RE.test(nextLabel);

    if (isLetter) {
      activeParentLetter = labelDisplay;
    }

    const isHeaderOnly =
      isLetter &&
      (marks === null || marks === 0) &&
      nextIsRoman &&
      cleanText.length > 0 &&
      cleanText.length < 140;

    return {
      index: idx,
      labelDisplay: isRoman && activeParentLetter ? `${activeParentLetter}${labelDisplay}` : labelDisplay,
      text: cleanText,
      marks: typeof marks === "number" && marks > 0 ? marks : null,
      markschemeLines: (msLines ?? []).map(sanitizeExtractedText).filter(Boolean),
      isHeaderOnly,
      isSubpart: isRoman && Boolean(activeParentLetter),
      parentLabel: isRoman ? activeParentLetter : undefined,
    };
  });
}

/**
 * When upstream stem holds a broken inline summary like "(a) ... (i) ; (ii) . (b) ..."
 * while `parts` already contains the real parts with intact LaTeX, keep only the clean stem setup.
 */
export function cleanStemWithParts(
  stem: string,
  parts: Array<[string, string, number | null, string[]]>,
): string {
  const cleaned = sanitizeExtractedText(stem);
  if (!cleaned || parts.length < 2) return cleaned;

  const hasPartA = parts.some(([lbl]) => /^\(?a\)?/i.test(lbl.trim()));
  const idxA = cleaned.search(/(?:^|\s)\(a\)\s+/);
  if (hasPartA && idxA > 15) {
    const tail = cleaned.slice(idxA);
    const hasSecondMarker = /\([b-e]\)|\((?:i|ii)\)/i.test(tail);
    const looksBrokenMath = /\bfor\s+[.,]|\(\s*i\s*\)\s*;|\bvalue of\s*\(i\)\s*;/i.test(tail);
    if (hasSecondMarker && (looksBrokenMath || parts.length >= 2)) {
      return cleaned.slice(0, idxA).trim();
    }
  }
  return cleaned;
}

export interface ParsedMcqPart {
  prompt: string;
  options: Array<{ letter: "A" | "B" | "C" | "D"; text: string }>;
  optionsDegenerate: boolean;
}

/**
 * Extracts A/B/C/D options from an IB Paper 1 / Paper 1A multiple-choice part prompt.
 * Marks `optionsDegenerate: true` when upstream OCR extracted identical placeholders (e.g. all "s p").
 */
export function parseMcqPart(rawText: string): ParsedMcqPart | null {
  const cleaned = sanitizeExtractedText(rawText);
  if (!cleaned) return null;
  const lines = cleaned.split("\n");
  const optionLines: Array<{ idx: number; letter: "A" | "B" | "C" | "D"; text: string }> = [];

  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].trim().match(/^([A-D])\.\s*(.*)$/);
    if (m) {
      optionLines.push({
        idx: i,
        letter: m[1] as "A" | "B" | "C" | "D",
        text: m[2].trim(),
      });
    }
  }

  if (optionLines.length !== 4) return null;
  if (optionLines.map((o) => o.letter).join("") !== "ABCD") return null;

  const promptLines = lines.slice(0, optionLines[0].idx);
  const distinctTexts = new Set(optionLines.map((o) => o.text.toLowerCase()));
  const optionsDegenerate = distinctTexts.size <= 1;

  return {
    prompt: promptLines.join("\n").trim(),
    options: optionLines.map(({ letter, text }) => ({ letter, text })),
    optionsDegenerate,
  };
}

export function isCodeKeywordOrExpr(token: string): boolean {
  return CS_KEYWORDS.test(token);
}

const PIPE_SEP_RE = /^:?-{2,}:?$/;

function parsePipeRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.replace(/\\\|/g, "|").trim());
}

const ABBREVIATIONS = new Set([
  "mr.",
  "mrs.",
  "ms.",
  "dr.",
  "prof.",
  "e.g.",
  "i.e.",
  "etc.",
  "vs.",
  "st.",
  "no.",
  "inc.",
  "ltd.",
  "co.",
  "u.s.",
  "u.k.",
]);

function splitIntoSentences(text: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  let inInlineMath = false;
  let inDisplayMath = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    // Track $...$ and $$...$$ so sentence boundaries inside math aren't split
    if (ch === "$" && text[i - 1] !== "\\") {
      if (text[i + 1] === "$") {
        inDisplayMath = !inDisplayMath;
        i += 1;
      } else if (!inDisplayMath) {
        inInlineMath = !inInlineMath;
      }
      continue;
    }

    if (inInlineMath || inDisplayMath) continue;

    if (ch === "." || ch === "!" || ch === "?") {
      // Skip decimals or ellipses like 3.14 or ...
      if (ch === "." && i + 1 < text.length && /\d/.test(text[i + 1])) continue;
      if (ch === "." && (text[i + 1] === "." || text[i - 1] === ".")) continue;

      let end = i + 1;
      while (end < text.length && /["'”’)\]]/.test(text[end])) {
        end += 1;
      }

      if (end < text.length && /\s/.test(text[end])) {
        // Check if preceding token is a known abbreviation
        if (ch === ".") {
          const sliceUpToDot = text.slice(start, i + 1);
          const wordMatch = sliceUpToDot.match(/([A-Za-z.]+)$/);
          if (wordMatch && ABBREVIATIONS.has(wordMatch[1].toLowerCase())) {
            continue;
          }
        }

        let nextIdx = end;
        while (nextIdx < text.length && /\s/.test(text[nextIdx])) {
          nextIdx += 1;
        }
        if (nextIdx < text.length && /[A-Z0-9“"'(\[$]/.test(text[nextIdx])) {
          const sentence = text.slice(start, end).trim();
          if (sentence) sentences.push(sentence);
          start = nextIdx;
          i = nextIdx - 1;
        }
      }
    }
  }

  const tail = text.slice(start).trim();
  if (tail) sentences.push(tail);
  return sentences;
}

function chunkLongProse(text: string): string[] {
  if (text.length <= 420) return [text];
  const sentences = splitIntoSentences(text);
  if (sentences.length <= 2) return [text];

  const chunks: string[] = [];
  let buf: string[] = [];
  let bufLen = 0;

  for (const s of sentences) {
    buf.push(s);
    bufLen += s.length + 1;
    // Group 2-3 sentences cleanly per paragraph
    if (buf.length >= 3 || (buf.length >= 2 && bufLen >= 240)) {
      chunks.push(buf.join(" "));
      buf = [];
      bufLen = 0;
    }
  }
  if (buf.length > 0) {
    if (buf.length === 1 && chunks.length > 0 && buf[0].length < 120) {
      chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${buf[0]}`;
    } else {
      chunks.push(buf.join(" "));
    }
  }
  return chunks;
}

/**
 * Structures long or unformatted case-study stems into clean headings, list items, and paragraphs.
 */
export function formatCaseStudyBlocks(stem: string): CaseStudyBlock[] {
  const normalized = stem.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  // Break inline structural markers onto separate lines while preserving $$...$$ blocks
  const withBreaks = normalized
    .replace(/\[Case\s+Study\]\s*/gi, "\n[Case Study]\n")
    .replace(/\s+(?=##\s+)/g, "\n")
    .replace(/\s+(?=(?:Text\s+[A-Z]|Resource\s+\d+)\s*:)/gi, "\n")
    .replace(/([.!?:"'”’\]])\s+(?=\d+\.\s+[A-Z(“"'\[])/g, "$1\n");

  const rawLines = withBreaks
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const blocks: CaseStudyBlock[] = [];

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];

    // Upstream Markdown pipe table (consecutive lines matching | ... |)
    if (/^\|.*\|$/.test(line) && i + 1 < rawLines.length && /^\|.*\|$/.test(rawLines[i + 1])) {
      const tableLines: string[] = [line];
      let j = i + 1;
      while (j < rawLines.length && /^\|.*\|$/.test(rawLines[j])) {
        tableLines.push(rawLines[j]);
        j += 1;
      }
      const parsedRows = tableLines
        .map(parsePipeRow)
        .filter((cols) => !cols.every((c) => PIPE_SEP_RE.test(c)));
      if (parsedRows.length > 0) {
        blocks.push({ kind: "table", text: "", rows: parsedRows });
        i = j - 1;
        continue;
      }
    }

    if (/^\[Case\s+Study\]$/i.test(line)) {
      blocks.push({ kind: "heading", text: "Case Study" });
      continue;
    }

    const mdHeading = line.match(/^#{1,4}\s+(.+)$/);
    if (mdHeading) {
      blocks.push({ kind: "heading", text: mdHeading[1].trim() });
      continue;
    }

    const labelMatch = line.match(/^(Text\s+[A-Z]|Resource\s+\d+)\s*:\s*(.*)$/i);
    if (labelMatch) {
      const headingText = labelMatch[1].trim();
      const rest = labelMatch[2].trim();
      blocks.push({ kind: "heading", text: headingText });
      if (rest) {
        for (const p of chunkLongProse(rest)) {
          blocks.push({ kind: "paragraph", text: p });
        }
      }
      continue;
    }

    if (/^(?:\d+[.)]|[-*•])\s+/.test(line)) {
      blocks.push({ kind: "list_item", text: line.replace(/^[-*•]\s+/, "• ") });
      continue;
    }

    for (const p of chunkLongProse(line)) {
      blocks.push({ kind: "paragraph", text: p });
    }
  }

  return blocks;
}

export interface FallbackPromptResolution {
  displayStem: string;
  fallbackPart: OrganizedPart | null;
  fallbackHint: string | null;
}

const TRAILING_GUIDING_QUESTION_RE =
  /(?:^|\n+)\s*Guiding\s+question\s*[:\-–—]+(?:\s*[:\-–—]+)*\s*(.+)$/i;

/**
 * When a question (such as IB English A Paper 1 or Paper 2) arrives with `parts: []`,
 * extracts any trailing "Guiding question:" or builds an explicit response prompt so
 * the right-hand work pane always presents the task and an answer editor.
 */
export function resolveQuestionPromptFallback(
  question: QuestionRecord,
  cleanedStem: string,
): FallbackPromptResolution {
  if (question.parts.length > 0) {
    return { displayStem: cleanedStem, fallbackPart: null, fallbackHint: null };
  }

  const marks = question.total > 0 ? question.total : null;
  const guidingMatch = cleanedStem.match(TRAILING_GUIDING_QUESTION_RE);
  if (guidingMatch) {
    const prompt = guidingMatch[1].trim();
    const strippedStem = cleanedStem
      .slice(0, guidingMatch.index ?? cleanedStem.length)
      .trim();
    return {
      displayStem: strippedStem || cleanedStem,
      fallbackPart: {
        index: 0,
        labelDisplay: "(a)",
        text: prompt,
        marks,
        markschemeLines: [],
        isHeaderOnly: false,
        isSubpart: false,
      },
      fallbackHint: null,
    };
  }

  if (question.paper === "2" && cleanedStem.trim()) {
    return {
      displayStem: cleanedStem,
      fallbackPart: {
        index: 0,
        labelDisplay: "Essay",
        text: "Draft your comparative essay response addressing the prompt on the left.",
        marks,
        markschemeLines: [],
        isHeaderOnly: false,
        isSubpart: false,
      },
      fallbackHint: null,
    };
  }

  const isMissingGuiding =
    question.flags?.includes("no_guiding_question") ||
    question.flags?.includes("guiding_question_not_in_paper_text_layer") ||
    question.subject === "english-a" ||
    question.subject === "literature";

  if (isMissingGuiding) {
    return {
      displayStem: cleanedStem,
      fallbackPart: {
        index: 0,
        labelDisplay: "Analysis",
        text: "Guided textual analysis — analyse how stylistic, structural, and visual choices shape meaning for the target audience.",
        marks,
        markschemeLines: [],
        isHeaderOnly: false,
        isSubpart: false,
      },
      fallbackHint:
        "No guiding question was bundled in the source archive for this passage.",
    };
  }

  return {
    displayStem: cleanedStem,
    fallbackPart: {
      index: 0,
      labelDisplay: "Response",
      text: "Draft your response below.",
      marks,
      markschemeLines: [],
      isHeaderOnly: false,
      isSubpart: false,
    },
    fallbackHint: null,
  };
}

/** True when a listening question has no audio track bundled yet in the archive. */
export function isAudioMissingQuestion(question: QuestionRecord): boolean {
  const hasAudioAsset = (question.assets ?? []).some((a) =>
    /\.(?:mp3|m4a|wav|ogg|aac|webm)(?:$|\?)/i.test(a.url ?? a.ref ?? ""),
  );
  if (hasAudioAsset) return false;
  if (question.flags?.includes("audio_missing")) return true;
  return /(?:-P2L-|\.lis\.)/i.test(`${question.id} ${question.topic}`);
}

export type MathSegment =
  | { kind: "text"; value: string }
  | { kind: "math"; value: string; display: boolean };

const DELIMITER_OPEN_RE = /\$\$|\\\[|\\\(|(?<!\\)\$/;

function unwrapNestedDelimiters(expr: string): string {
  let out = expr.trim();
  while (
    (out.startsWith("\\(") && out.endsWith("\\)")) ||
    (out.startsWith("\\[") && out.endsWith("\\]"))
  ) {
    out = out.slice(2, -2).trim();
  }
  return out;
}

const CURRENCY_CODE_PREFIX_RE = /(?:US|CA|AU|NZ|HK|SG)$/i;
const CURRENCY_PROSE_WORD_RE =
  /\b(?:million|billion|thousand|fee|fees|cost|costs|revenue|profit|profits|ticket|tickets|each|income|sales|budget|offered|estimates|running|setup)\b/i;

function isCurrencyPair(beforeOpen: string, inner: string, afterClose: string): boolean {
  // Real LaTeX commands (\frac, \text, \Sigma) or script/group syntax (^ _ { }) are always math
  if (/(?:\\[a-zA-Z]+|[\^_{}])/.test(inner)) return false;
  const trimmed = inner.trim();
  if (!trimmed) return true;
  if (/^\s*\)/.test(inner) || /\($/.test(trimmed) || /^\s*[mMkKbBn]\s*\)/.test(inner)) return true;

  const openStartsCurrency =
    /^\s*\d/.test(inner) || CURRENCY_CODE_PREFIX_RE.test(beforeOpen);
  const closeStartsCurrency =
    /^\s*\d/.test(afterClose) || CURRENCY_CODE_PREFIX_RE.test(inner);

  if (openStartsCurrency && closeStartsCurrency) return true;
  if (CURRENCY_CODE_PREFIX_RE.test(beforeOpen) && /^\s*\d/.test(inner)) return true;
  if (/\s$/.test(inner) && /^\s*\d/.test(afterClose)) return true;
  if (/\s/.test(trimmed) && CURRENCY_PROSE_WORD_RE.test(trimmed)) return true;
  return false;
}

/**
 * Splits prose containing LaTeX delimiters ($$...$$, \[...\], \(...\), $...$) while
 * preserving escaped \$ and currency pairs/tokens (e.g. "$5 million ... $50", "US$50 / CA$65",
 * "Values $50, $80, $x$.") as plain text without desynchronizing subsequent math.
 */
export function splitMathSegments(input: string): MathSegment[] {
  const out: MathSegment[] = [];
  const pushText = (chunk: string) => {
    if (!chunk) return;
    const unescaped = chunk.replace(/\\\$/g, "$");
    const prev = out[out.length - 1];
    if (prev && prev.kind === "text") {
      prev.value += unescaped;
    } else {
      out.push({ kind: "text", value: unescaped });
    }
  };

  let cursor = 0;
  while (cursor < input.length) {
    const rest = input.slice(cursor);
    const match = DELIMITER_OPEN_RE.exec(rest);
    if (!match) {
      pushText(rest);
      break;
    }

    const openIdx = cursor + match.index;
    if (openIdx > cursor) {
      pushText(input.slice(cursor, openIdx));
    }

    const delim = match[0];
    if (delim === "$$") {
      const closeIdx = input.indexOf("$$", openIdx + 2);
      if (closeIdx !== -1) {
        const inner = unwrapNestedDelimiters(input.slice(openIdx + 2, closeIdx));
        if (inner) out.push({ kind: "math", value: inner, display: true });
        cursor = closeIdx + 2;
        continue;
      }
      pushText("$$");
      cursor = openIdx + 2;
      continue;
    }

    if (delim === "\\[" || delim === "\\(") {
      const closeToken = delim === "\\[" ? "\\]" : "\\)";
      const closeIdx = input.indexOf(closeToken, openIdx + 2);
      if (closeIdx !== -1) {
        const inner = unwrapNestedDelimiters(input.slice(openIdx + 2, closeIdx));
        if (inner) out.push({ kind: "math", value: inner, display: delim === "\\[" });
        cursor = closeIdx + 2;
        continue;
      }
      pushText(delim);
      cursor = openIdx + 2;
      continue;
    }

    const lineEnd = input.indexOf("\n", openIdx + 1);
    const scanLimit = lineEnd === -1 ? input.length : lineEnd;
    let closeIdx = -1;
    let j = openIdx + 1;
    while (j < scanLimit) {
      if (input[j] === "\\") {
        j += 2;
        continue;
      }
      if (input[j] === "$") {
        closeIdx = j;
        break;
      }
      j += 1;
    }

    if (closeIdx !== -1) {
      const rawInner = input.slice(openIdx + 1, closeIdx);
      const beforeOpen = input.slice(Math.max(0, openIdx - 3), openIdx);
      const afterClose = input.slice(closeIdx + 1, Math.min(scanLimit, closeIdx + 28));
      if (!isCurrencyPair(beforeOpen, rawInner, afterClose)) {
        const inner = unwrapNestedDelimiters(rawInner);
        if (inner) {
          out.push({ kind: "math", value: inner, display: false });
        }
        cursor = closeIdx + 1;
        continue;
      }

      // If closing $ also begins a currency token (e.g. "$50, $80, $x$"), consume both currency tokens
      // cleanly so the closing $ does not pair up with a subsequent genuine math expression.
      const closingAmountMatch = afterClose.match(/^\s*\d[\d,.\u2009 ]*/);
      if (closingAmountMatch && !rawInner.includes("$")) {
        const endAfterCurrency = closeIdx + 1 + closingAmountMatch[0].length;
        pushText(input.slice(openIdx, endAfterCurrency));
        cursor = endAfterCurrency;
        continue;
      }
    }

    pushText("$");
    cursor = openIdx + 1;
  }

  return out;
}
