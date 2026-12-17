import type {
  Classification,
  QuestionRecord,
  TopicClarityRow,
} from "../../../src/types.ts";
import { requireUser } from "../../lib/db.ts";
import {
  jsonError,
  jsonResponse,
  readJsonBody,
  type AppContext,
} from "../../lib/env.ts";
import {
  explainMistake,
  hasValidQuestionContent,
  LlmNotConfiguredError,
  LlmRequestError,
} from "../../lib/llm.ts";

interface ExplainBody {
  question?: unknown;
  classification?: unknown;
  studentWorking?: unknown;
  topicClarity?: unknown;
}

export const onRequestPost = async (context: AppContext): Promise<Response> => {
  const user = await requireUser(context);
  if (user instanceof Response) return user;

  const body = await readJsonBody<ExplainBody>(context.request);
  if (!body || !body.question || typeof body.question !== "object") {
    return jsonError("question and classification are required", 400);
  }

  const question = body.question as QuestionRecord;
  const classification = body.classification as Classification;
  if (!hasValidQuestionContent(question) || !classification) {
    return jsonError("Invalid question or classification", 400);
  }

  const studentWorking =
    typeof body.studentWorking === "string" ? body.studentWorking : undefined;
  if (studentWorking && studentWorking.length > 6000) {
    return jsonError("Working must be 6000 characters or fewer", 400);
  }
  const topicClarity =
    body.topicClarity && typeof body.topicClarity === "object"
      ? (body.topicClarity as TopicClarityRow)
      : undefined;

  try {
    const result = await explainMistake(context.env, {
      question,
      classification,
      studentWorking,
      topicClarity,
    });
    return jsonResponse(result);
  } catch (err) {
    if (err instanceof LlmNotConfiguredError) {
      return jsonError(err.message, 503);
    }
    if (err instanceof LlmRequestError) {
      return jsonError(err.message, err.status);
    }
    return jsonError("Failed to generate mistake explanation", 500);
  }
};
