import type { CsGamePlayRow } from "../../../src/types.ts";
import { randomId } from "../../lib/crypto.ts";
import {
  buildUpsertTopicClarityStmt,
  fetchTopicClarity,
  requireUser,
} from "../../lib/db.ts";
import {
  jsonError,
  jsonResponse,
  readJsonBody,
  type AppContext,
} from "../../lib/env.ts";
import { computeTopicClarity } from "../../lib/scheduler.ts";

interface GameSubmitBody {
  puzzleId?: unknown;
  mode?: unknown;
  topicCode?: unknown;
  solved?: unknown;
  guessesUsed?: unknown;
  guesses?: unknown;
  playedDate?: unknown;
}

export const onRequestPost = async (context: AppContext): Promise<Response> => {
  const user = await requireUser(context);
  if (user instanceof Response) return user;

  const body = await readJsonBody<GameSubmitBody>(context.request);
  if (!body) {
    return jsonError("Invalid JSON body", 400);
  }

  const puzzleId =
    typeof body.puzzleId === "string" ? body.puzzleId.trim() : "";
  const mode = body.mode === "daily" || body.mode === "practice" ? body.mode : null;
  const topicCode =
    typeof body.topicCode === "string" ? body.topicCode.trim() : "";
  const solved = typeof body.solved === "boolean" ? body.solved : null;
  const guessesUsed =
    typeof body.guessesUsed === "number" && Number.isFinite(body.guessesUsed)
      ? Math.max(1, Math.min(20, Math.round(body.guessesUsed)))
      : null;
  const guesses = Array.isArray(body.guesses)
    ? body.guesses.map((g) => String(g))
    : null;
  const playedDate =
    typeof body.playedDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.playedDate)
      ? body.playedDate
      : new Date().toISOString().slice(0, 10);

  if (!puzzleId || !mode || !topicCode || solved === null || guessesUsed === null || !guesses) {
    return jsonError(
      "puzzleId, mode, topicCode, solved, guessesUsed, and guesses are required",
      400
    );
  }

  const { env } = context;
  const nowMs = Date.now();
  const playId = randomId();

  const prevClarity = await fetchTopicClarity(env, user.id, "cs", topicCode);
  const nextClarity = computeTopicClarity(
    prevClarity,
    solved ? "got_it" : "concept_gap",
    nowMs,
    "cs",
    topicCode
  );

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO cs_game_plays (
         id, user_id, puzzle_id, mode, topic_code, solved, guesses_used,
         guesses_json, played_date, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      playId,
      user.id,
      puzzleId,
      mode,
      topicCode,
      solved ? 1 : 0,
      guessesUsed,
      JSON.stringify(guesses),
      playedDate,
      nowMs
    ),
    buildUpsertTopicClarityStmt(env, user.id, nextClarity),
  ]);

  const play: CsGamePlayRow = {
    id: playId,
    puzzleId,
    mode,
    topicCode,
    solved,
    guessesUsed,
    guesses,
    playedDate,
    createdAt: nowMs,
  };

  return jsonResponse({
    ok: true,
    play,
    topicClarity: nextClarity,
  });
};
