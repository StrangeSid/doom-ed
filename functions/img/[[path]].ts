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
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
  pdf: "application/pdf",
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

function buildContentRange(
  range: R2Range | undefined,
  totalSize: number,
): { start: number; end: number; length: number; header: string } | null {
  if (!range || totalSize <= 0) return null;
  if ("offset" in range || "length" in range) {
    const start = range.offset ?? 0;
    const len = range.length ?? Math.max(0, totalSize - start);
    const end = Math.min(totalSize - 1, start + len - 1);
    if (start > end || start >= totalSize) return null;
    return {
      start,
      end,
      length: end - start + 1,
      header: `bytes ${start}-${end}/${totalSize}`,
    };
  }
  if ("suffix" in range && typeof range.suffix === "number") {
    const len = Math.min(totalSize, range.suffix);
    const start = totalSize - len;
    const end = totalSize - 1;
    if (len <= 0) return null;
    return {
      start,
      end,
      length: len,
      header: `bytes ${start}-${end}/${totalSize}`,
    };
  }
  return null;
}

export const onRequestGet = async (
  context: AppContext<"path">
): Promise<Response> => {
  const key = resolveKey(context.params.path);
  if (!key) {
    return new Response("Not found", { status: 404 });
  }

  const { env, request } = context;
  const isHead = request.method.toUpperCase() === "HEAD";
  const rangeHeader = request.headers.get("Range");

  if (env.IMAGES) {
    if (isHead) {
      const headObj = await env.IMAGES.head(key);
      if (headObj) {
        const headers = new Headers();
        headObj.writeHttpMetadata(headers);
        headers.set("etag", headObj.httpEtag);
        headers.set("Cache-Control", IMMUTABLE_CACHE);
        headers.set("Accept-Ranges", "bytes");
        headers.set("Content-Length", String(headObj.size));
        if (!headers.get("Content-Type")) {
          const inferred = inferContentType(key);
          if (inferred) headers.set("Content-Type", inferred);
        }
        return new Response(null, { status: 200, headers });
      }
    } else {
      const obj = rangeHeader
        ? await env.IMAGES.get(key, { range: request.headers })
        : await env.IMAGES.get(key);
      if (obj) {
        const headers = new Headers();
        obj.writeHttpMetadata(headers);
        headers.set("etag", obj.httpEtag);
        headers.set("Cache-Control", IMMUTABLE_CACHE);
        headers.set("Accept-Ranges", "bytes");
        if (!headers.get("Content-Type")) {
          const inferred = inferContentType(key);
          if (inferred) headers.set("Content-Type", inferred);
        }

        const rangeMeta = rangeHeader ? buildContentRange(obj.range, obj.size) : null;
        if (rangeMeta) {
          headers.set("Content-Range", rangeMeta.header);
          headers.set("Content-Length", String(rangeMeta.length));
          return new Response(obj.body, { status: 206, headers });
        }
        headers.set("Content-Length", String(obj.size));
        return new Response(obj.body, { status: 200, headers });
      }
    }
  }

  const fallbackBase = env.IMAGE_UPSTREAM_FALLBACK?.trim().replace(/\/+$/, "");
  if (fallbackBase) {
    const encodedKey = key
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");
    const upstreamUrl = `${fallbackBase}/${encodedKey}`;
    const upstreamHeaders = new Headers();
    if (rangeHeader && !isHead) {
      upstreamHeaders.set("Range", rangeHeader);
    }
    const upstream = await fetch(upstreamUrl, {
      method: isHead ? "HEAD" : "GET",
      headers: upstreamHeaders,
    });
    if (upstream.ok || upstream.status === 206) {
      const headers = new Headers();
      const contentType =
        upstream.headers.get("Content-Type") || inferContentType(key);
      if (contentType) headers.set("Content-Type", contentType);
      const etag = upstream.headers.get("etag");
      if (etag) headers.set("etag", etag);
      const contentLength = upstream.headers.get("Content-Length");
      if (contentLength) headers.set("Content-Length", contentLength);
      const contentRange = upstream.headers.get("Content-Range");
      if (contentRange) headers.set("Content-Range", contentRange);
      headers.set(
        "Accept-Ranges",
        upstream.headers.get("Accept-Ranges") || "bytes",
      );
      headers.set("Cache-Control", IMMUTABLE_CACHE);
      return new Response(isHead ? null : upstream.body, {
        status: upstream.status,
        headers,
      });
    }
    return new Response("Not found", {
      status: upstream.status === 404 ? 404 : 502,
    });
  }

  return new Response("Not found", { status: 404 });
};

export const onRequestHead = onRequestGet;
