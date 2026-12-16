import { useMemo, useState } from "react";
import type { Level, Manifest, SubjectSummary, UserSubject } from "../types.ts";
import { saveSubjects } from "../lib/api.ts";

interface OnboardingModalProps {
  manifest: Manifest;
  initialSubjects: UserSubject[];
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
  const [expandedTopicsFor, setExpandedTopicsFor] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        const defaultLevel: Level = sub.levels.includes("HL") ? "HL" : sub.levels[0] ?? "SL";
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
    <div className="backdrop" role="dialog" aria-modal="true" aria-label="Configure subjects">
      <div className="modal stack-md">
        <div className="row-between">
          <div>
            <h2 className="section-title">Your IBDP subjects &amp; daily target</h2>
            <p className="muted" style={{ margin: "2px 0 0", fontSize: 13 }}>
              Pick the subjects you are revising. Leave focus topics unselected for the full syllabus.
            </p>
          </div>
          {canDismiss && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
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
          <label className="row" style={{ fontSize: 13, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={includeLegacyEras}
              onChange={(e) => setIncludeLegacyEras(e.target.checked)}
            />
            <span>Include legacy syllabus eras</span>
          </label>
        </div>

        <input
          className="input"
          type="search"
          placeholder="Search IBDP subjects..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <div className="stack-sm" style={{ maxHeight: 340, overflowY: "auto" }}>
          {filteredSubjects.map((sub) => {
            const chosen = drafts[sub.id];
            const isExpanded = expandedTopicsFor === sub.id;
            const visibleTopics = sub.topics.filter(
              (t) => !chosen || chosen.level === "HL" || !t.hl,
            );

            return (
              <div key={sub.id} className="card card-sm stack-sm">
                <div className="row-between">
                  <label className="row" style={{ cursor: "pointer", flex: 1 }}>
                    <input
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
                        onClick={() =>
                          setExpandedTopicsFor(isExpanded ? null : sub.id)
                        }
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
                      <span className="muted" style={{ fontSize: 12.5 }}>
                        Optional: restrict drill to specific syllabus topics
                      </span>
                      {chosen.focusTopics.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => clearFocusTopics(sub.id)}
                        >
                          Reset to all syllabus topics
                        </button>
                      )}
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      {visibleTopics.map((topic) => {
                        const active = chosen.focusTopics.includes(topic.code);
                        return (
                          <button
                            key={topic.code}
                            type="button"
                            className={`btn btn-sm ${active ? "btn-primary" : ""}`}
                            onClick={() => toggleFocusTopic(sub.id, topic.code)}
                          >
                            <span className="mono">{topic.code}</span> {topic.title}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="row-between" style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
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
