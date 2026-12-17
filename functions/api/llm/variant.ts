import type {
  Classification,
  QuestionRecord,
  TopicClarityRow,
} from "../../../src/types.ts";
import { randomId } from "../../lib/crypto.ts";
import { requireUser } from "../../lib/db.ts";
import {
  jsonError,
  jsonResponse,
  readJsonBody,
  type AppContext,
} from "../../lib/env.ts";
import {
  generateQuestionVariant,
  hasValidQuestionContent,
  LlmNotConfiguredError,
  LlmRequestError,
} from "../../lib/llm.ts";

interface VariantBody {
  question?: unknown;
  mode?: unknown;
  classification?: unknown;
  topicClarity?: unknown;
}

export const onRequestPost = async (context: AppContext): Promise<Response> => {
  const user = await requireUser(context);
  if (user instanceof Response) return user;

  const body = await readJsonBody<VariantBody>(context.request);
  if (!body || !body.question || typeof body.question !== "object") {
    return jsonError("question and mode are required", 400);
  }

  const mode =
    body.mode === "shuffle" || body.mode === "new_ib" ? body.mode : null;
  if (!mode) {
    return jsonError("mode must be 'shuffle' or 'new_ib'", 400);
  }

  const question = body.question as QuestionRecord;
  if (!hasValidQuestionContent(question)) {
    return jsonError("Invalid question payload", 400);
  }

  const classification =
    typeof body.classification === "string"
      ? (body.classification as Classification)
      : undefined;
  const topicClarity =
    body.topicClarity && typeof body.topicClarity === "object"
      ? (body.topicClarity as TopicClarityRow)
      : undefined;

  try {
    const generated = await generateQuestionVariant(context.env, {
      question,
      mode,
      classification,
      topicClarity,
    });

    const variantId = randomId();
    const topicCode = question.topicCodes?.[0] || question.topic || "general";
    const nowMs = Date.now();

    await context.env.DB.prepare(
      `INSERT INTO ai_variants (
         id, user_id, source_question_id, subject_id, topic_code, mode, payload_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        variantId,
        user.id,
        question.id,
        question.subject,
        topicCode,
        mode,
        JSON.stringify(generated),
        nowMs
      )
      .run();

    const totalMarks = generated.parts.reduce((acc, p) => acc + (p[2] || 0), 0);
    const fullVariant: QuestionRecord & { note?: string } = {
      ...question,
      ...generated,
      id: variantId,
      total: totalMarks || question.total,
      prov: `AI ${mode === "shuffle" ? "Variant" : "New IB"} · ${question.prov || question.id}`,
      assets: [],
    };

    return jsonResponse({
      variant: fullVariant,
    });
  } catch (err) {
    if (err instanceof LlmNotConfiguredError) {
      return jsonError(err.message, 503);
    }
    if (err instanceof LlmRequestError) {
      return jsonError(err.message, err.status);
    }
    return jsonError("Failed to generate question variant", 500);
  }
};
