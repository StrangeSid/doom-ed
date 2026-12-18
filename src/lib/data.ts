import type {
  CsTerminlePuzzle,
  Manifest,
  QuestionAsset,
  QuestionRecord,
  ResourcesCatalog,
  SubjectChunk,
  UserSubject,
} from "../types.ts";
import {
  isQuestionExcludedFromPractice,
  isTopicHlOnly,
  pruneFocusTopicsForLevel,
} from "./format.ts";

let manifestPromise: Promise<Manifest> | null = null;
let resourcesPromise: Promise<ResourcesCatalog> | null = null;
let terminlePromise: Promise<CsTerminlePuzzle[]> | null = null;
const chunkPromises = new Map<string, Promise<SubjectChunk>>();

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load ${url} (${res.status})`);
  }
  return (await res.json()) as T;
}

export function loadManifest(): Promise<Manifest> {
  if (!manifestPromise) {
    manifestPromise = fetchJson<Manifest>("/data/manifest.json").catch((err) => {
      manifestPromise = null;
      throw err;
    });
  }
  return manifestPromise;
}

export function loadResources(): Promise<ResourcesCatalog> {
  if (!resourcesPromise) {
    resourcesPromise = fetchJson<ResourcesCatalog>("/data/resources.json").catch((err) => {
      resourcesPromise = null;
      throw err;
    });
  }
  return resourcesPromise;
}

export function loadCsTerminle(): Promise<CsTerminlePuzzle[]> {
  if (!terminlePromise) {
    terminlePromise = fetchJson<CsTerminlePuzzle[] | { puzzles: CsTerminlePuzzle[] }>(
      "/data/cs_terminle.json",
    )
      .then((data) => (Array.isArray(data) ? data : data.puzzles ?? []))
      .catch((err) => {
        terminlePromise = null;
        throw err;
      });
  }
  return terminlePromise;
}

export function loadSubjectChunk(file: string): Promise<SubjectChunk> {
  const cleanFile = file.replace(/^\/+/, "");
  const existing = chunkPromises.get(cleanFile);
  if (existing) return existing;

  const urlPath = cleanFile.startsWith("data/")
    ? `/${cleanFile}`
    : `/data/subjects/${cleanFile}`;

  const p = fetchJson<SubjectChunk>(urlPath).catch((err) => {
    chunkPromises.delete(cleanFile);
    throw err;
  });
  chunkPromises.set(cleanFile, p);
  return p;
}

/**
 * Resolves an asset path to `/img/<lane>/<basename>` matching the ib-questionbank layout.
 */
export function resolveAssetUrl(
  asset: QuestionAsset,
  question?: Pick<QuestionRecord, "canonicalLane" | "subject">,
): string | null {
  const raw = (asset.url || asset.ref || asset.key || "").trim();
  if (!raw) return null;
  if (raw.startsWith("data:") || raw.startsWith("/img/")) {
    return raw;
  }

  const noQuery = raw.split("?")[0];
  const segments = noQuery.split("/").filter(Boolean);
  const basename = segments.pop() ?? "";
  if (!basename) return null;

  const keyLane = (asset.key || "").split(":")[0]?.trim();
  const lane = (keyLane || question?.canonicalLane || question?.subject || "assets").trim();
  return `/img/${encodeURIComponent(lane)}/${encodeURIComponent(basename)}`;
}

function matchesStudentLevel(questionLevel: string, studentLevel: UserSubject["level"]): boolean {
  if (studentLevel === "HL") return true;
  const norm = questionLevel.trim().toUpperCase();
  if (!norm) return true;
  const mentionsHl = /\bHL\b/.test(norm);
  const mentionsSlOrCore = /\bSL\b/.test(norm) || /\bCORE\b/.test(norm);
  return !(mentionsHl && !mentionsSlOrCore);
}

/**
 * Loads all question chunks for the user's enrolled subjects, applying era, level, and focus-topic filters.
 */
export async function loadQuestionsForSubjects(
  manifest: Manifest,
  userSubjects: UserSubject[],
): Promise<QuestionRecord[]> {
  const subjectMap = new Map(manifest.subjects.map((s) => [s.id, s]));
  const seenIds = new Set<string>();
  const collected: QuestionRecord[] = [];

  await Promise.all(
    userSubjects.map(async (us) => {
      const summary = subjectMap.get(us.subjectId);
      if (!summary) return;

      const liveSet = new Set(summary.liveEras);
      const liveChunks = summary.chunks.filter((c) => liveSet.has(c.era));
      const chunksToLoad =
        us.includeLegacyEras || liveSet.size === 0 || liveChunks.length === 0
          ? summary.chunks
          : liveChunks;

      const prunedFocus = pruneFocusTopicsForLevel(summary, us.level, us.focusTopics);
      const focusSet = new Set(prunedFocus);
      const hlOnlyTopicCodes = new Set(
        summary.topics.filter((t) => isTopicHlOnly(t)).map((t) => t.code),
      );
      const loadedChunks = await Promise.all(chunksToLoad.map((c) => loadSubjectChunk(c.file)));

      for (const chunk of loadedChunks) {
        for (const q of chunk.questions) {
          if (seenIds.has(q.id)) continue;
          if (isQuestionExcludedFromPractice(q)) continue;
          if (!matchesStudentLevel(q.level, us.level)) continue;
          if (us.level === "SL" && hlOnlyTopicCodes.has(q.topic)) continue;
          if (focusSet.size > 0) {
            const matchesTopic =
              focusSet.has(q.topic) || q.topicCodes.some((code) => focusSet.has(code));
            if (!matchesTopic) continue;
          }
          seenIds.add(q.id);
          collected.push(q);
        }
      }
    }),
  );

  return collected;
}
