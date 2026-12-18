import { useEffect, useMemo, useState } from "react";
import type {
  Manifest,
  ResourceItem,
  ResourcesCatalog,
  TopicClarityRow,
} from "../types.ts";
import { loadResources } from "../lib/data.ts";
import {
  getClassificationMeta,
  getCompactTopicLabel,
  getSubjectName,
  getTopicTitle,
} from "../lib/format.ts";

interface LearnDrawerProps {
  open: boolean;
  subjectId: string;
  topicCode: string;
  manifest: Manifest | null;
  topicClarity: TopicClarityRow[];
  onClose: () => void;
}

const RESOURCE_GROUPS = [
  "Syllabus & Guides",
  "Notes",
  "Textbooks",
  "Examiner Reports",
  "Past Papers & Markschemes",
  "Other",
] as const;

type ResourceGroupName = (typeof RESOURCE_GROUPS)[number];

function mapResourceGroup(rtype: string): ResourceGroupName {
  const norm = rtype.trim().toLowerCase();
  if (norm.includes("syllabus") || norm.includes("guide")) return "Syllabus & Guides";
  if (norm.includes("note") || norm.includes("summary") || norm.includes("revision")) {
    return "Notes";
  }
  if (norm.includes("textbook") || norm.includes("book")) return "Textbooks";
  if (norm.includes("examiner") || norm.includes("report")) return "Examiner Reports";
  if (norm.includes("paper") || norm.includes("markscheme") || norm.includes("specimen")) {
    return "Past Papers & Markschemes";
  }
  return "Other";
}

export function LearnDrawer({
  open,
  subjectId,
  topicCode,
  manifest,
  topicClarity,
  onClose,
}: LearnDrawerProps) {
  const [catalog, setCatalog] = useState<ResourcesCatalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || catalog) return;
    let active = true;
    setLoading(true);
    loadResources()
      .then((data) => {
        if (active) setCatalog(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load resources");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, catalog]);

  const clarityRow = useMemo(
    () =>
      topicClarity.find(
        (c) => c.subjectId === subjectId && c.topicCode === topicCode,
      ),
    [topicClarity, subjectId, topicCode],
  );

  const groupedResources = useMemo(() => {
    if (!catalog) return new Map<ResourceGroupName, ResourceItem[]>();
    const direct = catalog[subjectId] ?? [];
    const list =
      direct.length > 0
        ? direct
        : Object.values(catalog)
            .flat()
            .filter((r) => r.subject === subjectId);

    const matched = list.filter(
      (r) => r.topics.length === 0 || r.topics.includes(topicCode),
    );
    const items = matched.length > 0 ? matched : list;

    // Sort topic-specific resources before general ones
    const sorted = [...items].sort((a, b) => {
      const aSpec = a.topics.includes(topicCode) ? 0 : 1;
      const bSpec = b.topics.includes(topicCode) ? 0 : 1;
      if (aSpec !== bSpec) return aSpec - bSpec;
      return (b.year || "").localeCompare(a.year || "");
    });

    const groups = new Map<ResourceGroupName, ResourceItem[]>();
    for (const item of sorted) {
      const group = mapResourceGroup(item.rtype);
      const arr = groups.get(group) ?? [];
      arr.push(item);
      groups.set(group, arr);
    }
    return groups;
  }, [catalog, subjectId, topicCode]);

  if (!open) return null;

  const subjectName = getSubjectName(manifest, subjectId);
  const topicTitle = getTopicTitle(manifest, subjectId, topicCode);
  const clarityScore = clarityRow ? Math.round(clarityRow.clarityScore) : 0;

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Topic resources"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="drawer">
        <div className="stack-md">
          <div className="row-between">
            <div>
              <div className="row" style={{ gap: 6 }}>
                <span className="pill">{subjectName}</span>
                <span className="pill mono">
                  {getCompactTopicLabel(manifest, subjectId, topicCode)}
                </span>
              </div>
              <h2 className="section-title" style={{ marginTop: 8 }}>
                {topicTitle}
              </h2>
            </div>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Close
            </button>
          </div>

          <div className="card card-sm stack-sm">
            <div className="row-between">
              <span style={{ fontSize: 13, fontWeight: 500 }}>Topic clarity</span>
              <span className="mono" style={{ fontSize: 13 }}>
                {clarityRow ? `${clarityScore}%` : "Unseen (0% baseline)"}
              </span>
            </div>
            <div className="meter">
              <div className="meter-fill" style={{ width: `${clarityScore}%` }} />
            </div>
            <div className="row" style={{ gap: 8, marginTop: 4 }}>
              <span className="pill pill-danger">
                {getClassificationMeta("concept_gap").shortLabel}:{" "}
                {clarityRow?.conceptGaps ?? 0}
              </span>
              <span className="pill pill-warn">
                {getClassificationMeta("command_term").shortLabel}:{" "}
                {clarityRow?.commandTermMisses ?? 0}
              </span>
              <span className="pill">
                {getClassificationMeta("careless").shortLabel}:{" "}
                {clarityRow?.carelessCount ?? 0}
              </span>
            </div>
          </div>

          {loading && <p className="muted">Loading IB resources...</p>}
          {error && <div className="banner banner-error">{error}</div>}

          {!loading && !error && groupedResources.size === 0 && (
            <p className="muted" style={{ fontSize: 13.5 }}>
              No catalogued online resources found for this subject yet.
            </p>
          )}

          <div className="stack-md">
            {RESOURCE_GROUPS.map((group) => {
              const items = groupedResources.get(group);
              if (!items || items.length === 0) return null;
              return (
                <div key={group} className="stack-sm">
                  <h3 style={{ margin: 0, fontSize: 13.5, fontWeight: 600 }}>{group}</h3>
                  {items.slice(0, 12).map((item) => (
                    <a
                      key={item.sha256 + item.url}
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="subtle-link-card"
                    >
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 13.5,
                            fontWeight: 500,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {item.title}
                        </div>
                        <div className="row" style={{ gap: 6, marginTop: 3 }}>
                          {item.year && <span className="pill mono">{item.year}</span>}
                          {item.level && <span className="pill">{item.level}</span>}
                          {item.source && (
                            <span className="muted" style={{ fontSize: 12 }}>
                              {item.source}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="muted" style={{ fontSize: 12.5, flexShrink: 0 }}>
                        Open ↗
                      </span>
                    </a>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </aside>
    </div>
  );
}
