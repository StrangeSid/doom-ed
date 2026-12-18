import { useMemo, useState } from "react";
import type {
  Classification,
  Manifest,
  QuestionRecord,
  QuestionStateRow,
  UserSubject,
} from "../types.ts";
import {
  buildWeakAreaItems,
  filterAndSortWeakAreas,
  summarizeWeakAreas,
  type WeakAreaFilter,
  type WeakAreaItem,
  type WeakAreaSort,
} from "../lib/weakAreas.ts";
import {
  getClassificationMeta,
  getSubjectName,
  mergeMarkschemeBlocks,
} from "../lib/format.ts";
import { MathText } from "./MathText.tsx";

interface WeakAreasViewProps {
  manifest: Manifest | null;
  userSubjects: UserSubject[];
  questions: QuestionRecord[];
  questionStates: QuestionStateRow[];
  questionsLoading: boolean;
  onPracticeWeakAreas: (items: WeakAreaItem[], title: string) => void;
  onOpenLearn: (subjectId: string, topicCode: string) => void;
  onGoToDrill: () => void;
}

const CLASSIFICATION_BADGE_CLASS: Record<Classification, string> = {
  no_clue: "pill pill-danger",
  concept_gap: "pill pill-warn",
  command_term: "pill pill-accent",
  careless: "pill weak-pill-careless",
  got_it: "pill pill-ok",
};

function getWeakAreaClassificationBadge(cls: Classification): {
  label: string;
  pillClass: string;
} {
  return {
    label: cls === "got_it" ? "Recovered" : getClassificationMeta(cls).shortLabel,
    pillClass: CLASSIFICATION_BADGE_CLASS[cls],
  };
}

const SORT_OPTIONS: Array<{ value: WeakAreaSort; label: string }> = [
  { value: "priority", label: "Priority" },
  { value: "most_missed", label: "Most missed" },
  { value: "recent", label: "Recent" },
  { value: "topic", label: "By topic" },
];

