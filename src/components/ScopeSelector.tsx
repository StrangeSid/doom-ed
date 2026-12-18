import { useEffect, useMemo, useRef, useState } from "react";
import type { Level, SubjectSummary, TopicClarityRow, TopicInfo } from "../types.ts";
import {
  compareTopicCodes,
  compareUnitKeys,
  getCompactTopicLabel,
  getTopicColorTier,
  getUnitInfo,
  isTopicHlOnly,
  isTopicVisibleForLevel,
  isVerboseSlugTopicCode,
} from "../lib/format.ts";

interface ScopeSelectorProps {
  subject: SubjectSummary;
  level: Level;
  /** Empty array + !isCustomMode means "Full syllabus" (all visible topics active). */
  focusTopics: string[];
  isCustomMode: boolean;
  topicClarity?: TopicClarityRow[];
  disabled?: boolean;
  maxHeight?: number;
  onChange: (nextFocusTopics: string[], nextCustomMode: boolean) => void;
}

function UnitTriStateCheckbox({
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
    if (ref.current) {
      ref.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  return (
    <input
      ref={ref}
      type="checkbox"
      className="ut-unitcheck"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={onChange}
    />
  );
}

export function ScopeSelector({
  subject,
  level,
  focusTopics,
  isCustomMode,
  topicClarity = [],
  disabled = false,
  maxHeight,
  onChange,
}: ScopeSelectorProps) {
  const [search, setSearch] = useState("");
  const [expandedUnits, setExpandedUnits] = useState<Record<string, boolean>>({});

  const visibleTopics = useMemo(
    () => subject.topics.filter((t) => isTopicVisibleForLevel(t, level)),
    [subject.topics, level],
  );

  const visibleCodeSet = useMemo(
    () => new Set(visibleTopics.map((t) => t.code)),
    [visibleTopics],
  );

  const selectedSet = useMemo(() => {
    if (!isCustomMode && focusTopics.length === 0) {
      return new Set(visibleTopics.map((t) => t.code));
    }
    return new Set(focusTopics.filter((c) => visibleCodeSet.has(c)));
  }, [isCustomMode, focusTopics, visibleTopics, visibleCodeSet]);

  const clarityMap = useMemo(
    () => new Map(topicClarity.map((c) => [`${c.subjectId}::${c.topicCode}`, c])),
    [topicClarity],
  );

  const filteredTopics = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return visibleTopics;
    return visibleTopics.filter(
      (t) =>
        t.code.toLowerCase().includes(q) ||
        t.title.toLowerCase().includes(q) ||
        getUnitInfo(t.code).unitLabel.toLowerCase().includes(q),
    );
  }, [visibleTopics, search]);

  const groupedUnits = useMemo(() => {
    const unitMap = new Map<string, { unitLabel: string; topics: TopicInfo[] }>();
    for (const topic of filteredTopics) {
      const { unitKey, unitLabel } = getUnitInfo(topic.code);
      const existing = unitMap.get(unitKey);
      if (existing) {
        existing.topics.push(topic);
      } else {
        unitMap.set(unitKey, { unitLabel, topics: [topic] });
      }
    }
    return Array.from(unitMap.entries())
      .sort(([a], [b]) => compareUnitKeys(a, b))
      .map(([unitKey, entry]) => ({
        unitKey,
        unitLabel: entry.unitLabel,
        topics: [...entry.topics].sort((a, b) => compareTopicCodes(a.code, b.code)),
      }));
  }, [filteredTopics]);

  // Reset per-subject UI state cleanly when switching subject tabs
  useEffect(() => {
    setSearch("");
    setExpandedUnits({});
  }, [subject.id]);

  const defaultExpandAll = groupedUnits.length <= 4;
  const isSearching = search.trim().length > 0;

  const isUnitExpanded = (unitKey: string, selectedInUnit: number, unitLength: number) => {
    if (isSearching) return true;
    const explicit = expandedUnits[unitKey];
    if (typeof explicit === "boolean") return explicit;
    if (selectedInUnit > 0 && selectedInUnit < unitLength) return true;
    return defaultExpandAll;
  };

  const toggleExpandUnit = (unitKey: string, currentExpanded: boolean) => {
    setExpandedUnits((prev) => ({ ...prev, [unitKey]: !currentExpanded }));
  };

  const setAllExpanded = (open: boolean) => {
    const next: Record<string, boolean> = {};
    for (const u of groupedUnits) {
      next[u.unitKey] = open;
    }
    setExpandedUnits(next);
  };

  const selectedQuestions = useMemo(
    () =>
      visibleTopics
        .filter((t) => selectedSet.has(t.code))
        .reduce((acc, t) => acc + t.total, 0),
    [visibleTopics, selectedSet],
  );

  const emitSet = (nextSet: Set<string>) => {
    if (nextSet.size >= visibleTopics.length) {
      onChange([], false);
    } else {
      onChange(Array.from(nextSet), true);
    }
  };

  const toggleTopic = (code: string) => {
    const next = new Set(selectedSet);
    if (next.has(code)) next.delete(code);
    else next.add(code);
    emitSet(next);
  };

  const toggleUnit = (unitCodes: string[], currentlyAllSelected: boolean) => {
    const next = new Set(selectedSet);
    if (currentlyAllSelected) {
      for (const c of unitCodes) next.delete(c);
    } else {
      for (const c of unitCodes) next.add(c);
    }
    emitSet(next);
  };

  const anyExpanded = groupedUnits.some((u) => {
    const sel = u.topics.filter((t) => selectedSet.has(t.code)).length;
    return isUnitExpanded(u.unitKey, sel, u.topics.length);
  });

  return (
    <div className="ut-card">
      <div className="ut-head">
        <div className="ut-head-info">
          <span className="ut-mode-label">
            {!isCustomMode ? "Full syllabus" : "Custom exam scope"}
          </span>
          <span className="ut-count mono">
            {selectedSet.size}/{visibleTopics.length} topics &middot; {selectedQuestions} Qs
          </span>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {groupedUnits.length > 1 && (
            <button
              type="button"
              className="ut-linkbtn"
              onClick={() => setAllExpanded(!anyExpanded)}
            >
              {anyExpanded ? "Collapse units" : "Expand units"}
            </button>
          )}
          <button
            type="button"
            className="ut-linkbtn"
            disabled={disabled || (!isCustomMode && selectedSet.size === visibleTopics.length)}
            onClick={() => onChange([], false)}
          >
            Select all
          </button>
          <button
            type="button"
            className="ut-linkbtn"
            disabled={disabled || selectedSet.size === 0}
            onClick={() => onChange([], true)}
          >
            Clear
          </button>
        </div>
      </div>

      <div className="ut-search-wrap">
        <input
          id={`ut-search-${subject.id}`}
          name={`utSearch-${subject.id}`}
          className="input"
          type="search"
          placeholder="Filter units or subtopics (e.g. 2.1, A1.2, equilibrium)..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="ut-list" style={maxHeight ? { maxHeight } : undefined}>
        {groupedUnits.length === 0 ? (
          <p className="muted" style={{ margin: "12px 10px", fontSize: 13 }}>
            No subtopics match &ldquo;{search}&rdquo;.
          </p>
        ) : (
          groupedUnits.map((unit) => {
            const unitCodes = unit.topics.map((t) => t.code);
            const selectedInUnit = unitCodes.filter((c) => selectedSet.has(c)).length;
            const unitAllSelected =
              unitCodes.length > 0 && selectedInUnit === unitCodes.length;
            const unitIndeterminate =
              selectedInUnit > 0 && selectedInUnit < unitCodes.length;
            const unitQs = unit.topics.reduce((acc, t) => acc + t.total, 0);
            const expanded = isUnitExpanded(unit.unitKey, selectedInUnit, unit.topics.length);

            return (
              <section key={unit.unitKey} className="ut-unit">
                <div
                  className={`ut-unitrow ${
                    unitAllSelected || unitIndeterminate ? "has-checked" : ""
                  }`}
                >
                  <UnitTriStateCheckbox
                    checked={unitAllSelected}
                    indeterminate={unitIndeterminate}
                    disabled={disabled}
                    label={`Select all of ${unit.unitLabel}`}
                    onChange={() => toggleUnit(unitCodes, unitAllSelected)}
                  />
                  <button
                    type="button"
                    className="ut-unit-toggle"
                    aria-expanded={expanded}
                    onClick={() => toggleExpandUnit(unit.unitKey, expanded)}
                  >
                    <span className="ut-uname">{unit.unitLabel}</span>
                    <span className="ut-ucount">
                      {selectedInUnit}/{unit.topics.length} topics &middot; {unitQs} Qs
                    </span>
                    <span className="ut-chevron" aria-hidden="true">
                      {expanded ? "▾" : "▸"}
                    </span>
                  </button>
                </div>

                {expanded &&
                  unit.topics.map((topic) => {
                    const isChecked = selectedSet.has(topic.code);
                    const clarity = clarityMap.get(`${subject.id}::${topic.code}`);
                    const tier = getTopicColorTier(clarity);
                    const cbId = `ut-topic-${subject.id}-${topic.code}`;
                    return (
                      <label
                        key={topic.code}
                        htmlFor={cbId}
                        className={`ut-topicrow ${isChecked ? "is-checked" : ""}`}
                      >
                        <input
                          id={cbId}
                          type="checkbox"
                          className="ut-topiccheck"
                          checked={isChecked}
                          disabled={disabled}
                          onChange={() => toggleTopic(topic.code)}
                        />
                        <span
                          className={`topic-dot tier-${tier}`}
                          title={
                            clarity && clarity.attemptsCount > 0
                              ? `${Math.round(clarity.clarityScore)}% clarity`
                              : "Unseen"
                          }
                          aria-hidden="true"
                        />
                        {!isVerboseSlugTopicCode(topic.code) ? (
                          <>
                            <span className="ut-tcode mono">{topic.code}</span>
                            <span className="ut-ttitle">{topic.title}</span>
                          </>
                        ) : (
                          <span className="ut-ttitle">
                            {topic.title && topic.title !== topic.code
                              ? topic.title
                              : getCompactTopicLabel(null, subject.id, topic.code)}
                          </span>
                        )}
                        {isTopicHlOnly(topic) && <span className="pill">HL</span>}
                        <span className="ut-tcount">
                          {clarity && clarity.attemptsCount > 0
                            ? `${Math.round(clarity.clarityScore)}% · ${topic.total} Qs`
                            : `${topic.total} Qs`}
                        </span>
                      </label>
                    );
                  })}
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
