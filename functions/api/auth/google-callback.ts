import {
  buildCookie,
  buildSessionCookie,
  constantTimeEqual,
  getCookie,
  OAUTH_STATE_COOKIE_NAME,
  randomId,
} from "../../lib/crypto.ts";
import { createSession, normalizeEmail, type UserDbRow } from "../../lib/db.ts";
import { jsonError, type AppContext } from "../../lib/env.ts";

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
}

interface GoogleUserInfo {
  sub?: string;
  email?: string;
  name?: string;
  email_verified?: boolean;
}

export const onRequestGet = async (context: AppContext): Promise<Response> => {
  const { env, request } = context;
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();

  if (!clientId || !clientSecret) {
    return jsonError("Google OAuth is not configured", 503);
  }

  const url = new URL(request.url);
  const oauthError = url.searchParams.get("error");
  if (oauthError) {
    return Response.redirect(`${url.origin}/?authError=${encodeURIComponent(oauthError)}`, 302);
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expectedState = getCookie(request, OAUTH_STATE_COOKIE_NAME);

  if (!code || !state || !expectedState || !constantTimeEqual(state, expectedState)) {
    return jsonError("Invalid OAuth state", 400);
  }

  const redirectUri =
    env.GOOGLE_REDIRECT_URI?.trim() || `${url.origin}/api/auth/google-callback`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) {
    return jsonError("Failed to exchange Google OAuth code", 502);
  }

  const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
  if (!tokenData.access_token) {
    return jsonError("Google token response missing access_token", 502);
  }

  const userInfoRes = await fetch(
    "https://www.googleapis.com/oauth2/v3/userinfo",
    {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    }
  );
  if (!userInfoRes.ok) {
    return jsonError("Failed to fetch Google user profile", 502);
  }

  const profile = (await userInfoRes.json()) as GoogleUserInfo;
  if (!profile.sub || !profile.email) {
    return jsonError("Google profile missing required fields", 502);
  }

  const email = normalizeEmail(profile.email);
  const name = (profile.name?.trim() || email.split("@")[0] || "Student").slice(0, 80);
  const emailVerified = profile.email_verified === true ? 1 : 0;

  let userRow = await env.DB.prepare(
    `SELECT id, email, name, google_sub, email_verified
     FROM users
     WHERE google_sub = ?
     LIMIT 1`
  )
    .bind(profile.sub)
    .first<UserDbRow>();

  if (!userRow && emailVerified === 1) {
    userRow = await env.DB.prepare(
      `SELECT id, email, name, google_sub, email_verified
       FROM users
       WHERE email = ?
       LIMIT 1`
    )
      .bind(email)
      .first<UserDbRow>();
  }

  let userId: string;
  if (userRow) {
    userId = userRow.id;
    await env.DB.prepare(
      `UPDATE users
       SET google_sub = COALESCE(google_sub, ?),
           email_verified = MAX(email_verified, ?)
       WHERE id = ?`
    )
      .bind(profile.sub, emailVerified, userId)
      .run();
  } else {
    userId = randomId();
    await env.DB.prepare(
      `INSERT INTO users (id, email, name, google_sub, email_verified, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(userId, email, name, profile.sub, emailVerified, Date.now())
      .run();
  }

  const sessionToken = await createSession(env, userId);
  const headers = new Headers();
  headers.set("Location", `${url.origin}/`);
  headers.append("Set-Cookie", buildSessionCookie(sessionToken, request));
  headers.append(
    "Set-Cookie",
    buildCookie(OAUTH_STATE_COOKIE_NAME, "", request, 0)
  );

  return new Response(null, { status: 302, headers });
};
