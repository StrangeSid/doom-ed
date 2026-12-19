import { useEffect, useMemo, useState } from "react";
import type {
  Level,
  Manifest,
  SubjectSummary,
  TopicClarityRow,
  UserSubject,
} from "../types.ts";
import { saveSubjects } from "../lib/api.ts";
import { DAILY_MARK_TARGETS, resolveDailyMarkBudget } from "../lib/drillPlanner.ts";
import { pruneFocusTopicsForLevel } from "../lib/format.ts";
import { ScopeSelector } from "./ScopeSelector.tsx";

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

function buildInitialDraft(
  manifest: Manifest,
  initialSubjects: UserSubject[],
): Record<string, UserSubject> {
  const map: Record<string, UserSubject> = {};
  for (const s of initialSubjects) {
    const subMeta = manifest.subjects.find((m) => m.id === s.subjectId);
    if (subMeta) {
      map[s.subjectId] = {
        ...s,
        focusTopics: pruneFocusTopicsForLevel(subMeta, s.level, s.focusTopics ?? []),
      };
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
  const [dailyGoal, setDailyGoal] = useState<number>(() =>
    resolveDailyMarkBudget(initialSubjects),
  );
  const [includeLegacyEras, setIncludeLegacyEras] = useState<boolean>(
    initialSubjects.some((s) => s.includeLegacyEras),
  );
  const [search, setSearch] = useState("");
  const [scopeSubjectId, setScopeSubjectId] = useState<string>(
    () => initialSubjects[0]?.subjectId ?? "",
  );
  const [customModeBySubj, setCustomModeBySubj] = useState<Record<string, boolean>>(
    () => {
      const initial = buildInitialDraft(manifest, initialSubjects);
      const m: Record<string, boolean> = {};
      for (const s of Object.values(initial)) {
        const subMeta = manifest.subjects.find((sub) => sub.id === s.subjectId);
        const visibleCount = subMeta
          ? pruneFocusTopicsForLevel(
              subMeta,
              s.level,
              subMeta.topics.map((t) => t.code),
            ).length
          : 0;
        const len = s.focusTopics.length;
        m[s.subjectId] = len > 0 && (visibleCount === 0 || len < visibleCount);
      }
      return m;
    },
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setStep(initialStep);
  }, [initialStep]);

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
    const subMeta = manifest.subjects.find((m) => m.id === subjectId);
    const cur = drafts[subjectId];
    if (!cur) return;
    const pruned = pruneFocusTopicsForLevel(subMeta, level, cur.focusTopics);
    const visibleCount = subMeta
      ? pruneFocusTopicsForLevel(
          subMeta,
          level,
          subMeta.topics.map((t) => t.code),
        ).length
      : 0;
    const coversAllVisible = visibleCount > 0 && pruned.length >= visibleCount;
    // Switching HL -> SL strips HL topics; if none remain or all visible SL topics are covered, normalize to Full SL scope
    const hadCustom = Boolean(customModeBySubj[subjectId]);
    const keepCustom = hadCustom && pruned.length > 0 && !coversAllVisible;
    if (hadCustom && !keepCustom) {
      setCustomModeBySubj((prev) => ({ ...prev, [subjectId]: false }));
    }
    setDrafts((prev) => {
      const existing = prev[subjectId];
      if (!existing) return prev;
      return {
        ...prev,
        [subjectId]: {
          ...existing,
          level,
          focusTopics: keepCustom ? pruned : [],
        },
      };
    });
  };

  const handleScopeChange = (
    subjectId: string,
    nextFocusTopics: string[],
    nextCustomMode: boolean,
  ) => {
    setError(null);
    setCustomModeBySubj((prev) => ({ ...prev, [subjectId]: nextCustomMode }));
    setDrafts((prev) => {
      const cur = prev[subjectId];
      if (!cur) return prev;
      return { ...prev, [subjectId]: { ...cur, focusTopics: nextFocusTopics } };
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
    const emptyCustom = Object.values(drafts).find(
      (s) => customModeBySubj[s.subjectId] && s.focusTopics.length === 0,
    );
    if (emptyCustom) {
      const subName =
        manifest.subjects.find((m) => m.id === emptyCustom.subjectId)?.name ??
        emptyCustom.subjectId;
      setScopeSubjectId(emptyCustom.subjectId);
      setError(
        `Pick at least one topic for ${subName}, or click Select all.`,
      );
      return;
    }

    const list = Object.values(drafts).map((s) => {
      const subMeta = manifest.subjects.find((m) => m.id === s.subjectId);
      const prunedFocus = pruneFocusTopicsForLevel(subMeta, s.level, s.focusTopics);
      return {
        ...s,
        dailyGoal,
        includeLegacyEras,
        focusTopics: customModeBySubj[s.subjectId] ? prunedFocus : [],
      };
    });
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

  return (
    <div
      className="backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={isFirstTime ? "Welcome setup" : "Configure subjects and syllabus scope"}
    >
      <div className="modal modal-wide">
        <div className="modal-head">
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
                  : "Check whole units or expand any unit to choose individual subtopics."}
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

          <div className="tab-bar" role="tablist" aria-label="Setup steps" style={{ marginBottom: 0 }}>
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
        </div>

        <div className="modal-body">
          {step === "subjects" ? (
            <>
              <div className="row-between">
                <div className="row" style={{ gap: 6 }}>
                  <span className="label" style={{ margin: 0 }}>
                    Daily target:
                  </span>
                  {DAILY_MARK_TARGETS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={`btn btn-sm ${dailyGoal === n ? "btn-primary" : ""}`}
                      onClick={() => setDailyGoal(n)}
                    >
                      {n} marks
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

              <div className="onboarding-sub-grid">
                {filteredSubjects.map((sub) => {
                  const chosen = drafts[sub.id];
                  return (
                    <div
                      key={sub.id}
                      className={`card card-sm row-between ${chosen ? "sub-card-selected" : ""}`}
                    >
                      <label
                        className="row"
                        htmlFor={`onboarding-sub-${sub.id}`}
                        style={{ cursor: "pointer", flex: 1, minWidth: 0 }}
                      >
                        <input
                          id={`onboarding-sub-${sub.id}`}
                          name={`subject-${sub.id}`}
                          type="checkbox"
                          checked={Boolean(chosen)}
                          onChange={() => toggleSubject(sub)}
                        />
                        <span style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {sub.name}
                        </span>
                      </label>

                      {chosen ? (
                        <div className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
                          {sub.levels.map((lvl) => (
                            <button
                              key={lvl}
                              type="button"
                              className={`btn btn-sm ${
                                chosen.level === lvl ? "btn-primary" : ""
                              }`}
                              style={{ minHeight: 30, padding: "0 9px", fontSize: 12 }}
                              onClick={() => setLevel(sub.id, lvl)}
                            >
                              {lvl}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="muted mono" style={{ fontSize: 12 }}>
                          {sub.questions} Qs
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <div className="row-between" style={{ gap: 10 }}>
                <div className="scope-subj-tabs" role="tablist" aria-label="Configured subjects">
                  {selectedSubjectIds.map((id) => {
                    const subMeta = manifest.subjects.find((m) => m.id === id);
                    const d = drafts[id];
                    const isCust = Boolean(customModeBySubj[id]);
                    const active = id === activeScopeSubjectId;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        className={`scope-subj-tab ${active ? "active" : ""}`}
                        onClick={() => setScopeSubjectId(id)}
                      >
                        <span>{subMeta?.name ?? id}</span>
                        <span className="mono scope-subj-count">
                          {d.level} &middot; {!isCust ? "All" : d.focusTopics.length}
                        </span>
                      </button>
                    );
                  })}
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

              {scopeSubjectMeta && scopeSubjectDraft && (
                <ScopeSelector
                  subject={scopeSubjectMeta}
                  level={scopeSubjectDraft.level}
                  focusTopics={scopeSubjectDraft.focusTopics}
                  isCustomMode={Boolean(customModeBySubj[scopeSubjectMeta.id])}
                  topicClarity={topicClarity}
                  onChange={(nextFocus, nextCustom) =>
                    handleScopeChange(scopeSubjectMeta.id, nextFocus, nextCustom)
                  }
                />
              )}
            </>
          )}
        </div>

        <div className="modal-foot">
          {step === "subjects" ? (
            <>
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
            </>
          ) : (
            <>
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
            </>
          )}
        </div>
      </div>
    </div>
  );
}
