import type { AppContext } from "../lib/env.ts";

const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  avif: "image/avif",
};

function inferContentType(key: string): string | null {
  const dot = key.lastIndexOf(".");
  if (dot === -1) return null;
  const ext = key.slice(dot + 1).toLowerCase();
  return MIME_BY_EXT[ext] ?? null;
}

function resolveKey(rawPath: string | string[] | undefined): string | null {
  const parts = Array.isArray(rawPath)
    ? rawPath
    : rawPath
      ? rawPath.split("/")
      : [];
  const cleaned: string[] = [];
  for (const segment of parts) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return null;
    }
    if (!decoded || decoded === "." || decoded === ".." || decoded.includes("..") || decoded.includes("\0")) {
      return null;
    }
    cleaned.push(decoded);
  }
  return cleaned.length > 0 ? cleaned.join("/") : null;
}

export const onRequestGet = async (
  context: AppContext<"path">
): Promise<Response> => {
  const key = resolveKey(context.params.path);
  if (!key) {
    return new Response("Not found", { status: 404 });
  }

  const { env } = context;

  if (env.IMAGES) {
    const obj = await env.IMAGES.get(key);
    if (obj) {
      const headers = new Headers();
      obj.writeHttpMetadata(headers);
      headers.set("etag", obj.httpEtag);
      headers.set("Cache-Control", IMMUTABLE_CACHE);
      if (!headers.get("Content-Type")) {
        const inferred = inferContentType(key);
        if (inferred) headers.set("Content-Type", inferred);
      }
      return new Response(obj.body, { status: 200, headers });
    }
  }

  const fallbackBase = env.IMAGE_UPSTREAM_FALLBACK?.trim().replace(/\/+$/, "");
  if (fallbackBase) {
    const encodedKey = key
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");
    const upstreamUrl = `${fallbackBase}/${encodedKey}`;
    const upstream = await fetch(upstreamUrl);
    if (upstream.ok && upstream.body) {
      const headers = new Headers();
      const contentType =
        upstream.headers.get("Content-Type") || inferContentType(key);
      if (contentType) headers.set("Content-Type", contentType);
      const etag = upstream.headers.get("etag");
      if (etag) headers.set("etag", etag);
      headers.set("Cache-Control", IMMUTABLE_CACHE);
      return new Response(upstream.body, { status: 200, headers });
    }
    return new Response("Not found", {
      status: upstream.status === 404 ? 404 : 502,
    });
  }

  return new Response("Not found", { status: 404 });
};

export const onRequestHead = onRequestGet;
