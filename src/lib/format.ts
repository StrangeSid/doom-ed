import type {
  Classification,
  Difficulty,
  Level,
  Manifest,
  QuestionRecord,
  SubjectSummary,
  TopicClarityRow,
  TopicInfo,
} from "../types.ts";

export interface ClassificationMeta {
  value: Classification;
  label: string;
  shortLabel: string;
  description: string;
  pillClass: string;
  needsReviewPrompt: boolean;
}

export const CLASSIFICATION_META: ClassificationMeta[] = [
  {
    value: "got_it",
    label: "Fully understood",
    shortLabel: "Understood",
    description: "Correct & confident. Revisit in 3+ days.",
    pillClass: "pill-ok",
    needsReviewPrompt: false,
  },
  {
    value: "careless",
    label: "Minor slip",
    shortLabel: "Minor slip",
    description: "Knew the concept, small slip or arithmetic error. Retry in ~1.5 days.",
    pillClass: "pill-warn",
    needsReviewPrompt: false,
  },
  {
    value: "concept_gap",
    label: "Concept gap",
    shortLabel: "Concept gap",
    description: "Need to review the core idea or formula. Retry in 1 day & track in Weak Areas.",
    pillClass: "pill-danger",
    needsReviewPrompt: true,
  },
  {
    value: "command_term",
    label: "Missed what was asked",
    shortLabel: "Question demand",
    description: "Content OK, but missed command term or markscheme structure. Retry in 2 days.",
    pillClass: "pill-warn",
    needsReviewPrompt: true,
  },
  {
    value: "no_clue",
    label: "Stuck / Couldn't start",
    shortLabel: "Stuck",
    description: "Blank or unsure how to begin. Retry in 12 hours & prioritize in Weak Areas.",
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
    .replace(/^[ \t]*Image\s+non\s+essentielle\s+supprimée\.?[ \t]*$/gim, "")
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

/**
 * Resolves clickable A–D MCQ options from either explicit option lines OR visual-only MCQs
 * where the upstream crop holds choices A–D cleanly in a stem diagram.
 */
export function resolveMcqOptions(
  question: Pick<QuestionRecord, "type" | "paper" | "paperLabel" | "parts">,
  part: Pick<OrganizedPart, "text" | "marks" | "markschemeLines" | "isHeaderOnly">,
  stemAssetsCount: number,
): ParsedMcqPart | null {
  if (part.isHeaderOnly) return null;
  const parsed = parseMcqPart(part.text);
  if (parsed) return parsed;
  if (question.parts.length !== 1 || stemAssetsCount <= 0) {
    return null;
  }
  const msLetter = /^[A-D]$/i.test(part.markschemeLines.join(" ").trim());
  const isMcqRecord =
    question.type === "mcq" ||
    /^1A?$/i.test(question.paper) ||
    /^P1A?$/i.test(question.paperLabel);
  if (!msLetter && !isMcqRecord) return null;
  const looksDiagramChoice = /\b(?:row|diagram|graph|structure|which\s+of\s+the\s+following)\b/i.test(
    part.text,
  );
  if (!msLetter && !looksDiagramChoice) return null;
  const letters: Array<"A" | "B" | "C" | "D"> = ["A", "B", "C", "D"];
  return {
    prompt: part.text.trim(),
    options: letters.map((letter) => ({ letter, text: `Option ${letter}` })),
    optionsDegenerate: true,
  };
}

export interface ParsedVraiFauxPart {
  statement: string;
  trueLabel: string;
  falseLabel: string;
}

const VRAI_FAUX_RE =
  /^([\s\S]+?)\s+(?:(Vrai)\s+Justification\s*:\s*(Faux)|(True)\s+Justification\s*:\s*(False))(?:\s+(?:Répondez\s+aux\s+questions\s+suivantes(?:\s*\([^)]*\))?\.?|Choisissez\s+[\s\S]+|Trouvez\s+[\s\S]+|En\s+vous\s+basant\s+[\s\S]+|Les\s+mots\s+suivants\s+[\s\S]+|Veuillez\s+ne\s+pas\s+écrire[\s\S]+))?\s*$/i;

/**
 * Extracts a Language B true/false-with-justification statement
 * (e.g. "<statement> Vrai Justification : Faux" or "True Justification : False").
 */
export function parseVraiFauxPart(rawText: string): ParsedVraiFauxPart | null {
  const cleaned = sanitizeExtractedText(rawText);
  if (!cleaned) return null;
  const m = cleaned.match(VRAI_FAUX_RE);
  if (!m) return null;
  const statement = m[1].trim();
  if (!statement) return null;
  const isFrench = Boolean(m[2]);
  return {
    statement,
    trueLabel: isFrench ? "Vrai" : "True",
    falseLabel: isFrench ? "Faux" : "False",
  };
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Parses a serialized Vrai/Faux + Justification answer string while preserving trailing typing spaces. */
export function parseVraiFauxAnswer(
  raw: string | undefined,
  trueLabel = "Vrai",
  falseLabel = "Faux",
): { choice: string; justification: string } {
  const value = raw ?? "";
  if (!value.trim()) return { choice: "", justification: "" };
  const trimmedStart = value.trimStart();
  const re = new RegExp(
    `^(${escapeRegExp(trueLabel)}|${escapeRegExp(falseLabel)})(?:\\s*[—–-]\\s*Justification\\s*:\\s*([\\s\\S]*))?$`,
    "i",
  );
  const m = trimmedStart.match(re);
  if (m) {
    const canonicalChoice =
      m[1].toLowerCase() === trueLabel.toLowerCase() ? trueLabel : falseLabel;
    return { choice: canonicalChoice, justification: m[2] ?? "" };
  }
  const justOnly = trimmedStart.match(/^Justification\s*:\s*([\s\S]*)$/i);
  if (justOnly) {
    return { choice: "", justification: justOnly[1] };
  }
  return { choice: "", justification: value };
}

/** Serializes a Vrai/Faux choice and justification cleanly into a single string. */
export function formatVraiFauxAnswer(choice: string, justification: string): string {
  const cleanChoice = choice.trim();
  if (cleanChoice && justification.trim()) {
    return `${cleanChoice} — Justification: ${justification}`;
  }
  if (cleanChoice) {
    return cleanChoice;
  }
  if (justification.trim()) {
    return `Justification: ${justification}`;
  }
  return "";
}

export function isCodeKeywordOrExpr(token: string): boolean {
  return CS_KEYWORDS.test(token);
}

const PIPE_SEP_RE = /^:?-{2,}:?$/;

function splitEscapedPipeRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  const cells: string[] = [];
  let buf = "";
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === "\\" && i + 1 < trimmed.length) {
      const next = trimmed[i + 1];
      if (next === "\\" || next === "|") {
        buf += next;
        i += 1;
        continue;
      }
    }
    if (ch === "|") {
      cells.push(buf);
      buf = "";
      continue;
    }
    buf += ch;
  }
  cells.push(buf);
  return cells;
}

function parsePipeRow(line: string): string[] {
  return splitEscapedPipeRow(line).map((c) => c.trim());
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
  "corp.",
  "co.",
  "u.s.",
  "u.k.",
]);

function findClosingInlineDollar(
  input: string,
  openIdx: number,
): {
  closeIdx: number;
  scanLimit: number;
  rawInner: string;
  afterClose: string;
  isCurrency: boolean;
} | null {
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
  if (closeIdx === -1) return null;
  const rawInner = input.slice(openIdx + 1, closeIdx);
  const beforeOpen = input.slice(Math.max(0, openIdx - 3), openIdx);
  const afterClose = input.slice(closeIdx + 1, Math.min(scanLimit, closeIdx + 28));
  return {
    closeIdx,
    scanLimit,
    rawInner,
    afterClose,
    isCurrency: isCurrencyPair(beforeOpen, rawInner, afterClose),
  };
}