export function WeakAreasView({
  manifest,
  userSubjects,
  questions,
  questionStates,
  questionsLoading,
  onPracticeWeakAreas,
  onOpenLearn,
  onGoToDrill,
}: WeakAreasViewProps) {
  const [filter, setFilter] = useState<WeakAreaFilter>("active");
  const [subjectId, setSubjectId] = useState<string>("all");
  const [search, setSearch] = useState<string>("");
  const [sort, setSort] = useState<WeakAreaSort>("priority");
  const [expandedMs, setExpandedMs] = useState<Record<string, boolean>>({});

  const allItems = useMemo(
    () =>
      buildWeakAreaItems({
        questionStates,
        questions,
        manifest,
      }),
    [questionStates, questions, manifest],
  );

  const summary = useMemo(() => summarizeWeakAreas(allItems), [allItems]);

  const subjectOptions = useMemo(() => {
    const map = new Map<string, string>();
    if (manifest) {
      const enrolledIds = new Set(userSubjects.map((u) => u.subjectId));
      const list =
        enrolledIds.size > 0
          ? manifest.subjects.filter((s) => enrolledIds.has(s.id))
          : manifest.subjects;
      for (const s of list) {
        map.set(s.id, s.name);
      }
    } else {
      for (const u of userSubjects) {
        map.set(u.subjectId, getSubjectName(null, u.subjectId));
      }
    }
    for (const item of allItems) {
      if (!map.has(item.subjectId)) {
        map.set(item.subjectId, item.subjectName);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [manifest, userSubjects, allItems]);

  const effectiveSubjectId =
    subjectId === "all" || subjectOptions.some((s) => s.id === subjectId)
      ? subjectId
      : "all";

  const hasActiveFilters =
    filter !== "active" ||
    effectiveSubjectId !== "all" ||
    search.trim() !== "";

  const filteredItems = useMemo(
    () =>
      filterAndSortWeakAreas(allItems, {
        filter,
        subjectId: effectiveSubjectId,
        search,
        sort,
      }),
    [allItems, filter, effectiveSubjectId, search, sort],
  );

  const drillableItems = useMemo(
    () => filteredItems.filter((item) => item.question !== null),
    [filteredItems],
  );

  const hasUnloadedPrompts =
    questionsLoading &&
    questionStates.length > 0 &&
    allItems.some((item) => item.question === null);

  const filterPills: Array<{ id: WeakAreaFilter; label: string }> = [
    { id: "active", label: `Active (${summary.activeTotal})` },
    {
      id: "no_clue",
      label: `${getClassificationMeta("no_clue").shortLabel} (${summary.byClassification.no_clue})`,
    },
    {
      id: "concept_gap",
      label: `${getClassificationMeta("concept_gap").shortLabel} (${summary.byClassification.concept_gap})`,
    },
    {
      id: "command_term",
      label: `${getClassificationMeta("command_term").shortLabel} (${summary.byClassification.command_term})`,
    },
    {
      id: "careless",
      label: `${getClassificationMeta("careless").shortLabel} (${summary.byClassification.careless})`,
    },
    { id: "recovered", label: `Recovered (${summary.recoveredTotal})` },
  ];

  const resetFilters = () => {
    setFilter("active");
    setSubjectId("all");
    setSearch("");
  };

  const toggleMs = (questionId: string) => {
    setExpandedMs((prev) => ({
      ...prev,
      [questionId]: !prev[questionId],
    }));
  };

  return (
    <div className="weak-areas-measure stack-md">
      <div className="home-header-row" style={{ paddingBottom: 16 }}>
        <div>
          <h1 className="home-title">Weak Areas</h1>
          <p className="home-sub">
            Specific prompts and skills from questions you tagged as{" "}
            {getClassificationMeta("no_clue").label},{" "}
            {getClassificationMeta("concept_gap").label},{" "}
            {getClassificationMeta("command_term").label}, or{" "}
            {getClassificationMeta("careless").label}.
          </p>
        </div>

        {drillableItems.length > 0 && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              onPracticeWeakAreas(drillableItems, "Weak Areas Drill")
            }
          >
            Drill Weak Areas ({drillableItems.length})
          </button>
        )}
      </div>

      {allItems.length > 0 && (
        <div className="card card-sm weak-summary-strip stack-sm">
          <div className="weak-summary-top">
            <div
              className="weak-filter-pills"
              role="group"
              aria-label="Filter weak areas by classification"
            >
              {filterPills.map((pill) => {
                const selected = filter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    className={`weak-filter-pill ${selected ? "active" : ""}`}
                    aria-pressed={selected}
                    onClick={() => setFilter(pill.id)}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            {summary.dueCount > 0 && (
              <span className="pill weak-due-summary">
                {summary.dueCount} due now
              </span>
            )}
          </div>

          <div className="weak-controls-row">
            <select
              id="weak-subject-filter"
              name="weakSubjectFilter"
              className="select"
              aria-label="Filter by subject"
              value={effectiveSubjectId}
              onChange={(e) => setSubjectId(e.target.value)}
            >
              <option value="all">All subjects</option>
              {subjectOptions.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </select>

            <input
              id="weak-areas-search"
              name="weakAreasSearch"
              className="input"
              type="search"
              aria-label="Search weak areas"
              placeholder="Search prompt, command term, or topic..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />

            <select
              id="weak-areas-sort"
              name="weakAreasSort"
              className="select"
              aria-label="Sort weak areas"
              value={sort}
              onChange={(e) => setSort(e.target.value as WeakAreaSort)}
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {hasUnloadedPrompts && (
        <div className="banner weak-loading-note" role="status">
          Loading question prompts and markscheme details...
        </div>
      )}

      {allItems.length === 0 ? (
        <div className="card weak-empty-card stack-sm">
          <h2 className="section-title">No weak areas logged yet</h2>
          <p className="muted" style={{ margin: 0 }}>
            When you check an answer in Drill and tag it as{" "}
            {getClassificationMeta("no_clue").label},{" "}
            {getClassificationMeta("concept_gap").label},{" "}
            {getClassificationMeta("command_term").label}, or{" "}
            {getClassificationMeta("careless").label}, the exact question prompt
            and skills will appear here for targeted practice.
          </p>
          <div style={{ marginTop: 4 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onGoToDrill}
            >
              Go to Drill
            </button>
          </div>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="card weak-empty-card stack-sm">
          <p className="muted" style={{ margin: 0 }}>
            {filter === "active" &&
            summary.activeTotal === 0 &&
            summary.recoveredTotal > 0 &&
            effectiveSubjectId === "all" &&
            !search.trim()
              ? `No active weak areas right now — you have ${summary.recoveredTotal} recovered ${
                  summary.recoveredTotal === 1 ? "item" : "items"
                }.`
              : "No weak areas match the current filter or search."}
          </p>
          <div className="row" style={{ gap: 8 }}>
            {hasActiveFilters && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={resetFilters}
              >
                Reset filters
              </button>
            )}
            {filter === "active" &&
              summary.activeTotal === 0 &&
              summary.recoveredTotal > 0 && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setFilter("recovered")}
                >
                  View Recovered ({summary.recoveredTotal})
                </button>
              )}
          </div>
        </div>
      ) : (
        <div className="weak-area-list">
          {filteredItems.map((item) => {
            const clsMeta = getWeakAreaClassificationBadge(
              item.state.lastClassification,
            );
            const hasAssets = Boolean(item.question?.assets?.length);
            const showTopicTitle =
              item.topicTitle &&
              item.topicTitle !== item.topicCode &&
              item.topicTitle !== item.compactTopic;
            const totalMarks =
              item.question && item.question.total > 0
                ? item.question.total
                : item.focus.parts.length === 1 &&
                    item.focus.parts[0].marks !== null &&
                    item.focus.parts[0].marks > 0
                  ? item.focus.parts[0].marks
                  : null;
            const partsWithMs = item.focus.parts
              .filter((p) => p.markschemeLines.some((l) => l.trim().length > 0))
              .map((p) => ({
                label: p.label,
                lines: mergeMarkschemeBlocks(p.markschemeLines).filter(
                  (l) => l.trim().length > 0,
                ),
              }))
              .filter((p) => p.lines.length > 0);
            const hasMarkscheme = partsWithMs.length > 0;
            const isMsOpen = Boolean(expandedMs[item.state.questionId]);
            const msPreviewId = `weak-ms-${item.state.questionId}`;

            return (
              <article
                key={item.state.questionId}
                className={`weak-area-card cls-${item.state.lastClassification}`}
              >
                <div className="weak-card-meta">
                  <div className="weak-card-meta-left">
                    <span className="weak-topic-crumb">
                      {item.subjectName} &middot; {item.compactTopic}
                    </span>
                    {showTopicTitle && (
                      <span
                        className="weak-topic-title muted"
                        title={item.topicTitle}
                      >
                        {item.topicTitle}
                      </span>
                    )}
                    {item.paperLabel && (
                      <span className="pill">{item.paperLabel}</span>
                    )}
                    {totalMarks !== null && (
                      <span className="pill mono">[{totalMarks}m]</span>
                    )}
                  </div>

                  <div className="weak-card-meta-right">
                    <span className={clsMeta.pillClass}>{clsMeta.label}</span>
                    {item.isActiveWeak && item.isDue && (
                      <span className="pill weak-due-pill">Due now</span>
                    )}
                    {item.state.missCount > 0 && (
                      <span className="weak-miss-meta mono">
                        Missed {item.state.missCount}x
                      </span>
                    )}
                  </div>
                </div>

                <div className="weak-card-body stack-sm">
                  <div className="weak-headline">
                    <MathText text={item.focus.headline} hasAssets={hasAssets} />
                  </div>

                  {item.focus.commandTerms.length > 0 && (
                    <div className="weak-cmd-row">
                      {item.focus.commandTerms.map((term) => (
                        <span key={term} className="weak-cmd-pill">
                          Command: {term}
                        </span>
                      ))}
                    </div>
                  )}

                  {item.focus.parts.length > 1 && (
                    <ul className="weak-part-list">
                      {item.focus.parts.map((part, idx) => (
                        <li
                          key={`${item.state.questionId}-part-${part.label}-${idx}`}
                          className="weak-part-item"
                        >
                          <span className="weak-part-label mono">
                            {part.label}
                          </span>
                          <span className="weak-part-text">
                            <MathText
                              text={part.text || "See question prompt"}
                              hasAssets={hasAssets}
                            />
                          </span>
                          {part.marks !== null && (
                            <span className="weak-part-marks mono">
                              [{part.marks}m]
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {hasMarkscheme && (
                    <div className="weak-ms-wrap">
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs weak-ms-toggle"
                        aria-expanded={isMsOpen}
                        aria-controls={msPreviewId}
                        onClick={() => toggleMs(item.state.questionId)}
                      >
                        <span>Key markscheme points</span>
                        <span aria-hidden="true">{isMsOpen ? "▾" : "▸"}</span>
                      </button>

                      {isMsOpen && (
                        <div
                          id={msPreviewId}
                          className="weak-ms-preview stack-sm"
                        >
                          {partsWithMs.map((part, idx) => (
                            <div
                              key={`${item.state.questionId}-ms-${part.label}-${idx}`}
                              className="weak-ms-group"
                            >
                              {item.focus.parts.length > 1 && (
                                <div className="weak-ms-part-head mono">
                                  {part.label}
                                </div>
                              )}
                              <ul className="weak-ms-list">
                                {part.lines.map((line, li) => (
                                  <li key={li}>
                                    <MathText
                                      text={line}
                                      hasAssets={hasAssets}
                                    />
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="weak-card-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={item.question === null}
                    title={
                      item.question === null
                        ? "Question details are unavailable or still loading"
                        : undefined
                    }
                    onClick={() =>
                      onPracticeWeakAreas(
                        [item],
                        `Weak Area · ${item.compactTopic}`,
                      )
                    }
                  >
                    {item.question === null
                      ? questionsLoading
                        ? "Loading question..."
                        : "Question unavailable"
                      : "Practice"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onOpenLearn(item.subjectId, item.topicCode)}
                  >
                    Resources
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
