import { useMemo } from "react";
import type {
  CsGamePlayRow,
  CsTerminlePuzzle,
  DrillSummaryResponse,
  Manifest,
  TopicClarityRow,
  UserSubject,
} from "../types.ts";
import type { DailyQueueResult } from "../lib/drillPlanner.ts";
import {
  getClassificationMeta,
  getCompactTopicLabel,
  getSubjectName,
  getTopicColorTier,
  getTopicTitle,
  isTopicVisibleForLevel,
  pruneFocusTopicsForLevel,
} from "../lib/format.ts";
import {
  DAILY_PUZZLE_COUNT,
  getDailyPuzzleIndices,
  getUtcDateString,
} from "../lib/terminle.ts";

interface TodayViewProps {
  manifest: Manifest | null;
  userSubjects: UserSubject[];
  summary: DrillSummaryResponse;
  dailyQueue: DailyQueueResult;
  puzzles: CsTerminlePuzzle[];
  todayPlays: CsGamePlayRow[];
  questionsLoading: boolean;
  onStartDailyDrill: () => void;
  onStartTopicDrill: (subjectId: string, topicCode: string) => void;
  onOpenTerminle: () => void;
  onOpenTopics: () => void;
  onOpenWeakAreas?: () => void;
  onEditScope: () => void;
}

