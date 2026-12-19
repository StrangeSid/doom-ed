import { useEffect, useMemo, useRef, useState } from "react";
import type {
  AnswerReviewResponse,
  Classification,
  Manifest,
  QuestionRecord,
  QuestionStateRow,
  TopicClarityRow,
} from "../types.ts";
import type { PlannedQuestion } from "../lib/drillPlanner.ts";
import { resolveAssetUrl } from "../lib/data.ts";
import {
  generateVariant,
  recordAttempt,
  reportAiMistake,
  reviewAnswer,
} from "../lib/api.ts";
import {
  CLASSIFICATION_META,
  cleanStemWithParts,
  extractAudioTranscript,
  formatCaseStudyBlocks,
  formatCsStructuredBlocks,
  formatMarkschemeBlocks,
  formatVraiFauxAnswer,
  getAudioAssets,
  getClassificationMeta,
  getCompactTopicLabel,
  getSubjectName,
  getTopicTitle,
  isAudioMissingQuestion,
  isListeningQuestion,
  mergeMarkschemeBlocks,
  normalizePartLabelDisplay,
  organizePartsForDisplay,
  parseVraiFauxAnswer,
  parseVraiFauxPart,
  resolveMcqOptions,
  resolveQuestionPromptFallback,
  stripAudioTranscriptFromStem,
} from "../lib/format.ts";
import { tokenizePythonLine } from "../lib/terminle.ts";
import { MathText } from "./MathText.tsx";
import { PartAnswerEditor } from "./PartAnswerEditor.tsx";

const formatPartLabel = normalizePartLabelDisplay;

function formatPartHeading(partDisplay: string): string {
  return partDisplay.startsWith("(") ? `Part ${partDisplay}` : partDisplay;
}

function isMarkschemeAsset(asset: {
  kind?: string;
  key?: string;
  location?: string;
  for_part?: string;
}): boolean {
  if (asset.location === "markscheme") return true;
  const fp = (asset.for_part ?? "").trim().toLowerCase();
  if (/scheme|markscheme/.test(fp) || fp === "ms") return true;
  // revisionhub extracts question graphs as kind:"diagram" (or with for_part),
  // whereas markscheme solution sketches come through as kind:"image" with no for_part.
  if (asset.key?.startsWith("revisionhub:") && asset.kind === "image" && !fp) {
    return true;
  }
  return false;
}

function shouldRenderStructuredBlocks(stem: string, isCs: boolean): boolean {
  if (isCs && stem.trim().length > 0) return true;
  return (
    stem.length > 360 ||
    stem.includes("\n\n") ||
    /\[Case\s+Study\]|\[Audio\s+Transcript\]|Text\s+[A-Z]:|^#{1,4}\s+|^\s*\|.*\|/im.test(stem)
  );
}

const INLINE_CS_CODE_RE =
  /(\b(?:System\.out\.\w+|mystery|enqueue|dequeue|isEmpty|push|pop|[A-Za-z_]\w*\.[A-Za-z_]\w*)\([^)]*\)|[A-Za-z_]\w*\(\)|[A-Za-z_]\w*\[[^\]]+\]\s*(?:=\s*[^,.;]+)?)/g;

function renderCsCodeBlock(codeText: string, keyPrefix: string) {
  const lines = codeText.split("\n");
  return (
    <pre key={keyPrefix} className="code-block" role="region" aria-label="Code block">
      {lines.map((line, i) => {
        const tokens = tokenizePythonLine(line);
        return (
          <div key={i} className="code-line">
            <span className="code-ln">{i + 1}</span>
            <span style={{ whiteSpace: "pre" }}>
              {tokens.map((tok, tIdx) =>
                tok.kind === "plain" ? (
                  tok.text
                ) : (
                  <span key={tIdx} className={`py-${tok.kind}`}>
                    {tok.text}
                  </span>
                ),
              )}
            </span>
          </div>
        );
      })}
    </pre>
  );
}

function renderCsInlineText(text: string, hasAssets: boolean) {
  const parts: Array<{ isCode: boolean; val: string }> = [];
  let last = 0;
  for (const m of text.matchAll(INLINE_CS_CODE_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) parts.push({ isCode: false, val: text.slice(last, idx) });
    parts.push({ isCode: true, val: m[0] });
    last = idx + m[0].length;
  }
  if (last < text.length) parts.push({ isCode: false, val: text.slice(last) });
  if (parts.length <= 1 && !parts[0]?.isCode) {
    return <MathText text={text} hasAssets={hasAssets} />;
  }
  return (
    <>
      {parts.map((p, i) =>
        p.isCode ? (
          <code key={i} className="icode">
            {p.val}
          </code>
        ) : (
          <MathText key={i} text={p.val} hasAssets={hasAssets} />
        ),
      )}
    </>
  );
}

