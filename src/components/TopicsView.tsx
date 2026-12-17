import { useEffect, useMemo, useState } from "react";
import type {
  Manifest,
  QuestionRecord,
  QuestionStateRow,
  TopicClarityRow,
  TopicInfo,
  UserSubject,
} from "../types.ts";
import { topicKey } from "../lib/drillPlanner.ts";
import { getTopicStatus, getUnitInfo } from "../lib/format.ts";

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
  onEditScope?: () => void;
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
  onEditScope,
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
  const focusTopicSet = useMemo(
    () => new Set(activeUserSubject?.focusTopics ?? []),
    [activeUserSubject],
  );
  const hasScope = focusTopicSet.size > 0;

  const groupedUnits = useMemo(() => {
    if (!activeSubject) return [];
    const userSub = activeUserSubject;
    const q = search.trim().toLowerCase();

    const filteredTopics = activeSubject.topics.filter((t) => {
      if (userSub && userSub.level === "SL" && t.hl) return false;
      const key = topicKey(activeSubject.id, t.code);
      const clarity = clarityMap.get(key);
      const hasDue = dueTopicsSet.has(key);
      const status = getTopicStatus(clarity, hasDue);

      if (filter === "weak" && status.label !== "Weak") return false;
      if (filter === "due" && !hasDue) return false;
      if (filter === "unseen" && status.label !== "Unseen") return false;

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
    return Array.from(units.entries()).map(([unitKey, val]) => ({
      unitKey,
      unitLabel: val.unitLabel,
      topics: val.topics,
    }));
  }, [activeSubject, activeUserSubject, clarityMap, dueTopicsSet, filter, search]);

  const toggleUnit = (unit: string) => {
    setCollapsedUnits((prev) => ({ ...prev, [unit]: !prev[unit] }));
  };

  if (!activeSubject) {
    return (
      <div className="card">
        <p className="muted" style={{ margin: 0 }}>
          Loading subject syllabus...
        </p>
      </div>
    );
  }

  return (
    <div className="stack-md">
      {/* Subject selector */}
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

      {/* Filter strip */}
      <div className="card card-sm row-between">
        <div className="row" style={{ gap: 6 }}>
          {(
            [
              ["all", "All"],
              ["weak", "Weak (<60%)"],
              ["due", "Due for retest"],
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

      {hasScope && (
        <div className="banner row-between">
          <span style={{ fontSize: 13 }}>
            <strong>Syllabus scope active:</strong> {focusTopicSet.size}{" "}
            {focusTopicSet.size === 1 ? "subtopic" : "subtopics"} selected for{" "}
            {activeSubject.name} daily drills.
          </span>
          {onEditScope && (
            <button type="button" className="btn btn-sm" onClick={onEditScope}>
              Edit scope
            </button>
          )}
        </div>
      )}

      {/* Collapsible unit / topic tree */}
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
            return (
              <div key={unitKey} className="card stack-sm">
                <button
                  type="button"
                  className="row-between"
                  style={{
                    background: "transparent",
                    border: 0,
                    padding: 0,
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                  onClick={() => toggleUnit(unitKey)}
                >
                  <div className="row">
                    <span className="mono" style={{ fontWeight: 600 }}>
                      {unitLabel}
                    </span>
                    <span className="pill">{topics.length} topics</span>
                  </div>
                  <span className="muted" style={{ fontSize: 13 }}>
                    {isCollapsed ? "Expand +" : "Collapse −"}
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="stack-sm" style={{ marginTop: 6 }}>
                    {topics.map((t) => {
                      const key = topicKey(activeSubject.id, t.code);
                      const clarity = clarityMap.get(key);
                      const hasDue = dueTopicsSet.has(key);
                      const status = getTopicStatus(clarity, hasDue);
                      const loadedCount = questionCountByTopic.get(t.code);
                      const qCount = loadedCount ?? t.total;
                      const inScope = !hasScope || focusTopicSet.has(t.code);

                      return (
                        <div key={t.code} className="card card-sm row-between">
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="row" style={{ gap: 6 }}>
                              <span className="pill mono">{t.code}</span>
                              {t.hl && <span className="pill">HL</span>}
                              <span className={`pill ${status.pillClass}`}>
                                {status.label}
                              </span>
                              {hasScope && (
                                <span
                                  className={`pill ${inScope ? "pill-accent" : ""}`}
                                >
                                  {inScope ? "In scope" : "Out of scope"}
                                </span>
                              )}
                              <span className="muted mono" style={{ fontSize: 12 }}>
                                {qCount} Qs
                              </span>
                            </div>
                            <div style={{ fontWeight: 500, marginTop: 4 }}>
                              {t.title}
                            </div>
                            <div className="row" style={{ marginTop: 6, gap: 10 }}>
                              <div className="meter" style={{ flex: 1, maxWidth: 220 }}>
                                <div
                                  className="meter-fill"
                                  style={{ width: `${status.score}%` }}
                                />
                              </div>
                              <span className="muted mono" style={{ fontSize: 12 }}>
                                {clarity && clarity.attemptsCount > 0
                                  ? `${status.score}% clarity`
                                  : "Unseen"}
                              </span>
                            </div>
                          </div>

                          <div className="row">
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
                              Drill Topic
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
