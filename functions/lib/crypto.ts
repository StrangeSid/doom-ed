const encoder = new TextEncoder();

export const SESSION_COOKIE_NAME = "doom_session";
export const OAUTH_STATE_COOKIE_NAME = "doom_oauth_state";
export const SESSION_TTL_SEC = 2_592_000; // 30 days
const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_SALT_BYTES = 16;
const PBKDF2_HASH_BITS = 256;

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/** Generate a UUID v4 identifier. */
export function randomId(): string {
  return crypto.randomUUID();
}

/** Generate a cryptographically random hex token. */
export function randomToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

/** Compute lowercase SHA-256 hex digest of a string. */
export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  return bytesToHex(new Uint8Array(digest));
}

/** Constant-time string comparison to avoid timing side channels. */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePbkdf2Hex(
  password: string,
  salt: Uint8Array
): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    PBKDF2_HASH_BITS
  );
  return bytesToHex(new Uint8Array(bits));
}

/** Hash a password using PBKDF2-SHA256 (100k iterations, 16-byte random salt). */
export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(PBKDF2_SALT_BYTES);
  crypto.getRandomValues(salt);
  const hashHex = await derivePbkdf2Hex(password, salt);
  return `${bytesToHex(salt)}:${hashHex}`;
}

/** Verify a plaintext password against a stored `salt:hash` hex string. */
export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [saltHex, expectedHashHex] = parts;
  const salt = hexToBytes(saltHex);
  if (!salt || salt.length !== PBKDF2_SALT_BYTES) return false;
  const actualHashHex = await derivePbkdf2Hex(password, salt);
  return constantTimeEqual(actualHashHex, expectedHashHex);
}

/** Parse the Cookie header into a key-value map. */
export function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get("Cookie");
  if (!header) return {};
  const cookies: Record<string, string> = {};
  for (const segment of header.split(";")) {
    const eqIndex = segment.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = segment.slice(0, eqIndex).trim();
    const rawValue = segment.slice(eqIndex + 1).trim();
    try {
      cookies[key] = decodeURIComponent(rawValue);
    } catch {
      cookies[key] = rawValue;
    }
  }
  return cookies;
}

/** Read a single cookie value by name. */
export function getCookie(request: Request, name: string): string | null {
  const cookies = parseCookies(request);
  return Object.prototype.hasOwnProperty.call(cookies, name)
    ? cookies[name]
    : null;
}

function isHttpsRequest(request: Request): boolean {
  try {
    if (new URL(request.url).protocol === "https:") return true;
  } catch {
    // ignore malformed URL
  }
  return request.headers.get("x-forwarded-proto") === "https";
}

/** Build an HttpOnly Lax cookie header value, adding Secure on HTTPS. */
export function buildCookie(
  name: string,
  value: string,
  request: Request,
  maxAgeSec: number
): string {
  const base = `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
  return isHttpsRequest(request) ? `${base}; Secure` : base;
}

/** Build the session cookie header value (`doom_session`). */
export function buildSessionCookie(
  token: string,
  request: Request,
  maxAgeSec = SESSION_TTL_SEC
): string {
  return buildCookie(SESSION_COOKIE_NAME, token, request, maxAgeSec);
}

/** Build a Set-Cookie header that immediately clears `doom_session`. */
export function buildClearSessionCookie(request: Request): string {
  return buildCookie(SESSION_COOKIE_NAME, "", request, 0);
}
