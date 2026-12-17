import { useEffect, useMemo, useState } from "react";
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

export type OnboardingStep = "subjects" | "scope";

interface OnboardingModalProps {
  manifest: Manifest;
  initialSubjects: UserSubject[];
  initialStep?: OnboardingStep;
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
  initialStep = "subjects",
  topicClarity = [],
  canDismiss,
  onClose,
  onSaved,
}: OnboardingModalProps) {
  const isFirstTime = initialSubjects.length === 0;
  const [step, setStep] = useState<OnboardingStep>(initialStep);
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
  const [scopeSubjectId, setScopeSubjectId] = useState<string>(
    () => initialSubjects[0]?.subjectId ?? "",
  );
  const [scopeModes, setScopeModes] = useState<Record<string, "full" | "custom">>(() => {
    const modes: Record<string, "full" | "custom"> = {};
    for (const s of initialSubjects) {
      modes[s.subjectId] = (s.focusTopics?.length ?? 0) > 0 ? "custom" : "full";
    }
    return modes;
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setStep(initialStep);
  }, [initialStep]);

  const clarityMap = useMemo(
    () =>
      new Map(topicClarity.map((c) => [`${c.subjectId}::${c.topicCode}`, c])),
    [topicClarity],
  );

  const selectedSubjectIds = useMemo(() => Object.keys(drafts), [drafts]);

  const activeScopeSubjectId = useMemo(() => {
    if (scopeSubjectId && drafts[scopeSubjectId]) return scopeSubjectId;
    return selectedSubjectIds[0] ?? "";
  }, [scopeSubjectId, drafts, selectedSubjectIds]);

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

  const setSubjectScopeMode = (subjectId: string, mode: "full" | "custom") => {
    setScopeModes((prev) => ({ ...prev, [subjectId]: mode }));
    if (mode === "full") {
      setDrafts((prev) => {
        const cur = prev[subjectId];
        if (!cur) return prev;
        return { ...prev, [subjectId]: { ...cur, focusTopics: [] } };
      });
    }
  };

  const toggleFocusTopic = (subjectId: string, topicCode: string) => {
    setScopeModes((prev) => ({ ...prev, [subjectId]: "custom" }));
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
    setScopeModes((prev) => ({ ...prev, [subjectId]: "custom" }));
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

  const handleNextToScope = () => {
    if (selectedSubjectIds.length === 0) {
      setError("Pick at least one subject you take first.");
      return;
    }
    setError(null);
    if (!scopeSubjectId || !drafts[scopeSubjectId]) {
      setScopeSubjectId(selectedSubjectIds[0]);
    }
    setStep("scope");
  };

  const handleSave = async () => {
    const list = Object.values(drafts).map((s) => ({
      ...s,
      dailyGoal,
      includeLegacyEras,
      focusTopics: scopeModes[s.subjectId] === "full" ? [] : s.focusTopics,
    }));
    if (list.length === 0) {
      setError("Select at least one IBDP subject to start.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await saveSubjects(list);
      onSaved(res.subjects?.length ? res.subjects : list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save setup");
    } finally {
      setSaving(false);
    }
  };

  const scopeSubjectMeta = manifest.subjects.find(
    (m) => m.id === activeScopeSubjectId,
  );
  const scopeSubjectDraft = activeScopeSubjectId
    ? drafts[activeScopeSubjectId]
    : undefined;
  const activeScopeMode =
    scopeModes[activeScopeSubjectId] ??
    ((scopeSubjectDraft?.focusTopics.length ?? 0) > 0 ? "custom" : "full");

  const visibleScopeTopics = useMemo(() => {
    if (!scopeSubjectMeta) return [];
    const allowed = scopeSubjectMeta.topics.filter(
      (t) => !scopeSubjectDraft || scopeSubjectDraft.level === "HL" || !t.hl,
    );
    const tq = topicSearch.trim().toLowerCase();
    return tq
      ? allowed.filter(
          (t) =>
            t.code.toLowerCase().includes(tq) ||
            t.title.toLowerCase().includes(tq) ||
            getUnitInfo(t.code).unitLabel.toLowerCase().includes(tq),
        )
      : allowed;
  }, [scopeSubjectMeta, scopeSubjectDraft, topicSearch]);

  const groupedUnits = useMemo(() => {
    const unitMap = new Map<string, { unitLabel: string; topics: TopicInfo[] }>();
    for (const topic of visibleScopeTopics) {
      const { unitKey, unitLabel } = getUnitInfo(topic.code);
      let entry = unitMap.get(unitKey);
      if (!entry) {
        entry = { unitLabel, topics: [] };
        unitMap.set(unitKey, entry);
      }
      entry.topics.push(topic);
    }
    return Array.from(unitMap.entries()).map(([unitKey, entry]) => ({
      unitKey,
      ...entry,
    }));
  }, [visibleScopeTopics]);

  return (
    <div
      className="backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={isFirstTime ? "Welcome setup" : "Configure subjects and syllabus scope"}
    >
      <div className="modal stack-md">
        <div className="row-between">
          <div>
            <span className="micro-label">
              {step === "subjects"
                ? isFirstTime
                  ? "Welcome · Step 1 of 2"
                  : "Step 1 of 2 · Subjects"
                : isFirstTime
                  ? "Welcome · Step 2 of 2"
                  : "Step 2 of 2 · Exam Scope"}
            </span>
            <h2 className="section-title" style={{ marginTop: 4 }}>
              {step === "subjects"
                ? "What subjects do you take?"
                : "How much syllabus is in scope for your next exam?"}
            </h2>
            <p className="muted" style={{ margin: "2px 0 0", fontSize: 13 }}>
              {step === "subjects"
                ? "Select your IBDP subjects, SL/HL levels, and daily drill target."
                : "Drill only what you have covered in class so far, or keep the full syllabus open."}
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

        {/* Clean 2-step switcher */}
        <div className="tab-bar" role="tablist" aria-label="Setup steps" style={{ marginBottom: 4 }}>
          <button
            type="button"
            role="tab"
            aria-selected={step === "subjects"}
            className={`tab-btn ${step === "subjects" ? "active" : ""}`}
            onClick={() => {
              setError(null);
              setStep("subjects");
            }}
          >
            1. Subjects ({selectedSubjectIds.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={step === "scope"}
            disabled={selectedSubjectIds.length === 0}
            className={`tab-btn ${step === "scope" ? "active" : ""}`}
            onClick={handleNextToScope}
          >
            2. Next Exam Syllabus Scope
          </button>
        </div>

        {error && <div className="banner banner-error">{error}</div>}

        {step === "subjects" ? (
          <>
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
                <span>Include older past syllabi</span>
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

            <div className="stack-sm" style={{ maxHeight: 340, overflowY: "auto" }}>
              {filteredSubjects.map((sub) => {
                const chosen = drafts[sub.id];
                return (
                  <div key={sub.id} className="card card-sm row-between">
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
                      <div className="row" style={{ gap: 6 }}>
                        {sub.levels.map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            className={`btn btn-sm ${
                              chosen.level === lvl ? "btn-primary" : ""
                            }`}
                            onClick={() => setLevel(sub.id, lvl)}
                          >
                            {lvl}
                          </button>
                        ))}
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
                {selectedSubjectIds.length}{" "}
                {selectedSubjectIds.length === 1 ? "subject" : "subjects"} chosen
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
                  onClick={handleNextToScope}
                >
                  Next: Exam Scope &rarr;
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Subject tabs inside Step 2 */}
            <div className="row" style={{ gap: 6 }}>
              {selectedSubjectIds.map((id) => {
                const subMeta = manifest.subjects.find((m) => m.id === id);
                const d = drafts[id];
                const mode = scopeModes[id] ?? ((d?.focusTopics.length ?? 0) > 0 ? "custom" : "full");
                return (
                  <button
                    key={id}
                    type="button"
                    className={`btn btn-sm ${
                      id === activeScopeSubjectId ? "btn-primary" : ""
                    }`}
                    onClick={() => {
                      setTopicSearch("");
                      setScopeSubjectId(id);
                    }}
                  >
                    <span>{subMeta?.name ?? id}</span>
                    <span className="pill mono" style={{ padding: "0 6px" }}>
                      {mode === "full" || d.focusTopics.length === 0
                        ? "Full"
                        : `${d.focusTopics.length}`}
                    </span>
                  </button>
                );
              })}
            </div>

            {scopeSubjectMeta && scopeSubjectDraft && (
              <div className="stack-sm">
                <div className="row-between">
                  <div className="row" style={{ gap: 8 }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${
                        activeScopeMode === "full" ? "btn-primary" : ""
                      }`}
                      onClick={() =>
                        setSubjectScopeMode(scopeSubjectMeta.id, "full")
                      }
                    >
                      Full syllabus (all topics)
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${
                        activeScopeMode === "custom" ? "btn-primary" : ""
                      }`}
                      onClick={() =>
                        setSubjectScopeMode(scopeSubjectMeta.id, "custom")
                      }
                    >
                      Covered units only
                      {scopeSubjectDraft.focusTopics.length > 0
                        ? ` (${scopeSubjectDraft.focusTopics.length} selected)`
                        : ""}
                    </button>
                  </div>

                  {!isFirstTime && (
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
                    </div>
                  )}
                </div>

                {activeScopeMode === "full" ? (
                  <div className="banner">
                    All {visibleScopeTopics.length} subtopics in{" "}
                    <strong>
                      {scopeSubjectMeta.name} {scopeSubjectDraft.level}
                    </strong>{" "}
                    are in scope for your drills. Switch to{" "}
                    <strong>Covered units only</strong> if your class hasn&apos;t
                    finished the syllabus yet.
                  </div>
                ) : (
                  <div className="stack-sm">
                    <input
                      id={`onboarding-topic-search-${scopeSubjectMeta.id}`}
                      name={`topicSearch-${scopeSubjectMeta.id}`}
                      className="input"
                      type="search"
                      placeholder="Filter subtopics e.g. 2.1, A1.2..."
                      value={topicSearch}
                      onChange={(e) => setTopicSearch(e.target.value)}
                    />

                    <div
                      className="stack-sm"
                      style={{ maxHeight: 280, overflowY: "auto" }}
                    >
                      {groupedUnits.map((unit) => {
                        const unitCodes = unit.topics.map((t) => t.code);
                        const selectedInUnit = unitCodes.filter((c) =>
                          scopeSubjectDraft.focusTopics.includes(c),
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
                                    scopeSubjectMeta.id,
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
                                const active =
                                  scopeSubjectDraft.focusTopics.includes(
                                    topic.code,
                                  );
                                const clarity = clarityMap.get(
                                  `${scopeSubjectMeta.id}::${topic.code}`,
                                );
                                const tier = getTopicColorTier(clarity);
                                const inputId = `onboarding-topic-${scopeSubjectMeta.id}-${topic.code}`;
                                return (
                                  <label
                                    key={topic.code}
                                    htmlFor={inputId}
                                    className={`subtopic-check tier-${tier} ${
                                      active ? "active" : ""
                                    }`}
                                  >
                                    <input
                                      id={inputId}
                                      name={`topic-${scopeSubjectMeta.id}-${topic.code}`}
                                      type="checkbox"
                                      checked={active}
                                      onChange={() =>
                                        toggleFocusTopic(
                                          scopeSubjectMeta.id,
                                          topic.code,
                                        )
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
                  </div>
                )}
              </div>
            )}

            <div
              className="row-between"
              style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}
            >
              <button
                type="button"
                className="btn"
                onClick={() => setStep("subjects")}
              >
                &larr; Back to Subjects
              </button>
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
                  {saving
                    ? "Saving..."
                    : isFirstTime
                      ? "Start Studying"
                      : "Save Setup"}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
