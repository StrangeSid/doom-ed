import { useEffect, useMemo, useRef, useState } from "react";
import type {
  Manifest,
  QuestionRecord,
  QuestionStateRow,
  TopicClarityRow,
  TopicInfo,
  UserSubject,
} from "../types.ts";
import { saveSubjects } from "../lib/api.ts";
import { topicKey } from "../lib/drillPlanner.ts";
import {
  compareTopicCodes,
  compareUnitKeys,
  getCompactTopicLabel,
  getTopicStatus,
  getUnitInfo,
  isTopicHlOnly,
  isTopicVisibleForLevel,
  isVerboseSlugTopicCode,
} from "../lib/format.ts";

function UnitCheckbox({
  checked,
  indeterminate,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  indeterminate: boolean;
  disabled?: boolean;
  label: string;
  onChange: () => void;
}) {
  const ref = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      style={{ width: 18, height: 18, accentColor: "var(--accent)", cursor: "pointer" }}
      checked={checked}
      disabled={disabled}
      onChange={onChange}
    />
  );
}

export type TopicFilterKind = "all" | "weak" | "due" | "unseen";

interface TopicsViewProps {
  manifest: Manifest | null;
  userSubjects: UserSubject[];
  questions: QuestionRecord[];
  questionStates: QuestionStateRow[];
  topicClarity: TopicClarityRow[];
  initialFilter?: TopicFilterKind;
  onDrillTopic: (subjectId: string, topicCode: string) => void;
  onOpenLearn: (subjectId: string, topicCode: string) => void;
  onSubjectsUpdated: (subjects: UserSubject[]) => void;
}

