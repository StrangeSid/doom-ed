export const DAILY_PUZZLE_COUNT = 5;
export const MAX_ATTEMPTS = 3;

export type TileState = "exact" | "present" | "absent";

export interface TerminleEvaluation {
  tiles: TileState[];
  normalizedGuess: string;
  normalizedTarget: string;
  isExactMatch: boolean;
  matchesWithCollapsedSpaces: boolean;
}

export type PythonTokenKind =
  | "keyword"
  | "builtin"
  | "string"
  | "number"
  | "comment"
  | "function"
  | "plain";

export interface PythonToken {
  kind: PythonTokenKind;
  text: string;
}

const PYTHON_KEYWORDS = new Set([
  "def",
  "class",
  "if",
  "elif",
  "else",
  "for",
  "while",
  "return",
  "import",
  "from",
  "try",
  "except",
  "True",
  "False",
  "None",
  "and",
  "or",
  "not",
  "in",
  "is",
  "lambda",
  "pass",
  "break",
  "continue",
]);

const PYTHON_BUILTINS = new Set([
  "print",
  "len",
  "range",
  "int",
  "str",
  "list",
  "dict",
  "set",
  "sorted",
  "enumerate",
  "abs",
  "min",
  "max",
]);

export function getUtcDateString(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Deterministic puzzle day number (#N) relative to 2026-01-01 UTC.
 */
export function getTerminleDayNumber(utcDateStr: string): number {
  const epochMs = Date.UTC(2026, 0, 1);
  const parsed = Date.parse(`${utcDateStr}T00:00:00Z`);
  if (Number.isNaN(parsed)) return 1;
  return Math.max(1, Math.floor((parsed - epochMs) / 86_400_000) + 1);
}

function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Deterministic daily index derived from UTC YYYY-MM-DD string using FNV-1a 32-bit hash.
 */
export function getDailyPuzzleIndex(puzzlesLen: number, utcDateStr: string): number {
  if (puzzlesLen <= 0) return 0;
  return fnv1a32(utcDateStr) % puzzlesLen;
}

/**
 * Deterministic list of distinct daily puzzle indices for a given UTC date.
 */
export function getDailyPuzzleIndices(
  puzzlesLen: number,
  utcDateStr: string,
  count = DAILY_PUZZLE_COUNT,
): number[] {
  if (puzzlesLen <= 0 || count <= 0) return [];
  const target = Math.min(count, puzzlesLen);
  const indices: number[] = [];
  const seen = new Set<number>();
  let step = 0;

  while (indices.length < target) {
    const key = step === 0 ? utcDateStr : `${utcDateStr}#${step}`;
    let idx = fnv1a32(key) % puzzlesLen;
    while (seen.has(idx)) {
      idx = (idx + 1) % puzzlesLen;
    }
    seen.add(idx);
    indices.push(idx);
    step += 1;
  }

  return indices;
}

/**
 * Daviderbb Terminle answer normalization:
 * - smart quotes & double quotes -> single quotes
 * - collapse runs of whitespace to single space & trim
 * - strip spaces adjacent to []{}(),:;
 */
export function normalizeTerminleAnswer(str: string): string {
  return str
    .replace(/\r\n/g, "\n")
    .replace(/[\u2018\u2019\u201C\u201D"]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s*([\[\]{}(),:;])\s*/g, "$1");
}

export function isTerminleMatch(guess: string, target: string): boolean {
  return normalizeTerminleAnswer(guess) === normalizeTerminleAnswer(target);
}

export function normalizeTerminleText(
  value: string,
  options?: { collapseSpaces?: boolean },
): string {
  let out = value.replace(/\r\n/g, "\n").trim();
  if (options?.collapseSpaces) {
    out = out.replace(/[ \t]+/g, " ");
  }
  return out;
}

/**
 * Wordle-accurate two-pass character evaluation handling duplicate characters cleanly.
 */
export function evaluateTerminleGuess(
  guess: string,
  target: string,
  options?: { collapseSpaces?: boolean },
): TerminleEvaluation {
  const normalizedGuess = normalizeTerminleText(guess, options);
  const normalizedTarget = normalizeTerminleText(target, options);

  const gChars = Array.from(normalizedGuess);
  const tChars = Array.from(normalizedTarget);
  const tiles: TileState[] = new Array<TileState>(gChars.length).fill("absent");
  const remainingTargetCounts = new Map<string, number>();

  // Pass 1: exact matches and tally unmatched target characters
  const maxLen = Math.max(gChars.length, tChars.length);
  for (let i = 0; i < maxLen; i += 1) {
    const gCh = gChars[i];
    const tCh = tChars[i];
    if (gCh !== undefined && tCh !== undefined && gCh === tCh) {
      tiles[i] = "exact";
    } else if (tCh !== undefined) {
      remainingTargetCounts.set(tCh, (remainingTargetCounts.get(tCh) ?? 0) + 1);
    }
  }

  // Pass 2: mark present (misplaced) using remaining target frequencies
  for (let i = 0; i < gChars.length; i += 1) {
    if (tiles[i] === "exact") continue;
    const gCh = gChars[i];
    const count = remainingTargetCounts.get(gCh) ?? 0;
    if (count > 0) {
      tiles[i] = "present";
      remainingTargetCounts.set(gCh, count - 1);
    }
  }

  const collapsedMatch =
    normalizeTerminleText(guess, { collapseSpaces: true }) ===
    normalizeTerminleText(target, { collapseSpaces: true });

  return {
    tiles,
    normalizedGuess,
    normalizedTarget,
    isExactMatch: normalizedGuess === normalizedTarget,
    matchesWithCollapsedSpaces: collapsedMatch,
  };
}

/**
 * Lightweight single-line Python tokenizer for snippet syntax highlighting.
 */
export function tokenizePythonLine(line: string): PythonToken[] {
  const tokens: PythonToken[] = [];
  let i = 0;

  const pushToken = (kind: PythonTokenKind, text: string) => {
    if (!text) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.kind === "plain" && kind === "plain") {
      prev.text += text;
    } else {
      tokens.push({ kind, text });
    }
  };

  while (i < line.length) {
    const ch = line[i];

    // Comment
    if (ch === "#") {
      pushToken("comment", line.slice(i));
      break;
    }

    // String literal (including single-char prefix like f"..." or r'...')
    const isPrefixedStr =
      (ch === "f" || ch === "r" || ch === "b" || ch === "F" || ch === "R" || ch === "B") &&
      (line[i + 1] === '"' || line[i + 1] === "'");

    if (ch === '"' || ch === "'" || isPrefixedStr) {
      const start = i;
      if (isPrefixedStr) i += 1;
      const quote = line[i];
      const isTriple = line.slice(i, i + 3) === quote.repeat(3);
      i += isTriple ? 3 : 1;

      while (i < line.length) {
        if (line[i] === "\\" && i + 1 < line.length) {
          i += 2;
          continue;
        }
        if (isTriple) {
          if (line.slice(i, i + 3) === quote.repeat(3)) {
            i += 3;
            break;
          }
          i += 1;
        } else {
          if (line[i] === quote) {
            i += 1;
            break;
          }
          i += 1;
        }
      }
      pushToken("string", line.slice(start, i));
      continue;
    }

    // Number literal
    if (
      (ch >= "0" && ch <= "9") ||
      (ch === "." && i + 1 < line.length && line[i + 1] >= "0" && line[i + 1] <= "9")
    ) {
      const match = line.slice(i).match(/^(?:0[xXoObB][0-9a-fA-F_]+|\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)/);
      if (match) {
        pushToken("number", match[0]);
        i += match[0].length;
        continue;
      }
    }

    // Identifier (keyword, builtin, function call, or plain)
    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_") {
      const match = line.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
      if (match) {
        const word = match[0];
        i += word.length;
        if (PYTHON_KEYWORDS.has(word)) {
          pushToken("keyword", word);
        } else if (PYTHON_BUILTINS.has(word)) {
          pushToken("builtin", word);
        } else if (line[i] === "(") {
          pushToken("function", word);
        } else {
          pushToken("plain", word);
        }
        continue;
      }
    }

    pushToken("plain", ch);
    i += 1;
  }

  return tokens;
}
