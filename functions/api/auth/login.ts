import { verifyPassword } from "../../lib/crypto.ts";
import {
  createSession,
  isValidEmail,
  mapUserRow,
  normalizeEmail,
  sessionJsonResponse,
  type UserDbRow,
} from "../../lib/db.ts";
import { jsonError, readJsonBody, type AppContext } from "../../lib/env.ts";

interface LoginBody {
  email?: unknown;
  password?: unknown;
}

export const onRequestPost = async (context: AppContext): Promise<Response> => {
  const body = await readJsonBody<LoginBody>(context.request);
  if (!body) {
    return jsonError("Invalid JSON body", 400);
  }

  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!isValidEmail(email) || !password) {
    return jsonError("Email and password are required", 400);
  }

  const row = await context.env.DB.prepare(
    `SELECT id, email, name, password_hash, email_verified
     FROM users
     WHERE email = ?
     LIMIT 1`
  )
    .bind(email)
    .first<UserDbRow>();

  if (!row || !row.password_hash) {
    return jsonError("Invalid email or password", 401);
  }

  const valid = await verifyPassword(password, row.password_hash);
  if (!valid) {
    return jsonError("Invalid email or password", 401);
  }

  const token = await createSession(context.env, row.id);
  return sessionJsonResponse(
    { user: mapUserRow(row) },
    token,
    context.request,
    200
  );
};
