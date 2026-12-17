import { useEffect, useState } from "react";
import type {
  Classification,
  Manifest,
  QuestionRecord,
  QuestionStateRow,
  TopicClarityRow,
} from "../types.ts";
import type { PlannedQuestion } from "../lib/drillPlanner.ts";
import { resolveAssetUrl } from "../lib/data.ts";
import {
  explainMistake,
  generateVariant,
  recordAttempt,
  type ExplainMistakeResponse,
} from "../lib/api.ts";
import {
  CLASSIFICATION_META,
  formatCaseStudyBlocks,
  getDifficultyPillClass,
  getSubjectName,
  getTopicTitle,
} from "../lib/format.ts";

import { MathText } from "./MathText.tsx";

function formatPartLabel(label: string, idx: number): string {
  const trimmed = label.trim();
  if (!trimmed) return `Part ${idx + 1}`;
  if (trimmed === "(i(ii)))") return "(ii)";
  if (trimmed.startsWith("(") && trimmed.endsWith(")")) return trimmed;
  if (trimmed.endsWith(")")) return trimmed;
  return `(${trimmed})`;
}

function isMarkschemeAsset(asset: { location?: string; for_part?: string }): boolean {
  if (asset.location === "markscheme") return true;
  const fp = (asset.for_part ?? "").trim().toLowerCase();
  return /scheme|markscheme/.test(fp) || fp === "ms";
}

function mergeMarkschemeBlocks(lines: string[]): string[] {
  const merged: string[] = [];
  let inBlock = false;
  let buf: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "$$") {
      if (!inBlock) {
        inBlock = true;
        buf = ["$$"];
      } else {
        buf.push("$$");
        merged.push(buf.join("\n"));
        inBlock = false;
        buf = [];
      }
    } else if (inBlock) {
      buf.push(line);
    } else {
      merged.push(line);
    }
  }
  if (inBlock && buf.length > 0) {
    merged.push(buf.join("\n"));
  }
  return merged;
}

interface DrillViewProps {
  queue: PlannedQuestion[];
  title: string;
  manifest: Manifest | null;
  onAttemptRecorded: (payload: {
    questionState?: QuestionStateRow;
    topicClarity?: TopicClarityRow;
  }) => void;
  onOpenLearn: (subjectId: string, topicCode: string) => void;
  onFinishSession: () => void;
}

