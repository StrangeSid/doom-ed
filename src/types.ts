export type Level = "SL" | "HL";

export type Classification =
  | "got_it"
  | "careless"
  | "concept_gap"
  | "command_term"
  | "no_clue";

export type Difficulty = "core" | "hard" | "enrichment";

export interface TopicInfo {
  code: string;
  displayCode?: string;
  title: string;
  hl: boolean;
  total: number;
}

export interface ChunkRef {
  file: string;
  questions: number;
  era: string;
  paper: string;
  bytes: number;
}

export interface SubjectSummary {
  id: string;
  name: string;
  levels: Level[];
  questions: number;
  liveEras: string[];
  topics: TopicInfo[];
  chunks: ChunkRef[];
}

export interface Manifest {
  version: number;
  generatedAt: string;
  subjects: SubjectSummary[];
}

export type QuestionPartTuple = [
  label: string,
  text: string,
  marks: number,
  markschemeLines: string[]
];

export interface QuestionAsset {
  kind?: string;
  key?: string;
  ref?: string;
  url?: string;
  for_part?: string;
  location?: string;
  embedded?: boolean;
  duration_sec?: number;
}

export interface QuestionRecord {
  id: string;
  subject: string;
  topic: string;
  topicCodes: string[];
  level: string;
  era: string;
  prov: string;
  session: string;
  tz: string;
  paper: string;
  paperLabel: string;
  qNo: string;
  type: string;
  typeLabel: string;
  ao: string[];
  difficulty: Difficulty;
  total: number;
  stem: string;
  parts: QuestionPartTuple[];
  assets?: QuestionAsset[];
  flags?: string[];
  canonicalLane?: string;
  provenanceType?: string;
  isAiVariant?: boolean;
  variantMode?: "shuffle" | "new_ib";
  sourceQuestionId?: string;
}

export interface SubjectChunk {
  subject: string;
  name: string;
  levels: Level[];
  era: string;
  paper: string;
  topics: TopicInfo[];
  questions: QuestionRecord[];
}

export interface ResourceItem {
  sha256: string;
  title: string;
  rtype: string;
  subject: string;
  level: string;
  year: string;
  session: string;
  source: string;
  url: string;
  topics: string[];
}

export type ResourcesCatalog = Record<string, ResourceItem[]>;

export interface User {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

export interface UserSubject {
  subjectId: string;
  level: Level;
  focusTopics: string[];
  dailyGoal: number;
  includeLegacyEras: boolean;
}

export interface QuestionStateRow {
  questionId: string;
  subjectId: string;
  topicCode: string;
  difficulty: Difficulty;
  status: "learning" | "review" | "mastered";
  lastClassification: Classification;
  stabilityDays: number;
  streak: number;
  attemptsCount: number;
  missCount: number;
  nextDueAt: number;
  lastAttemptedAt: number;
}

export interface TopicClarityRow {
  subjectId: string;
  topicCode: string;
  clarityScore: number;
  attemptsCount: number;
  correctCount: number;
  conceptGaps: number;
  carelessCount: number;
  commandTermMisses: number;
  lastPracticedAt: number;
}

export interface ClarityTrendPoint {
  day: string;
  label: string;
  score: number | null;
  attempts: number;
}

export interface DrillSummaryResponse {
  subjects: UserSubject[];
  questionStates: QuestionStateRow[];
  topicClarity: TopicClarityRow[];
  clarityTrend?: ClarityTrendPoint[];
  stats: {
    attemptsToday: number;
    dueCount: number;
    streakDays: number;
    weakTopicsCount: number;
  };
}

export interface AnswerReviewResponse {
  summary: string;
  estimatedMarks: number;
  maxMarks: number;
  verdict: "strong" | "partial" | "needs_work";
  missedPoints: string[];
  guidancePointers: string[];
  suggestedClassification?: Classification;
}

export type FeatureRequestCategory = "drills" | "terminle" | "topics" | "ai" | "other";

export interface FeatureRequestRow {
  id: string;
  authorName: string;
  title: string;
  details: string;
  category: FeatureRequestCategory;
  status: "open" | "planned" | "shipped";
  upvotesCount: number;
  userUpvoted: boolean;
  isMine: boolean;
  createdAt: number;
}

export interface CsTerminlePuzzle {
  id: string;
  title: string;
  topicCode: string;
  topicName: string;
  level: Level;
  difficulty: Difficulty;
  code: string;
  stdin?: string;
  expectedOutput: string;
  expectedKind: "stdout" | "error";
  hints: string[];
  explanation: string;
}

export interface CsGamePlayRow {
  id: string;
  puzzleId: string;
  mode: "daily" | "practice";
  topicCode: string;
  solved: boolean;
  guessesUsed: number;
  guesses: string[];
  playedDate: string;
  createdAt: number;
}
