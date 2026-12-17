import { constantTimeEqual, randomId, sha256Hex } from "../../lib/crypto.ts";
import {
  createSession,
  isValidEmail,
  mapUserRow,
  normalizeEmail,
  sessionJsonResponse,
  type UserDbRow,
} from "../../lib/db.ts";
import { jsonError, readJsonBody, type AppContext } from "../../lib/env.ts";

interface OtpVerifyBody {
  email?: unknown;
  code?: unknown;
  name?: unknown;
}

const MAX_OTP_ATTEMPTS = 5;

interface OtpRow {
  id: string;
  code_hash: string;
  expires_at: number;
  attempts: number;
}

export const onRequestPost = async (context: AppContext): Promise<Response> => {
  const { env, request } = context;
  const body = await readJsonBody<OtpVerifyBody>(request);
  if (!body) {
    return jsonError("Invalid JSON body", 400);
  }

  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const requestedName = typeof body.name === "string" ? body.name.trim() : "";

  if (!isValidEmail(email)) {
    return jsonError("Please provide a valid email address", 400);
  }
  if (!/^\d{6}$/.test(code)) {
    return jsonError("Please provide a 6-digit verification code", 400);
  }

  const now = Date.now();
  const otpRow = await env.DB.prepare(
    `SELECT id, code_hash, expires_at, attempts
     FROM email_otps
     WHERE email = ? AND consumed = 0 AND expires_at > ? AND attempts < ?
     ORDER BY created_at DESC
     LIMIT 1`
  )
    .bind(email, now, MAX_OTP_ATTEMPTS)
    .first<OtpRow>();

  if (!otpRow) {
    return jsonError("Invalid or expired verification code", 401);
  }

  const codeHash = await sha256Hex(code);
  if (!constantTimeEqual(otpRow.code_hash, codeHash)) {
    const nextAttempts = otpRow.attempts + 1;
    await env.DB.prepare(
      `UPDATE email_otps
       SET attempts = ?,
           consumed = CASE WHEN ? >= ? THEN 1 ELSE consumed END
       WHERE id = ?`
    )
      .bind(nextAttempts, nextAttempts, MAX_OTP_ATTEMPTS, otpRow.id)
      .run();
    return jsonError("Invalid or expired verification code", 401);
  }

  await env.DB.prepare(`UPDATE email_otps SET consumed = 1 WHERE id = ?`)
    .bind(otpRow.id)
    .run();

  let userRow = await env.DB.prepare(
    `SELECT id, email, name, email_verified FROM users WHERE email = ? LIMIT 1`
  )
    .bind(email)
    .first<UserDbRow>();

  if (userRow) {
    if (!userRow.email_verified) {
      await env.DB.prepare(`UPDATE users SET email_verified = 1 WHERE id = ?`)
        .bind(userRow.id)
        .run();
      userRow = { ...userRow, email_verified: 1 };
    }
  } else {
    const userId = randomId();
    const fallbackName = email.split("@")[0] || "Student";
    const name = (requestedName || fallbackName).slice(0, 80);

    await env.DB.prepare(
      `INSERT INTO users (id, email, name, email_verified, created_at)
       VALUES (?, ?, ?, 1, ?)`
    )
      .bind(userId, email, name, now)
      .run();

    userRow = {
      id: userId,
      email,
      name,
      email_verified: 1,
    };
  }

  const token = await createSession(env, userRow.id);
  return sessionJsonResponse(
    { user: mapUserRow(userRow) },
    token,
    request,
    200
  );
};
