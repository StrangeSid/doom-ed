import type {
  AnswerReviewResponse,
  Classification,
  QuestionPartTuple,
  QuestionRecord,
  TopicClarityRow,
} from "../../src/types.ts";
import type { Env } from "./env.ts";

export class LlmNotConfiguredError extends Error {
  constructor(message = "LLM_API_KEY is not configured") {
    super(message);
    this.name = "LlmNotConfiguredError";
  }
}

export class LlmRequestError extends Error {
  status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "LlmRequestError";
    this.status = status;
  }
}

export interface GeneratedVariantPayload {
  stem: string;
  parts: QuestionPartTuple[];
  markscheme: string[];
  note: string;
  isAiVariant: true;
  variantMode: "shuffle" | "new_ib";
  sourceQuestionId: string;
}

export interface MistakeExplanationPayload {
  explanation: string;
  checklist: string[];
  commandTermTip: string;
}

interface ChatMessage {
  role: "system" | "user";
  content: string;
}

interface ChatCompletionsResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  error?: {
    message?: string;
  };
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        const sliced = JSON.parse(candidate.slice(start, end + 1));
        if (sliced && typeof sliced === "object" && !Array.isArray(sliced)) {
          return sliced as Record<string, unknown>;
        }
      } catch {
        // fall through
      }
    }
  }
  throw new LlmRequestError("LLM returned invalid JSON payload", 502);
}

interface CallOptions {
  temperature?: number;
  jsonMode?: boolean;
}

async function callChatCompletion(
  env: Env,
  messages: ChatMessage[],
  options: CallOptions = {}
): Promise<string> {
  const temperature = options.temperature ?? 0.4;
  const jsonMode = options.jsonMode ?? true;
  const apiKey = env.LLM_API_KEY?.trim() || env.EXAM_KEY?.trim();
  if (!apiKey) {
    if (env.AI) {
      let result: unknown;
      try {
        const aiParams: Record<string, unknown> = {
          messages,
          temperature,
          max_tokens: 1400,
        };
        if (jsonMode) {
          aiParams.response_format = { type: "json_object" };
        }
        result = await env.AI.run(
          "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
          aiParams
        );
      } catch (err) {
        // Fallback once without jsonMode if provider rejects response_format
        if (jsonMode) {
          try {
            result = await env.AI.run(
              "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
              {
                messages,
                temperature,
                max_tokens: 1400,
              }
            );
          } catch (retryErr) {
            const msg = retryErr instanceof Error ? retryErr.message : String(retryErr);
            throw new LlmRequestError(`Workers AI error: ${msg}`, 502);
          }
        } else {
          const msg = err instanceof Error ? err.message : String(err);
          throw new LlmRequestError(`Workers AI error: ${msg}`, 502);
        }
      }
      const resObj = result as {
        response?: unknown;
        choices?: Array<{ message?: { content?: unknown } }>;
      };
      const rawContent =
        resObj?.response ?? resObj?.choices?.[0]?.message?.content ?? "";
      const aiText =
        typeof rawContent === "string"
          ? rawContent
          : rawContent && typeof rawContent === "object"
            ? JSON.stringify(rawContent)
            : "";
      if (!aiText.trim()) {
        throw new LlmRequestError("Workers AI response was empty", 502);
      }
      return aiText;
    }
    throw new LlmNotConfiguredError();
  }

  const usesExamKeyDefault = !env.LLM_API_KEY?.trim() && Boolean(env.EXAM_KEY?.trim());
  const baseUrl = (
    env.LLM_BASE_URL?.trim() ||
    (usesExamKeyDefault
      ? "https://opencode.ai/inference/go/openai/v1"
      : "https://api.openai.com/v1")
  ).replace(/\/+$/, "");
  const isOpenCode = baseUrl.includes("opencode.ai");
  const model =
    env.LLM_MODEL?.trim() || (isOpenCode ? "muse-ember-1.1" : "gpt-4o-mini");
  const reasoningEffort =
    env.LLM_REASONING_EFFORT?.trim() || (isOpenCode ? "xhigh" : "");

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };
  if (isOpenCode) {
    headers["x-opencode-session"] = "doom-ed-llm";
  }

  const bodyPayload: Record<string, unknown> = {
    model,
    messages,
  };
  if (jsonMode) {
    bodyPayload.response_format = { type: "json_object" };
  }
  if (reasoningEffort) {
    bodyPayload.reasoning_effort = reasoningEffort;
  } else {
    bodyPayload.temperature = temperature;
  }

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify(bodyPayload),
  });

  const payload = (await response.json().catch(() => null)) as
    | ChatCompletionsResponse
    | null;

  if (!response.ok) {
    const detail = payload?.error?.message || `HTTP ${response.status}`;
    throw new LlmRequestError(`LLM request failed: ${detail}`, 502);
  }

  const content = payload?.choices?.[0]?.message?.content;
  if (!content || typeof content !== "string") {
    throw new LlmRequestError("LLM response was empty", 502);
  }
  return content;
}

