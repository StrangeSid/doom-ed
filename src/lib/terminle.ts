export const MAX_ATTEMPTS = 6;

export type TileState = "exact" | "present" | "absent";

export interface TerminleEvaluation {
  tiles: TileState[];
  normalizedGuess: string;
  normalizedTarget: string;
  isExactMatch: boolean;
  matchesWithCollapsedSpaces: boolean;
}

export function getUtcDateString(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Deterministic daily index derived from UTC YYYY-MM-DD string using FNV-1a 32-bit hash.
 */
export function getDailyPuzzleIndex(puzzlesLen: number, utcDateStr: string): number {
  if (puzzlesLen <= 0) return 0;
  let hash = 0x811c9dc5;
  for (let i = 0; i < utcDateStr.length; i += 1) {
    hash ^= utcDateStr.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % puzzlesLen;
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
