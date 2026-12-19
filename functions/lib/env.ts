export interface Env {
  DB: D1Database;
  IMAGES?: R2Bucket;
  AI?: Ai;
  IMAGE_UPSTREAM_FALLBACK?: string;
  SESSION_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  LLM_BASE_URL?: string;
  LLM_API_KEY?: string;
  EXAM_KEY?: string;
  LLM_MODEL?: string;
  LLM_REASONING_EFFORT?: string;
  ALLOW_DEV_OTP?: string;
  DEV_CONTACT_EMAIL?: string;
}

export type AppContext<Params extends string = any> = EventContext<
  Env,
  Params,
  Record<string, unknown>
>;

/** Build a JSON HTTP response with UTF-8 content type. */
export function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: HeadersInit
): Response {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { status, headers });
}

/** Build a standardized JSON error response. */
export function jsonError(
  message: string,
  status = 400,
  extra?: Record<string, unknown>
): Response {
  return jsonResponse({ error: message, ...(extra ?? {}) }, status);
}

/** Parse a JSON request body safely, returning null on invalid JSON. */
export async function readJsonBody<T>(request: Request): Promise<T | null> {
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === "object") {
      return parsed as T;
    }
    return null;
  } catch {
    return null;
  }
}