export function TopicsView({
  manifest,
  userSubjects,
  questions,
  questionStates,
  topicClarity,
  initialFilter = "all",
  onDrillTopic,
  onOpenLearn,
  onSubjectsUpdated,
}: TopicsViewProps) {
  const enrolledSubjects = useMemo(() => {
    if (!manifest) return [];
    const enrolledIds = new Set(userSubjects.map((u) => u.subjectId));
    const list = manifest.subjects.filter((s) => enrolledIds.has(s.id));
    return list.length > 0 ? list : manifest.subjects;
  }, [manifest, userSubjects]);

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(
    () => enrolledSubjects[0]?.id ?? "",
  );
  const [filter, setFilter] = useState<TopicFilterKind>(initialFilter);
  const [search, setSearch] = useState("");
  const [savingScope, setSavingScope] = useState(false);
  const [scopeError, setScopeError] = useState<string | null>(null);
  const [collapsedUnits, setCollapsedUnits] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);

  const activeSubject =
    enrolledSubjects.find((s) => s.id === selectedSubjectId) ?? enrolledSubjects[0];

  const now = Date.now();
  const clarityMap = useMemo(
    () => new Map(topicClarity.map((c) => [topicKey(c.subjectId, c.topicCode), c])),
    [topicClarity],
  );

  const dueTopicsSet = useMemo(() => {
    const set = new Set<string>();
    for (const s of questionStates) {
      if (s.nextDueAt <= now) {
        set.add(topicKey(s.subjectId, s.topicCode));
      }
    }
    return set;
  }, [questionStates, now]);

  const subjectHasLoadedQuestions = useMemo(
    () => Boolean(activeSubject && questions.some((q) => q.subject === activeSubject.id)),
    [activeSubject, questions],
  );

  const questionCountByTopic = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of questions) {
      if (activeSubject && q.subject !== activeSubject.id) continue;
      map.set(q.topic, (map.get(q.topic) ?? 0) + 1);
    }
    return map;
  }, [questions, activeSubject]);

  const activeUserSubject = useMemo(
    () => userSubjects.find((u) => u.subjectId === activeSubject?.id),
    [userSubjects, activeSubject],
  );

  const allowedSubjectTopicCodes = useMemo(() => {
    if (!activeSubject) return [];
    const lvl = activeUserSubject?.level ?? "HL";
    return activeSubject.topics
      .filter((t) => isTopicVisibleForLevel(t, lvl))
      .map((t) => t.code);
  }, [activeSubject, activeUserSubject]);

  const focusTopicSet = useMemo(() => {
    const allowedSet = new Set(allowedSubjectTopicCodes);
    return new Set((activeUserSubject?.focusTopics ?? []).filter((c) => allowedSet.has(c)));
  }, [activeUserSubject, allowedSubjectTopicCodes]);
  const hasScope = focusTopicSet.size > 0;

  const groupedUnits = useMemo(() => {
    if (!activeSubject) return [];
    const userSub = activeUserSubject;
    const q = search.trim().toLowerCase();

    const filteredTopics = activeSubject.topics.filter((t) => {
      if (userSub && !isTopicVisibleForLevel(t, userSub.level)) return false;
      const key = topicKey(activeSubject.id, t.code);
      const clarity = clarityMap.get(key);
      const hasDue = dueTopicsSet.has(key);
      const status = getTopicStatus(clarity, hasDue);

      if (filter === "weak" && status.tier !== "needs_work") return false;
      if (filter === "due" && !hasDue) return false;
      if (filter === "unseen" && status.tier !== "unseen") return false;

      if (
        q &&
        !t.code.toLowerCase().includes(q) &&
        !t.title.toLowerCase().includes(q) &&
        !getUnitInfo(t.code).unitLabel.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    const units = new Map<string, { unitLabel: string; topics: TopicInfo[] }>();
    for (const t of filteredTopics) {
      const { unitKey, unitLabel } = getUnitInfo(t.code);
      const existing = units.get(unitKey);
      if (existing) {
        existing.topics.push(t);
      } else {
        units.set(unitKey, { unitLabel, topics: [t] });
      }
    }
    return Array.from(units.entries())
      .sort(([a], [b]) => compareUnitKeys(a, b))
      .map(([unitKey, val]) => ({
        unitKey,
        unitLabel: val.unitLabel,
        topics: [...val.topics].sort((a, b) => compareTopicCodes(a.code, b.code)),
      }));
  }, [activeSubject, activeUserSubject, clarityMap, dueTopicsSet, filter, search]);

  const toggleUnit = (unit: string) => {
    setCollapsedUnits((prev) => ({ ...prev, [unit]: !prev[unit] }));
  };

  const persistFocusTopics = async (nextFocus: string[]) => {
    if (!activeSubject || !activeUserSubject || savingScope) return;
    setSavingScope(true);
    setScopeError(null);
    const updatedSubjects = userSubjects.map((u) =>
      u.subjectId === activeSubject.id ? { ...u, focusTopics: nextFocus } : u,
    );
    try {
      const res = await saveSubjects(updatedSubjects);
      onSubjectsUpdated(res.subjects?.length ? res.subjects : updatedSubjects);
    } catch (err) {
      setScopeError(err instanceof Error ? err.message : "Failed to save syllabus scope");
    } finally {
      setSavingScope(false);
    }
  };

  const toggleTopicScope = (topicCode: string) => {
    const baseSet =
      focusTopicSet.size === 0
        ? new Set(allowedSubjectTopicCodes)
        : new Set(focusTopicSet);

    if (baseSet.has(topicCode)) {
      if (baseSet.size <= 1) {
        setScopeError("Keep at least one topic in scope for this subject.");
        return;
      }
      baseSet.delete(topicCode);
    } else {
      baseSet.add(topicCode);
    }

    const next =
      baseSet.size === allowedSubjectTopicCodes.length ? [] : Array.from(baseSet);
    void persistFocusTopics(next);
  };

  const toggleUnitScope = (unitCodes: string[], currentlyAllSelected: boolean) => {
    const baseSet =
      focusTopicSet.size === 0
        ? new Set(allowedSubjectTopicCodes)
        : new Set(focusTopicSet);

    if (currentlyAllSelected) {
      for (const c of unitCodes) baseSet.delete(c);
      if (baseSet.size === 0) {
        setScopeError("Keep at least one topic in scope for this subject.");
        return;
      }
    } else {
      for (const c of unitCodes) baseSet.add(c);
    }

    const next =
      baseSet.size === allowedSubjectTopicCodes.length ? [] : Array.from(baseSet);
    void persistFocusTopics(next);
  };

  if (!activeSubject) {
    return (
      <div className="topics-measure">
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            Loading subject syllabus...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="topics-measure stack-md">
      <div className="home-header-row" style={{ paddingBottom: 14 }}>
        <div>
          <h1 className="home-title">Topics &amp; Scope</h1>
          <p className="home-sub">
            Toggle syllabus units in your school scope and track topic mastery by colour.
          </p>
        </div>
      </div>

      {/* Colour legend + subject pills */}
      <div className="row-between">
        <div className="row" style={{ gap: 6 }}>
          {enrolledSubjects.map((sub) => (
            <button
              key={sub.id}
              type="button"
              className={`btn btn-sm ${sub.id === activeSubject.id ? "btn-primary" : ""}`}
              onClick={() => setSelectedSubjectId(sub.id)}
            >
              {sub.name}
            </button>
          ))}
        </div>

        <div className="scope-legend" style={{ marginTop: 0 }}>
          <span className="legend-item">
            <span className="topic-dot tier-mastered" /> Mastered (75%+)
          </span>
          <span className="legend-item">
            <span className="topic-dot tier-reviewing" /> Reviewing (55-74%)
          </span>
          <span className="legend-item">
            <span className="topic-dot tier-needs_work" /> Needs work (&lt;55%)
          </span>
          <span className="legend-item">
            <span className="topic-dot tier-unseen" /> Unseen
          </span>
        </div>
      </div>

      {/* Filter strip */}
      <div className="card card-sm row-between">
        <div className="row" style={{ gap: 6 }}>
          {(
            [
              ["all", "All"],
              ["weak", "Needs work"],
              ["due", "Priority"],
              ["unseen", "Unseen"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              className={`btn btn-sm ${filter === val ? "btn-primary" : ""}`}
              onClick={() => setFilter(val)}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          id="topics-search"
          name="topicsSearch"
          className="input"
          style={{ maxWidth: 260 }}
          type="search"
          placeholder="Filter syllabus topics..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {scopeError && <div className="banner banner-error">{scopeError}</div>}

      {hasScope && (
        <div className="banner row-between">
          <span style={{ fontSize: 13 }}>
            <strong>Syllabus scope active:</strong> {focusTopicSet.size} of{" "}
            {allowedSubjectTopicCodes.length} subtopics selected for {activeSubject.name} drills.
          </span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={savingScope}
            onClick={() => void persistFocusTopics([])}
          >
            Select all
          </button>
        </div>
      )}

      {/* Collapsible unit / colour-coded topic tree */}
      {groupedUnits.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            No topics match the current filter.
          </p>
        </div>
      ) : (
        <div className="stack-md">
          {groupedUnits.map(({ unitKey, unitLabel, topics }) => {
            const isCollapsed = Boolean(collapsedUnits[unitKey]);
            const unitCodes = topics.map((t) => t.code);
            const selectedInUnit = unitCodes.filter(
              (c) => !hasScope || focusTopicSet.has(c),
            ).length;
            const unitAll = unitCodes.length > 0 && selectedInUnit === unitCodes.length;
            const unitPartial = selectedInUnit > 0 && selectedInUnit < unitCodes.length;

            return (
              <div key={unitKey} className="unit-group stack-sm">
                <div
                  className="row-between"
                  style={{
                    borderBottom: "1px solid var(--border)",
                    padding: "6px 2px 10px",
                  }}
                >
                  <div className="row" style={{ gap: 10 }}>
                    {activeUserSubject && (
                      <UnitCheckbox
                        checked={unitAll}
                        indeterminate={unitPartial}
                        disabled={savingScope}
                        label={`Include all topics in ${unitLabel}`}
                        onChange={() => toggleUnitScope(unitCodes, unitAll)}
                      />
                    )}
                    <button
                      type="button"
                      className="row"
                      style={{
                        background: "transparent",
                        border: 0,
                        padding: 0,
                        gap: 8,
                        cursor: "pointer",
                      }}
                      onClick={() => toggleUnit(unitKey)}
                    >
                      <span className="mono" style={{ fontWeight: 650 }}>
                        {unitLabel}
                      </span>
                      <span className="pill">
                        {selectedInUnit}/{topics.length} in scope
                      </span>
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => toggleUnit(unitKey)}
                  >
                    {isCollapsed ? "Expand +" : "Collapse -"}
                  </button>
                </div>

                {!isCollapsed && (
                  <div className="stack-sm">
                    {topics.map((t) => {
                      const key = topicKey(activeSubject.id, t.code);
                      const clarity = clarityMap.get(key);
                      const hasDue = dueTopicsSet.has(key);
                      const status = getTopicStatus(clarity, hasDue);
                      const loadedCount = questionCountByTopic.get(t.code);
                      const qCount = loadedCount ?? (subjectHasLoadedQuestions ? 0 : t.total);
                      const inScope = !hasScope || focusTopicSet.has(t.code);

                      return (
                        <div
                          key={t.code}
                          className={`topic-row tier-${status.tier} ${!inScope ? "out-scope" : ""}`}
                        >
                          <div className="row" style={{ minWidth: 0, flex: 1, gap: 10 }}>
                            {activeUserSubject && (
                              <input
                                type="checkbox"
                                className="scope-cb"
                                style={{ width: 17, height: 17, accentColor: "var(--accent)", cursor: "pointer" }}
                                aria-label={`Include ${t.code} ${t.title} in daily scope`}
                                checked={inScope}
                                disabled={savingScope}
                                onChange={() => toggleTopicScope(t.code)}
                              />
                            )}
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div className="row" style={{ gap: 6 }}>
                                <span className={`topic-dot tier-${status.tier}`} aria-hidden="true" />
                                {!isVerboseSlugTopicCode(t.code) ? (
                                  <span className="pill mono">{t.code}</span>
                                ) : (
                                  <span className="pill">
                                    {getCompactTopicLabel(manifest, activeSubject.id, t.code)}
                                  </span>
                                )}
                                {isTopicHlOnly(t) && <span className="pill">HL</span>}
                                <span className={`pill ${status.pillClass}`}>
                                  {status.label}
                                </span>
                                <span className="muted mono" style={{ fontSize: 12 }}>
                                  {qCount} Qs
                                </span>
                              </div>
                              <div style={{ fontWeight: 500, marginTop: 4 }}>{t.title}</div>
                              <div className="row" style={{ marginTop: 6, gap: 10 }}>
                                <div className="meter" style={{ flex: 1, maxWidth: 200 }}>
                                  <div
                                    className="meter-fill"
                                    style={{
                                      width: `${status.score}%`,
                                      background:
                                        status.tier === "mastered"
                                          ? "var(--good)"
                                          : status.tier === "needs_work"
                                            ? "var(--warn)"
                                            : "var(--accent)",
                                    }}
                                  />
                                </div>
                                <span className="muted mono" style={{ fontSize: 12 }}>
                                  {clarity && clarity.attemptsCount > 0
                                    ? `${status.score}% clarity`
                                    : "Unseen"}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="row" style={{ gap: 8 }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => onOpenLearn(activeSubject.id, t.code)}
                            >
                              Resources
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={qCount === 0}
                              onClick={() => onDrillTopic(activeSubject.id, t.code)}
                            >
                              Drill
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
