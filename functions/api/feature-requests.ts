import type { FeatureRequestCategory, FeatureRequestRow } from "../../src/types.ts";
import { randomId } from "../lib/crypto.ts";
import { requireUser } from "../lib/db.ts";
import {
  jsonError,
  jsonResponse,
  readJsonBody,
  type AppContext,
} from "../lib/env.ts";

const VALID_CATEGORIES = new Set<FeatureRequestCategory>([
  "drills",
  "terminle",
  "topics",
  "ai",
  "other",
]);

interface FeatureRequestDbRow {
  id: string;
  user_id: string;
  author_name: string;
  title: string;
  details: string;
  category: string;
  status: string;
  upvotes_count: number;
  created_at: number;
  user_upvoted: number;
}

interface CreateFeatureRequestBody {
  title?: unknown;
  details?: unknown;
  category?: unknown;
}

function mapFeatureRow(row: FeatureRequestDbRow, currentUserId: string): FeatureRequestRow {
  const cat = VALID_CATEGORIES.has(row.category as FeatureRequestCategory)
    ? (row.category as FeatureRequestCategory)
    : "other";
  const status =
    row.status === "planned" || row.status === "shipped" ? row.status : "open";
  return {
    id: row.id,
    authorName: row.author_name || "Student",
    title: row.title,
    details: row.details || "",
    category: cat,
    status,
    upvotesCount: Number(row.upvotes_count ?? 1),
    userUpvoted: Boolean(row.user_upvoted),
    isMine: row.user_id === currentUserId,
    createdAt: Number(row.created_at),
  };
}

export const onRequestGet = async (context: AppContext): Promise<Response> => {
  const user = await requireUser(context);
  if (user instanceof Response) return user;

  const { results } = await context.env.DB.prepare(
    `SELECT fr.id, fr.user_id, fr.author_name, fr.title, fr.details,
            fr.category, fr.status, fr.upvotes_count, fr.created_at,
            CASE WHEN v.user_id IS NOT NULL THEN 1 ELSE 0 END AS user_upvoted
     FROM feature_requests fr
     LEFT JOIN feature_request_votes v
       ON v.request_id = fr.id AND v.user_id = ?
     ORDER BY fr.upvotes_count DESC, fr.created_at DESC
     LIMIT 60`
  )
    .bind(user.id)
    .all<FeatureRequestDbRow>();

  return jsonResponse({
    requests: results.map((r) => mapFeatureRow(r, user.id)),
  });
};

export const onRequestPost = async (context: AppContext): Promise<Response> => {
  const user = await requireUser(context);
  if (user instanceof Response) return user;

  const body = await readJsonBody<CreateFeatureRequestBody>(context.request);
  if (!body) {
    return jsonError("Invalid JSON body", 400);
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  const details = typeof body.details === "string" ? body.details.trim() : "";
  const category = VALID_CATEGORIES.has(body.category as FeatureRequestCategory)
    ? (body.category as FeatureRequestCategory)
    : "other";

  if (title.length < 3 || title.length > 140) {
    return jsonError("Title must be between 3 and 140 characters", 400);
  }
  if (details.length > 1500) {
    return jsonError("Details must be 1500 characters or fewer", 400);
  }

  const id = randomId();
  const nowMs = Date.now();
  const authorName = (user.name || user.email.split("@")[0] || "Student").slice(0, 48);

  await context.env.DB.batch([
    context.env.DB.prepare(
      `INSERT INTO feature_requests (
         id, user_id, author_name, title, details, category, status, upvotes_count, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'open', 1, ?)`
    ).bind(id, user.id, authorName, title, details, category, nowMs),
    context.env.DB.prepare(
      `INSERT INTO feature_request_votes (request_id, user_id, created_at)
       VALUES (?, ?, ?)`
    ).bind(id, user.id, nowMs),
  ]);

  const created: FeatureRequestRow = {
    id,
    authorName,
    title,
    details,
    category,
    status: "open",
    upvotesCount: 1,
    userUpvoted: true,
    isMine: true,
    createdAt: nowMs,
  };

  return jsonResponse({ request: created }, 201);
};