export function DrillView({
  queue,
  title,
  manifest,
  onAttemptRecorded,
  onOpenLearn,
  onFinishSession,
}: DrillViewProps) {
  const [index, setIndex] = useState(0);
  const [activeVariant, setActiveVariant] = useState<QuestionRecord | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [working, setWorking] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [hiddenImages, setHiddenImages] = useState<Record<string, boolean>>({});
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [recording, setRecording] = useState(false);
  const [recordedChoice, setRecordedChoice] = useState<Classification | null>(null);
  const [needsLearnPrompt, setNeedsLearnPrompt] = useState(false);
  const [aiBusy, setAiBusy] = useState<"variant" | "explain" | null>(null);
  const [aiExplanation, setAiExplanation] = useState<ExplainMistakeResponse | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [completedCount, setCompletedCount] = useState(0);
  const [caseStudyCollapsed, setCaseStudyCollapsed] = useState(false);

  // Reset queue index when queue identity changes
  const queueSignature = queue.map((q) => q.question.id).join(",");
  useEffect(() => {
    setIndex(0);
    setCompletedCount(0);
  }, [queueSignature]);

  const currentItem = queue[index] ?? null;
  const question = activeVariant ?? currentItem?.question ?? null;

  const resetQuestionState = () => {
    setActiveVariant(null);
    setAnswers({});
    setWorking("");
    setRevealed(false);
    setHiddenImages({});
    setStartedAt(Date.now());
    setRecordedChoice(null);
    setNeedsLearnPrompt(false);
    setAiExplanation(null);
    setErrorBanner(null);
    setCaseStudyCollapsed(false);
  };

  const selectIndex = (nextIdx: number) => {
    setIndex(nextIdx);
    resetQuestionState();
  };

  if (queue.length === 0) {
    return (
      <div className="card page-narrow stack-md">
        <h2 className="section-title">{title}</h2>
        <p className="muted" style={{ margin: 0 }}>
          No questions queued right now. Choose a topic from Topics or adjust your enrolled subjects.
        </p>
        <div>
          <button type="button" className="btn btn-primary" onClick={onFinishSession}>
            Back to Today
          </button>
        </div>
      </div>
    );
  }

  if (completedCount >= queue.length || !question) {
    return (
      <div className="card page-narrow stack-md">
        <h2 className="section-title">Session complete</h2>
        <p className="muted" style={{ margin: 0 }}>
          You classified {completedCount} {completedCount === 1 ? "question" : "questions"} in{" "}
          {title}.
        </p>
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={onFinishSession}>
            Return to Today
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setCompletedCount(0);
              selectIndex(0);
            }}
          >
            Review queue again
          </button>
        </div>
      </div>
    );
  }

  const advanceNext = () => {
    if (index + 1 < queue.length) {
      selectIndex(index + 1);
    } else {
      setCompletedCount(queue.length);
    }
  };

  const handleClassify = async (classification: Classification) => {
    setRecording(true);
    setErrorBanner(null);
    const timeSpentSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    try {
      const res = await recordAttempt({
        questionId: question.id,
        subjectId: question.subject,
        topicCode: question.topic,
        difficulty: question.difficulty,
        classification,
        timeSpentSec,
        isVariant: Boolean(question.isAiVariant),
      });
      onAttemptRecorded({
        questionState: res.questionState,
        topicClarity: res.topicClarity,
      });
      setCompletedCount((c) => Math.max(c, index + 1));
      setRecordedChoice(classification);

      const meta = CLASSIFICATION_META.find((m) => m.value === classification);
      if (meta?.needsReviewPrompt) {
        setNeedsLearnPrompt(true);
      } else {
        advanceNext();
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to save attempt");
    } finally {
      setRecording(false);
    }
  };

  const handleVariant = async () => {
    const baseQuestion = currentItem?.question ?? question;
    if (!baseQuestion) return;
    setAiBusy("variant");
    setErrorBanner(null);
    try {
      const res = await generateVariant({
        question: baseQuestion,
        mode: "shuffle",
      });
      setActiveVariant({ ...res.variant, isAiVariant: true });
      setAnswers({});
      setRevealed(false);
      setRecordedChoice(null);
      setNeedsLearnPrompt(false);
      setAiExplanation(null);
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : "AI variant unavailable (LLM not configured on server)",
      );
    } finally {
      setAiBusy(null);
    }
  };

  const handleExplain = async () => {
    setAiBusy("explain");
    setErrorBanner(null);
    const combinedAnswer = [
      ...Object.entries(answers)
        .sort(([a], [b]) => Number(a) - Number(b))
        .map(([idx, val]) => `Part ${Number(idx) + 1}: ${val}`),
      working ? `Working: ${working}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    try {
      const res = await explainMistake({
        question,
        studentWorking: combinedAnswer || undefined,
        classification: recordedChoice ?? "concept_gap",
      });
      setAiExplanation(res);
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : "AI explanation unavailable (LLM not configured on server)",
      );
    } finally {
      setAiBusy(null);
    }
  };

  const assets = question.assets ?? [];
  const stemAssets = assets.filter((a) => !isMarkschemeAsset(a));
  const schemeAssets = assets.filter((a) => isMarkschemeAsset(a));
  const topicTitle = getTopicTitle(manifest, question.subject, question.topic);
  const isCaseStudy =
    question.stem.length > 500 ||
    /\[Case\s+Study\]|Text\s+[A-Z]:/i.test(question.stem);
  const caseStudyBlocks = isCaseStudy
    ? formatCaseStudyBlocks(question.stem)
    : null;

  return (
    <div className="drill-layout">
      {/* Queue sidebar */}
      <aside className="card card-sm stack-sm">
        <div className="row-between">
          <span style={{ fontSize: 13, fontWeight: 600 }}>{title}</span>
          <span className="pill mono">
            {index + 1} / {queue.length}
          </span>
        </div>
        <div className="queue-list">
          {queue.map((item, i) => (
            <button
              key={item.question.id}
              type="button"
              className={`queue-item ${i === index ? "active" : ""}`}
              onClick={() => selectIndex(i)}
            >
              <div className="row-between" style={{ gap: 4 }}>
                <span className="mono" style={{ fontWeight: 600 }}>
                  {item.question.topic}
                </span>
                {item.question.total > 0 && (
                  <span className="muted">{item.question.total}m</span>
                )}
              </div>
              <div className="muted" style={{ fontSize: 11.5 }}>
                {item.reason}
              </div>
            </button>
          ))}
        </div>
      </aside>

      {/* Single-question workspace */}
      <div className="stack-md">
        <div className="card stack-md">
          {/* Header badges */}
          <div className="row-between">
            <div className="row" style={{ gap: 6 }}>
              <span className="pill">{getSubjectName(manifest, question.subject)}</span>
              <span className="pill mono">
                {question.topic}
                {topicTitle !== question.topic ? ` · ${topicTitle}` : ""}
              </span>
              <span className={`pill ${getDifficultyPillClass(question.difficulty)}`}>
                {question.difficulty}
              </span>
              {question.prov && <span className="pill mono">{question.prov}</span>}
              {question.isAiVariant && <span className="pill pill-accent">AI Variant</span>}
            </div>
            <div className="row" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onOpenLearn(question.subject, question.topic)}
              >
                Learn / Resources
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={aiBusy !== null}
                onClick={handleVariant}
              >
                {aiBusy === "variant" ? "Generating..." : "Shuffle / AI Variant"}
              </button>
            </div>
          </div>

          {errorBanner && <div className="banner banner-error">{errorBanner}</div>}

          {/* Question stem */}
          {caseStudyBlocks ? (
            <div className="case-study-box">
              <div className="case-study-header row-between">
                <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>
                  Case Study / Stimulus
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-expanded={!caseStudyCollapsed}
                  onClick={() => setCaseStudyCollapsed((v) => !v)}
                >
                  {caseStudyCollapsed ? "Expand" : "Collapse"}
                </button>
              </div>
              {!caseStudyCollapsed && (
                <div className="case-study-body">
                  {caseStudyBlocks.map((block, bIdx) => {
                    if (block.kind === "heading") {
                      return (
                        <h4 key={bIdx} className="case-study-heading">
                          <MathText text={block.text} hasAssets={stemAssets.length > 0} />
                        </h4>
                      );
                    }
                    if (block.kind === "list_item") {
                      return (
                        <p key={bIdx} className="case-study-list-item">
                          <MathText text={block.text} hasAssets={stemAssets.length > 0} />
                        </p>
                      );
                    }
                    return (
                      <p key={bIdx} className="case-study-para">
                        <MathText text={block.text} hasAssets={stemAssets.length > 0} />
                      </p>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="question-stem">
              <MathText text={question.stem} hasAssets={stemAssets.length > 0} />
            </div>
          )}

          {/* Figures */}
          {stemAssets.length > 0 && (
            <div className="stack-sm">
              {stemAssets.map((asset, idx) => {
                const src = resolveAssetUrl(asset, question);
                const key = `${question.id}-img-${idx}`;
                if (!src || hiddenImages[key]) return null;
                return (
                  <img
                    key={key}
                    src={src}
                    alt={`Figure ${idx + 1}`}
                    className="figure-img"
                    onError={() =>
                      setHiddenImages((prev) => ({ ...prev, [key]: true }))
                    }
                  />
                );
              })}
            </div>
          )}

          {/* Parts */}
          <div className="stack-md">
            {question.parts.map(([label, text, marks, markschemeLines], idx) => {
              const partDisplay = formatPartLabel(label, idx);
              const showPartText =
                Boolean(text) &&
                !(question.parts.length === 1 && text.trim() === question.stem.trim());
              const mergedMs = mergeMarkschemeBlocks(markschemeLines);
              return (
              <div
                key={`${question.id}-part-${idx}`}
                className="stack-sm"
                style={{
                  borderTop: "1px solid var(--border)",
                  paddingTop: 12,
                }}
              >
                <div className="row-between">
                  <span className="mono" style={{ fontWeight: 600, fontSize: 13.5 }}>
                    {partDisplay}
                  </span>
                  {typeof marks === "number" && marks > 0 && (
                    <span className="pill mono">
                      [{marks} {marks === 1 ? "mark" : "marks"}]
                    </span>
                  )}
                </div>
                {showPartText && (
                  <div className="question-stem">
                    <MathText text={text} hasAssets={stemAssets.length > 0} />
                  </div>
                )}
                <textarea
                  id={`drill-part-${question.id}-${idx}`}
                  name={`partAnswer-${idx}`}
                  className="textarea"
                  placeholder={`Your answer for ${partDisplay}...`}
                  value={answers[idx] ?? ""}
                  onChange={(e) =>
                    setAnswers((prev) => ({ ...prev, [idx]: e.target.value }))
                  }
                />
                {revealed && (
                  <div className="markscheme-box stack-sm">
                    <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>
                      Markscheme
                    </span>
                    {mergedMs.length === 0 ? (
                      <span className="muted">No markscheme lines provided.</span>
                    ) : (
                      <ul style={{ margin: 0, paddingLeft: 18 }}>
                        {mergedMs.map((line, li) => (
                          <li key={li} style={{ whiteSpace: "pre-wrap" }}>
                            <MathText text={line} />
                          </li>
                        ))}
                      </ul>
                    )}
                    {idx === question.parts.length - 1 && schemeAssets.length > 0 && (
                      <div className="stack-sm">
                        {schemeAssets.map((asset, sIdx) => {
                          const src = resolveAssetUrl(asset, question);
                          const key = `${question.id}-msimg-${sIdx}`;
                          if (!src || hiddenImages[key]) return null;
                          return (
                            <img
                              key={key}
                              src={src}
                              alt={`Markscheme figure ${sIdx + 1}`}
                              className="figure-img"
                              onError={() =>
                                setHiddenImages((prev) => ({ ...prev, [key]: true }))
                              }
                            />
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

          {/* Shared working pad */}
          <div>
            <label className="label" htmlFor="drill-working">
              Working pad (scratch notes)
            </label>
            <textarea
              id="drill-working"
              name="working"
              className="textarea"
              placeholder="Formulas, intermediate steps, command-term checklist..."
              value={working}
              onChange={(e) => setWorking(e.target.value)}
            />
          </div>

          {/* Reveal / Classify actions */}
          <div className="row-between" style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}>
            <div className="row">
              {!revealed ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setRevealed(true)}
                >
                  Reveal Markscheme
                </button>
              ) : (
                <button
                  type="button"
                  className="btn"
                  disabled={aiBusy !== null}
                  onClick={handleExplain}
                >
                  {aiBusy === "explain" ? "Explaining..." : "Explain Mistake (AI)"}
                </button>
              )}
            </div>
            <span className="muted mono" style={{ fontSize: 12.5 }}>
              Total: {question.total} marks
            </span>
          </div>

          {aiExplanation && (
            <div className="markscheme-box stack-sm">
              <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>
                AI Mistake Breakdown
              </span>
              <div className="question-stem">
                <MathText text={aiExplanation.explanation} />
              </div>
              {aiExplanation.checklist && aiExplanation.checklist.length > 0 && (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {aiExplanation.checklist.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )}
              {aiExplanation.commandTermTip && (
                <div className="muted" style={{ fontSize: 12.5 }}>
                  <strong>Command term tip:</strong> {aiExplanation.commandTermTip}
                </div>
              )}
            </div>
          )}

          {/* 5 crisp 1-tap classification chips */}
          <div className="stack-sm">
            <span className="label" style={{ margin: 0 }}>
              Classify &amp; Next
            </span>
            <div className="classify-grid">
              {CLASSIFICATION_META.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className="classify-btn"
                  disabled={recording}
                  onClick={() => handleClassify(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {needsLearnPrompt && recordedChoice && (
            <div className="banner banner-warn row-between">
              <span>
                Saved as <strong>{recordedChoice.replace("_", " ")}</strong> — scheduled for
                earlier retest.
              </span>
              <div className="row">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenLearn(question.subject, question.topic)}
                >
                  Learn This Topic
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={advanceNext}
                >
                  Next question →
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
