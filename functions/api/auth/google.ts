import {
  buildCookie,
  OAUTH_STATE_COOKIE_NAME,
  randomToken,
} from "../../lib/crypto.ts";
import { jsonError, type AppContext } from "../../lib/env.ts";

const OAUTH_STATE_TTL_SEC = 600; // 10 minutes

export const onRequestGet = async (context: AppContext): Promise<Response> => {
  const { env, request } = context;
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();

  if (!clientId || !clientSecret) {
    return jsonError("Google OAuth is not configured", 503);
  }

  const url = new URL(request.url);
  const redirectUri =
    env.GOOGLE_REDIRECT_URI?.trim() || `${url.origin}/api/auth/google-callback`;
  const state = randomToken(16);

  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid email profile");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("prompt", "select_account");

  return new Response(null, {
    status: 302,
    headers: {
      Location: authUrl.toString(),
      "Set-Cookie": buildCookie(
        OAUTH_STATE_COOKIE_NAME,
        state,
        request,
        OAUTH_STATE_TTL_SEC
      ),
    },
  });
};
