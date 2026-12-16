import { jsonError, jsonResponse, type AppContext } from "../lib/env.ts";

export const onRequestGet = async (context: AppContext): Promise<Response> => {
  try {
    const row = await context.env.DB.prepare("SELECT 1 AS ok").first<{
      ok: number;
    }>();
    return jsonResponse({
      ok: row?.ok === 1,
      db: row?.ok === 1,
      timestamp: Date.now(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Database unavailable";
    return jsonError(message, 500, { ok: false, db: false });
  }
};
