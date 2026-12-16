import { useMemo, useState, type FormEvent } from "react";
import type { CsGamePlayRow, CsTerminlePuzzle } from "../types.ts";
import { submitGamePlay } from "../lib/api.ts";
import {
  evaluateTerminleGuess,
  getDailyPuzzleIndex,
  getUtcDateString,
  MAX_ATTEMPTS,
} from "../lib/terminle.ts";

interface CsTerminleViewProps {
  puzzles: CsTerminlePuzzle[];
  todayPlay: CsGamePlayRow | null;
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
  todayPlay,
  streak,
  onPlaySaved,
}: CsTerminleViewProps) {
  const utcToday = getUtcDateString();
  const dailyPuzzle = useMemo(() => {
    if (puzzles.length === 0) return null;
    return puzzles[getDailyPuzzleIndex(puzzles.length, utcToday)];
  }, [puzzles, utcToday]);

  const [mode, setMode] = useState<"daily" | "practice">("daily");
  const [topicFilter, setTopicFilter] = useState<string>("ALL");
  const [practiceOffset, setPracticeOffset] = useState(0);

  const practicePool = useMemo(() => {
    if (topicFilter === "ALL") return puzzles;
    return puzzles.filter((p) => p.topicCode.startsWith(topicFilter));
  }, [puzzles, topicFilter]);

  const activePuzzle =
    mode === "daily"
      ? dailyPuzzle
      : practicePool.length > 0
        ? practicePool[practiceOffset % practicePool.length]
        : null;

  // Local guess history per puzzle session (initialized from todayPlay if in daily mode)
  const [localGuessesByPuzzle, setLocalGuessesByPuzzle] = useState<
    Record<string, string[]>
  >({});
  const [input, setInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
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

  const savedDailyGuesses =
    mode === "daily" && todayPlay?.puzzleId === activePuzzle.id
      ? todayPlay.guesses
      : null;

  const guesses = savedDailyGuesses ?? localGuessesByPuzzle[activePuzzle.id] ?? [];
  const evaluations = guesses.map((g) =>
    evaluateTerminleGuess(g, activePuzzle.expectedOutput),
  );
  const solved = evaluations.some((ev) => ev.isExactMatch);
  const failed = !solved && guesses.length >= MAX_ATTEMPTS;
  const finished = solved || failed;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (finished || !input.trim()) return;
    setError(null);

    const nextGuesses = [...guesses, input.trim()];
    const ev = evaluateTerminleGuess(input.trim(), activePuzzle.expectedOutput);
    const didSolve = ev.isExactMatch;
    const isNowFinished = didSolve || nextGuesses.length >= MAX_ATTEMPTS;

    setLocalGuessesByPuzzle((prev) => ({
      ...prev,
      [activePuzzle.id]: nextGuesses,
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
  const wrongCount = evaluations.filter((ev) => !ev.isExactMatch).length;

  return (
    <div className="page-narrow stack-md">
      <div className="row-between">
        <div>
          <h2 className="section-title">IBDP CS Python Terminle</h2>
          <p className="muted" style={{ margin: "2px 0 0", fontSize: 13 }}>
            2027 syllabus code tracing · predict exact stdout or exception in 6 guesses
          </p>
        </div>
        <span className="pill pill-accent mono">Daily streak: {streak}</span>
      </div>

      {/* Mode switch & topic filter */}
      <div className="card card-sm stack-sm">
        <div className="row-between">
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className={`btn btn-sm ${mode === "daily" ? "btn-primary" : ""}`}
              onClick={() => setMode("daily")}
            >
              Daily Puzzle ({utcToday})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${mode === "practice" ? "btn-primary" : ""}`}
              onClick={() => setMode("practice")}
            >
              Practice Mode
            </button>
          </div>
          {mode === "practice" && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setPracticeOffset((n) => n + 1)}
            >
              Next puzzle →
            </button>
          )}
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
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Puzzle card */}
      <div className="card stack-md">
        <div className="row-between">
          <div className="row" style={{ gap: 6 }}>
            <span className="pill mono">{activePuzzle.topicCode}</span>
            <span className="pill">{activePuzzle.topicName}</span>
            <span className="pill">{activePuzzle.level}</span>
            <span className="pill">{activePuzzle.difficulty}</span>
          </div>
          <span className="pill mono">
            {activePuzzle.expectedKind === "error" ? "raises exception" : "stdout"}
          </span>
        </div>

        <h3 style={{ margin: 0, fontSize: 16 }}>{activePuzzle.title}</h3>

        <div className="code-block" role="region" aria-label="Python snippet">
          {codeLines.map((line, i) => (
            <div key={i} className="code-line">
              <span className="code-ln">{i + 1}</span>
              <span style={{ whiteSpace: "pre" }}>{line}</span>
            </div>
          ))}
        </div>

        {activePuzzle.stdin && (
          <div className="row">
            <span className="pill mono">stdin: {activePuzzle.stdin}</span>
          </div>
        )}

        {/* Progressive hints */}
        {wrongCount >= 2 && (
          <div className="banner stack-sm">
            <div style={{ fontSize: 13 }}>
              <strong>Hint 1 (format):</strong>{" "}
              {activePuzzle.expectedKind === "error"
                ? "Expecting a Python exception class name (e.g. ValueError, KeyError, IndexError)."
                : `Expecting ${activePuzzle.expectedOutput.length} characters (${activePuzzle.expectedOutput.startsWith("[") ? "Python list repr" : activePuzzle.expectedOutput.includes(" ") ? "space-separated values" : "single value"}).`}
            </div>
            {wrongCount >= 3 && activePuzzle.hints.length > 0 && (
              <div style={{ fontSize: 13 }}>
                <strong>Hint 2 (trace):</strong>{" "}
                {activePuzzle.hints[Math.min(wrongCount - 3, activePuzzle.hints.length - 1)]}
              </div>
            )}
          </div>
        )}

        {error && <div className="banner banner-error">{error}</div>}

        {/* Tile grid */}
        <div className="terminle-rows">
          {evaluations.map((ev, rowIdx) => (
            <div key={rowIdx} className="terminle-row">
              {Array.from(ev.normalizedGuess).map((ch, colIdx) => (
                <span
                  key={colIdx}
                  className={`tile tile-${ev.tiles[colIdx] ?? "absent"}`}
                >
                  {ch === " " ? "␣" : ch}
                </span>
              ))}
              {!ev.isExactMatch && ev.matchesWithCollapsedSpaces && (
                <span className="pill pill-warn" style={{ alignSelf: "center" }}>
                  check spacing
                </span>
              )}
            </div>
          ))}
        </div>

        {/* Guess input */}
        {!finished && (
          <form className="row" onSubmit={handleSubmit}>
            <input
              className="input mono"
              style={{ flex: 1 }}
              type="text"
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
            <div>
              <strong>
                {solved
                  ? `Solved in ${guesses.length} / ${MAX_ATTEMPTS}!`
                  : "Out of guesses."}
              </strong>{" "}
              Expected output:{" "}
              <code className="mono">{activePuzzle.expectedOutput}</code>
            </div>
            <div style={{ whiteSpace: "pre-wrap", color: "var(--ink)" }}>
              {activePuzzle.explanation}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
