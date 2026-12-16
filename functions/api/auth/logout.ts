import { buildClearSessionCookie } from "../../lib/crypto.ts";
import { deleteSessionByRequest } from "../../lib/db.ts";
import { jsonResponse, type AppContext } from "../../lib/env.ts";

export const onRequestPost = async (context: AppContext): Promise<Response> => {
  await deleteSessionByRequest(context.request, context.env);
  return jsonResponse(
    { ok: true },
    200,
    { "Set-Cookie": buildClearSessionCookie(context.request) }
  );
};
