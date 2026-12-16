import type {
  Classification,
  Difficulty,
  Manifest,
  TopicClarityRow,
} from "../types.ts";

export interface ClassificationMeta {
  value: Classification;
  label: string;
  shortLabel: string;
  pillClass: string;
  needsReviewPrompt: boolean;
}

export const CLASSIFICATION_META: ClassificationMeta[] = [
  {
    value: "got_it",
    label: "Got it",
    shortLabel: "Got it",
    pillClass: "pill-ok",
    needsReviewPrompt: false,
  },
  {
    value: "careless",
    label: "Careless",
    shortLabel: "Careless",
    pillClass: "pill-warn",
    needsReviewPrompt: false,
  },
  {
    value: "concept_gap",
    label: "Concept gap",
    shortLabel: "Concept gap",
    pillClass: "pill-danger",
    needsReviewPrompt: true,
  },
  {
    value: "command_term",
    label: "Command term",
    shortLabel: "Command term",
    pillClass: "pill-warn",
    needsReviewPrompt: true,
  },
  {
    value: "no_clue",
    label: "No clue",
    shortLabel: "No clue",
    pillClass: "pill-danger",
    needsReviewPrompt: true,
  },
];

export function getClassificationMeta(value: Classification): ClassificationMeta {
  return (
    CLASSIFICATION_META.find((m) => m.value === value) ?? CLASSIFICATION_META[0]
  );
}

export function getDifficultyPillClass(diff: Difficulty): string {
  if (diff === "enrichment") return "pill-accent";
  if (diff === "hard") return "pill-warn";
  return "pill";
}

export function getTopicStatus(
  clarity: TopicClarityRow | undefined,
  hasDue: boolean,
): {
  label: "Due" | "Weak" | "Mastered" | "Learning" | "Unseen";
  pillClass: string;
  score: number;
} {
  const score = clarity ? Math.round(clarity.clarityScore) : 0;
  if (hasDue) return { label: "Due", pillClass: "pill-warn", score };
  if (!clarity || clarity.attemptsCount === 0) {
    return { label: "Unseen", pillClass: "pill", score: 0 };
  }
  if (clarity.clarityScore < 60) return { label: "Weak", pillClass: "pill-danger", score };
  if (clarity.clarityScore >= 80 && clarity.attemptsCount >= 3) {
    return { label: "Mastered", pillClass: "pill-ok", score };
  }
  return { label: "Learning", pillClass: "pill-accent", score };
}

export function getSubjectName(manifest: Manifest | null, subjectId: string): string {
  return manifest?.subjects.find((s) => s.id === subjectId)?.name ?? subjectId;
}

export function getTopicTitle(
  manifest: Manifest | null,
  subjectId: string,
  topicCode: string,
): string {
  const sub = manifest?.subjects.find((s) => s.id === subjectId);
  return sub?.topics.find((t) => t.code === topicCode)?.title ?? topicCode;
}