function normalizeParts(
  rawParts: unknown,
  fallbackParts: QuestionPartTuple[]
): QuestionPartTuple[] {
  if (!Array.isArray(rawParts) || rawParts.length === 0) {
    return fallbackParts;
  }

  const normalized: QuestionPartTuple[] = [];
  for (let i = 0; i < rawParts.length; i++) {
    const entry = rawParts[i];
    if (Array.isArray(entry) && entry.length >= 3) {
      const label = String(entry[0] ?? String.fromCharCode(97 + i));
      const text = String(entry[1] ?? "");
      const marks = Math.max(1, Math.round(Number(entry[2]) || 1));
      const ms = Array.isArray(entry[3])
        ? entry[3].map((line) => String(line))
        : [];
      if (text.trim()) {
        normalized.push([label, text, marks, ms]);
      }
    } else if (entry && typeof entry === "object") {
      const obj = entry as Record<string, unknown>;
      const label = String(obj.label ?? String.fromCharCode(97 + i));
      const text = String(obj.text ?? obj.prompt ?? "");
      const marks = Math.max(1, Math.round(Number(obj.marks) || 1));
      const ms = Array.isArray(obj.markscheme ?? obj.markschemeLines)
        ? ((obj.markscheme ?? obj.markschemeLines) as unknown[]).map((line) =>
            String(line)
          )
        : [];
      if (text.trim()) {
        normalized.push([label, text, marks, ms]);
      }
    }
  }

  return normalized.length > 0 ? normalized : fallbackParts;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item): item is string | number =>
        typeof item === "string" || typeof item === "number"
    )
    .map((item) => String(item).trim())
    .filter(Boolean);
}

function normalizePointKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/\*\*/g, "")
    .replace(/[`_~]/g, "")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function dedupeGuidancePointers(
  candidates: string[],
  missedPoints: string[],
  limit: number
): string[] {
  const exactSeen = new Set(missedPoints.map((pt) => normalizePointKey(pt)).filter(Boolean));
  const missedPhrases = Array.from(exactSeen).filter((k) => k.length >= 6);
  const result: string[] = [];
  for (const raw of candidates) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = normalizePointKey(trimmed);
    if (!key || exactSeen.has(key)) continue;
    if (missedPhrases.some((mp) => key.includes(mp) || (key.length >= 6 && mp.includes(key)))) {
      continue;
    }
    exactSeen.add(key);
    result.push(trimmed);
    if (result.length >= limit) break;
  }
  return result;
}

/** Validate that a question has an id, subject, and either a non-empty stem or non-empty part prompts. */
export function hasValidQuestionContent(question: Partial<QuestionRecord>): boolean {
  if (!question.id || !question.subject) return false;
  const hasStem =
    typeof question.stem === "string" && question.stem.trim().length > 0;
  const hasParts =
    Array.isArray(question.parts) &&
    question.parts.some(
      (p) => Array.isArray(p) && typeof p[1] === "string" && p[1].trim().length > 0
    );
  return hasStem || hasParts;
}

/** Generate an IB-aligned shuffled or fresh question variant via LLM. */
export async function generateQuestionVariant(
  env: Env,
  input: {
    question: QuestionRecord;
    mode: "shuffle" | "new_ib";
    classification?: Classification;
    topicClarity?: TopicClarityRow | null;
  }
): Promise<GeneratedVariantPayload> {
  const { question, mode, classification, topicClarity } = input;
  const modeGuidance =
    mode === "shuffle"
      ? "Keep the exact underlying IB concept, command terms, and mark budget, but change numbers, context, or framing so the student cannot rely on memorization."
      : "Write a brand-new IB Diploma style exam question targeting the same syllabus topic, level, and mark weighting, focusing on common examiner traps.";

  const clarityContext = topicClarity
    ? `Student topic clarity: ${topicClarity.clarityScore}/100 (${topicClarity.conceptGaps} concept gaps, ${topicClarity.commandTermMisses} command-term misses).`
    : "No prior topic clarity data.";

  const systemPrompt = [
    "You are an expert IB Diploma examiner and question author.",
    "Return strictly valid JSON with keys: stem (string), parts (array of [label, text, marks, markschemeLines]), markscheme (string[]), note (string).",
    "Use authentic IB command terms and concise step-by-step markscheme points (M1/A1/R1 style where appropriate).",
  ].join(" ");

  const userPrompt = JSON.stringify({
    mode,
    guidance: modeGuidance,
    lastClassification: classification ?? null,
    clarityContext,
    sourceQuestion: {
      subject: question.subject,
      level: question.level,
      topic: question.topic,
      topicCodes: question.topicCodes,
      paper: question.paperLabel || question.paper,
      difficulty: question.difficulty,
      totalMarks: question.total,
      stem: question.stem,
      parts: question.parts,
    },
  });

  const raw = await callChatCompletion(env, [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ]);

  const parsed = extractJsonObject(raw);
  const origStem = typeof question.stem === "string" ? question.stem.trim() : "";
  const stem =
    typeof parsed.stem === "string" && parsed.stem.trim()
      ? parsed.stem.trim()
      : origStem;
  const parts = normalizeParts(parsed.parts, question.parts);
  const markscheme = toStringArray(parsed.markscheme);
  const note =
    typeof parsed.note === "string" && parsed.note.trim()
      ? parsed.note.trim()
      : `AI ${mode === "shuffle" ? "shuffled" : "synthesized"} variant based on ${question.id}`;

  return {
    stem,
    parts,
    markscheme:
      markscheme.length > 0
        ? markscheme
        : parts.flatMap(([, , , lines]) => lines),
    note,
    isAiVariant: true,
    variantMode: mode,
    sourceQuestionId: question.id,
  };
}

/** Generate a concise IB-aligned mistake explanation and markscheme checklist. */
export async function explainMistake(
  env: Env,
  input: {
    question: QuestionRecord;
    classification: Classification;
    studentWorking?: string;
    topicClarity?: TopicClarityRow | null;
  }
): Promise<MistakeExplanationPayload> {
  const { question, classification, studentWorking, topicClarity } = input;

  const systemPrompt = [
    "You are an expert IB Diploma tutor.",
    "Diagnose the student's mistake concisely and align strictly with the IB markscheme.",
    "Return strictly valid JSON with keys: explanation (string), checklist (string[] of 2-5 concise markscheme checks), commandTermTip (string).",
  ].join(" ");

  const userPrompt = JSON.stringify({
    classification,
    studentWorking: studentWorking?.trim() || null,
    topicClarity: topicClarity
      ? {
          clarityScore: topicClarity.clarityScore,
          conceptGaps: topicClarity.conceptGaps,
          carelessCount: topicClarity.carelessCount,
          commandTermMisses: topicClarity.commandTermMisses,
        }
      : null,
    question: {
      subject: question.subject,
      level: question.level,
      topic: question.topic,
      totalMarks: question.total,
      stem: question.stem,
      parts: question.parts,
    },
  });

  const raw = await callChatCompletion(env, [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ]);

  const parsed = extractJsonObject(raw);
  const explanation =
    typeof parsed.explanation === "string" && parsed.explanation.trim()
      ? parsed.explanation.trim()
      : "Review each step against the markscheme requirements.";
  const checklist = toStringArray(parsed.checklist);
  const commandTermTip =
    typeof parsed.commandTermTip === "string" && parsed.commandTermTip.trim()
      ? parsed.commandTermTip.trim()
      : "Match the IB command term precisely (e.g., State vs Explain vs Evaluate).";

  return {
    explanation,
    checklist:
      checklist.length > 0
        ? checklist
        : question.parts.flatMap(([, , , lines]) => lines).slice(0, 4),
    commandTermTip,
  };
}

const VALID_REVIEW_VERDICTS = new Set(["strong", "partial", "needs_work"]);
const VALID_CLASSIFICATIONS = new Set<Classification>([
  "got_it",
  "careless",
  "concept_gap",
  "command_term",
  "no_clue",
]);

/** Parse raw LLM JSON output into a normalized AnswerReviewResponse with guidance pointer fallbacks. */
export function parseAnswerReviewResponse(
  raw: string,
  input: {
    question: QuestionRecord;
    studentAnswer: string;
    maxMarks: number;
  }
): AnswerReviewResponse {
  const { question, studentAnswer, maxMarks } = input;
  const parsed = extractJsonObject(raw);
  const summary =
    typeof parsed.summary === "string"
      ? parsed.summary.trim()
      : "Compare your answer against the markscheme points below.";

  const rawMarks = Number(parsed.estimatedMarks);
  const estimatedMarks = Number.isFinite(rawMarks)
    ? Math.max(0, Math.min(maxMarks, Math.round(rawMarks)))
    : studentAnswer.trim()
      ? Math.round(maxMarks * 0.5)
      : 0;

  const verdict = VALID_REVIEW_VERDICTS.has(String(parsed.verdict))
    ? (String(parsed.verdict) as AnswerReviewResponse["verdict"])
    : estimatedMarks >= Math.ceil(maxMarks * 0.75)
      ? "strong"
      : estimatedMarks > 0
        ? "partial"
        : "needs_work";

  const missedPoints = toStringArray(parsed.missedPoints).slice(0, 3);
  const rawParsedPointers = toStringArray(parsed.guidancePointers);
  const parsedPointers = dedupeGuidancePointers(rawParsedPointers, missedPoints, 3);
  const fallbackPointers =
    rawParsedPointers.length === 0 && verdict !== "strong"
      ? dedupeGuidancePointers(
          question.parts.flatMap(([, , , lines]) => toStringArray(lines)),
          missedPoints,
          3
        )
      : [];
  const guidancePointers =
    rawParsedPointers.length > 0 ? parsedPointers : fallbackPointers;
  const suggestedRaw = String(parsed.suggestedClassification ?? "");
  const suggestedClassification = VALID_CLASSIFICATIONS.has(
    suggestedRaw as Classification
  )
    ? (suggestedRaw as Classification)
    : undefined;

  return {
    summary,
    estimatedMarks,
    maxMarks,
    verdict,
    missedPoints,
    guidancePointers,
    suggestedClassification,
  };
}

/** Generate a short IB examiner AI review of a student's answer against the markscheme. */
export async function reviewStudentAnswer(
  env: Env,
  input: {
    question: QuestionRecord;
    studentAnswer: string;
  }
): Promise<AnswerReviewResponse> {
  const { question, studentAnswer } = input;
  const maxMarks = Math.max(
    1,
    question.total || question.parts.reduce((acc, p) => acc + (p[2] || 0), 0) || 1
  );

  const systemPrompt = [
    "You are a strict, helpful IB Diploma examiner grading STUDENT ANSWER against MARKSCHEME.",
    "Write directly to the student using 'you' — no filler, no third-person ('The student...'), no vague phrases ('incomplete', 'lacks clarity').",
    "Rules:",
    "1. Check every single clause in STUDENT ANSWER before listing anything as missed. Accept clear synonyms (e.g. 'shared aim' = 'common objective', 'higher profit' = 'profits increase'). NEVER list a term or concept in missedPoints or guidancePointers that already appears in STUDENT ANSWER.",
    "2. Check every term in STUDENT ANSWER for factual accuracy and IB syllabus precision. If any term is wrong, contradictory, or easily confused with another distinct syllabus concept (even inside an otherwise correct answer), flag it in **bold** in summary, explain why and give the correct term in **bold**, and reduce estimatedMarks if the error weakens or misleads the definition.",
    "3. summary MUST be a complete, natural sentence (8-25 words) — NEVER a bare word or fragment. Example good summary: You wrote **fixed cost**, which is wrong here because it changes with output — use **variable cost**. Use '' only if there are no errors.",
    "4. Wrap key wrong terms, missing keywords, and required concepts in **bold**.",
    "5. Do NOT repeat missedPoints inside guidancePointers; return [] for guidancePointers if nothing extra is needed beyond missedPoints.",
    "Return strictly valid JSON with keys: summary (string), estimatedMarks (integer 0..maxMarks), verdict ('strong'|'partial'|'needs_work'), missedPoints (string[], 0-3 items), guidancePointers (string[], 0-3 items), suggestedClassification ('got_it'|'careless'|'command_term'|'concept_gap'|'no_clue').",
  ].join("\n");

  const partsText = question.parts
    .map((p, idx) => {
      const label = p[0] || `(${String.fromCharCode(97 + idx)})`;
      const prompt = p[1] || "";
      const marks = p[2] ? ` [${p[2]} marks]` : "";
      const msLines = Array.isArray(p[3]) ? p[3] : [];
      const ms = msLines.map((line) => `  - ${line}`).join("\n");
      return `Part ${label}${marks}: ${prompt}\nMarkscheme:\n${ms || "  (none)"}`;
    })
    .join("\n\n");

  const userPrompt = [
    `Subject: ${question.subject} | Level: ${question.level} | Topic: ${question.topic} | Max marks: ${maxMarks}`,
    question.stem ? `\nQUESTION CONTEXT:\n${question.stem}` : "",
    `\nPARTS & OFFICIAL MARKSCHEME:\n${partsText}`,
    `\nSTUDENT ANSWER (read word-for-word before grading):\n---\n${studentAnswer.trim() || "(blank)"}\n---`,
  ]
    .filter(Boolean)
    .join("\n");

  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];

  const raw = await callChatCompletion(env, messages, {
    temperature: 0.1,
    jsonMode: true,
  });

  try {
    return parseAnswerReviewResponse(raw, {
      question,
      studentAnswer,
      maxMarks,
    });
  } catch {
    // Retry once with strict JSON reminder if model returned malformed JSON
    const retryRaw = await callChatCompletion(
      env,
      [
        ...messages,
        {
          role: "user",
          content:
            "Your previous output was invalid JSON. Respond ONLY with a single valid JSON object matching the schema. Escape any internal double quotes.",
        },
      ],
      { temperature: 0, jsonMode: true }
    );
    return parseAnswerReviewResponse(retryRaw, {
      question,
      studentAnswer,
      maxMarks,
    });
  }
}
