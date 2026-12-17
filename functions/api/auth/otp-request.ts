import { randomId, sha256Hex } from "../../lib/crypto.ts";
import { isValidEmail, normalizeEmail } from "../../lib/db.ts";
import {
  jsonError,
  jsonResponse,
  readJsonBody,
  type AppContext,
} from "../../lib/env.ts";

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_COOLDOWN_MS = 60 * 1000; // 60 seconds

interface OtpRequestBody {
  email?: unknown;
}

function generateSixDigitOtp(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(buf[0] % 1_000_000).padStart(6, "0");
}

export const onRequestPost = async (context: AppContext): Promise<Response> => {
  const { env, request } = context;
  const body = await readJsonBody<OtpRequestBody>(request);
  if (!body) {
    return jsonError("Invalid JSON body", 400);
  }

  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  if (!isValidEmail(email)) {
    return jsonError("Please provide a valid email address", 400);
  }

  const resendKey = env.RESEND_API_KEY?.trim();
  const allowDevOtp = env.ALLOW_DEV_OTP === "1";

  if (!resendKey && !allowDevOtp) {
    return jsonError("Email OTP login is not configured", 503);
  }

  const now = Date.now();
  const recent = await env.DB.prepare(
    `SELECT created_at FROM email_otps WHERE email = ? ORDER BY created_at DESC LIMIT 1`
  )
    .bind(email)
    .first<{ created_at: number }>();

  if (recent && now - recent.created_at < OTP_COOLDOWN_MS) {
    const waitSec = Math.ceil((OTP_COOLDOWN_MS - (now - recent.created_at)) / 1000);
    return jsonError(`Please wait ${waitSec}s before requesting another code`, 429);
  }

  const code = generateSixDigitOtp();
  const codeHash = await sha256Hex(code);
  const expiresAt = now + OTP_TTL_MS;

  await env.DB.batch([
    env.DB.prepare(
      `DELETE FROM email_otps WHERE expires_at <= ? OR consumed = 1`
    ).bind(now),
    env.DB.prepare(
      `UPDATE email_otps SET consumed = 1 WHERE email = ? AND consumed = 0`
    ).bind(email),
    env.DB.prepare(
      `INSERT INTO email_otps (id, email, code_hash, expires_at, attempts, consumed, created_at)
       VALUES (?, ?, ?, ?, 0, 0, ?)`
    ).bind(randomId(), email, codeHash, expiresAt, now),
  ]);

  if (resendKey) {
    const from = env.EMAIL_FROM?.trim() || "doom-ed <noreply@sidevv.xyz>";
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resendKey}`,
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: `Your doom-ed sign-in code: ${code}`,
        text: `Your doom-ed verification code is ${code}. It expires in 10 minutes.`,
      }),
    });

    if (!res.ok) {
      return jsonError("Failed to send verification email", 502);
    }

    return jsonResponse({ ok: true });
  }

  return jsonResponse({ ok: true, devCode: code });
};