export function TodayView({
  manifest,
  userSubjects,
  summary,
  dailyQueue,
  puzzles,
  todayPlays,
  questionsLoading,
  onStartDailyDrill,
  onStartTopicDrill,
  onOpenTerminle,
  onOpenTopics,
  onOpenWeakAreas,
  onEditScope,
}: TodayViewProps) {
  const clarityMap = useMemo(
    () =>
      new Map(
        summary.topicClarity.map((t) => [`${t.subjectId}::${t.topicCode}`, t]),
      ),
    [summary.topicClarity],
  );

  // Compute live Segmented Syllabus Scope across enrolled subjects
  const scopeStats = useMemo(() => {
    let totalInSyllabus = 0;
    let inScopeCount = 0;
    let mastered = 0;
    let reviewing = 0;
    let needsWork = 0;
    let outOfScope = 0;

    if (manifest) {
      for (const us of userSubjects) {
        const subMeta = manifest.subjects.find((m) => m.id === us.subjectId);
        if (!subMeta) continue;
        const allowedTopics = subMeta.topics.filter(
          (t) => isTopicVisibleForLevel(t, us.level),
        );
        const focusSet = new Set(
          pruneFocusTopicsForLevel(subMeta, us.level, us.focusTopics ?? []),
        );
        const hasFilter = focusSet.size > 0;

        for (const topic of allowedTopics) {
          totalInSyllabus += 1;
          const active = !hasFilter || focusSet.has(topic.code);
          if (!active) {
            outOfScope += 1;
            continue;
          }
          inScopeCount += 1;
          const clarity = clarityMap.get(`${us.subjectId}::${topic.code}`);
          const tier = getTopicColorTier(clarity);
          if (tier === "mastered") mastered += 1;
          else if (tier === "needs_work") needsWork += 1;
          else reviewing += 1;
        }
      }
    }

    const total = Math.max(1, totalInSyllabus);
    return {
      totalInSyllabus,
      inScopeCount,
      mastered,
      reviewing,
      needsWork,
      outOfScope,
      pctMastered: (mastered / total) * 100,
      pctReviewing: (reviewing / total) * 100,
      pctNeeds: (needsWork / total) * 100,
      pctOut: (outOfScope / total) * 100,
    };
  }, [manifest, userSubjects, clarityMap]);

  // Top 3 Missed / Priority Topics
  const spotlightTopics = useMemo(() => {
    const missed: Array<{
      subjectId: string;
      topicCode: string;
      clarityScore: number;
      tagText: string;
    }> = [];

    const sortedClarity: TopicClarityRow[] = [...summary.topicClarity]
      .filter((t) => t.attemptsCount > 0 && t.clarityScore < 75)
      .sort((a, b) => a.clarityScore - b.clarityScore);

    for (const row of sortedClarity) {
      if (missed.length >= 3) break;
      const subMeta = manifest?.subjects.find((m) => m.id === row.subjectId);
      const userSub = userSubjects.find((u) => u.subjectId === row.subjectId);
      const topicMeta = subMeta?.topics.find((t) => t.code === row.topicCode);
      if (userSub && topicMeta && !isTopicVisibleForLevel(topicMeta, userSub.level)) {
        continue;
      }
      const gapCount = row.conceptGaps;
      const cmdCount = row.commandTermMisses;
      const tagText =
        gapCount > 0
          ? `${gapCount} ${getClassificationMeta("concept_gap").shortLabel.toLowerCase()}`
          : cmdCount > 0
            ? `${cmdCount} ${getClassificationMeta("command_term").shortLabel.toLowerCase()}`
            : `${row.carelessCount} ${getClassificationMeta("careless").shortLabel.toLowerCase()}`;
      missed.push({
        subjectId: row.subjectId,
        topicCode: row.topicCode,
        clarityScore: Math.round(row.clarityScore),
        tagText,
      });
    }

    // For brand-new accounts with no misses yet, seed up to 3 in-scope starter topics
    if (missed.length === 0 && dailyQueue.items.length > 0) {
      const seen = new Set<string>();
      for (const item of dailyQueue.items) {
        const key = `${item.question.subject}::${item.question.topic}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const c = clarityMap.get(key);
        missed.push({
          subjectId: item.question.subject,
          topicCode: item.question.topic,
          clarityScore: c ? Math.round(c.clarityScore) : 0,
          tagText: "Ready to drill",
        });
        if (missed.length >= 3) break;
      }
    }

    return missed;
  }, [summary.topicClarity, dailyQueue.items, clarityMap, manifest, userSubjects]);

  const hasCs = userSubjects.some((s) => s.subjectId === "cs");
  const utcToday = getUtcDateString();
  const dailyPuzzles = useMemo(
    () =>
      hasCs && puzzles.length > 0
        ? getDailyPuzzleIndices(puzzles.length, utcToday, DAILY_PUZZLE_COUNT).map(
            (idx) => puzzles[idx],
          )
        : [],
    [hasCs, puzzles, utcToday],
  );
  const playsByPuzzleId = new Map(todayPlays.map((p) => [p.puzzleId, p]));
  const solvedDailyCount = dailyPuzzles.filter(
    (p) => playsByPuzzleId.get(p.id)?.solved,
  ).length;
  const completedDailyCount = dailyPuzzles.filter((p) =>
    playsByPuzzleId.has(p.id),
  ).length;

  const hasMissedSection = spotlightTopics.some((t) => t.tagText !== "Ready to drill");

  return (
    <div className="home-measure">
      {/* Flush-left Header Row (Draft 3) */}
      <div className="home-header-row">
        <div>
          <h1 className="home-title">Today</h1>
          <p className="home-sub">
            {questionsLoading
              ? "Loading syllabus question bank..."
              : dailyQueue.counts.total > 0
                ? `${dailyQueue.counts.total} ${
                    dailyQueue.counts.total === 1 ? "question" : "questions"
                  } · ${dailyQueue.counts.totalMarks} ${
                    dailyQueue.counts.totalMarks === 1 ? "mark" : "marks"
                  } queued across your active scope`
                : "Queue clear — drill any topic from Topics"}
          </p>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          disabled={questionsLoading || dailyQueue.counts.total === 0}
          onClick={onStartDailyDrill}
        >
          Start Drill
        </button>
      </div>

      {/* Asymmetric Two-Column Body (Draft 3) */}
      <div className="home-grid">
        <div className="home-primary">
          <div>
            <div className="row-between" style={{ gap: 8 }}>
              <span className="micro-label">
                {hasMissedSection ? "Top missed topics" : "Priority focus topics"}
              </span>
              {onOpenWeakAreas && (
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={onOpenWeakAreas}
                >
                  Weak areas &rarr;
                </button>
              )}
            </div>

            {spotlightTopics.length === 0 ? (
              <div className="side-card" style={{ marginTop: 12 }}>
                <p className="muted" style={{ margin: 0, fontSize: "0.9rem" }}>
                  Configure your subjects in Subjects to queue topic drills.
                </p>
              </div>
            ) : (
              <div className="spotlight-list">
                {spotlightTopics.map((item) => {
                  const subName = getSubjectName(manifest, item.subjectId);
                  const compactCode = getCompactTopicLabel(
                    manifest,
                    item.subjectId,
                    item.topicCode,
                  );
                  const topicName = getTopicTitle(
                    manifest,
                    item.subjectId,
                    item.topicCode,
                  );
                  return (
                    <div
                      key={`${item.subjectId}::${item.topicCode}`}
                      className="spotlight-card"
                    >
                      <div className="spotlight-main">
                        <div className="spotlight-top">
                          <span className="spotlight-title">
                            {subName} &middot; {compactCode}
                          </span>
                          <span
                            className={
                              hasMissedSection
                                ? "spotlight-tag"
                                : "pill pill-accent"
                            }
                          >
                            {item.tagText}
                          </span>
                        </div>
                        {topicName !== item.topicCode && topicName !== compactCode && (
                          <span className="spotlight-sub" title={topicName}>
                            {topicName}
                          </span>
                        )}
                        <div className="mini-bar-row">
                          <span className="mini-track" aria-hidden="true">
                            <span
                              className="mini-fill"
                              style={{ width: `${item.clarityScore}%` }}
                            />
                          </span>
                          <span className="mini-pct">{item.clarityScore}%</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          onStartTopicDrill(item.subjectId, item.topicCode)
                        }
                      >
                        Drill
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {hasCs && (
            <button
              type="button"
              className="terminle-quiet-row"
              onClick={onOpenTerminle}
            >
              <div className="review-main">
                <span className="review-code">
                  Terminle
                  {dailyPuzzles.length > 0
                    ? ` (${solvedDailyCount}/${dailyPuzzles.length})`
                    : ""}
                </span>
                <span className="review-desc">
                  Daily Python stdout &amp; exception traces
                  {completedDailyCount > 0 &&
                  completedDailyCount < dailyPuzzles.length
                    ? ` · ${completedDailyCount} completed today`
                    : ""}
                </span>
              </div>
              <span className="review-meta">Open &rarr;</span>
            </button>
          )}
        </div>

        <aside className="home-secondary" aria-label="Syllabus scope summary">
          {/* Segmented Syllabus Scope Bar */}
          <div className="side-card">
            <div className="scope-bar-head">
              <span className="micro-label">Syllabus Scope</span>
              <span className="scope-bar-ratio">
                {scopeStats.inScopeCount}/{scopeStats.totalInSyllabus} in scope
              </span>
            </div>

            <div className="seg-track" aria-hidden="true">
              <span
                className="seg-fill seg-mastered"
                style={{ width: `${scopeStats.pctMastered}%` }}
              />
              <span
                className="seg-fill seg-reviewing"
                style={{ width: `${scopeStats.pctReviewing}%` }}
              />
              <span
                className="seg-fill seg-needs"
                style={{ width: `${scopeStats.pctNeeds}%` }}
              />
              <span
                className="seg-fill seg-out"
                style={{ width: `${scopeStats.pctOut}%` }}
              />
            </div>

            <div className="scope-legend">
              <span className="legend-item">
                <span
                  className="legend-dot"
                  style={{ background: "var(--good)" }}
                />
                Mastered {scopeStats.mastered}
              </span>
              <span className="legend-item">
                <span
                  className="legend-dot"
                  style={{ background: "var(--accent)" }}
                />
                Reviewing {scopeStats.reviewing}
              </span>
              <span className="legend-item">
                <span
                  className="legend-dot"
                  style={{ background: "var(--warn)" }}
                />
                Needs work {scopeStats.needsWork}
              </span>
              <span className="legend-item">
                <span
                  className="legend-dot"
                  style={{ background: "var(--border-strong)" }}
                />
                Out {scopeStats.outOfScope}
              </span>
            </div>

            <div className="scope-foot">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: "0 6px" }}
                onClick={onOpenTopics}
              >
                Browse topics
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: "0 6px", color: "var(--accent)" }}
                onClick={onEditScope}
              >
                Edit scope
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
