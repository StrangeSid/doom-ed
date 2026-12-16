import type {
  CsGamePlayRow,
  CsTerminlePuzzle,
  DrillSummaryResponse,
  Manifest,
  TopicClarityRow,
  UserSubject,
} from "../types.ts";
import type { DailyQueueResult } from "../lib/drillPlanner.ts";
import { getSubjectName, getTopicTitle } from "../lib/format.ts";
import { getDailyPuzzleIndex, getUtcDateString } from "../lib/terminle.ts";

interface TodayViewProps {
  manifest: Manifest | null;
  userSubjects: UserSubject[];
  summary: DrillSummaryResponse;
  dailyQueue: DailyQueueResult;
  puzzles: CsTerminlePuzzle[];
  todayPlay: CsGamePlayRow | null;
  gameStreak: number;
  questionsLoading: boolean;
  onStartDailyDrill: () => void;
  onStartTopicDrill: (subjectId: string, topicCode: string) => void;
  onOpenLearn: (subjectId: string, topicCode: string) => void;
  onOpenTerminle: () => void;
  onOpenTopicsWithFilter: (filter: "due" | "weak") => void;
}

export function TodayView({
  manifest,
  userSubjects,
  summary,
  dailyQueue,
  puzzles,
  todayPlay,
  gameStreak,
  questionsLoading,
  onStartDailyDrill,
  onStartTopicDrill,
  onOpenLearn,
  onOpenTerminle,
  onOpenTopicsWithFilter,
}: TodayViewProps) {
  const now = Date.now();
  const dailyGoal =
    userSubjects.length > 0
      ? Math.max(...userSubjects.map((s) => s.dailyGoal || 8))
      : 8;

  const dueStates = summary.questionStates.filter((s) => s.nextDueAt <= now);
  const dueConceptGaps = dueStates.filter(
    (s) => s.lastClassification === "concept_gap" || s.lastClassification === "no_clue",
  ).length;
  const dueCommandTerms = dueStates.filter(
    (s) => s.lastClassification === "command_term",
  ).length;
  const dueCareless = dueStates.filter(
    (s) => s.lastClassification === "careless",
  ).length;

  const weakestTopics: TopicClarityRow[] = [...summary.topicClarity]
    .filter((t) => t.attemptsCount > 0 && t.clarityScore < 75)
    .sort((a, b) => a.clarityScore - b.clarityScore)
    .slice(0, 4);

  const utcToday = getUtcDateString();
  const dailyPuzzle =
    puzzles.length > 0
      ? puzzles[getDailyPuzzleIndex(puzzles.length, utcToday)]
      : null;

  const progressPct = Math.min(
    100,
    Math.round((summary.stats.attemptsToday / Math.max(1, dailyGoal)) * 100),
  );

  const breakdownParts = [
    dailyQueue.counts.dueRetests > 0
      ? `${dailyQueue.counts.dueRetests} due retests`
      : null,
    dailyQueue.counts.weakTopic > 0
      ? `${dailyQueue.counts.weakTopic} weak-topic`
      : null,
    dailyQueue.counts.fresh > 0 ? `${dailyQueue.counts.fresh} new` : null,
  ].filter(Boolean);

  return (
    <div className="stack-lg">
      {/* Calm summary metrics */}
      <div className="grid-4">
        <div className="card card-sm stack-sm">
          <span className="muted" style={{ fontSize: 12.5 }}>
            Today&apos;s progress
          </span>
          <div className="stat-value">
            {summary.stats.attemptsToday}{" "}
            <span className="muted" style={{ fontSize: 15, fontWeight: 400 }}>
              / {dailyGoal}
            </span>
          </div>
          <div className="meter">
            <div className="meter-fill" style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        <div className="card card-sm stack-sm">
          <span className="muted" style={{ fontSize: 12.5 }}>
            Due retests
          </span>
          <div className="stat-value">{summary.stats.dueCount}</div>
          <span className="muted" style={{ fontSize: 12 }}>
            Scheduled for review
          </span>
        </div>

        <div className="card card-sm stack-sm">
          <span className="muted" style={{ fontSize: 12.5 }}>
            Weak topics
          </span>
          <div className="stat-value">{summary.stats.weakTopicsCount}</div>
          <span className="muted" style={{ fontSize: 12 }}>
            Clarity below 65%
          </span>
        </div>

        <div className="card card-sm stack-sm">
          <span className="muted" style={{ fontSize: 12.5 }}>
            Study streak
          </span>
          <div className="stat-value">
            {summary.stats.streakDays}{" "}
            <span className="muted" style={{ fontSize: 14, fontWeight: 400 }}>
              {summary.stats.streakDays === 1 ? "day" : "days"}
            </span>
          </div>
          <span className="muted" style={{ fontSize: 12 }}>
            Daily drill consistency
          </span>
        </div>
      </div>

      {/* Primary CTA */}
      <div className="card row-between">
        <div className="stack-sm">
          <h2 className="section-title">Today&apos;s Drill Queue</h2>
          <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>
            {questionsLoading
              ? "Loading syllabus question bank..."
              : dailyQueue.counts.total === 0
                ? "All caught up for now. Pick any topic in Topics to keep practicing."
                : breakdownParts.join(" · ")}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={questionsLoading || dailyQueue.counts.total === 0}
          onClick={onStartDailyDrill}
        >
          Start Today&apos;s Drill ({dailyQueue.counts.total})
        </button>
      </div>

      <div className="grid-2">
        {/* Due Review Queue */}
        <div className="card stack-md">
          <div className="row-between">
            <h3 className="section-title" style={{ fontSize: 15.5 }}>
              Due Review Queue
            </h3>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onOpenTopicsWithFilter("due")}
            >
              View in Topics →
            </button>
          </div>
          <div className="stack-sm">
            <div className="row-between">
              <span style={{ fontSize: 14 }}>Concept gaps &amp; no-clue</span>
              <span className="pill pill-danger mono">{dueConceptGaps}</span>
            </div>
            <div className="row-between">
              <span style={{ fontSize: 14 }}>Command term misses</span>
              <span className="pill pill-warn mono">{dueCommandTerms}</span>
            </div>
            <div className="row-between">
              <span style={{ fontSize: 14 }}>Careless slips</span>
              <span className="pill mono">{dueCareless}</span>
            </div>
          </div>
        </div>

        {/* CS Terminle Card */}
        <div className="card stack-md">
          <div className="row-between">
            <div>
              <h3 className="section-title" style={{ fontSize: 15.5 }}>
                IBDP CS Python Terminle
              </h3>
              <p className="muted" style={{ margin: "2px 0 0", fontSize: 12.5 }}>
                Trace 2027-syllabus Python output in 6 guesses
              </p>
            </div>
            <span className="pill pill-accent mono">
              Streak: {gameStreak}
            </span>
          </div>

          {dailyPuzzle ? (
            <div className="row-between" style={{ marginTop: "auto" }}>
              <div className="stack-sm" style={{ gap: 2 }}>
                <span style={{ fontSize: 13.5, fontWeight: 500 }}>
                  {dailyPuzzle.title}
                </span>
                <span className="muted mono" style={{ fontSize: 12 }}>
                  {dailyPuzzle.topicCode} · {dailyPuzzle.level} ·{" "}
                  {todayPlay
                    ? todayPlay.solved
                      ? `Solved in ${todayPlay.guessesUsed}/6`
                      : "Attempted today"
                    : "Not played today"}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onOpenTerminle}
              >
                {todayPlay ? "Review" : "Play Daily"}
              </button>
            </div>
          ) : (
            <div className="row-between">
              <span className="muted" style={{ fontSize: 13 }}>
                Daily Python code-tracing puzzle
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={onOpenTerminle}
              >
                Open CS Terminle
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Weakest Topics */}
      <div className="card stack-md">
        <div className="row-between">
          <h3 className="section-title" style={{ fontSize: 15.5 }}>
            Weakest Topics Quick-Jump
          </h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onOpenTopicsWithFilter("weak")}
          >
            All weak topics →
          </button>
        </div>

        {weakestTopics.length === 0 ? (
          <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>
            No weak topics flagged yet. Complete a drill session to track topic clarity.
          </p>
        ) : (
          <div className="stack-sm">
            {weakestTopics.map((t) => (
              <div
                key={`${t.subjectId}-${t.topicCode}`}
                className="card card-sm row-between"
              >
                <div className="stack-sm" style={{ gap: 2, minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <span className="pill">{getSubjectName(manifest, t.subjectId)}</span>
                    <span className="pill mono">{t.topicCode}</span>
                    <span className="pill pill-danger mono">
                      {Math.round(t.clarityScore)}% clarity
                    </span>
                  </div>
                  <span style={{ fontSize: 13.5, fontWeight: 500 }}>
                    {getTopicTitle(manifest, t.subjectId, t.topicCode)}
                  </span>
                </div>
                <div className="row">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onOpenLearn(t.subjectId, t.topicCode)}
                  >
                    Resources
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onStartTopicDrill(t.subjectId, t.topicCode)}
                  >
                    Drill
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
