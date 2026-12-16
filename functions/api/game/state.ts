import type { CsGamePlayRow } from "../../../src/types.ts";
import {
  computeDateStreak,
  requireUser,
  safeParseStringArray,
} from "../../lib/db.ts";
import { jsonResponse, type AppContext } from "../../lib/env.ts";

interface CsGamePlayDbRow {
  id: string;
  puzzle_id: string;
  mode: string;
  topic_code: string;
  solved: number;
  guesses_used: number;
  guesses_json: string;
  played_date: string;
  created_at: number;
}

export const onRequestGet = async (context: AppContext): Promise<Response> => {
  const user = await requireUser(context);
  if (user instanceof Response) return user;

  const { results } = await context.env.DB.prepare(
    `SELECT id, puzzle_id, mode, topic_code, solved, guesses_used,
            guesses_json, played_date, created_at
     FROM cs_game_plays
     WHERE user_id = ?
     ORDER BY created_at DESC
     LIMIT 200`
  )
    .bind(user.id)
    .all<CsGamePlayDbRow>();

  const plays: CsGamePlayRow[] = results.map((row) => ({
    id: row.id,
    puzzleId: row.puzzle_id,
    mode: row.mode === "daily" ? "daily" : "practice",
    topicCode: row.topic_code,
    solved: Boolean(row.solved),
    guessesUsed: Number(row.guesses_used),
    guesses: safeParseStringArray(row.guesses_json),
    playedDate: row.played_date,
    createdAt: Number(row.created_at),
  }));

  const totalSolved = plays.filter((p) => p.solved).length;
  const streakDays = computeDateStreak(
    plays.filter((p) => p.solved).map((p) => p.playedDate)
  );

  return jsonResponse({
    plays,
    streakDays,
    totalSolved,
  });
};
