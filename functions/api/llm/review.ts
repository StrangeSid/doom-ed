import type { QuestionRecord } from "../../../src/types.ts";
import { requireUser } from "../../lib/db.ts";
import {
  jsonError,
  jsonResponse,
  readJsonBody,
  type AppContext,
} from "../../lib/env.ts";
import {
  hasValidQuestionContent,
  LlmNotConfiguredError,
  LlmRequestError,
  reviewStudentAnswer,
} from "../../lib/llm.ts";

interface ReviewBody {
  question?: unknown;
  studentAnswer?: unknown;
}

export const onRequestPost = async (context: AppContext): Promise<Response> => {
  const user = await requireUser(context);
  if (user instanceof Response) return user;

  const body = await readJsonBody<ReviewBody>(context.request);
  if (!body || !body.question || typeof body.question !== "object") {
    return jsonError("question is required", 400);
  }

  const question = body.question as QuestionRecord;
  if (!hasValidQuestionContent(question)) {
    return jsonError("Invalid question payload", 400);
  }

  const MAX_ANSWER_CHARS = 6000;

  const studentAnswer =
    typeof body.studentAnswer === "string" ? body.studentAnswer : "";
  if (studentAnswer.length > MAX_ANSWER_CHARS) {
    return jsonError(`Answer must be ${MAX_ANSWER_CHARS} characters or fewer`, 400);
  }

  try {
    const review = await reviewStudentAnswer(context.env, {
      question,
      studentAnswer,
    });
    return jsonResponse(review);
  } catch (err) {
    if (err instanceof LlmNotConfiguredError) {
      return jsonError(err.message, 503);
    }
    if (err instanceof LlmRequestError) {
      return jsonError(err.message, err.status);
    }
    return jsonError("Failed to review answer", 500);
  }
};
