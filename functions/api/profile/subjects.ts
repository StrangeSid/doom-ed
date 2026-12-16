import type { Level, UserSubject } from "../../../src/types.ts";
import { getUserSubjects, requireUser } from "../../lib/db.ts";
import {
  jsonError,
  jsonResponse,
  readJsonBody,
  type AppContext,
} from "../../lib/env.ts";

interface SubjectsPutBody {
  subjects?: unknown;
}

function parseSubjectsInput(raw: unknown): UserSubject[] | null {
  let list: unknown[] | null = null;
  if (Array.isArray(raw)) {
    list = raw;
  } else if (raw && typeof raw === "object") {
    const candidate = (raw as SubjectsPutBody).subjects;
    if (Array.isArray(candidate)) {
      list = candidate;
    }
  }

  if (!list) return null;

  const byId = new Map<string, UserSubject>();
  for (const item of list) {
    if (!item || typeof item !== "object") return null;
    const obj = item as Record<string, unknown>;
    const subjectId =
      typeof obj.subjectId === "string" ? obj.subjectId.trim() : "";
    if (!subjectId || subjectId.length > 64) return null;

    const level: Level = obj.level === "HL" ? "HL" : obj.level === "SL" ? "SL" : "SL";
    const focusTopics = Array.isArray(obj.focusTopics)
      ? obj.focusTopics
          .map((t) => String(t).trim())
          .filter(Boolean)
          .slice(0, 50)
      : [];
    const rawGoal = Number(obj.dailyGoal);
    const dailyGoal = Number.isFinite(rawGoal)
      ? Math.min(100, Math.max(1, Math.round(rawGoal)))
      : 8;
    const includeLegacyEras = Boolean(obj.includeLegacyEras);

    byId.set(subjectId, {
      subjectId,
      level,
      focusTopics,
      dailyGoal,
      includeLegacyEras,
    });
  }

  return Array.from(byId.values());
}

export const onRequestGet = async (context: AppContext): Promise<Response> => {
  const user = await requireUser(context);
  if (user instanceof Response) return user;

  const subjects = await getUserSubjects(context.env, user.id);
  return jsonResponse({ subjects });
};

export const onRequestPut = async (context: AppContext): Promise<Response> => {
  const user = await requireUser(context);
  if (user instanceof Response) return user;

  const body = await readJsonBody<unknown>(context.request);
  const subjects = parseSubjectsInput(body);
  if (!subjects) {
    return jsonError("Expected { subjects: UserSubject[] }", 400);
  }

  const now = Date.now();
  const statements: D1PreparedStatement[] = [
    context.env.DB.prepare(`DELETE FROM user_subjects WHERE user_id = ?`).bind(
      user.id
    ),
  ];

  for (const sub of subjects) {
    statements.push(
      context.env.DB.prepare(
        `INSERT INTO user_subjects (
           user_id, subject_id, level, focus_topics_json, daily_goal, include_legacy_eras, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        user.id,
        sub.subjectId,
        sub.level,
        JSON.stringify(sub.focusTopics),
        sub.dailyGoal,
        sub.includeLegacyEras ? 1 : 0,
        now
      )
    );
  }

  await context.env.DB.batch(statements);
  return jsonResponse({ subjects });
};
