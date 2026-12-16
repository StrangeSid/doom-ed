import { hashPassword, randomId } from "../../lib/crypto.ts";
import {
  createSession,
  isValidEmail,
  normalizeEmail,
  sessionJsonResponse,
} from "../../lib/db.ts";
import { jsonError, readJsonBody, type AppContext } from "../../lib/env.ts";

interface RegisterBody {
  email?: unknown;
  password?: unknown;
  name?: unknown;
}

export const onRequestPost = async (context: AppContext): Promise<Response> => {
  const body = await readJsonBody<RegisterBody>(context.request);
  if (!body) {
    return jsonError("Invalid JSON body", 400);
  }

  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  const password = typeof body.password === "string" ? body.password : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";

  if (!isValidEmail(email)) {
    return jsonError("Please provide a valid email address", 400);
  }
  if (password.length < 8) {
    return jsonError("Password must be at least 8 characters", 400);
  }
  if (name.length < 1 || name.length > 80) {
    return jsonError("Name must be between 1 and 80 characters", 400);
  }

  const existing = await context.env.DB.prepare(
    "SELECT id FROM users WHERE email = ? LIMIT 1"
  )
    .bind(email)
    .first<{ id: string }>();

  if (existing) {
    return jsonError("An account with this email already exists", 409);
  }

  const userId = randomId();
  const passwordHash = await hashPassword(password);
  const now = Date.now();

  await context.env.DB.prepare(
    `INSERT INTO users (id, email, name, password_hash, email_verified, created_at)
     VALUES (?, ?, ?, ?, 0, ?)`
  )
    .bind(userId, email, name, passwordHash, now)
    .run();

  const token = await createSession(context.env, userId);

  return sessionJsonResponse(
    {
      user: {
        id: userId,
        email,
        name,
        emailVerified: false,
      },
    },
    token,
    context.request,
    201
  );
};
