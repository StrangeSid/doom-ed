import { randomId, sha256Hex } from "../../lib/crypto.ts";
import { isValidEmail, normalizeEmail } from "../../lib/db.ts";
import {
  jsonError,
  jsonResponse,
  readJsonBody,
  type AppContext,
} from "../../lib/env.ts";

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes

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

  const code = generateSixDigitOtp();
  const codeHash = await sha256Hex(code);
  const now = Date.now();
  const expiresAt = now + OTP_TTL_MS;

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE email_otps SET consumed = 1 WHERE email = ? AND consumed = 0`
    ).bind(email),
    env.DB.prepare(
      `INSERT INTO email_otps (id, email, code_hash, expires_at, consumed, created_at)
       VALUES (?, ?, ?, ?, 0, ?)`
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
