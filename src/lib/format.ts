import type {
  Classification,
  Difficulty,
  Manifest,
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
  kind: "heading" | "paragraph" | "list_item" | "table";
  text: string;
  rows?: string[][];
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
