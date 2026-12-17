import { requireUser } from "../../lib/db.ts";
import {
  jsonError,
  jsonResponse,
  readJsonBody,
  type AppContext,
} from "../../lib/env.ts";

interface VoteBody {
  requestId?: unknown;
}

export const onRequestPost = async (context: AppContext): Promise<Response> => {
  const user = await requireUser(context);
  if (user instanceof Response) return user;

  const body = await readJsonBody<VoteBody>(context.request);
  const requestId =
    typeof body?.requestId === "string" ? body.requestId.trim() : "";
  if (!requestId) {
    return jsonError("requestId is required", 400);
  }

  const { env } = context;
  const target = await env.DB.prepare(
    `SELECT id FROM feature_requests WHERE id = ? LIMIT 1`
  )
    .bind(requestId)
    .first<{ id: string }>();

  if (!target) {
    return jsonError("Feature request not found", 404);
  }

  const existing = await env.DB.prepare(
    `SELECT 1 AS has_vote FROM feature_request_votes WHERE request_id = ? AND user_id = ? LIMIT 1`
  )
    .bind(requestId, user.id)
    .first<{ has_vote: number }>();

  const nowMs = Date.now();
  let userUpvoted: boolean;

  if (existing) {
    await env.DB.batch([
      env.DB.prepare(
        `DELETE FROM feature_request_votes WHERE request_id = ? AND user_id = ?`
      ).bind(requestId, user.id),
      env.DB.prepare(
        `UPDATE feature_requests SET upvotes_count = MAX(0, upvotes_count - 1) WHERE id = ?`
      ).bind(requestId),
    ]);
    userUpvoted = false;
  } else {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO feature_request_votes (request_id, user_id, created_at) VALUES (?, ?, ?)`
      ).bind(requestId, user.id, nowMs),
      env.DB.prepare(
        `UPDATE feature_requests SET upvotes_count = upvotes_count + 1 WHERE id = ?`
      ).bind(requestId),
    ]);
    userUpvoted = true;
  }

  const updated = await env.DB.prepare(
    `SELECT upvotes_count FROM feature_requests WHERE id = ? LIMIT 1`
  )
    .bind(requestId)
    .first<{ upvotes_count: number }>();

  return jsonResponse({
    requestId,
    upvotesCount: Number(updated?.upvotes_count ?? 0),
    userUpvoted,
  });
};
