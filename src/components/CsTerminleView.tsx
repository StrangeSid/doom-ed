import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { CsGamePlayRow, CsTerminlePuzzle } from "../types.ts";
import { submitGamePlay } from "../lib/api.ts";
import {
  DAILY_PUZZLE_COUNT,
  getDailyPuzzleIndices,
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

  const dailyPuzzles = useMemo(() => {
    if (puzzles.length === 0) return [];
    return getDailyPuzzleIndices(puzzles.length, utcToday, DAILY_PUZZLE_COUNT).map(
      (idx) => puzzles[idx],
    );
  }, [puzzles, utcToday]);

  const savedPlaysByPuzzleId = useMemo(() => {
    const map = new Map<string, CsGamePlayRow>();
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
  const [revealedHintsByKey, setRevealedHintsByKey] = useState<
    Record<string, number>
  >({});
  const [input, setInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!activePuzzle) {
    return (
      <div className="terminle-measure">
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            No Terminle traces available for this filter.
          </p>
        </div>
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

  const wrongCount = guesses.filter(
    (g) => !isTerminleMatch(g, activePuzzle.expectedOutput),
  ).length;
  const manualHints = revealedHintsByKey[sessionKey] ?? 0;
  const visibleHintsCount = Math.min(
    3,
    Math.max(wrongCount, manualHints),
  );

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

  const shareSummary = useMemo(() => {
    const squares = dailySlotResults
      .map((r) => (r === "solved" ? "🟩" : r === "failed" ? "🟥" : "⬜"))
      .join("");
    return `Terminle · ${squares} (${dailySolvedCount}/${dailyPuzzles.length}) · Streak ${streak}d`;
  }, [dailySlotResults, dailySolvedCount, dailyPuzzles.length, streak]);

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareSummary);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy summary to clipboard.");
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

  const hintMessages: string[] = [
    activePuzzle.expectedKind === "error"
      ? "Expecting a Python exception class name (e.g. ValueError, KeyError, IndexError)."
      : `Expecting ${activePuzzle.expectedOutput.length} characters (${
          activePuzzle.expectedOutput.startsWith("[")
            ? "Python list repr"
            : activePuzzle.expectedOutput.includes(" ")
              ? "space-separated stdout"
              : "single output value"
        }).`,
    ...(activePuzzle.hints ?? []),
  ];

  return (
    <div className="terminle-measure stack-lg">
      {/* Header matching original clean Terminle (no question numbers) */}
      <div className="home-header-row">
        <div>
          <span className="micro-label">Python Output Trace</span>
          <h1 className="home-title" style={{ marginTop: 4 }}>
            Terminle
          </h1>
          <p className="home-sub">
            Predict exact stdout or Python exception in 3 tries.
          </p>
        </div>

        <div className="row" style={{ gap: 8 }}>
          <button
            type="button"
            className={`btn btn-sm ${mode === "daily" ? "btn-primary" : ""}`}
            onClick={() => {
              setMode("daily");
              setInput("");
              setError(null);
            }}
          >
            Daily
          </button>
          <button
            type="button"
            className={`btn btn-sm ${mode === "practice" ? "btn-primary" : ""}`}
            onClick={() => {
              setMode("practice");
              setInput("");
              setError(null);
            }}
          >
            Practice
          </button>
          {dailyFinishedCount > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleCopyShare}
            >
              {copied ? "Copied" : "Copy summary"}
            </button>
          )}
        </div>
      </div>

      {/* Mode sub-controls: unnumbered daily dots or Practice topic filter */}
      {mode === "daily" ? (
        <div className="row-between">
          <div
            className="terminle-pips-row"
            role="group"
            aria-label="Daily Terminle challenges"
          >
            {dailyPuzzles.map((p, idx) => {
              const status = dailySlotResults[idx];
              const isCurrent = idx === dailySlot;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`pip-btn ${status !== "pending" ? status : ""}`}
                  aria-current={isCurrent ? "true" : undefined}
                  aria-label={`${p.topicCode} ${p.title} (${status})`}
                  title={`${p.topicCode} · ${p.title}`}
                  onClick={() => {
                    setDailySlot(idx);
                    setInput("");
                    setError(null);
                  }}
                >
                  {status === "solved" ? (
                    <svg
                      className="ico"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      aria-hidden="true"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  ) : status === "failed" ? (
                    <svg
                      className="ico"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      aria-hidden="true"
                    >
                      <path d="M18 6 6 18M6 6l12 12" />
                    </svg>
                  ) : (
                    <span className="pip-dot" aria-hidden="true" />
                  )}
                  <span className="mono">{p.topicCode}</span>
                </button>
              );
            })}
          </div>
          <span className="muted mono" style={{ fontSize: 12.5 }}>
            {dailySolvedCount}/{dailyPuzzles.length} solved today
          </span>
        </div>
      ) : (
        <div className="row-between">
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
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setPracticeOffset((n) => n + 1);
              setInput("");
              setError(null);
            }}
          >
            Next trace &rarr;
          </button>
        </div>
      )}

      {/* Two-Column Split Workspace */}
      <div className="terminle-split">
        <div className="stack-sm">
          <div className="row-between">
            <span className="mono muted" style={{ fontSize: 12.5 }}>
              &gt; Terminle &middot; {activePuzzle.topicCode} &middot;{" "}
              {activePuzzle.topicName}
            </span>
            <span className="pill mono">
              {activePuzzle.expectedKind === "error" ? "exception" : "stdout"}
            </span>
          </div>

          <h2 style={{ margin: 0, fontSize: "1.02rem", fontWeight: 650 }}>
            {activePuzzle.title}
          </h2>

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

          <div className="row-between" style={{ marginTop: 4 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: "0 6px" }}
              disabled={finished || visibleHintsCount >= hintMessages.length}
              onClick={() =>
                setRevealedHintsByKey((prev) => ({
                  ...prev,
                  [sessionKey]: Math.min(
                    hintMessages.length,
                    visibleHintsCount + 1,
                  ),
                }))
              }
            >
              Reveal Hint ({visibleHintsCount}/{hintMessages.length})
            </button>
            <span className="muted" style={{ fontSize: 12 }}>
              Quotes &amp; spacing normalized
            </span>
          </div>

          {visibleHintsCount > 0 && (
            <div className="banner stack-sm">
              {hintMessages.slice(0, visibleHintsCount).map((hint, idx) => (
                <div key={idx} style={{ fontSize: 13 }}>
                  <strong>Hint:</strong> {hint}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="stack-md">
          <div className="row-between">
            <span className="micro-label">Trace attempts</span>
            <span className="muted mono" style={{ fontSize: 12.5 }}>
              {Math.max(0, MAX_ATTEMPTS - guesses.length)} left
            </span>
          </div>

          <div className="tries-list">
            {Array.from({ length: MAX_ATTEMPTS }).map((_, slotIdx) => {
              const val = guesses[slotIdx];
              const isHit =
                val !== undefined &&
                isTerminleMatch(val, activePuzzle.expectedOutput);
              const isMiss = val !== undefined && !isHit;
              return (
                <div
                  key={slotIdx}
                  className={`try-slot ${isHit ? "hit" : isMiss ? "miss" : ""}`}
                >
                  <span>{val !== undefined ? val : `Try ${slotIdx + 1}`}</span>
                  <span>
                    {isHit ? "Exact match" : isMiss ? "Mismatch" : "Empty"}
                  </span>
                </div>
              );
            })}
          </div>

          {error && <div className="banner banner-error">{error}</div>}

          {!finished && (
            <form className="row" style={{ gap: 8 }} onSubmit={handleSubmit}>
              <input
                id="terminle-guess"
                name="terminleGuess"
                className="input mono"
                style={{ flex: 1, minWidth: 180 }}
                type="text"
                autoComplete="off"
                placeholder="Exact stdout or Exception"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={submitting}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting || !input.trim()}
              >
                Check
              </button>
            </form>
          )}

          {finished && (
            <div
              className={`banner ${solved ? "banner-ok" : "banner-error"} stack-sm`}
            >
              <div className="row-between">
                <div>
                  <strong>{solved ? "Solved" : "Out of tries"}</strong> &middot;
                  Output: <code className="mono">{activePuzzle.expectedOutput}</code>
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
                    Next &rarr;
                  </button>
                )}
              </div>
              <div style={{ whiteSpace: "pre-wrap", color: "var(--ink)" }}>
                {activePuzzle.explanation}
              </div>
            </div>
          )}

          <div className="share-box">{shareSummary}</div>
        </div>
      </div>
    </div>
  );
}
