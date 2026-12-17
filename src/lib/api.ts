import type {
  AnswerReviewResponse,
  Classification,
  CsGamePlayRow,
  Difficulty,
  DrillSummaryResponse,
  FeatureRequestCategory,
  FeatureRequestRow,
  QuestionRecord,
  QuestionStateRow,
  TopicClarityRow,
  User,
  UserSubject,
} from "../types.ts";
import { getUtcDateString } from "./terminle.ts";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export interface AuthProviders {
  google: boolean;
  emailOtp: boolean;
}

export interface MeResponse {
  user: User | null;
  providers: AuthProviders;
}

export interface GameStateResponse {
  plays: CsGamePlayRow[];
  streak: number;
  todayPlay: CsGamePlayRow | null;
  todayPlays: CsGamePlayRow[];
}

export interface ExplainMistakeResponse {
  explanation: string;
  checklist?: string[];
  commandTermTip?: string;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const text = await res.text();
  let data: Record<string, unknown> | null = null;
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const msg =
      (typeof data?.error === "string" && data.error) ||
      (typeof data?.message === "string" && data.message) ||
      `Request failed (${res.status})`;
    throw new ApiError(msg, res.status);
  }

  return (data ?? {}) as T;
}

export async function getMe(): Promise<MeResponse> {
  const res = await fetch("/api/auth/me", { credentials: "include" });
  const text = await res.text();
  let data: {
    user?: User | null;
    providers?: { google?: boolean; otp?: boolean; emailOtp?: boolean };
    error?: string;
  } = {};
  if (text) {
    try {
      data = JSON.parse(text) as typeof data;
    } catch {
      data = {};
    }
  }

  if (res.status === 401) {
    return {
      user: null,
      providers: {
        google: Boolean(data.providers?.google),
        emailOtp: data.providers?.otp ?? data.providers?.emailOtp ?? true,
      },
    };
  }

  if (!res.ok) {
    throw new ApiError(data.error || `Auth check failed (${res.status})`, res.status);
  }

  return {
    user: data.user ?? null,
    providers: {
      google: Boolean(data.providers?.google),
      emailOtp: data.providers?.otp ?? data.providers?.emailOtp ?? true,
    },
  };
}

export function register(input: {
  email: string;
  name: string;
  password: string;
}): Promise<{ user: User }> {
  return requestJson("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function login(input: { email: string; password: string }): Promise<{ user: User }> {
  return requestJson("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function logout(): Promise<{ ok: boolean }> {
  return requestJson("/api/auth/logout", { method: "POST" });
}

export function requestOtp(input: {
  email: string;
  name?: string;
}): Promise<{ ok: boolean; devCode?: string; message?: string }> {
  return requestJson("/api/auth/otp-request", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function verifyOtp(input: {
  email: string;
  code: string;
  name?: string;
}): Promise<{ user: User }> {
  return requestJson("/api/auth/otp-verify", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function saveSubjects(subjects: UserSubject[]): Promise<{ subjects: UserSubject[] }> {
  return requestJson("/api/profile/subjects", {
    method: "PUT",
    body: JSON.stringify({ subjects }),
  });
}

export function getDrillSummary(): Promise<DrillSummaryResponse> {
  return requestJson("/api/drill/summary");
}

export function recordAttempt(input: {
  questionId: string;
  sourceQuestionId?: string;
  subjectId: string;
  topicCode: string;
  difficulty: Difficulty;
  classification: Classification;
  selfScore?: number;
  timeSpentSec?: number;
  isVariant?: boolean;
}): Promise<{
  ok: boolean;
  questionState?: QuestionStateRow;
  topicClarity?: TopicClarityRow;
}> {
  return requestJson("/api/drill/attempt", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function getGameState(): Promise<GameStateResponse> {
  const raw = await requestJson<{
    plays?: CsGamePlayRow[];
    streakDays?: number;
    streak?: number;
  }>("/api/game/state");
  const plays = raw.plays ?? [];
  const todayStr = getUtcDateString();
  const todayPlays = plays.filter(
    (p) => p.mode === "daily" && p.playedDate === todayStr,
  );
  const todayPlay = todayPlays[0] ?? null;

  return {
    plays,
    streak: raw.streakDays ?? raw.streak ?? 0,
    todayPlay,
    todayPlays,
  };
}

export function submitGamePlay(input: {
  puzzleId: string;
  mode: "daily" | "practice";
  topicCode: string;
  solved: boolean;
  guessesUsed: number;
  guesses: string[];
  playedDate: string;
}): Promise<{ ok: boolean; play?: CsGamePlayRow; topicClarity?: TopicClarityRow }> {
  return requestJson("/api/game/submit", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function generateVariant(input: {
  question: QuestionRecord;
  mode: "shuffle" | "new_ib";
  classification?: Classification;
}): Promise<{ variant: QuestionRecord }> {
  return requestJson("/api/llm/variant", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function explainMistake(input: {
  question: QuestionRecord;
  studentWorking?: string;
  classification: Classification;
}): Promise<ExplainMistakeResponse> {
  return requestJson("/api/llm/explain", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function reviewAnswer(input: {
  question: QuestionRecord;
  studentAnswer: string;
}): Promise<AnswerReviewResponse> {
  return requestJson("/api/llm/review", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function reportAiMistake(input: {
  questionId: string;
  subjectId: string;
  topicCode: string;
  studentAnswer: string;
  aiReview: AnswerReviewResponse | null;
  userNote?: string;
}): Promise<{ ok: boolean; reportId: string; devEmail: string; emailed: boolean }> {
  return requestJson("/api/reports/ai-mistake", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function getFeatureRequests(): Promise<{ requests: FeatureRequestRow[] }> {
  return requestJson("/api/feature-requests");
}

export function createFeatureRequest(input: {
  title: string;
  details: string;
  category: FeatureRequestCategory;
}): Promise<{ request: FeatureRequestRow }> {
  return requestJson("/api/feature-requests", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function toggleFeatureRequestVote(requestId: string): Promise<{
  requestId: string;
  upvotesCount: number;
  userUpvoted: boolean;
}> {
  return requestJson("/api/feature-requests/vote", {
    method: "POST",
    body: JSON.stringify({ requestId }),
  });
}
