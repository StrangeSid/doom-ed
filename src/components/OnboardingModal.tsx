import { useMemo, useState } from "react";
import type {
  Level,
  Manifest,
  SubjectSummary,
  TopicClarityRow,
  TopicInfo,
  UserSubject,
} from "../types.ts";
import { saveSubjects } from "../lib/api.ts";
import { getTopicColorTier, getUnitInfo } from "../lib/format.ts";

interface OnboardingModalProps {
  manifest: Manifest;
  initialSubjects: UserSubject[];
  topicClarity?: TopicClarityRow[];
  canDismiss: boolean;
  onClose: () => void;
  onSaved: (subjects: UserSubject[]) => void;
}

const DAILY_TARGETS = [5, 8, 12, 15];

function buildInitialDraft(
  manifest: Manifest,
  initialSubjects: UserSubject[],
): Record<string, UserSubject> {
  const map: Record<string, UserSubject> = {};
  for (const s of initialSubjects) {
    if (manifest.subjects.some((m) => m.id === s.subjectId)) {
      map[s.subjectId] = { ...s };
    }
  }
  return map;
}

export function OnboardingModal({
  manifest,
  initialSubjects,
  topicClarity = [],
  canDismiss,
  onClose,
  onSaved,
}: OnboardingModalProps) {
  const [drafts, setDrafts] = useState<Record<string, UserSubject>>(() =>
    buildInitialDraft(manifest, initialSubjects),
  );
  const [dailyGoal, setDailyGoal] = useState<number>(
    initialSubjects[0]?.dailyGoal ?? 8,
  );
  const [includeLegacyEras, setIncludeLegacyEras] = useState<boolean>(
    initialSubjects.some((s) => s.includeLegacyEras),
  );
  const [search, setSearch] = useState("");
  const [topicSearch, setTopicSearch] = useState("");
  const [expandedTopicsFor, setExpandedTopicsFor] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clarityMap = useMemo(
    () =>
      new Map(topicClarity.map((c) => [`${c.subjectId}::${c.topicCode}`, c])),
    [topicClarity],
  );

  const filteredSubjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return manifest.subjects.filter(
      (s) =>
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q),
    );
  }, [manifest.subjects, search]);

  const toggleSubject = (sub: SubjectSummary) => {
    setDrafts((prev) => {
      const next = { ...prev };
      if (next[sub.id]) {
        delete next[sub.id];
      } else {
        const defaultLevel: Level = sub.levels.includes("HL")
          ? "HL"
          : sub.levels[0] ?? "SL";
        next[sub.id] = {
          subjectId: sub.id,
          level: defaultLevel,
          focusTopics: [],
          dailyGoal,
          includeLegacyEras,
        };
      }
      return next;
    });
  };

  const setLevel = (subjectId: string, level: Level) => {
    setDrafts((prev) => {
      const cur = prev[subjectId];
      if (!cur) return prev;
      return { ...prev, [subjectId]: { ...cur, level } };
    });
  };

  const toggleFocusTopic = (subjectId: string, topicCode: string) => {
    setDrafts((prev) => {
      const cur = prev[subjectId];
      if (!cur) return prev;
      const exists = cur.focusTopics.includes(topicCode);
      const focusTopics = exists
        ? cur.focusTopics.filter((c) => c !== topicCode)
        : [...cur.focusTopics, topicCode];
      return { ...prev, [subjectId]: { ...cur, focusTopics } };
    });
  };

  const toggleUnitTopics = (
    subjectId: string,
    unitCodes: string[],
    selectAll: boolean,
  ) => {
    setDrafts((prev) => {
      const cur = prev[subjectId];
      if (!cur) return prev;
      const unitSet = new Set(unitCodes);
      const focusTopics = selectAll
        ? [
            ...cur.focusTopics,
            ...unitCodes.filter((c) => !cur.focusTopics.includes(c)),
          ]
        : cur.focusTopics.filter((c) => !unitSet.has(c));
      return { ...prev, [subjectId]: { ...cur, focusTopics } };
    });
  };

  const clearFocusTopics = (subjectId: string) => {
    setDrafts((prev) => {
      const cur = prev[subjectId];
      if (!cur) return prev;
      return { ...prev, [subjectId]: { ...cur, focusTopics: [] } };
    });
  };

  const handleSave = async () => {
    const list = Object.values(drafts).map((s) => ({
      ...s,
      dailyGoal,
      includeLegacyEras,
    }));
    if (list.length === 0) {
      setError("Select at least one IBDP subject to start drilling.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await saveSubjects(list);
      onSaved(res.subjects?.length ? res.subjects : list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save subjects");
    } finally {
      setSaving(false);
    }
  };

  const selectedCount = Object.keys(drafts).length;

  return (
    <div
      className="backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Configure subjects"
    >
      <div className="modal stack-md">
        <div className="row-between">
          <div>
            <h2 className="section-title">
              Your IBDP subjects &amp; daily target
            </h2>
            <p className="muted" style={{ margin: "2px 0 0", fontSize: 13 }}>
              Pick subjects and colour-coded subtopics matching what you have covered in class.
            </p>
          </div>
          {canDismiss && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onClose}
            >
              Close
            </button>
          )}
        </div>

        {error && <div className="banner banner-error">{error}</div>}

        <div className="row-between">
          <div className="row">
            <span className="label" style={{ margin: 0 }}>
              Daily drill target:
            </span>
            {DAILY_TARGETS.map((n) => (
              <button
                key={n}
                type="button"
                className={`btn btn-sm ${dailyGoal === n ? "btn-primary" : ""}`}
                onClick={() => setDailyGoal(n)}
              >
                {n} questions
              </button>
            ))}
          </div>
          <label
            className="row"
            htmlFor="onboarding-legacy-eras"
            style={{ fontSize: 13, cursor: "pointer" }}
          >
            <input
              id="onboarding-legacy-eras"
              name="includeLegacyEras"
              type="checkbox"
              checked={includeLegacyEras}
              onChange={(e) => setIncludeLegacyEras(e.target.checked)}
            />
            <span>Include legacy syllabus eras</span>
          </label>
        </div>

        <input
          id="onboarding-subject-search"
          name="subjectSearch"
          className="input"
          type="search"
          placeholder="Search IBDP subjects..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <div className="stack-sm" style={{ maxHeight: 380, overflowY: "auto" }}>
          {filteredSubjects.map((sub) => {
            const chosen = drafts[sub.id];
            const isExpanded = expandedTopicsFor === sub.id;
            const visibleTopics = sub.topics.filter(
              (t) => !chosen || chosen.level === "HL" || !t.hl,
            );
            const tq = isExpanded ? topicSearch.trim().toLowerCase() : "";
            const filteredTopics = tq
              ? visibleTopics.filter(
                  (t) =>
                    t.code.toLowerCase().includes(tq) ||
                    t.title.toLowerCase().includes(tq) ||
                    getUnitInfo(t.code).unitLabel.toLowerCase().includes(tq),
                )
              : visibleTopics;

            const groupedUnits: Array<{
              unitKey: string;
              unitLabel: string;
              topics: TopicInfo[];
            }> = [];
            if (isExpanded) {
              const unitMap = new Map<
                string,
                { unitLabel: string; topics: TopicInfo[] }
              >();
              for (const topic of filteredTopics) {
                const { unitKey, unitLabel } = getUnitInfo(topic.code);
                let entry = unitMap.get(unitKey);
                if (!entry) {
                  entry = { unitLabel, topics: [] };
                  unitMap.set(unitKey, entry);
                }
                entry.topics.push(topic);
              }
              for (const [unitKey, entry] of unitMap.entries()) {
                groupedUnits.push({ unitKey, ...entry });
              }
            }

            return (
              <div key={sub.id} className="card card-sm stack-sm">
                <div className="row-between">
                  <label
                    className="row"
                    htmlFor={`onboarding-sub-${sub.id}`}
                    style={{ cursor: "pointer", flex: 1 }}
                  >
                    <input
                      id={`onboarding-sub-${sub.id}`}
                      name={`subject-${sub.id}`}
                      type="checkbox"
                      checked={Boolean(chosen)}
                      onChange={() => toggleSubject(sub)}
                    />
                    <span style={{ fontWeight: 500 }}>{sub.name}</span>
                    <span className="pill mono">{sub.questions} Qs</span>
                  </label>

                  {chosen && (
                    <div className="row">
                      {sub.levels.map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          className={`btn btn-sm ${chosen.level === lvl ? "btn-primary" : ""}`}
                          onClick={() => setLevel(sub.id, lvl)}
                        >
                          {lvl}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setTopicSearch("");
                          setExpandedTopicsFor(isExpanded ? null : sub.id);
                        }}
                      >
                        {chosen.focusTopics.length === 0
                          ? "All topics"
                          : `${chosen.focusTopics.length} topics`}
                      </button>
                    </div>
                  )}
                </div>

                {chosen && isExpanded && (
                  <div
                    style={{
                      borderTop: "1px solid var(--border)",
                      paddingTop: 10,
                    }}
                    className="stack-sm"
                  >
                    <div className="row-between">
                      <div className="scope-legend" style={{ marginTop: 0 }}>
                        <span className="legend-item">
                          <span className="topic-dot tier-mastered" /> Mastered
                        </span>
                        <span className="legend-item">
                          <span className="topic-dot tier-reviewing" /> Reviewing
                        </span>
                        <span className="legend-item">
                          <span className="topic-dot tier-needs_work" /> Needs work
                        </span>
                        <span className="legend-item">
                          <span className="topic-dot tier-unseen" /> Unseen
                        </span>
                      </div>
                      {chosen.focusTopics.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => clearFocusTopics(sub.id)}
                        >
                          Reset to all ({chosen.focusTopics.length})
                        </button>
                      )}
                    </div>

                    <input
                      id={`onboarding-topic-search-${sub.id}`}
                      name={`topicSearch-${sub.id}`}
                      className="input"
                      type="search"
                      placeholder="Filter subtopics e.g. 2.1, A1.2..."
                      value={topicSearch}
                      onChange={(e) => setTopicSearch(e.target.value)}
                    />

                    {groupedUnits.length === 0 ? (
                      <span className="muted" style={{ fontSize: 12.5 }}>
                        No subtopics match &ldquo;{topicSearch}&rdquo;.
                      </span>
                    ) : (
                      <div
                        className="stack-sm"
                        style={{ maxHeight: 240, overflowY: "auto" }}
                      >
                        {groupedUnits.map((unit) => {
                          const unitCodes = unit.topics.map((t) => t.code);
                          const selectedInUnit = unitCodes.filter((c) =>
                            chosen.focusTopics.includes(c),
                          ).length;
                          const allUnitSelected =
                            unitCodes.length > 0 &&
                            selectedInUnit === unitCodes.length;

                          return (
                            <div
                              key={unit.unitKey}
                              className="unit-picker-group stack-sm"
                            >
                              <div className="row-between">
                                <div className="row" style={{ gap: 6 }}>
                                  <span
                                    className="mono"
                                    style={{ fontSize: 12.5, fontWeight: 600 }}
                                  >
                                    {unit.unitLabel}
                                  </span>
                                  {selectedInUnit > 0 && (
                                    <span className="pill pill-accent mono">
                                      {selectedInUnit}/{unit.topics.length}
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() =>
                                    toggleUnitTopics(
                                      sub.id,
                                      unitCodes,
                                      !allUnitSelected,
                                    )
                                  }
                                >
                                  {allUnitSelected ? "Clear Unit" : "Select Unit"}
                                </button>
                              </div>

                              <div className="unit-picker-grid">
                                {unit.topics.map((topic) => {
                                  const active = chosen.focusTopics.includes(
                                    topic.code,
                                  );
                                  const clarity = clarityMap.get(
                                    `${sub.id}::${topic.code}`,
                                  );
                                  const tier = getTopicColorTier(clarity);
                                  const inputId = `onboarding-topic-${sub.id}-${topic.code}`;
                                  return (
                                    <label
                                      key={topic.code}
                                      htmlFor={inputId}
                                      className={`subtopic-check tier-${tier} ${
                                        active ? "active" : ""
                                      }`}
                                      title={
                                        clarity && clarity.attemptsCount > 0
                                          ? `${Math.round(clarity.clarityScore)}% clarity`
                                          : "Unseen"
                                      }
                                    >
                                      <input
                                        id={inputId}
                                        name={`topic-${sub.id}-${topic.code}`}
                                        type="checkbox"
                                        checked={active}
                                        onChange={() =>
                                          toggleFocusTopic(sub.id, topic.code)
                                        }
                                      />
                                      <span
                                        className={`topic-dot tier-${tier}`}
                                        aria-hidden="true"
                                      />
                                      <span
                                        className="mono"
                                        style={{ fontWeight: 600, fontSize: 12 }}
                                      >
                                        {topic.code}
                                      </span>
                                      <span className="subtopic-title">
                                        {topic.title}
                                      </span>
                                      <span
                                        className="muted mono"
                                        style={{
                                          fontSize: 11,
                                          marginLeft: "auto",
                                        }}
                                      >
                                        {clarity && clarity.attemptsCount > 0
                                          ? `${Math.round(clarity.clarityScore)}%`
                                          : `${topic.total}Q`}
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div
          className="row-between"
          style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}
        >
          <span className="muted" style={{ fontSize: 13 }}>
            {selectedCount} {selectedCount === 1 ? "subject" : "subjects"} selected
          </span>
          <div className="row">
            {canDismiss && (
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving}
              onClick={handleSave}
            >
              {saving ? "Saving..." : "Save subjects"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
