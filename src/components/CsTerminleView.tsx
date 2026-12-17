import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { CsGamePlayRow, CsTerminlePuzzle } from "../types.ts";
import { submitGamePlay } from "../lib/api.ts";
import {
  DAILY_PUZZLE_COUNT,
  getDailyPuzzleIndices,
  getTerminleDayNumber,
  getUtcDateString,
  isTerminleMatch,
  MAX_ATTEMPTS,
  tokenizePythonLine,
} from "../lib/terminle.ts";

interface CsTerminleViewProps {
  puzzles: CsTerminlePuzzle[];
  todayPlays: CsGamePlayRow[];
  streak: number;
  onPlaySaved: (play: CsGamePlayRow) => void;
}

const PRACTICE_FILTERS = [
  { id: "ALL", label: "All" },
  { id: "B2", label: "B2 Programming" },
  { id: "B3", label: "B3 OOP" },
  { id: "B4", label: "B4 HL ADTs" },
  { id: "A1.2", label: "A1.2 Data/Logic" },
] as const;

export function CsTerminleView({
  puzzles,
  todayPlays,
  streak,
  onPlaySaved,
}: CsTerminleViewProps) {
  const utcToday = getUtcDateString();
  const dayNumber = getTerminleDayNumber(utcToday);

  const dailyPuzzles = useMemo(() => {
    if (puzzles.length === 0) return [];
    return getDailyPuzzleIndices(puzzles.length, utcToday, DAILY_PUZZLE_COUNT).map(
      (idx) => puzzles[idx],
    );
  }, [puzzles, utcToday]);

  const savedPlaysByPuzzleId = useMemo(() => {
    const map = new Map<string, CsGamePlayRow>();
    // todayPlays is newest-first; keep the first (latest) entry per puzzleId
    for (const play of todayPlays) {
      if (play.mode === "daily" && !map.has(play.puzzleId)) {
        map.set(play.puzzleId, play);
      }
    }
    return map;
  }, [todayPlays]);

  const [mode, setMode] = useState<"daily" | "practice">("daily");
  const [dailySlot, setDailySlot] = useState(0);
  const [initializedSlot, setInitializedSlot] = useState(false);
  const [topicFilter, setTopicFilter] = useState<string>("ALL");
  const [practiceOffset, setPracticeOffset] = useState(0);

  // Jump to the first unfinished daily puzzle when daily state initially loads
  useEffect(() => {
    if (initializedSlot || dailyPuzzles.length === 0) return;
    const firstOpen = dailyPuzzles.findIndex(
      (p) => !savedPlaysByPuzzleId.has(p.id),
    );
    setDailySlot(firstOpen >= 0 ? firstOpen : 0);
    setInitializedSlot(true);
  }, [dailyPuzzles, savedPlaysByPuzzleId, initializedSlot]);

  const practicePool = useMemo(() => {
    if (topicFilter === "ALL") return puzzles;
    return puzzles.filter((p) => p.topicCode.startsWith(topicFilter));
  }, [puzzles, topicFilter]);

  const activePuzzle =
    mode === "daily"
      ? dailyPuzzles[dailySlot] ?? null
      : practicePool.length > 0
        ? practicePool[practiceOffset % practicePool.length]
        : null;

  const [localGuessesByKey, setLocalGuessesByKey] = useState<
    Record<string, string[]>
  >({});
  const [input, setInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!activePuzzle) {
    return (
      <div className="card page-narrow">
        <p className="muted" style={{ margin: 0 }}>
          No CS Python Terminle puzzles available for this filter.
        </p>
      </div>
    );
  }

  const sessionKey =
    mode === "daily"
      ? `daily:${activePuzzle.id}`
      : `practice:${activePuzzle.id}:${practiceOffset}`;

  const savedDailyPlay =
    mode === "daily" ? savedPlaysByPuzzleId.get(activePuzzle.id) : undefined;

  const guesses = savedDailyPlay
    ? savedDailyPlay.guesses
    : localGuessesByKey[sessionKey] ?? [];

  const solved = savedDailyPlay
    ? savedDailyPlay.solved
    : guesses.some((g) => isTerminleMatch(g, activePuzzle.expectedOutput));
  const failed = !solved && guesses.length >= MAX_ATTEMPTS;
  const finished = Boolean(savedDailyPlay) || solved || failed;

  const wrongGuesses = guesses.filter(
    (g) => !isTerminleMatch(g, activePuzzle.expectedOutput),
  );
  const wrongCount = wrongGuesses.length;

  // Daily progress across all 5 snippets
  const dailySlotResults = dailyPuzzles.map((p) => {
    const saved = savedPlaysByPuzzleId.get(p.id);
    if (saved) return saved.solved ? "solved" : "failed";
    const local = localGuessesByKey[`daily:${p.id}`] ?? [];
    if (local.some((g) => isTerminleMatch(g, p.expectedOutput))) return "solved";
    if (local.length >= MAX_ATTEMPTS) return "failed";
    return "pending";
  });
  const dailyFinishedCount = dailySlotResults.filter((s) => s !== "pending").length;
  const dailySolvedCount = dailySlotResults.filter((s) => s === "solved").length;
  const allDailyDone =
    dailyPuzzles.length > 0 && dailyFinishedCount === dailyPuzzles.length;

  const shareSummary = useMemo(() => {
    const squares = dailySlotResults
      .map((r) => (r === "solved" ? "🟩" : r === "failed" ? "🟥" : "⬜"))
      .join("");
    return `Terminle #${dayNumber} · ${squares} ${dailySolvedCount}/${dailyPuzzles.length} · Streak: ${streak}`;
  }, [dayNumber, dailySlotResults, dailySolvedCount, dailyPuzzles.length, streak]);

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareSummary);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy to clipboard.");
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (finished || !input.trim()) return;
    setError(null);

    const guessText = input.trim();
    const nextGuesses = [...guesses, guessText];
    const didSolve = isTerminleMatch(guessText, activePuzzle.expectedOutput);
    const isNowFinished = didSolve || nextGuesses.length >= MAX_ATTEMPTS;

    setLocalGuessesByKey((prev) => ({
      ...prev,
      [sessionKey]: nextGuesses,
    }));
    setInput("");

    if (isNowFinished) {
      setSubmitting(true);
      try {
        const res = await submitGamePlay({
          puzzleId: activePuzzle.id,
          mode,
          topicCode: activePuzzle.topicCode,
          solved: didSolve,
          guessesUsed: nextGuesses.length,
          guesses: nextGuesses,
          playedDate: utcToday,
        });
        onPlaySaved(
          res.play ?? {
            id: `local-${activePuzzle.id}`,
            puzzleId: activePuzzle.id,
            mode,
            topicCode: activePuzzle.topicCode,
            solved: didSolve,
            guessesUsed: nextGuesses.length,
            guesses: nextGuesses,
            playedDate: utcToday,
            createdAt: Date.now(),
          },
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to save score");
      } finally {
        setSubmitting(false);
      }
    }
  };

  const codeLines = activePuzzle.code.split("\n");
  const nextPendingSlot = dailySlotResults.findIndex(
    (s, idx) => s === "pending" && idx !== dailySlot,
  );

  return (
    <div className="page-narrow stack-md">
      {/* Mode switch & topic filter */}
      <div className="card card-sm stack-sm">
        <div className="row-between">
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className={`btn btn-sm ${mode === "daily" ? "btn-primary" : ""}`}
              onClick={() => setMode("daily")}
            >
              Daily Run ({dailyPuzzles.length} snippets)
            </button>
            <button
              type="button"
              className={`btn btn-sm ${mode === "practice" ? "btn-primary" : ""}`}
              onClick={() => setMode("practice")}
            >
              Practice Mode
            </button>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <span className="pill pill-accent mono">Streak: {streak}</span>
            {mode === "practice" && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setPracticeOffset((n) => n + 1);
                  setInput("");
                  setError(null);
                }}
              >
                Next puzzle →
              </button>
            )}
          </div>
        </div>

        {mode === "practice" && (
          <div className="row" style={{ gap: 6 }}>
            {PRACTICE_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`btn btn-sm ${topicFilter === f.id ? "btn-primary" : ""}`}
                onClick={() => {
                  setTopicFilter(f.id);
                  setPracticeOffset(0);
                  setInput("");
                  setError(null);
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Terminal-inspired puzzle card */}
      <div className="card terminle-card stack-md">
        <div className="terminle-header row-between">
          <div className="row" style={{ gap: 10 }}>
            <span className="terminle-prompt mono">
              &gt; Terminle<span className="terminle-cursor" aria-hidden="true">_</span>
            </span>
            <span className="muted mono" style={{ fontSize: 12.5 }}>
              {mode === "daily"
                ? `#${dayNumber} · Puzzle ${dailySlot + 1} of ${dailyPuzzles.length}`
                : "Practice"}
            </span>
          </div>

          {mode === "daily" ? (
            <div className="row" style={{ gap: 5 }} role="group" aria-label="Daily puzzles">
              {dailyPuzzles.map((p, idx) => {
                const status = dailySlotResults[idx];
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`terminle-pip ${
                      status !== "pending" ? status : ""
                    } ${idx === dailySlot ? "current" : ""}`}
                    onClick={() => {
                      setDailySlot(idx);
                      setInput("");
                      setError(null);
                    }}
                    title={`Puzzle ${idx + 1}: ${p.title}`}
                    aria-label={`Puzzle ${idx + 1}${status !== "pending" ? ` (${status})` : ""}`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          ) : (
            <span className="pill mono">
              Try {Math.min(guesses.length + (finished ? 0 : 1), MAX_ATTEMPTS)} / {MAX_ATTEMPTS}
            </span>
          )}
        </div>

        <div className="row-between">
          <div className="row" style={{ gap: 6 }}>
            <span className="pill mono">{activePuzzle.topicCode}</span>
            <span className="pill">{activePuzzle.topicName}</span>
            <span className="pill">{activePuzzle.level}</span>
            <span className="pill">{activePuzzle.difficulty}</span>
          </div>
          <div className="row" style={{ gap: 6 }}>
            {mode === "daily" && (
              <span className="pill mono">
                Try {Math.min(guesses.length + (finished ? 0 : 1), MAX_ATTEMPTS)} / {MAX_ATTEMPTS}
              </span>
            )}
            <span className="pill mono">
              {activePuzzle.expectedKind === "error" ? "raises exception" : "stdout"}
            </span>
          </div>
        </div>

        <h3 style={{ margin: 0, fontSize: 16 }}>{activePuzzle.title}</h3>

        {/* Syntax-highlighted Python code block */}
        <div className="code-block" role="region" aria-label="Python snippet">
          {codeLines.map((line, i) => {
            const tokens = tokenizePythonLine(line);
            return (
              <div key={i} className="code-line">
                <span className="code-ln">{i + 1}</span>
                <span style={{ whiteSpace: "pre" }}>
                  {tokens.map((tok, tIdx) =>
                    tok.kind === "plain" ? (
                      tok.text
                    ) : (
                      <span key={tIdx} className={`py-${tok.kind}`}>
                        {tok.text}
                      </span>
                    ),
                  )}
                </span>
              </div>
            );
          })}
        </div>

        {activePuzzle.stdin && (
          <div className="row">
            <span className="pill mono">stdin: {activePuzzle.stdin}</span>
          </div>
        )}

        {/* Wrong-guess log */}
        {wrongGuesses.length > 0 && (
          <div className="terminle-log stack-sm" aria-label="Wrong guesses">
            {wrongGuesses.map((g, i) => (
              <div key={i} className="terminle-log-item mono">
                <span className="terminle-x">✗</span>
                <span>{g}</span>
              </div>
            ))}
          </div>
        )}

        {/* Progressive hints after try 1 and try 2 */}
        {!solved && wrongCount >= 1 && (
          <div className="banner stack-sm">
            <div style={{ fontSize: 13 }}>
              <strong>Hint 1 (format):</strong>{" "}
              {activePuzzle.expectedKind === "error"
                ? "Expecting a Python exception class name (e.g. ValueError, KeyError, IndexError)."
                : `Expecting ${activePuzzle.expectedOutput.length} characters (${activePuzzle.expectedOutput.startsWith("[") ? "Python list repr" : activePuzzle.expectedOutput.includes(" ") ? "space-separated values" : "single value"}).`}
            </div>
            {wrongCount >= 2 && activePuzzle.hints.length > 0 && (
              <div style={{ fontSize: 13 }}>
                <strong>Hint 2 (trace):</strong>{" "}
                {activePuzzle.hints[Math.min(wrongCount - 2, activePuzzle.hints.length - 1)]}
              </div>
            )}
          </div>
        )}

        {error && <div className="banner banner-error">{error}</div>}

        {/* Guess input */}
        {!finished && (
          <form className="row" onSubmit={handleSubmit}>
            <input
              id="terminle-guess"
              name="terminleGuess"
              className="input mono"
              style={{ flex: 1 }}
              type="text"
              autoComplete="off"
              placeholder="Predict exact stdout or exception, e.g. [2, 4] or ValueError"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={submitting}
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || !input.trim()}
            >
              Submit ({guesses.length}/{MAX_ATTEMPTS})
            </button>
          </form>
        )}

        {/* Reveal on solve or fail */}
        {finished && (
          <div className={`banner ${solved ? "banner-ok" : "banner-error"} stack-sm`}>
            <div className="row-between">
              <div>
                <strong>
                  {solved
                    ? `✓ Solved in ${guesses.length} / ${MAX_ATTEMPTS}!`
                    : "✗ Out of tries."}
                </strong>{" "}
                Expected output:{" "}
                <code className="mono">{activePuzzle.expectedOutput}</code>
              </div>
              {mode === "daily" && nextPendingSlot >= 0 && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setDailySlot(nextPendingSlot);
                    setInput("");
                    setError(null);
                  }}
                >
                  Next snippet →
                </button>
              )}
            </div>
            <div style={{ whiteSpace: "pre-wrap", color: "var(--ink)" }}>
              {activePuzzle.explanation}
            </div>
          </div>
        )}

        {/* Daily Share Summary once all 5 daily snippets are done */}
        {mode === "daily" && allDailyDone && (
          <div className="card card-sm row-between" style={{ background: "var(--surface-subtle)" }}>
            <div className="stack-sm" style={{ gap: 2 }}>
              <span style={{ fontWeight: 600, fontSize: 13.5 }}>
                Daily Terminle Complete
              </span>
              <span className="mono" style={{ fontSize: 12.5 }}>
                {shareSummary}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleCopyShare}
            >
              {copied ? "Copied!" : "Copy Share Summary"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