interface DrillViewProps {
  queue: PlannedQuestion[];
  title: string;
  manifest: Manifest | null;
  questionStates: QuestionStateRow[];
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
  questionStates,
  onAttemptRecorded,
  onOpenLearn,
  onFinishSession,
}: DrillViewProps) {
  const [index, setIndex] = useState(0);
  const [activeVariant, setActiveVariant] = useState<QuestionRecord | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [working, setWorking] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [stimulusHidden, setStimulusHidden] = useState(false);
  const [hiddenImages, setHiddenImages] = useState<Record<string, boolean>>({});
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [recording, setRecording] = useState(false);
  const [recordedChoice, setRecordedChoice] = useState<Classification | null>(null);
  const [needsLearnPrompt, setNeedsLearnPrompt] = useState(false);

  const [aiBusy, setAiBusy] = useState<"variant" | "review" | "report" | null>(null);
  const [autoShuffling, setAutoShuffling] = useState(false);
  const [aiReview, setAiReview] = useState<AnswerReviewResponse | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportNote, setReportNote] = useState("");
  const [reportResult, setReportResult] = useState<{
    reportId: string;
    devEmail: string;
  } | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [completedCount, setCompletedCount] = useState(0);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [editingAfterReview, setEditingAfterReview] = useState(false);
  const [hoveredClass, setHoveredClass] = useState<Classification | null>(null);
  const [lightboxAsset, setLightboxAsset] = useState<{ src: string; alt: string } | null>(null);

  useEffect(() => {
    if (!lightboxAsset) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxAsset(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxAsset]);

  const shuffledCacheRef = useRef<Map<string, QuestionRecord>>(new Map());

  const testedQuestionIds = useMemo(
    () =>
      new Set(
        questionStates
          .filter((s) => s.attemptsCount > 0)
          .map((s) => s.questionId),
      ),
    [questionStates],
  );

  const queueSignature = queue.map((q) => q.question.id).join(",");
  useEffect(() => {
    setIndex(0);
    setCompletedCount(0);
    resetQuestionState();
  }, [queueSignature]);

  const currentItem = queue[index] ?? null;
  const baseQuestion = currentItem?.question ?? null;
  const question = activeVariant ?? baseQuestion;

  // Always AI-shuffle if this base question has already been tested before
  useEffect(() => {
    if (!baseQuestion) return;
    if (!testedQuestionIds.has(baseQuestion.id)) {
      setAutoShuffling(false);
      return;
    }

    const cached = shuffledCacheRef.current.get(baseQuestion.id);
    if (cached) {
      setActiveVariant(cached);
      setAnswers({});
      setRevealed(false);
      setAiReview(null);
      setAutoShuffling(false);
      return;
    }

    let cancelled = false;
    setAutoShuffling(true);
    generateVariant({
      question: baseQuestion,
      mode: "shuffle",
    })
      .then((res) => {
        if (cancelled) return;
        const variant: QuestionRecord = {
          ...res.variant,
          isAiVariant: true,
          variantMode: "shuffle",
          sourceQuestionId: baseQuestion.id,
        };
        shuffledCacheRef.current.set(baseQuestion.id, variant);
        setActiveVariant(variant);
        setAnswers({});
        setRevealed(false);
        setAiReview(null);
      })
      .catch(() => {
        // Keep base question cleanly if LLM unavailable
      })
      .finally(() => {
        if (!cancelled) setAutoShuffling(false);
      });

    return () => {
      cancelled = true;
    };
  }, [baseQuestion?.id, testedQuestionIds]);

  const resetQuestionState = () => {
    setActiveVariant(null);
    setAnswers({});
    setWorking("");
    setRevealed(false);
    setScratchpadOpen(false);
    setEditingAfterReview(false);
    setHoveredClass(null);
    setLightboxAsset(null);
    setHiddenImages({});
    setStartedAt(Date.now());
    setRecordedChoice(null);
    setNeedsLearnPrompt(false);
    setAiReview(null);
    setReportOpen(false);
    setReportNote("");
    setReportResult(null);
    setErrorBanner(null);
  };

  const selectIndex = (nextIdx: number) => {
    setIndex(nextIdx);
    resetQuestionState();
  };

  if (queue.length === 0) {
    return (
      <div className="drill-wrap">
        <div className="card stack-md">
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
      </div>
    );
  }

  if (completedCount >= queue.length || !question) {
    return (
      <div className="drill-wrap">
        <div className="card stack-md">
          <h2 className="section-title">Session complete</h2>
          <p className="muted" style={{ margin: 0 }}>
            Classified {completedCount}{" "}
            {completedCount === 1 ? "question" : "questions"} in {title}.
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

  const collectStudentAnswer = () => {
    const partAnswers =
      question.parts.length > 0
        ? question.parts.map((part, idx) => {
            const val = (answers[idx] ?? "").trim();
            return val ? `Part ${formatPartLabel(part[0], idx)}: ${val}` : "";
          })
        : (answers[0] ?? "").trim()
          ? [`Response: ${(answers[0] ?? "").trim()}`]
          : [];
    return [
      ...partAnswers,
      working.trim() ? `Working notes: ${working.trim()}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  };

  const handleClassify = async (classification: Classification) => {
    setRecording(true);
    setErrorBanner(null);
    const timeSpentSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    const sourceQuestionId = question.sourceQuestionId ?? baseQuestion?.id ?? question.id;

    try {
      const res = await recordAttempt({
        questionId: question.id,
        sourceQuestionId,
        subjectId: question.subject,
        topicCode: question.topic,
        difficulty: question.difficulty,
        classification,
        selfScore: aiReview?.estimatedMarks,
        timeSpentSec,
        isVariant: Boolean(question.isAiVariant),
      });
      onAttemptRecorded({
        questionState: res.questionState,
        topicClarity: res.topicClarity,
      });
      setCompletedCount((c) => Math.max(c, index + 1));
      setRecordedChoice(classification);

      const meta = getClassificationMeta(classification);
      if (meta.needsReviewPrompt) {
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

  const handleManualShuffle = async () => {
    if (!baseQuestion) return;
    setAiBusy("variant");
    setErrorBanner(null);
    try {
      const res = await generateVariant({
        question: baseQuestion,
        mode: "shuffle",
      });
      const variant: QuestionRecord = {
        ...res.variant,
        isAiVariant: true,
        variantMode: "shuffle",
        sourceQuestionId: baseQuestion.id,
      };
      shuffledCacheRef.current.set(baseQuestion.id, variant);
      resetQuestionState();
      setActiveVariant(variant);
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : "AI shuffle unavailable right now.",
      );
    } finally {
      setAiBusy(null);
    }
  };

  const handleReviewAnswer = async () => {
    setRevealed(true);
    setEditingAfterReview(false);
    setAiBusy("review");
    setErrorBanner(null);
    setReportOpen(false);
    setReportResult(null);

    try {
      const res = await reviewAnswer({
        question,
        studentAnswer: collectStudentAnswer(),
      });
      setAiReview(res);
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : "AI review unavailable — compare directly with the marking scheme below.",
      );
    } finally {
      setAiBusy(null);
    }
  };

  const handleSendReport = async () => {
    setAiBusy("report");
    setErrorBanner(null);
    try {
      const res = await reportAiMistake({
        questionId: question.id,
        subjectId: question.subject,
        topicCode: question.topic,
        studentAnswer: collectStudentAnswer(),
        aiReview,
        userNote: reportNote.trim(),
      });
      setReportResult({ reportId: res.reportId, devEmail: res.devEmail });
      setReportOpen(false);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to submit report");
    } finally {
      setAiBusy(null);
    }
  };

  const isCs = question.subject === "cs";
  const assets = question.assets ?? [];
  const audioAssets = getAudioAssets(question);
  const audioAssetSet = new Set(audioAssets);
  const stemAssets = assets.filter((a) => !isMarkschemeAsset(a) && !audioAssetSet.has(a));
  const schemeAssets = assets.filter((a) => isMarkschemeAsset(a) && !audioAssetSet.has(a));
  const topicTitle = getTopicTitle(manifest, question.subject, question.topic);
  const compactTopic = getCompactTopicLabel(manifest, question.subject, question.topic);
  const isListening = isListeningQuestion(question);
  const audioMissing = isAudioMissingQuestion(question);
  const audioTranscript = extractAudioTranscript(question.stem);
  const rawBaseStem = cleanStemWithParts(question.stem, question.parts);
  const baseStem = isListening ? stripAudioTranscriptFromStem(rawBaseStem) : rawBaseStem;
  const promptFallback = resolveQuestionPromptFallback(question, baseStem);
  const displayStem = promptFallback.displayStem;
  const parsedParts = organizePartsForDisplay(question.parts);
  const organizedParts =
    parsedParts.length > 0
      ? parsedParts
      : promptFallback.fallbackPart
        ? [promptFallback.fallbackPart]
        : [];
  const structuredBlocks =
    displayStem.trim().length > 0 && shouldRenderStructuredBlocks(displayStem, isCs)
      ? isCs
        ? formatCsStructuredBlocks(displayStem)
        : formatCaseStudyBlocks(displayStem)
      : null;

  const isShortQuestion =
    displayStem.trim().length < 240 &&
    !displayStem.includes("\n\n") &&
    !displayStem.includes("|") &&
    !/```|\n/.test(displayStem.trim()) &&
    stemAssets.length === 0 &&
    audioAssets.length === 0 &&
    !audioMissing;
  const inGradeMode = (revealed || Boolean(aiReview)) && !editingAfterReview;
  const activeClassifyMeta = getClassificationMeta(
    hoveredClass ?? recordedChoice ?? aiReview?.suggestedClassification ?? "got_it",
  );
  const showClassifyExplain = Boolean(
    hoveredClass || recordedChoice || aiReview?.suggestedClassification,
  );
  const submittedPartEntries = organizedParts
    .filter((p) => !p.isHeaderOnly)
    .map((p) => ({
      key: `${p.index}`,
      heading: formatPartHeading(p.labelDisplay),
      value: (answers[p.index] ?? "").trim(),
    }));

  const renderStimulusContent = () => (
    <>
      {audioAssets.length > 0 && (
        <div className="audio-player-card stack-sm">
          <span className="micro-label">Listening Audio</span>
          {audioAssets.map((asset, aIdx) => {
            const src = resolveAssetUrl(asset, question);
            if (!src) return null;
            return (
              <audio
                key={`${question.id}-audio-${aIdx}`}
                controls
                preload="metadata"
                src={src}
                className="audio-player-el"
              >
                Your browser does not support audio playback.
              </audio>
            );
          })}
        </div>
      )}

      {audioMissing && (
        <div className="banner" style={{ fontSize: "0.86rem" }}>
          Audio recording pending &mdash; the original Paper 2 Listening audio track has not been attached to this prompt yet. The transcript is hidden during the listening task and can be checked after revealing the marking scheme.
        </div>
      )}

      {structuredBlocks ? (
        <div
          className={isShortQuestion ? "prompt-short-body" : "case-study-box"}
          tabIndex={isShortQuestion ? undefined : 0}
          role={isShortQuestion ? undefined : "region"}
          aria-label={isShortQuestion ? undefined : "Case study"}
        >
          <div className={isShortQuestion ? "question-stem-short" : "case-study-body"}>
            {structuredBlocks.map((block, bIdx) => {
              if (block.kind === "code") {
                return renderCsCodeBlock(block.text, `stem-code-${bIdx}`);
              }
              if (block.kind === "table" && block.rows && block.rows.length > 0) {
                const [head, ...rows] = block.rows;
                return (
                  <div key={bIdx} className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          {head.map((cell, cIdx) => (
                            <th key={cIdx}>
                              <MathText text={cell} hasAssets={stemAssets.length > 0} />
                            </th>
                          ))}
                        </tr>
                      </thead>
                      {rows.length > 0 && (
                        <tbody>
                          {rows.map((r, rIdx) => (
                            <tr key={rIdx}>
                              {r.map((cell, cIdx) => (
                                <td key={cIdx}>
                                  <MathText text={cell} hasAssets={stemAssets.length > 0} />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      )}
                    </table>
                  </div>
                );
              }
              if (block.kind === "heading") {
                return (
                  <h3 key={bIdx} className="case-study-heading">
                    <MathText text={block.text} hasAssets={stemAssets.length > 0} />
                  </h3>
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
                <p key={bIdx} className={isShortQuestion ? "prompt-short-text" : "case-study-para"}>
                  {isCs ? (
                    renderCsInlineText(block.text, stemAssets.length > 0)
                  ) : (
                    <MathText text={block.text} hasAssets={stemAssets.length > 0} />
                  )}
                </p>
              );
            })}
          </div>
        </div>
      ) : displayStem.trim().length > 0 ? (
        <div className={isShortQuestion ? "prompt-short-text" : "question-stem"}>
          <MathText text={displayStem} hasAssets={stemAssets.length > 0} />
        </div>
      ) : null}

      {stemAssets.length > 0 && (
        <div className="stack-sm">
          {stemAssets.map((asset, idx) => {
            const src = resolveAssetUrl(asset, question);
            const key = `${question.id}-img-${idx}`;
            if (!src || hiddenImages[key]) return null;
            const isPdfDoc =
              asset.kind === "statement" ||
              src.toLowerCase().split("?")[0].endsWith(".pdf");
            if (isPdfDoc) {
              return (
                <a
                  key={key}
                  href={src}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="subtle-link-card"
                >
                  <div className="stack-sm" style={{ gap: 2 }}>
                    <span style={{ fontWeight: 600, fontSize: "0.9rem" }}>
                      Case Study Booklet (PDF)
                    </span>
                    <span className="muted" style={{ fontSize: "0.8rem" }}>
                      Opens the full stimulus document (skip page 1 copyright cover to read the case study).
                    </span>
                  </div>
                  <span className="mono muted" style={{ fontSize: "0.8rem" }}>
                    Open PDF &rarr;
                  </span>
                </a>
              );
            }
            const figAlt =
              asset.for_part && asset.for_part !== "all"
                ? `Diagram for part ${asset.for_part}`
                : `Figure ${idx + 1}`;
            return (
              <div key={key} className="stack-sm" style={{ gap: 4 }}>
                {asset.for_part && asset.for_part !== "all" && (
                  <span className="muted mono" style={{ fontSize: "0.75rem" }}>
                    Diagram &middot; Part ({asset.for_part.replace(/^[()]+|[()]+$/g, "")})
                  </span>
                )}
                <button
                  type="button"
                  className="figure-zoom-btn"
                  aria-label={`Enlarge ${figAlt}`}
                  title="Click to enlarge"
                  onClick={() => setLightboxAsset({ src, alt: figAlt })}
                >
                  <img
                    src={src}
                    alt={figAlt}
                    className="figure-img"
                    onError={() =>
                      setHiddenImages((prev) => ({ ...prev, [key]: true }))
                    }
                  />
                </button>
                <span className="muted" style={{ fontSize: "0.74rem" }}>
                  Click image to enlarge
                </span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );

  return (
    <div className="drill-wrap">
      {/* Compact Single-Row Drill Toolbar */}
      <div className="drill-toolbar">
        <div className="drill-stepper">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={index === 0}
            onClick={() => selectIndex(index - 1)}
            aria-label="Previous question"
          >
            &larr;
          </button>
          <span
            className="mono muted"
            style={{ fontSize: "0.82rem", padding: "0 4px", whiteSpace: "nowrap", flexShrink: 0 }}
          >
            {index + 1} / {queue.length}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={index + 1 >= queue.length}
            onClick={() => selectIndex(index + 1)}
            aria-label="Next question"
          >
            &rarr;
          </button>
          {queue.length > 1 && (
            <div className="seg-row" role="tablist" aria-label="Session items">
              {queue.slice(0, 12).map((item, i) => {
                const chipTopic = getCompactTopicLabel(
                  manifest,
                  item.question.subject,
                  item.question.topic,
                );
                const sameTopicRun = queue.every(
                  (x) => x.question.topic === queue[0].question.topic,
                );
                return (
                  <button
                    key={item.question.id}
                    type="button"
                    role="tab"
                    aria-selected={i === index}
                    className="seg-btn mono"
                    onClick={() => selectIndex(i)}
                    title={`${chipTopic} · ${getTopicTitle(
                      manifest,
                      item.question.subject,
                      item.question.topic,
                    )}`}
                  >
                    {sameTopicRun ? `${i + 1}` : chipTopic}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="row" style={{ gap: 6 }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setStimulusHidden((v) => !v)}
          >
            {stimulusHidden ? "Show prompt" : "Hide prompt"}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={aiBusy !== null || autoShuffling}
            onClick={handleManualShuffle}
          >
            {aiBusy === "variant" || autoShuffling ? "Shuffling..." : "Shuffle"}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onOpenLearn(question.subject, question.topic)}
          >
            Resources
          </button>
        </div>
      </div>

      {/* Adaptive Write Mode vs Restrained Version C Grade Desk */}
      <div
        className={`drill-split ${stimulusHidden ? "stimulus-collapsed" : ""} ${
          inGradeMode
            ? isShortQuestion
              ? "is-grade"
              : "is-grade is-long"
            : isShortQuestion
              ? "is-short"
              : ""
        }`}
      >
        {!stimulusHidden && (
          <article
            key={`reading-${question.id}`}
            className="reading-pane stack-md"
            tabIndex={0}
            role="region"
            aria-label="Case study and question prompt"
          >
            <div className="row" style={{ gap: 8 }}>
              <span className="micro-label">
                {getSubjectName(manifest, question.subject)} &middot;{" "}
                {compactTopic}
              </span>
              {topicTitle !== question.topic && topicTitle !== compactTopic && (
                <span className="muted" style={{ fontSize: "0.84rem" }}>
                  {topicTitle}
                </span>
              )}
            </div>

            {inGradeMode && !isShortQuestion ? (
              <details className="case-details">
                <summary className="case-details-summary">
                  Show question prompt &amp; case study
                </summary>
                <div className="case-details-body stack-md">
                  {renderStimulusContent()}
                </div>
              </details>
            ) : (
              renderStimulusContent()
            )}

            {inGradeMode && (
              <div className="submitted-section">
                <div className="row-between">
                  <span className="micro-label">Your answer</span>
                  <div className="row" style={{ gap: 4 }}>
                    {!aiReview && aiBusy !== "review" && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={autoShuffling}
                        onClick={handleReviewAnswer}
                      >
                        Run AI review
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setEditingAfterReview(true)}
                    >
                      Edit &amp; re-review
                    </button>
                  </div>
                </div>

                <div className="submitted-list">
                  {submittedPartEntries.length === 0 ? (
                    <p className="submitted-text muted">No answer submitted.</p>
                  ) : (
                    submittedPartEntries.map((entry) => (
                      <div key={entry.key} className="stack-sm" style={{ gap: 4 }}>
                        {submittedPartEntries.length > 1 && (
                          <span className="mono muted" style={{ fontSize: "0.75rem" }}>
                            {entry.heading}
                          </span>
                        )}
                        <div className="submitted-text">
                          {entry.value ? (
                            <MathText text={entry.value} />
                          ) : (
                            <span className="muted">Left blank</span>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                  {working.trim() && (
                    <div className="stack-sm" style={{ gap: 4 }}>
                      <span className="mono muted" style={{ fontSize: "0.75rem" }}>
                        Scratchpad
                      </span>
                      <div className="submitted-text">{working.trim()}</div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </article>
        )}

        <section className="work-pane">
          {/* Flat Editorial Metadata (no pill bloat) */}
          <div className="meta-line">
            {question.prov && <span>{question.prov}</span>}
            {question.difficulty !== "core" && (
              <span>&middot; {question.difficulty}</span>
            )}
            {question.total > 0 && (
              <span>
                &middot; {question.total} {question.total === 1 ? "mark" : "marks"}
              </span>
            )}
            {question.isAiVariant && (
              <span className="pill pill-accent">Shuffled</span>
            )}
          </div>

          {autoShuffling && (
            <div className="shuffle-box">
              Generating a fresh AI-shuffled variation (previously tested)...
            </div>
          )}

          {errorBanner && <div className="banner banner-error">{errorBanner}</div>}

          {!inGradeMode && (
            <>
              {/* Question Parts (distinctly ordered, nested subparts, and crisp A/B/C/D MCQ cards) */}
              <div className="stack-md">
            {organizedParts.map((part) => {
              const idx = part.index;
              const partDisplay = part.labelDisplay;
              const showPartText =
                Boolean(part.text) &&
                !(organizedParts.length === 1 && part.text.trim() === displayStem.trim());
              const parsedMcq = resolveMcqOptions(question, part, stemAssets.length);
              const parsedVraiFaux =
                !parsedMcq && !part.isHeaderOnly ? parseVraiFauxPart(part.text) : null;
              const partBlocks =
                !parsedMcq && !parsedVraiFaux && showPartText && isCs
                  ? formatCsStructuredBlocks(part.text)
                  : null;
              const correctMcqLetter =
                revealed && parsedMcq
                  ? (part.markschemeLines.join(" ").trim().match(/^([A-D])\b/i)?.[1]?.toUpperCase() ?? null)
                  : null;
              const vfState = parsedVraiFaux
                ? parseVraiFauxAnswer(
                    answers[idx],
                    parsedVraiFaux.trueLabel,
                    parsedVraiFaux.falseLabel,
                  )
                : null;
              return (
                <div
                  key={`${question.id}-part-${idx}`}
                  className={`part-block ${part.isSubpart ? "is-subpart" : ""} ${
                    part.isHeaderOnly ? "is-header-only" : ""
                  }`}
                >
                  <div className="part-head">
                    <span>{formatPartHeading(partDisplay)}</span>
                    {part.marks !== null && (
                      <span className="part-marks">
                        [{part.marks} {part.marks === 1 ? "mark" : "marks"}]
                      </span>
                    )}
                  </div>
                  {parsedMcq ? (
                    <div className="stack-sm">
                      {parsedMcq.prompt && (
                        <div className="question-stem" style={{ fontSize: "0.94rem" }}>
                          <MathText text={parsedMcq.prompt} hasAssets={stemAssets.length > 0} />
                        </div>
                      )}
                      {parsedMcq.optionsDegenerate && stemAssets.length > 0 && (
                        <span className="muted" style={{ fontSize: "0.82rem" }}>
                          Choices A&ndash;D are shown in the diagram on the left.
                        </span>
                      )}
                      <div className="mcq-list" role="radiogroup" aria-label={`Options for ${partDisplay}`}>
                        {parsedMcq.options.map((opt) => {
                          const isSelected = (answers[idx] ?? "") === opt.letter;
                          const isRight = correctMcqLetter === opt.letter;
                          const isWrong =
                            revealed && isSelected && correctMcqLetter && correctMcqLetter !== opt.letter;
                          return (
                            <button
                              key={opt.letter}
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              className={`mcq-option ${isSelected ? "selected" : ""} ${
                                isRight ? "is-correct" : isWrong ? "is-wrong" : ""
                              }`}
                              onClick={() =>
                                setAnswers((prev) => ({ ...prev, [idx]: opt.letter }))
                              }
                            >
                              <span className="mcq-letter">{opt.letter}</span>
                              <span>
                                {parsedMcq.optionsDegenerate ? (
                                  `Option ${opt.letter}`
                                ) : (
                                  <MathText text={opt.text} hasAssets={stemAssets.length > 0} />
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : parsedVraiFaux && vfState ? (
                    <div className="vf-wrap">
                      <div className="question-stem" style={{ fontSize: "0.92rem" }}>
                        <MathText
                          text={parsedVraiFaux.statement}
                          hasAssets={stemAssets.length > 0}
                        />
                      </div>
                      <div
                        className="vf-toggle"
                        role="radiogroup"
                        aria-label={`Choice for ${partDisplay}`}
                      >
                        {[parsedVraiFaux.trueLabel, parsedVraiFaux.falseLabel].map((label) => {
                          const isSelected = vfState.choice === label;
                          return (
                            <button
                              key={label}
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              className={`vf-btn ${isSelected ? "selected" : ""}`}
                              onClick={() =>
                                setAnswers((prev) => ({
                                  ...prev,
                                  [idx]: formatVraiFauxAnswer(label, vfState.justification),
                                }))
                              }
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                      <input
                        id={`drill-part-${question.id}-${idx}`}
                        name={`partAnswer-${idx}`}
                        type="text"
                        className="input"
                        placeholder="Justification (quote or phrase from the text)..."
                        value={vfState.justification}
                        onChange={(e) =>
                          setAnswers((prev) => ({
                            ...prev,
                            [idx]: formatVraiFauxAnswer(vfState.choice, e.target.value),
                          }))
                        }
                      />
                    </div>
                  ) : (
                    <>
                      {showPartText &&
                        (partBlocks ? (
                          <div className="stack-sm">
                            {partBlocks.map((pb, pbi) =>
                              pb.kind === "code" ? (
                                renderCsCodeBlock(pb.text, `part-${idx}-code-${pbi}`)
                              ) : (
                                <div
                                  key={pbi}
                                  className="question-stem"
                                  style={{ fontSize: "0.92rem" }}
                                >
                                  {renderCsInlineText(pb.text, stemAssets.length > 0)}
                                </div>
                              ),
                            )}
                          </div>
                        ) : (
                          <div className="question-stem" style={{ fontSize: "0.92rem" }}>
                            <MathText text={part.text} hasAssets={stemAssets.length > 0} />
                          </div>
                        ))}
                      {parsedParts.length === 0 && promptFallback.fallbackHint && (
                        <p className="muted" style={{ margin: "2px 0 4px", fontSize: "0.8rem" }}>
                          {promptFallback.fallbackHint}
                        </p>
                      )}
                      {!part.isHeaderOnly && (
                        <PartAnswerEditor
                          id={`drill-part-${question.id}-${idx}`}
                          name={`partAnswer-${idx}`}
                          partDisplay={partDisplay}
                          subjectId={question.subject}
                          stem={displayStem}
                          partText={part.text}
                          isCs={isCs}
                          value={answers[idx] ?? ""}
                          minHeight={
                            parsedParts.length === 0 || (part.marks ?? 0) >= 15
                              ? 200
                              : undefined
                          }
                          onChange={(nextValue) =>
                            setAnswers((prev) => ({ ...prev, [idx]: nextValue }))
                          }
                        />
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {/* Collapsible Scratchpad (hidden by default so answer area stays uncluttered) */}
          <div>
            {!scratchpadOpen ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: "0 4px" }}
                onClick={() => setScratchpadOpen(true)}
              >
                + Scratchpad notes
              </button>
            ) : (
              <div>
                <div className="row-between" style={{ marginBottom: 4 }}>
                  <label className="label" htmlFor="drill-working" style={{ margin: 0 }}>
                    Scratchpad
                  </label>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ minHeight: 28, padding: "0 6px" }}
                    onClick={() => setScratchpadOpen(false)}
                  >
                    Hide
                  </button>
                </div>
                <textarea
                  id="drill-working"
                  name="working"
                  className="textarea"
                  style={{ minHeight: 68 }}
                  placeholder="Formulas, working, key definitions..."
                  value={working}
                  onChange={(e) => setWorking(e.target.value)}
                />
              </div>
            )}
          </div>

              {/* Action Row: Review (calls LLM + shows Markscheme) & Markscheme only */}
              <div className="row" style={{ gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={aiBusy === "review" || autoShuffling}
                  onClick={handleReviewAnswer}
                >
                  {aiBusy === "review"
                    ? "Reviewing answer..."
                    : editingAfterReview
                      ? "Re-run review"
                      : "Review"}
                </button>
                {editingAfterReview ? (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setEditingAfterReview(false)}
                  >
                    Done editing
                  </button>
                ) : (
                  !revealed && (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => setRevealed(true)}
                    >
                      Show Markscheme
                    </button>
                  )
                )}
              </div>
            </>
          )}

          {/* Grade Desk Right Column: Classify + AI Review + Official Marking Scheme */}
          {inGradeMode && (
            <div className="reveal-area">
              {/* Compact 5-across Self Classification */}
              <div className="stack-sm">
                <div className="row-between">
                  <span id="classify-heading" className="micro-label">How did this go?</span>
                  <span className="muted" style={{ fontSize: "0.76rem" }}>
                    {recordedChoice ? "Saved" : "Sets return schedule & Weak Areas"}
                  </span>
                </div>
                <div className="classify-grid" role="group" aria-labelledby="classify-heading">
                  {CLASSIFICATION_META.map((item) => {
                    const isSuggested = aiReview?.suggestedClassification === item.value;
                    const isSelected = recordedChoice === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        className={`classify-btn ${isSuggested ? "suggested" : ""} ${
                          isSelected ? "selected" : ""
                        }`}
                        disabled={recording}
                        onClick={() => handleClassify(item.value)}
                        onMouseEnter={() => setHoveredClass(item.value)}
                        onMouseLeave={() => setHoveredClass(null)}
                        onFocus={() => setHoveredClass(item.value)}
                        onBlur={() => setHoveredClass(null)}
                        title={item.description}
                      >
                        <span className="classify-title">{item.shortLabel}</span>
                        {isSuggested && (
                          <span className="classify-suggested-tag">AI pick</span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {showClassifyExplain && (
                  <div className="classify-explain">
                    <span>
                      <strong>{activeClassifyMeta.label}:</strong> {activeClassifyMeta.description}
                    </span>
                  </div>
                )}
              </div>

              {needsLearnPrompt && recordedChoice && (
                <div className="banner banner-warn row-between">
                  <span>
                    Saved as <strong>{getClassificationMeta(recordedChoice).label}</strong> &mdash; topic
                    flagged for focused review.
                  </span>
                  <div className="row" style={{ gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onOpenLearn(question.subject, question.topic)}
                    >
                      Resources
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={advanceNext}
                    >
                      Next question &rarr;
                    </button>
                  </div>
                </div>
              )}

              {aiBusy === "review" && !aiReview && (
                <div className="ai-review-card">
                  <span className="muted" style={{ fontSize: "0.88rem" }}>
                    Reviewing your response against the markscheme...
                  </span>
                </div>
              )}

              {aiReview && (
                <div className="ai-review-card">
                  <div className="row-between">
                    <div className="row" style={{ gap: 8 }}>
                      <span className="micro-label">AI Review</span>
                      <span
                        className={`pill mono ${
                          aiReview.verdict === "strong"
                            ? "pill-ok"
                            : aiReview.verdict === "partial"
                              ? "pill-warn"
                              : "pill-danger"
                        }`}
                      >
                        Est. {aiReview.estimatedMarks} / {aiReview.maxMarks} marks
                      </span>
                    </div>

                    {!reportResult ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: "var(--muted)" }}
                        onClick={() => setReportOpen((v) => !v)}
                      >
                        {reportOpen ? "Cancel report" : "Report AI mistake"}
                      </button>
                    ) : (
                      <span className="pill pill-accent mono">Reported</span>
                    )}
                  </div>

                  <div className="question-stem" style={{ fontSize: "0.91rem" }}>
                    <MathText text={aiReview.summary} />
                  </div>

                  {aiReview.missedPoints.length > 0 && (
                    <div className="stack-sm" style={{ gap: 4 }}>
                      <span className="micro-label">Missed markscheme points</span>
                      <ul
                        style={{
                          margin: 0,
                          paddingLeft: 18,
                          fontSize: "0.86rem",
                          color: "var(--ink-2)",
                        }}
                      >
                        {aiReview.missedPoints.map((pt, idx) => (
                          <li key={idx}>
                            <MathText text={pt} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {(aiReview.guidancePointers?.length ?? 0) > 0 && (
                    <div className="ai-pointers-box">
                      <span className="micro-label">Pointers to include in your response</span>
                      <ul className="ai-pointers-list">
                        {aiReview.guidancePointers.map((pt, idx) => (
                          <li key={idx}>
                            <MathText text={pt} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {reportOpen && (
                    <div
                      className="stack-sm"
                      style={{
                        borderTop: "1px solid var(--border)",
                        paddingTop: 10,
                        marginTop: 4,
                      }}
                    >
                      <label className="label" htmlFor="ai-report-note">
                        Tell dev what the AI marked incorrectly
                      </label>
                      <textarea
                        id="ai-report-note"
                        className="textarea"
                        style={{ minHeight: 64 }}
                        placeholder="e.g. Markscheme accepts my alternative method / wrong mark deduction..."
                        value={reportNote}
                        onChange={(e) => setReportNote(e.target.value)}
                      />
                      <div className="row-between">
                        <span className="muted" style={{ fontSize: 12 }}>
                          Includes question ID and AI review for developer review.
                        </span>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={aiBusy === "report"}
                          onClick={handleSendReport}
                        >
                          {aiBusy === "report" ? "Sending..." : "Send to Dev"}
                        </button>
                      </div>
                    </div>
                  )}

                  {reportResult && (
                    <div className="banner banner-ok" style={{ fontSize: "0.82rem" }}>
                      Report saved for developer review ({reportResult.reportId.slice(0, 8)}).
                      Need direct follow-up?{" "}
                      <a
                        href={`mailto:${reportResult.devEmail}?subject=${encodeURIComponent(
                          `[doom-ed AI Report] ${question.subject} ${question.topic}`,
                        )}&body=${encodeURIComponent(
                          `Question: ${question.id}\n\nNote: ${reportNote || ""}`,
                        )}`}
                      >
                        Email developer
                      </a>
                    </div>
                  )}
                </div>
              )}

              {revealed && (
                <div className="stack-md">
                  <span className="micro-label">Marking Scheme</span>
                  {organizedParts
                    .filter((p) => !p.isHeaderOnly || p.markschemeLines.length > 0)
                    .map((part) => {
                      const idx = part.index;
                      const partDisplay = part.labelDisplay;
                      const mergedMs = mergeMarkschemeBlocks(part.markschemeLines);
                      const msBlocks = !isCs ? formatMarkschemeBlocks(part.markschemeLines) : null;
                      return (
                        <div key={`ms-${question.id}-${idx}`} className="markscheme-box">
                          <div className="mono" style={{ fontSize: 12, fontWeight: 600 }}>
                            {formatPartHeading(partDisplay)}
                          </div>
                          {mergedMs.length === 0 ? (
                            <span className="muted">No markscheme points provided.</span>
                          ) : isCs ? (
                            <div className="stack-sm" style={{ marginTop: 6 }}>
                              {formatCsStructuredBlocks(mergedMs.join("\n")).map((mb, mbi) =>
                                mb.kind === "code" ? (
                                  renderCsCodeBlock(mb.text, `ms-${idx}-code-${mbi}`)
                                ) : (
                                  <p key={mbi} style={{ margin: 0, whiteSpace: "pre-wrap" }}>
                                    {renderCsInlineText(mb.text, false)}
                                  </p>
                                ),
                              )}
                            </div>
                          ) : (
                            <div className="ms-body">
                              {msBlocks?.map((mb, mbi) => {
                                if (mb.kind === "heading" && mb.text) {
                                  return (
                                    <h4 key={mbi} className="ms-heading">
                                      <MathText text={mb.text} />
                                    </h4>
                                  );
                                }
                                if (mb.kind === "table" && mb.rows && mb.rows.length > 0) {
                                  const [head, ...rows] = mb.rows;
                                  return (
                                    <div key={mbi} className="table-scroll">
                                      <table
                                        className={`data-table ${mb.numericRight ? "data-table-num-right" : ""}`}
                                      >
                                        <thead>
                                          <tr>
                                            {head.map((cell, cIdx) => (
                                              <th key={cIdx}>
                                                <MathText text={cell} />
                                              </th>
                                            ))}
                                          </tr>
                                        </thead>
                                        {rows.length > 0 && (
                                          <tbody>
                                            {rows.map((r, rIdx) => (
                                              <tr key={rIdx}>
                                                {r.map((cell, cIdx) => (
                                                  <td key={cIdx}>
                                                    <MathText text={cell} />
                                                  </td>
                                                ))}
                                              </tr>
                                            ))}
                                          </tbody>
                                        )}
                                      </table>
                                    </div>
                                  );
                                }
                                if (mb.kind === "list" && mb.items) {
                                  return (
                                    <ul key={mbi} className="ms-list">
                                      {mb.items.map((item, ii) => (
                                        <li key={ii}>
                                          <MathText text={item} />
                                        </li>
                                      ))}
                                    </ul>
                                  );
                                }
                                return (
                                  <p key={mbi} className="ms-para">
                                    <MathText text={mb.text ?? ""} />
                                  </p>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}

                  {audioTranscript && (
                    <details className="ms-transcript-details">
                      <summary className="ms-transcript-summary">
                        Audio Transcript (post-listening reference)
                      </summary>
                      <div className="ms-transcript-body">
                        {formatCaseStudyBlocks(audioTranscript).map((block, bIdx) => (
                          <p key={bIdx} className="ms-para">
                            <MathText text={block.text} />
                          </p>
                        ))}
                      </div>
                    </details>
                  )}

                  {schemeAssets.length > 0 && (
                    <div className="stack-sm">
                      {schemeAssets.map((asset, sIdx) => {
                        const src = resolveAssetUrl(asset, question);
                        const key = `${question.id}-msimg-${sIdx}`;
                        if (!src || hiddenImages[key]) return null;
                        const alt = `Markscheme figure ${sIdx + 1}`;
                        return (
                          <button
                            key={key}
                            type="button"
                            className="figure-zoom-btn"
                            aria-label={`Enlarge ${alt}`}
                            title="Click to enlarge"
                            onClick={() => setLightboxAsset({ src, alt })}
                          >
                            <img
                              src={src}
                              alt={alt}
                              className="figure-img"
                              onError={() =>
                                setHiddenImages((prev) => ({ ...prev, [key]: true }))
                              }
                            />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {lightboxAsset && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={lightboxAsset.alt}
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxAsset(null);
          }}
        >
          <img
            src={lightboxAsset.src}
            alt={lightboxAsset.alt}
            className="lightbox-img"
          />
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setLightboxAsset(null)}
          >
            Close preview (Esc)
          </button>
        </div>
      )}
    </div>
  );
}
