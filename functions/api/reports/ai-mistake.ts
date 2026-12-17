import { randomId } from "../../lib/crypto.ts";
import { requireUser } from "../../lib/db.ts";
import {
  jsonError,
  jsonResponse,
  readJsonBody,
  type AppContext,
} from "../../lib/env.ts";

interface ReportMistakeBody {
  questionId?: unknown;
  subjectId?: unknown;
  topicCode?: unknown;
  studentAnswer?: unknown;
  aiReview?: unknown;
  userNote?: unknown;
}

export const onRequestPost = async (context: AppContext): Promise<Response> => {
  const user = await requireUser(context);
  if (user instanceof Response) return user;

  const body = await readJsonBody<ReportMistakeBody>(context.request);
  if (!body) {
    return jsonError("Invalid JSON body", 400);
  }

  const questionId =
    typeof body.questionId === "string" ? body.questionId.trim() : "";
  const subjectId =
    typeof body.subjectId === "string" ? body.subjectId.trim() : "";
  const topicCode =
    typeof body.topicCode === "string" ? body.topicCode.trim() : "";
  const studentAnswer =
    typeof body.studentAnswer === "string" ? body.studentAnswer.slice(0, 4000) : "";
  const userNote =
    typeof body.userNote === "string" ? body.userNote.trim().slice(0, 2000) : "";
  const aiReviewJson = body.aiReview
    ? JSON.stringify(body.aiReview).slice(0, 4000)
    : "{}";

  if (!questionId || !subjectId || !topicCode) {
    return jsonError("questionId, subjectId, and topicCode are required", 400);
  }

  const id = randomId();
  const nowMs = Date.now();
  const { env } = context;

  await env.DB.prepare(
    `INSERT INTO ai_mistake_reports (
       id, user_id, user_email, question_id, subject_id, topic_code,
       student_answer, ai_review_json, user_note, status, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`
  )
    .bind(
      id,
      user.id,
      user.email,
      questionId,
      subjectId,
      topicCode,
      studentAnswer,
      aiReviewJson,
      userNote,
      nowMs
    )
    .run();

  const devEmail = env.DEV_CONTACT_EMAIL?.trim() || "siddhantharsoda11@gmail.com";
  const resendKey = env.RESEND_API_KEY?.trim();
  let emailed = false;

  if (resendKey && devEmail) {
    const from = env.EMAIL_FROM?.trim() || "doom-ed <noreply@sidevv.xyz>";
    const mailRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resendKey}`,
      },
      body: JSON.stringify({
        from,
        to: [devEmail],
        reply_to: user.email,
        subject: `[doom-ed AI Report] ${subjectId} ${topicCode} (${questionId})`,
        text: [
          `Report ID: ${id}`,
          `User: ${user.name} <${user.email}>`,
          `Question: ${questionId} (${subjectId} · ${topicCode})`,
          `User Note: ${userNote || "(none)"}`,
          `Student Answer:\n${studentAnswer || "(empty)"}`,
          `AI Review:\n${aiReviewJson}`,
        ].join("\n\n"),
      }),
    }).catch(() => null);

    emailed = Boolean(mailRes?.ok);
  }

  return jsonResponse(
    {
      ok: true,
      reportId: id,
      devEmail,
      emailed,
    },
    201
  );
};