/**
 * Splits prose into sentences while preserving decimals, abbreviations, and LaTeX math spans
 * without letting unpaired currency `$` tokens desynchronize subsequent sentence boundaries.
 */
export function splitIntoSentences(text: string): string[] {
  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    // Skip over balanced math delimiters without locking on unpaired currency `$`
    if (ch === "$" && text[i - 1] !== "\\") {
      if (text[i + 1] === "$") {
        const closeIdx = text.indexOf("$$", i + 2);
        if (closeIdx !== -1) {
          i = closeIdx + 1;
        }
        continue;
      }
      const inlineMatch = findClosingInlineDollar(text, i);
      if (inlineMatch && !inlineMatch.isCurrency) {
        i = inlineMatch.closeIdx;
      }
      continue;
    }

    if (ch === "\\" && (text[i + 1] === "(" || text[i + 1] === "[")) {
      const closeToken = text[i + 1] === "(" ? "\\)" : "\\]";
      const closeIdx = text.indexOf(closeToken, i + 2);
      if (closeIdx !== -1) {
        i = closeIdx + 1;
        continue;
      }
    }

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
        if (nextIdx < text.length && /[A-Z0-9“"'(\[$*]/.test(text[nextIdx])) {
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
    .replace(/\[Audio\s+Transcript\]\s*/gi, "\n[Audio Transcript]\n")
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

    if (/^\[Audio\s+Transcript\]$/i.test(line)) {
      blocks.push({ kind: "heading", text: "Audio Transcript" });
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

const AUDIO_ASSET_RE = /\.(?:mp3|m4a|wav|ogg|aac|webm)(?:$|\?)/i;
const AUDIO_TRANSCRIPT_HEADER_RE = /\[Audio\s+Transcript\]/i;

/** Returns any real audio track assets attached to a question. */
export function getAudioAssets(
  question: Pick<QuestionRecord, "assets">,
): NonNullable<QuestionRecord["assets"]> {
  return (question.assets ?? []).filter(
    (a) => a.kind === "audio" || AUDIO_ASSET_RE.test(a.url ?? a.ref ?? ""),
  );
}

/** True when a question is a Paper 2 Listening task. */
export function isListeningQuestion(
  question: Pick<QuestionRecord, "id" | "topic" | "stem" | "flags" | "assets">,
): boolean {
  if (getAudioAssets(question).length > 0) return true;
  if (question.flags?.includes("audio_missing")) return true;
  if (AUDIO_TRANSCRIPT_HEADER_RE.test(question.stem)) return true;
  return /(?:-P2L-|\.lis\.)/i.test(`${question.id} ${question.topic}`);
}

/** True when a listening question does not yet have a real audio recording attached. */
export function isAudioMissingQuestion(question: QuestionRecord): boolean {
  if (getAudioAssets(question).length > 0) return false;
  return isListeningQuestion(question);
}

/** Extracts the official audio transcript from a listening stem (for post-reveal review only). */
export function extractAudioTranscript(stem: string): string | null {
  const match = stem.match(/\[Audio\s+Transcript\]\s*([\s\S]+)$/i);
  if (!match) return null;
  const text = sanitizeExtractedText(match[1]);
  return text || null;
}

/** Strips `[Audio Transcript]` and transcript text from the stem shown during a listening task. */
export function stripAudioTranscriptFromStem(stem: string): string {
  const idx = stem.search(AUDIO_TRANSCRIPT_HEADER_RE);
  if (idx === -1) return stem;
  return stem.slice(0, idx).trim();
}

const SKETCHING_PROMPT_RE =
  /\b(?:on\s+the\s+(?:axes|same\s+axes|grid|diagram)\s*(?:above|below)?,?\s*(?:sketch|draw|plot)|sketch(?:,[^.\n]{0,40},)?\s+(?:the\s+|a\s+|an\s+)?(?:graphs?|curves?|diagrams?|lewis\b)|plot\s+(?:the\s+|a\s+)?(?:graphs?|curves?|points?)\s+on\s+(?:the\s+)?axes|draw\s+(?:and\s+label\s+)?(?:a|the|an)\s+(?:[a-z-]+\s+){0,2}(?:diagrams?|graphs?|curves?|circuits?|structures?|linked\s+lists?)\b|construct\s+a\s+tree\s+diagram)\b/i;

/**
 * True when a question requires sketching/drawing on axes or diagrams
 * (excludes truth/trace tables, which are answerable via the Table editor).
 */
export function isSketchingQuestion(question: QuestionRecord): boolean {
  const combined = [question.stem, ...question.parts.map((p) => p[1])].join("\n");
  return SKETCHING_PROMPT_RE.test(combined);
}

const GENERIC_ENGLISH_PLACEHOLDER_RE =
  /Write a guided analysis of the text,\s*choosing a formal or technical aspect on which to focus your analysis\.?/i;

/**
 * True when an English A Paper 1 item only contains the upstream synthetic rubric sentence
 * instead of an authentic IB guiding question.
 */
export function isGenericEnglishPlaceholderQuestion(question: QuestionRecord): boolean {
  if (question.subject !== "english-a") return false;
  return (
    question.parts.some((p) => GENERIC_ENGLISH_PLACEHOLDER_RE.test(p[1])) ||
    GENERIC_ENGLISH_PLACEHOLDER_RE.test(question.stem)
  );
}

const MISSING_CASE_STUDY_REF_RE =
  /\brefer\s+to\s+the\s+[^\n.]{2,90}\bcase\s+study\b/i;

/**
 * True when a question tells the student to refer to an external case study
 * booklet (e.g. PESTLE BM Paper 1 / CS Paper 3 imports) without bundling the
 * `[Case Study]` text or a PDF statement asset.
 */
export function isMissingCaseStudyQuestion(question: QuestionRecord): boolean {
  const stem = question.stem ?? "";
  if (stem.includes("[Case Study]") || stem.length > 3500) return false;
  const hasPdf = (question.assets ?? []).some(
    (a) =>
      a.kind === "statement" ||
      (a.url ?? a.ref ?? "").toLowerCase().split("?")[0].endsWith(".pdf"),
  );
  if (hasPdf) return false;
  const combined = [stem, ...question.parts.map((p) => p[1] ?? "")].join("\n");
  return MISSING_CASE_STUDY_REF_RE.test(combined);
}

export function isQuestionExcludedFromPractice(question: QuestionRecord): boolean {
  return (
    isSketchingQuestion(question) ||
    isGenericEnglishPlaceholderQuestion(question) ||
    isMissingCaseStudyQuestion(question)
  );
}

export type PartInputMode = "text" | "code" | "table";

export interface ParsedAnswerTable {
  headers: string[];
  rows: string[][];
}

function isPipeTableSeparator(cols: string[]): boolean {
  return cols.some((c) => PIPE_SEP_RE.test(c)) && cols.every((c) => !c || PIPE_SEP_RE.test(c));
}

function normalizeRowWidth(row: string[], width: number): string[] {
  const out = row.slice(0, width);
  while (out.length < width) out.push("");
  return out;
}

/**
 * Extracts the first Markdown pipe table found in `raw`, returning `null` if none exists.
 */
export function parseMarkdownTable(raw: string): ParsedAnswerTable | null {
  if (!raw || !raw.includes("|")) return null;
  const lines = raw.replace(/\r\n/g, "\n").split("\n");

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!/^\|.*\|$/.test(trimmed)) continue;

    const block: string[] = [trimmed];
    let j = i + 1;
    while (j < lines.length && /^\|.*\|$/.test(lines[j].trim())) {
      block.push(lines[j].trim());
      j += 1;
    }

    if (block.length < 2) {
      i = j - 1;
      continue;
    }
    const parsed = block.map(parsePipeRow);
    // Require row index 1 to be a Markdown separator row so "|a| = |b|\n|c| = |d|" isn't misparsed as a table
    // and body cells containing "---" in row >= 2 are never dropped.
    if (!isPipeTableSeparator(parsed[1] ?? [])) {
      i = j - 1;
      continue;
    }

    const rawHeaders = parsed[0];
    const rawBody = parsed.slice(2);
    const width = Math.max(1, rawHeaders.length, ...rawBody.map((r) => r.length));
    return {
      headers: normalizeRowWidth(rawHeaders, width),
      rows: rawBody.map((r) => normalizeRowWidth(r, width)),
    };
  }

  return null;
}

function sanitizePipeCell(cell: string): string {
  return cell
    .replace(/\r?\n/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .trim();
}

/** Serializes headers and body rows into a standard Markdown pipe table. */
export function serializeMarkdownTable(headers: string[], rows: string[][]): string {
  const width = Math.max(1, headers.length, ...rows.map((r) => r.length));
  const normHeaders = normalizeRowWidth(headers, width).map(sanitizePipeCell);
  const headerLine = `| ${normHeaders.join(" | ")} |`;
  const sepLine = `| ${normHeaders.map(() => "---").join(" | ")} |`;
  const rowLines = rows.map((row) => {
    const normRow = normalizeRowWidth(row, width).map(sanitizePipeCell);
    return `| ${normRow.join(" | ")} |`;
  });
  return [headerLine, sepLine, ...rowLines].join("\n");
}

function makeBlankRows(rowCount: number, colCount: number): string[][] {
  return Array.from({ length: rowCount }, () => Array.from({ length: colCount }, () => ""));
}

function buildTruthStarterRows(inputCount: number, extraCols: number): string[][] {
  const combos = 1 << inputCount;
  const rows: string[][] = [];
  for (let mask = 0; mask < combos; mask += 1) {
    const row: string[] = [];
    for (let bit = inputCount - 1; bit >= 0; bit -= 1) {
      row.push((mask >> bit) & 1 ? "TRUE" : "FALSE");
    }
    for (let k = 0; k < extraCols; k += 1) {
      row.push("");
    }
    rows.push(row);
  }
  return rows;
}

const BOOL_OP_RE = /\b(?:AND|OR|XOR|NAND|NOR|XNOR|NOT)\b/;
const BOOL_BIN_OP_RE = /\b(?:AND|OR|XOR|NAND|NOR|XNOR)\b/;

function buildTruthDefaultTable(combined: string): ParsedAnswerTable {
  const assignments: Array<{ target: string; expr: string }> = [];
  for (const line of combined.split("\n")) {
    const m = line.trim().match(/^([A-Z])\s*=\s*(.+)$/);
    if (m && BOOL_OP_RE.test(m[2])) {
      assignments.push({ target: m[1], expr: m[2].trim() });
    }
  }
  const assignedTargets = new Set(assignments.map((a) => a.target));

  // Extract single uppercase variable letters appearing in boolean expressions
  const varSet = new Set<string>();
  const addVar = (v: string) => {
    if (!assignedTargets.has(v)) varSet.add(v);
  };

  for (const m of combined.matchAll(/\b([A-Z])\s+(?:AND|OR|XOR|NAND|NOR|XNOR)\b/g)) {
    addVar(m[1]);
  }
  for (const m of combined.matchAll(/\b(?:AND|OR|XOR|NAND|NOR|XNOR|NOT)\s+\(*([A-Z])\b/g)) {
    addVar(m[1]);
  }
  for (const m of combined.matchAll(/\(\s*([A-Z])\s*(?:,\s*([A-Z]))+\s*\)/g)) {
    for (const ch of m[0].matchAll(/\b([A-Z])\b/g)) {
      addVar(ch[1]);
    }
  }

  const exprCols: string[] = [];
  if (assignments.length > 0) {
    for (const a of assignments) {
      if (!exprCols.includes(a.target)) exprCols.push(a.target);
    }
  } else {
    // Extract inline expressions like "A NOR B" or "(A NOR B) OR A" or "(A XOR B) AND NOT C"
    const exprCandidates = combined
      .replace(/\[image\]/gi, " ")
      .split(/\n+/)
      .flatMap((line) =>
        line.split(/[,;]+|\s+and\s+(?=.*\b(?:AND|OR|XOR|NAND|NOR|XNOR|NOT)\b)/),
      )
      .map((seg) => seg.trim().replace(/[.:;]+$/, ""))
      .filter((seg) => BOOL_BIN_OP_RE.test(seg));

    for (const seg of exprCandidates) {
      // Trim leading prose before the boolean expression (e.g. "truth table for A NOR B (where ...")
      const cleanedExpr = seg
        .replace(/^.*?\b(?:for|where|expression)\b\s*:?\s*/i, "")
        .replace(/\s*\([^)]*\b(?:input|inputs|output|outputs|where)\b[^)]*$/i, "")
        .trim();
      if (cleanedExpr && BOOL_BIN_OP_RE.test(cleanedExpr) && !exprCols.includes(cleanedExpr)) {
        exprCols.push(cleanedExpr);
      }
    }
  }

  const sortedVars = Array.from(varSet).sort();
  if (sortedVars.length >= 1 && sortedVars.length <= 4) {
    const outputs = exprCols.length > 0 ? exprCols : ["Output"];
    return {
      headers: [...sortedVars, ...outputs],
      rows: buildTruthStarterRows(sortedVars.length, outputs.length),
    };
  }

  const hasImagePlaceholder = /\[image\]/i.test(combined);
  const headers =
    hasImagePlaceholder && exprCols.length === 0
      ? ["A", "B", "Col 3", "Col 4"]
      : ["A", "B", ...(exprCols.length > 0 ? exprCols : ["Output"])];
  return {
    headers,
    rows: buildTruthStarterRows(2, Math.max(1, headers.length - 2)),
  };
}

const TRACE_RESERVED_WORDS = new Set([
  "if",
  "else",
  "elif",
  "while",
  "for",
  "loop",
  "end",
  "then",
  "and",
  "or",
  "not",
  "true",
  "false",
  "algorithm",
  "mod",
  "div",
  "return",
  "from",
  "to",
]);

function buildTraceDefaultTable(combined: string): ParsedAnswerTable {
  const vars: string[] = [];
  const addVar = (name: string) => {
    if (!name || TRACE_RESERVED_WORDS.has(name.toLowerCase())) return;
    if (!vars.includes(name)) vars.push(name);
  };

  for (const line of combined.split("\n")) {
    const trimmed = line.trim();
    const inputMatch = trimmed.match(/^input\s+([A-Za-z_][A-Za-z0-9_]*)\b/i);
    if (inputMatch) {
      addVar(inputMatch[1]);
      continue;
    }
    const loopMatch = trimmed.match(/^loop\s+([A-Za-z_][A-Za-z0-9_]*)\s+from\b/i);
    if (loopMatch) {
      addVar(loopMatch[1]);
      continue;
    }
    const assignMatch = trimmed.match(/^(?:SET\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*(?::=|=(?!=))/i);
    if (assignMatch) {
      addVar(assignMatch[1]);
    }
  }

  const hasOutput = /\boutput\b|System\.out\.print/i.test(combined);
  if (vars.length > 0) {
    const capped = vars.slice(0, 5);
    const headers = hasOutput && !capped.some((v) => v.toLowerCase() === "output")
      ? [...capped, "Output"]
      : capped;
    return {
      headers,
      rows: makeBlankRows(4, headers.length),
    };
  }

  const headers = ["Step", "Var 1", "Var 2", "Output"];
  return {
    headers,
    rows: makeBlankRows(4, headers.length),
  };
}

const TABLE_PROMPT_RE =
  /\b(?:truth\s+table|trace\s+table|complete\s+(?:the\s+)?(?:following\s+)?table)\b/i;

const ESSAY_ONLY_SUBJECTS = new Set([
  "english-a",
  "literature",
  "french-b",
  "french-ab",
  "history",
]);

/**
 * Returns answer box modes relevant to the subject & prompt so Language/Literature essays
 * aren't cluttered with Code/Table switchers while CS, Sciences, Maths, and Econs keep them.
 */
export function getAllowedPartInputModes(
  subjectId: string,
  stem: string,
  partText: string,
): PartInputMode[] {
  const modes: PartInputMode[] = ["text"];
  if (subjectId === "cs" || subjectId === "digital-society") {
    modes.push("code");
  }
  const promptNeedsTable =
    TABLE_PROMPT_RE.test(partText) || (!partText.trim() && TABLE_PROMPT_RE.test(stem));
  if (!ESSAY_ONLY_SUBJECTS.has(subjectId) || promptNeedsTable) {
    modes.push("table");
  }
  return modes;
}

/** Infers the initial answer editor mode (`text`, `code`, or `table`) for a question part. */
export function inferDefaultPartInputMode(
  stem: string,
  partText: string,
  isCs: boolean,
  subjectId = isCs ? "cs" : "",
): PartInputMode {
  const allowed = getAllowedPartInputModes(subjectId, stem, partText);
  if (
    allowed.includes("table") &&
    (TABLE_PROMPT_RE.test(partText) || (!partText.trim() && TABLE_PROMPT_RE.test(stem)))
  ) {
    return "table";
  }
  if (allowed.includes("code") && isCs) {
    if (
      /\b(?:construct|write|implement|pseudocode|algorithm|python|java|code|method|class|function)\b/i.test(
        partText,
      ) ||
      stem.split("\n").some(isCsCodeLine) ||
      partText.split("\n").some(isCsCodeLine)
    ) {
      return "code";
    }
  }
  return "text";
}

/**
 * Seeds a helpful starter table for truth tables, trace tables, embedded prompt Markdown tables,
 * or general tabular questions.
 */
export function buildDefaultAnswerTable(stem: string, partText: string): ParsedAnswerTable {
  const existingPromptTable = parseMarkdownTable(partText) ?? parseMarkdownTable(stem);
  if (existingPromptTable) {
    const keptRows = existingPromptTable.rows.filter(
      (row) => !row.every((c) => !c || /^(?:\.\.\.|…)$/.test(c.trim())),
    );
    return {
      headers: existingPromptTable.headers,
      rows:
        keptRows.length > 0
          ? keptRows
          : makeBlankRows(4, existingPromptTable.headers.length),
    };
  }

  const combined = `${stem}\n${partText}`;
  if (/\btruth\s+table\b/i.test(combined)) {
    return buildTruthDefaultTable(combined);
  }
  if (/\btrace\s+table\b|\btraces?\s+the\s+algorithm\b/i.test(combined)) {
    return buildTraceDefaultTable(combined);
  }

  return {
    headers: ["Col 1", "Col 2", "Col 3"],
    rows: makeBlankRows(3, 3),
  };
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
const CURRENCY_UNIT_TOKEN_RE = /^(?:m|bn|k|000|million|billion|thousand)$/i;
const CURRENCY_UNIT_PREFIX_RE = /^\s*(?:m|bn|k|000|million|billion|thousand)\b/i;
const CURRENCY_PROSE_WORD_RE =
  /\b(?:million|billion|thousand|fee|fees|cost|costs|revenue|profit|profits|ticket|tickets|each|income|sales|budget|offered|estimates|running|setup)\b/i;

function isCurrencyPair(beforeOpen: string, inner: string, afterClose: string): boolean {
  // Real LaTeX commands (\frac, \text, \Sigma) or script/group syntax (^ _ { }) are always math
  if (/(?:\\[a-zA-Z]+|[\^_{}])/.test(inner)) return false;
  const trimmed = inner.trim();
  if (!trimmed) return true;
  if (/^\s*\)/.test(inner) || /\($/.test(trimmed) || /^\s*[mMkKbBn]\s*\)/.test(inner)) return true;
  // Financial statement column headers like "$m $m", "$000 $000", "$bn $bn"
  if (CURRENCY_UNIT_TOKEN_RE.test(trimmed) && CURRENCY_UNIT_PREFIX_RE.test(afterClose)) return true;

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
 * "$m $m", "Values $50, $80, $x$.") as plain text without desynchronizing subsequent math.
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

    const inlineMatch = findClosingInlineDollar(input, openIdx);
    if (inlineMatch) {
      const { closeIdx, rawInner, afterClose, isCurrency } = inlineMatch;
      if (!isCurrency) {
        const inner = unwrapNestedDelimiters(rawInner);
        if (inner) {
          out.push({ kind: "math", value: inner, display: false });
        }
        cursor = closeIdx + 1;
        continue;
      }

      // If closing $ also begins a currency token (e.g. "$50, $80, $x$" or "$m $m"), consume both
      // currency tokens cleanly so the closing $ does not pair up with a subsequent genuine math expression.
      const closingAmountMatch =
        afterClose.match(/^\s*\d[\d,.\u2009 ]*/) ??
        (CURRENCY_UNIT_TOKEN_RE.test(rawInner.trim())
          ? afterClose.match(CURRENCY_UNIT_PREFIX_RE)
          : null);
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

const HL_ONLY_TITLE_RE = /\(\s*HL\s+only\s*\)|^(?:Paper\s*3\b|HL\s+extension\b)/i;
const HL_ONLY_CODE_RE = /^(?:P3\.|AHL\b|g11\.H\d+|g19\.[456]\.)/i;

/**
 * True when a syllabus topic belongs exclusively to Higher Level (explicit `hl` flag,
 * `(HL only)` title, Paper 3 History, Geography HL extensions, or AHL prefix).
 */
export function isTopicHlOnly(
  topic: Pick<TopicInfo, "code" | "displayCode" | "title" | "hl">,
): boolean {
  if (topic.hl) return true;
  if (HL_ONLY_TITLE_RE.test(topic.title)) return true;
  if (HL_ONLY_CODE_RE.test(topic.code)) return true;
  if (topic.displayCode && /\bHL\b(?!\s*\/\s*SL)/i.test(topic.displayCode)) return true;
  return false;
}

export function isTopicVisibleForLevel(
  topic: Pick<TopicInfo, "code" | "displayCode" | "title" | "hl">,
  level: Level,
): boolean {
  return level === "HL" || !isTopicHlOnly(topic);
}

/** Filters saved focus topic codes to exclude HL-only topics when subject level is SL. */
export function pruneFocusTopicsForLevel(
  subject: Pick<SubjectSummary, "topics"> | undefined,
  level: Level,
  focusTopics: string[],
): string[] {
  if (!subject || focusTopics.length === 0) return focusTopics;
  const allowedCodes = new Set(
    subject.topics
      .filter((t) => isTopicVisibleForLevel(t, level))
      .map((t) => t.code),
  );
  return focusTopics.filter((code) => allowedCodes.has(code));
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (raw, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : raw;
    })
    .replace(/&#x([0-9a-f]+);/gi, (raw, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : raw;
    })
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

function buildQuillTableHtml(
  headers: string[],
  rows: string[][],
  formatCell: (cell: string) => string,
): string {
  if (headers.length === 0 && rows.length === 0) return "";
  const width = Math.max(1, headers.length, ...rows.map((r) => r.length));
  const trs: string[] = [];
  if (headers.length > 0) {
    const normHeaders = normalizeRowWidth(headers, width);
    trs.push(`<tr>${normHeaders.map((c) => `<td>${formatCell(c)}</td>`).join("")}</tr>`);
  }
  for (const row of rows) {
    const normRow = normalizeRowWidth(row, width);
    trs.push(`<tr>${normRow.map((c) => `<td>${formatCell(c)}</td>`).join("")}</tr>`);
  }
  return `<table><tbody>${trs.join("")}</tbody></table>`;
}

/** Builds clean `<table><tbody><tr><td>...</td></tr></tbody></table>` HTML with escaped cell text. */
export function buildTableHtml(headers: string[], rows: string[][]): string {
  return buildQuillTableHtml(headers, rows, escapeHtml);
}

type HtmlNode =
  | { type: "text"; value: string }
  | { type: "element"; tag: string; attrs: Record<string, string>; children: HtmlNode[] };

const VOID_HTML_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

function parseTagAttrs(rawAttrs: string): Record<string, string> {
  const attrs = Object.create(null) as Record<string, string>;
  const attrRe = /([a-zA-Z0-9_-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const m of rawAttrs.matchAll(attrRe)) {
    const key = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? "";
    attrs[key] = decodeHtmlEntities(val);
  }
  return attrs;
}

function findTagEnd(html: string, from: number): number {
  let quote: '"' | "'" | null = null;
  for (let i = from; i < html.length; i += 1) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return i;
    }
  }
  return -1;
}

function parseHtmlFragment(html: string): HtmlNode[] {
  const root: { tag: string; attrs: Record<string, string>; children: HtmlNode[] } = {
    tag: "#root",
    attrs: Object.create(null) as Record<string, string>,
    children: [],
  };
  const stack = [root];
  let pos = 0;

  while (pos < html.length) {
    const lt = html.indexOf("<", pos);
    if (lt === -1) {
      const tail = html.slice(pos);
      if (tail) stack[stack.length - 1].children.push({ type: "text", value: decodeHtmlEntities(tail) });
      break;
    }

    if (lt > pos) {
      stack[stack.length - 1].children.push({
        type: "text",
        value: decodeHtmlEntities(html.slice(pos, lt)),
      });
    }

    if (html.startsWith("<!--", lt)) {
      const endComment = html.indexOf("-->", lt + 4);
      pos = endComment === -1 ? html.length : endComment + 3;
      continue;
    }

    const gt = findTagEnd(html, lt + 1);
    if (gt === -1) {
      stack[stack.length - 1].children.push({
        type: "text",
        value: decodeHtmlEntities(html.slice(lt)),
      });
      break;
    }

    const inside = html.slice(lt + 1, gt).trim();
    pos = gt + 1;

    if (!inside) continue;

    if (inside.startsWith("/")) {
      const closeTag = inside.slice(1).trim().toLowerCase();
      for (let k = stack.length - 1; k >= 1; k -= 1) {
        if (stack[k].tag === closeTag) {
          stack.length = k;
          break;
        }
      }
      continue;
    }

    const selfClosing = inside.endsWith("/");
    const cleanInside = selfClosing ? inside.slice(0, -1).trim() : inside;
    const tagMatch = cleanInside.match(/^([a-zA-Z][a-zA-Z0-9-]*)(?:\s+([\s\S]*))?$/);
    if (!tagMatch) {
      stack[stack.length - 1].children.push({
        type: "text",
        value: decodeHtmlEntities(html.slice(lt, gt + 1)),
      });
      continue;
    }

    const tag = tagMatch[1].toLowerCase();
    if (tag === "script" || tag === "style") {
      if (!selfClosing) {
        const closeRe = new RegExp(`</${tag}\\s*>`, "i");
        const closeMatch = closeRe.exec(html.slice(pos));
        pos = closeMatch ? pos + closeMatch.index + closeMatch[0].length : html.length;
      }
      continue;
    }

    const attrs = tagMatch[2] ? parseTagAttrs(tagMatch[2]) : (Object.create(null) as Record<string, string>);
    const node: HtmlNode & { type: "element" } = { type: "element", tag, attrs, children: [] };
    stack[stack.length - 1].children.push(node);

    if (!selfClosing && !VOID_HTML_TAGS.has(tag)) {
      stack.push(node);
    }
  }

  return root.children;
}

function hasHtmlClass(node: HtmlNode, className: string): boolean {
  if (node.type !== "element") return false;
  const cls = node.attrs.class;
  if (!cls) return false;
  return cls.split(/\s+/).includes(className);
}

function wrapInlineToken(inner: string, prefix: string, suffix: string): string {
  if (!inner) return "";
  if (!inner.trim()) return inner;
  const m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!m) return `${prefix}${inner}${suffix}`;
  return `${m[1]}${prefix}${m[2]}${suffix}${m[3]}`;
}

function collectPlainText(nodes: HtmlNode[]): string {
  let out = "";
  for (const node of nodes) {
    if (node.type === "text") {
      out += node.value;
      continue;
    }
    if (node.tag === "br") {
      out += "\n";
      continue;
    }
    if (node.tag === "select" || hasHtmlClass(node, "ql-ui")) {
      continue;
    }
    out += collectPlainText(node.children);
  }
  return out;
}

function longestBacktickRun(text: string): number {
  let max = 0;
  for (const m of text.matchAll(/`+/g)) {
    if (m[0].length > max) max = m[0].length;
  }
  return max;
}

function renderInlineCode(raw: string): string {
  if (!raw) return "";
  const tickLen = longestBacktickRun(raw) + 1;
  const ticks = "`".repeat(tickLen);
  const pad = tickLen > 1 && (raw.startsWith("`") || raw.endsWith("`")) ? " " : "";
  return `${ticks}${pad}${raw}${pad}${ticks}`;
}

function renderInlineNodes(nodes: HtmlNode[]): string {
  let out = "";
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (node.type === "text") {
      out += node.value;
      continue;
    }
    if (node.tag === "select" || hasHtmlClass(node, "ql-ui")) {
      continue;
    }
    if (node.tag === "br") {
      out += "\n";
      continue;
    }
    if (node.tag === "code") {
      out += renderInlineCode(collectPlainText(node.children));
      continue;
    }
    const inner = renderInlineNodes(node.children);
    switch (node.tag) {
      case "strong":
      case "b":
        out += wrapInlineToken(inner, "**", "**");
        break;
      case "em":
      case "i":
        out += wrapInlineToken(inner, "*", "*");
        break;
      case "s":
      case "strike":
      case "del":
        out += wrapInlineToken(inner, "~~", "~~");
        break;
      case "u":
        out += wrapInlineToken(inner, "<u>", "</u>");
        break;
      case "sub":
        out += wrapInlineToken(inner, "<sub>", "</sub>");
        break;
      case "sup":
        out += wrapInlineToken(inner, "<sup>", "</sup>");
        break;
      case "p":
      case "div": {
        const trimmed = inner.trim();
        if (trimmed) {
          if (out && !out.endsWith("\n") && !out.endsWith(" ")) out += " ";
          out += trimmed;
        }
        break;
      }
      default:
        out += inner;
        break;
    }
  }
  return out;
}

function renderCodeBlockNode(node: HtmlNode & { type: "element" }): string {
  let code = "";
  if (node.tag === "pre") {
    code = collectPlainText(node.children).replace(/^\n/, "").replace(/\n$/, "");
  } else {
    const lines: string[] = [];
    for (const child of node.children) {
      if (child.type === "element" && hasHtmlClass(child, "ql-code-block")) {
        lines.push(collectPlainText(child.children).replace(/\n$/, ""));
      }
    }
    code = lines.length > 0 ? lines.join("\n") : collectPlainText(node.children).replace(/\n$/, "");
  }
  const fence = "`".repeat(Math.max(3, longestBacktickRun(code) + 1));
  return `${fence}\n${code}\n${fence}`;
}

function renderListNode(node: HtmlNode & { type: "element" }, ordered: boolean, depth = 0): string {
  const lines: string[] = [];
  let index = 1;

  for (const child of node.children) {
    if (child.type !== "element" || child.tag !== "li") continue;

    const inlineParts: HtmlNode[] = [];
    const nestedLists: Array<HtmlNode & { type: "element" }> = [];
    for (const liChild of child.children) {
      if (liChild.type === "element" && (liChild.tag === "ul" || liChild.tag === "ol")) {
        nestedLists.push(liChild);
      } else {
        inlineParts.push(liChild);
      }
    }

    const listKind = child.attrs["data-list"];
    const isOrdered =
      listKind === "ordered" ? true : listKind === "bullet" ? false : ordered;
    const itemText = renderInlineNodes(inlineParts).replace(/\s*\n\s*/g, " ").trim();

    if (itemText || nestedLists.length === 0) {
      const indent = "  ".repeat(depth);
      const bullet = isOrdered ? `${index}. ` : "- ";
      lines.push(`${indent}${bullet}${itemText}`.trimEnd());
    }
    if (isOrdered) index += 1;

    for (const nested of nestedLists) {
      const nestedOut = renderListNode(nested, nested.tag === "ol", depth + 1);
      if (nestedOut) lines.push(nestedOut);
    }
  }

  return lines.join("\n");
}

function extractTableRows(containerNodes: HtmlNode[]): string[][] {
  const rows: string[][] = [];
  for (const node of containerNodes) {
    if (node.type !== "element") continue;
    if (node.tag === "tr") {
      const cells: string[] = [];
      for (const cell of node.children) {
        if (cell.type === "element" && (cell.tag === "td" || cell.tag === "th")) {
          const cellText = renderInlineNodes(cell.children).replace(/\s*\n\s*/g, " ").trim();
          cells.push(cellText);
        }
      }
      if (cells.length > 0) rows.push(cells);
    } else if (node.tag === "thead" || node.tag === "tbody" || node.tag === "tfoot") {
      rows.push(...extractTableRows(node.children));
    }
  }
  return rows;
}

function renderTableNode(node: HtmlNode & { type: "element" }): string {
  const theadRows: string[][] = [];
  const otherRows: string[][] = [];

  for (const child of node.children) {
    if (child.type !== "element") continue;
    if (child.tag === "thead") {
      theadRows.push(...extractTableRows([child]));
    } else if (child.tag === "tbody" || child.tag === "tfoot" || child.tag === "tr") {
      otherRows.push(...extractTableRows([child]));
    }
  }

  if (theadRows.length > 0) {
    return serializeMarkdownTable(theadRows[0], [...theadRows.slice(1), ...otherRows]);
  }
  if (otherRows.length > 0) {
    return serializeMarkdownTable(otherRows[0], otherRows.slice(1));
  }
  return "";
}

const BLOCK_TAGS = new Set([
  "p",
  "div",
  "pre",
  "ul",
  "ol",
  "table",
  "blockquote",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
]);

function renderHtmlBlocks(nodes: HtmlNode[]): string[] {
  const blocks: string[] = [];
  let inlineBuf: HtmlNode[] = [];

  const flushInline = () => {
    if (inlineBuf.length === 0) return;
    const text = renderInlineNodes(inlineBuf).trim();
    inlineBuf = [];
    if (text) blocks.push(text);
  };

  for (const node of nodes) {
    if (node.type === "text" || !BLOCK_TAGS.has(node.tag)) {
      inlineBuf.push(node);
      continue;
    }

    flushInline();

    if (node.tag === "pre" || (node.tag === "div" && hasHtmlClass(node, "ql-code-block-container"))) {
      blocks.push(renderCodeBlockNode(node));
      continue;
    }
    if (node.tag === "ul") {
      const listMd = renderListNode(node, false);
      if (listMd) blocks.push(listMd);
      continue;
    }
    if (node.tag === "ol") {
      const listMd = renderListNode(node, true);
      if (listMd) blocks.push(listMd);
      continue;
    }
    if (node.tag === "table") {
      const tableMd = renderTableNode(node);
      if (tableMd) blocks.push(tableMd);
      continue;
    }

    const hasBlockChild = node.children.some(
      (child) => child.type === "element" && BLOCK_TAGS.has(child.tag),
    );
    if (node.tag === "div" && hasBlockChild) {
      blocks.push(...renderHtmlBlocks(node.children));
      continue;
    }

    const text = renderInlineNodes(node.children)
      .split("\n")
      .map((line) => line.trimEnd())
      .join("\n")
      .trim();
    if (text) blocks.push(text);
  }

  flushInline();
  return blocks;
}

/**
 * Converts Quill `getSemanticHTML()` output into clean, compact Markdown/text
 * suitable for LLM grading and persistent answer state.
 */
export function quillHtmlToStudentAnswer(html: string): string {
  if (!html || !html.trim()) return "";
  const nodes = parseHtmlFragment(html);
  const blocks = renderHtmlBlocks(nodes);
  return blocks.join("\n\n").trim();
}

function matchInlineCodeAt(text: string, pos: number): { code: string; nextPos: number } | null {
  if (text[pos] !== "`") return null;
  let tickEnd = pos;
  while (tickEnd < text.length && text[tickEnd] === "`") tickEnd += 1;
  const tickLen = tickEnd - pos;

  let j = tickEnd;
  while (j < text.length) {
    if (text[j] === "\n") return null;
    if (text[j] === "`") {
      let closeEnd = j;
      while (closeEnd < text.length && text[closeEnd] === "`") closeEnd += 1;
      if (closeEnd - j === tickLen) {
        let code = text.slice(tickEnd, j);
        if (code.length >= 2 && code.startsWith(" ") && code.endsWith(" ") && /[^ ]/.test(code)) {
          code = code.slice(1, -1);
        }
        return { code, nextPos: closeEnd };
      }
      j = closeEnd;
      continue;
    }
    j += 1;
  }
  return null;
}

const WHITELISTED_INLINE_OPEN_RE = /^<(u|sub|sup)>/i;

function findBalancedInlineTagEnd(
  text: string,
  tag: "u" | "sub" | "sup",
  afterOpenGt: number,
): { innerEnd: number; nextPos: number } | null {
  const openToken = `<${tag}>`;
  const closeToken = `</${tag}>`;
  let depth = 1;
  let j = afterOpenGt;

  while (j < text.length) {
    if (text[j] === "`") {
      const codeMatch = matchInlineCodeAt(text, j);
      if (codeMatch) {
        j = codeMatch.nextPos;
        continue;
      }
    }
    if (text[j] === "<") {
      const slice = text.slice(j, j + closeToken.length).toLowerCase();
      if (slice.startsWith(openToken)) {
        depth += 1;
        j += openToken.length;
        continue;
      }
      if (slice === closeToken) {
        depth -= 1;
        if (depth === 0) {
          return { innerEnd: j, nextPos: j + closeToken.length };
        }
        j += closeToken.length;
        continue;
      }
    }
    j += 1;
  }

  return null;
}

function findInlineMarkerClose(
  text: string,
  marker: "**" | "~~" | "*",
  afterOpen: number,
): { innerEnd: number; nextPos: number } | null {
  if (afterOpen >= text.length || /\s/.test(text[afterOpen])) return null;

  let j = afterOpen;
  while (j < text.length) {
    if (text[j] === "\n") return null;
    if (text[j] === "`") {
      const codeMatch = matchInlineCodeAt(text, j);
      if (codeMatch) {
        j = codeMatch.nextPos;
        continue;
      }
    }

    if (marker === "**" || marker === "~~") {
      const ch = marker[0];
      if (text.startsWith(marker, j)) {
        let runEnd = j + 2;
        while (runEnd < text.length && text[runEnd] === ch) runEnd += 1;
        const closeIdx = runEnd - 2;
        if (closeIdx > afterOpen && !/\s/.test(text[closeIdx - 1])) {
          return { innerEnd: closeIdx, nextPos: runEnd };
        }
        j = runEnd;
        continue;
      }
    } else if (text[j] === "*") {
      if (text[j + 1] === "*") {
        j += 2;
        continue;
      }
      if (j > afterOpen && !/\s/.test(text[j - 1])) {
        return { innerEnd: j, nextPos: j + 1 };
      }
    }

    j += 1;
  }

  return null;
}

function formatInlineMarkdownToHtml(text: string): string {
  let out = "";
  let pos = 0;

  while (pos < text.length) {
    const ch = text[pos];

    if (ch === "`") {
      const codeMatch = matchInlineCodeAt(text, pos);
      if (codeMatch) {
        out += `<code>${escapeHtml(codeMatch.code)}</code>`;
        pos = codeMatch.nextPos;
        continue;
      }
    }

    if (ch === "<") {
      const openMatch = text.slice(pos).match(WHITELISTED_INLINE_OPEN_RE);
      if (openMatch) {
        const tag = openMatch[1].toLowerCase() as "u" | "sub" | "sup";
        const afterGt = pos + openMatch[0].length;
        const balanced = findBalancedInlineTagEnd(text, tag, afterGt);
        if (balanced) {
          const innerHtml = formatInlineMarkdownToHtml(text.slice(afterGt, balanced.innerEnd));
          out += `<${tag}>${innerHtml}</${tag}>`;
          pos = balanced.nextPos;
          continue;
        }
      }
    }

    if (ch === "*" && text[pos + 1] === "*") {
      const boldClose = findInlineMarkerClose(text, "**", pos + 2);
      if (boldClose) {
        const innerHtml = formatInlineMarkdownToHtml(text.slice(pos + 2, boldClose.innerEnd));
        out += `<strong>${innerHtml}</strong>`;
        pos = boldClose.nextPos;
        continue;
      }
    }

    if (ch === "~" && text[pos + 1] === "~") {
      const strikeClose = findInlineMarkerClose(text, "~~", pos + 2);
      if (strikeClose) {
        const innerHtml = formatInlineMarkdownToHtml(text.slice(pos + 2, strikeClose.innerEnd));
        out += `<s>${innerHtml}</s>`;
        pos = strikeClose.nextPos;
        continue;
      }
    }

    if (ch === "*" && text[pos + 1] !== "*") {
      const emClose = findInlineMarkerClose(text, "*", pos + 1);
      if (emClose) {
        const innerHtml = formatInlineMarkdownToHtml(text.slice(pos + 1, emClose.innerEnd));
        out += `<em>${innerHtml}</em>`;
        pos = emClose.nextPos;
        continue;
      }
    }

    out += escapeHtml(ch);
    pos += 1;
  }

  return out;
}

interface ParsedListItem {
  indent: number;
  ordered: boolean;
  text: string;
}

function renderListItemsToHtml(items: ParsedListItem[]): string {
  if (items.length === 0) return "";
  let html = "";
  const stack: Array<{ tag: "ul" | "ol"; indent: number }> = [];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const tag: "ul" | "ol" = item.ordered ? "ol" : "ul";

    while (stack.length > 0 && item.indent < stack[stack.length - 1].indent) {
      const closed = stack.pop()!;
      html += `</li></${closed.tag}>`;
    }

    if (stack.length === 0) {
      stack.push({ tag, indent: item.indent });
      html += `<${tag}><li>${formatInlineMarkdownToHtml(item.text)}`;
    } else if (item.indent > stack[stack.length - 1].indent) {
      stack.push({ tag, indent: item.indent });
      html += `<${tag}><li>${formatInlineMarkdownToHtml(item.text)}`;
    } else if (stack[stack.length - 1].tag !== tag) {
      const closed = stack.pop()!;
      html += `</li></${closed.tag}>`;
      stack.push({ tag, indent: item.indent });
      html += `<${tag}><li>${formatInlineMarkdownToHtml(item.text)}`;
    } else {
      html += `</li><li>${formatInlineMarkdownToHtml(item.text)}`;
    }
  }

  while (stack.length > 0) {
    const closed = stack.pop()!;
    html += `</li></${closed.tag}>`;
  }

  return html;
}

const LIST_LINE_RE = /^(\s*)(?:([-*])|(\d+)\.)\s+(.*)$/;

/**
 * Converts plain text / Markdown student answers (paragraphs, inline formatting,
 * lists, fenced code blocks, and Markdown pipe tables) into safe, escaped HTML
 * for Quill `clipboard.convert` / `setContents`.
 */
export function studentAnswerToQuillHtml(raw: string): string {
  if (!raw || !raw.trim()) return "";
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block (``` or ````)
    const fenceMatch = trimmed.match(/^(`{3,})/);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const closeFenceRe = new RegExp(`^\`{${fence.length},}\\s*$`);
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !closeFenceRe.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && closeFenceRe.test(lines[i].trim())) {
        i += 1;
      }
      out.push(`<pre>${escapeHtml(codeLines.join("\n"))}</pre>`);
      continue;
    }

    // Markdown pipe table
    if (/^\|.*\|$/.test(trimmed) && i + 1 < lines.length && /^\|.*\|$/.test(lines[i + 1].trim())) {
      const tableLines: string[] = [trimmed];
      let j = i + 1;
      while (j < lines.length && /^\|.*\|$/.test(lines[j].trim())) {
        tableLines.push(lines[j].trim());
        j += 1;
      }
      const parsedTable = parseMarkdownTable(tableLines.join("\n"));
      if (parsedTable) {
        const tableHtml = buildQuillTableHtml(
          parsedTable.headers,
          parsedTable.rows,
          formatInlineMarkdownToHtml,
        );
        if (tableHtml) out.push(tableHtml);
        i = j;
        continue;
      }
    }

    // Ordered or unordered list
    const listMatch = line.match(LIST_LINE_RE);
    if (listMatch) {
      const items: ParsedListItem[] = [];
      while (i < lines.length) {
        const m = lines[i].match(LIST_LINE_RE);
        if (!m) break;
        items.push({
          indent: Math.floor(m[1].length / 2),
          ordered: Boolean(m[3]),
          text: m[4].trim(),
        });
        i += 1;
      }
      out.push(renderListItemsToHtml(items));
      continue;
    }

    // Regular paragraph lines until blank line or next block construct
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (!curTrim) break;
      if (/^`{3,}/.test(curTrim)) break;
      if (LIST_LINE_RE.test(cur)) break;
      if (
        /^\|.*\|$/.test(curTrim) &&
        i + 1 < lines.length &&
        /^\|.*\|$/.test(lines[i + 1].trim()) &&
        isPipeTableSeparator(parsePipeRow(lines[i + 1].trim()))
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    for (const pLine of paraLines) {
      out.push(`<p>${formatInlineMarkdownToHtml(pLine)}</p>`);
    }
  }

  return out.join("");
}

/**
 * Merges multi-line `$$` display-math blocks inside markscheme line arrays so
 * KaTeX receives complete display equations instead of split delimiter lines.
 */
export function mergeMarkschemeBlocks(lines: string[]): string[] {
  const merged: string[] = [];
  let inBlock = false;
  let buf: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "$$") {
      if (!inBlock) {
        inBlock = true;
        buf = ["$$"];
      } else {
        buf.push("$$");
        merged.push(buf.join("\n"));
        inBlock = false;
        buf = [];
      }
    } else if (inBlock) {
      buf.push(line);
    } else {
      merged.push(line);
    }
  }
  if (inBlock && buf.length > 0) {
    merged.push(buf.join("\n"));
  }
  return merged;
}

export interface MarkschemeBlock {
  kind: "heading" | "paragraph" | "list" | "table";
  text?: string;
  items?: string[];
  rows?: string[][];
  numericRight?: boolean;
}

const MS_BULLET_RE = /^(?:[-*•·▪◦●])\s+(.+)$/;
const MS_HEADING_RE = /^#{1,4}\s+(.+)$/;
const MS_FIN_UNIT_HEADER_RE =
  /^(?:(?:\\?\$|£|€)(?:m|bn|k|000|million|thousand)?)(?:\s+(?:\\?\$|£|€)(?:m|bn|k|000|million|thousand)?)*$/i;
const MS_FIN_STATEMENT_TITLE_RE =
  /^(?:Statement of (?:financial position|profit or loss)|Balance sheet|Income statement|Profit and loss account|Cash flow forecast)\b/i;
const MS_FIN_VALUE_ROW_RE =
  /^([A-Za-z][A-Za-z0-9 &/'’(),.:–—-]{1,65}?)\s+(\(?-?(?:\\?\$|£|€)?\d[\d,.]*\)?)$/;
const MS_FIN_SECTION_RE =
  /^(?:Non-current assets|Current assets|Fixed assets|Current liabilities|Non-current liabilities|Long-term liabilities|Equity|Financed by|Capital employed|Expenses|Operating expenses|Revenue|Cost of (?:goods )?sold|Cash inflows|Cash outflows)$/i;
const MS_FIN_TOTAL_RE =
  /^(?:Total\b|Net\b|Gross\b|Working capital\b|Profit (?:for|before)\b|Closing balance\b|Opening balance\b|Net cash flow\b)/i;
const MS_STOP_FIN_RE =
  /^(?:Award\b|N\.?B\.?\b|Note:|Accept\b|Do not accept\b|Allow\b|Max(?:imum)?\b|\[|\*\*Award\b)/i;

function tryParseFinancialRow(line: string): [string, string] | null {
  if (MS_STOP_FIN_RE.test(line) || MS_BULLET_RE.test(line)) return null;
  if (MS_FIN_SECTION_RE.test(line)) {
    return [`**${line}**`, ""];
  }
  const m = line.match(MS_FIN_VALUE_ROW_RE);
  if (!m) return null;
  const label = m[1].trim();
  const value = m[2].trim();
  // Avoid treating prose ending in a year or mark count as a balance sheet row
  if (label.length > 64 || /[.?!]/.test(label)) return null;
  if (MS_FIN_TOTAL_RE.test(label)) {
    return [`**${label}**`, `**${value}**`];
  }
  return [label, value];
}

/**
 * Structures markscheme lines into clean headings, semantic bullet lists (stripping
 * raw bullet prefixes so double bullets never occur), Markdown pipe tables, financial
 * statement tables, and plain paragraphs/rubrics.
 */
export function formatMarkschemeBlocks(lines: string[]): MarkschemeBlock[] {
  const merged = mergeMarkschemeBlocks(lines)
    .map((l) => l.trim())
    .filter(Boolean);
  const blocks: MarkschemeBlock[] = [];

  let i = 0;
  while (i < merged.length) {
    const line = merged[i];

    // 1. Markdown pipe table
    if (/^\|.*\|$/.test(line) && i + 1 < merged.length && /^\|.*\|$/.test(merged[i + 1])) {
      const tableLines: string[] = [line];
      let j = i + 1;
      while (j < merged.length && /^\|.*\|$/.test(merged[j])) {
        tableLines.push(merged[j]);
        j += 1;
      }
      const parsedRows = tableLines
        .map(parsePipeRow)
        .filter((cols) => !cols.every((c) => PIPE_SEP_RE.test(c)));
      if (parsedRows.length > 0) {
        blocks.push({ kind: "table", rows: parsedRows });
        i = j;
        continue;
      }
    }

    // 2. Financial statement title -> heading
    if (MS_FIN_STATEMENT_TITLE_RE.test(line)) {
      blocks.push({ kind: "heading", text: line });
      i += 1;
      continue;
    }

    // 3. Financial statement currency header (e.g. "\$m \$m") or 4+ consecutive financial rows
    if (MS_FIN_UNIT_HEADER_RE.test(line)) {
      const unitToken = line.split(/\s+/)[0] ?? line;
      const finRows: string[][] = [["Item", unitToken]];
      let j = i + 1;
      while (j < merged.length) {
        const parsed = tryParseFinancialRow(merged[j]);
        if (!parsed) break;
        finRows.push(parsed);
        j += 1;
      }
      if (finRows.length >= 3) {
        blocks.push({ kind: "table", rows: finRows, numericRight: true });
        i = j;
        continue;
      }
    } else if (tryParseFinancialRow(line)) {
      const finRows: string[][] = [];
      let j = i;
      let numericCount = 0;
      while (j < merged.length) {
        const parsed = tryParseFinancialRow(merged[j]);
        if (!parsed) break;
        if (parsed[1]) numericCount += 1;
        finRows.push(parsed);
        j += 1;
      }
      if (finRows.length >= 4 && numericCount >= 3) {
        blocks.push({
          kind: "table",
          rows: [["Item", "Amount"], ...finRows],
          numericRight: true,
        });
        i = j;
        continue;
      }
    }

    // 4. Markdown heading
    const headingMatch = line.match(MS_HEADING_RE);
    if (headingMatch) {
      blocks.push({ kind: "heading", text: headingMatch[1].trim() });
      i += 1;
      continue;
    }

    // 5. Consecutive bullet items -> semantic list without raw bullet prefix
    const bulletMatch = line.match(MS_BULLET_RE);
    if (bulletMatch) {
      const items: string[] = [];
      while (i < merged.length) {
        const bm = merged[i].match(MS_BULLET_RE);
        if (!bm) break;
        items.push(bm[1].trim());
        i += 1;
      }
      blocks.push({ kind: "list", items });
      continue;
    }

    // 6. Plain paragraph / rubric / equation
    blocks.push({ kind: "paragraph", text: line });
    i += 1;
  }

  return blocks;
}
