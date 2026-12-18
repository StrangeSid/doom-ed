# Roadmap

> **Status:** Planned — not yet implemented. Nothing in this document is live in the current app yet.

---

## Subject-wise & Topic-wise Specific Drills

### Problem & Goal

Today, `doom-ed` supports three drill entry points:

1. **Daily Drill** (`buildDailyQueue` in `src/lib/drillPlanner.ts`) — mixes due retests, low-clarity topics, and fresh unseen questions across all enrolled subjects up to `dailyGoal`.
2. **Single-topic quick drill** (`buildTopicQueue` in `src/lib/drillPlanner.ts`) — launches from a single topic row in `Topics` or `Today` with a 10-question default cap.
3. **Weak Areas Drill** (`WeakAreasView` -> `startWeakAreasDrill` in `src/App.tsx`) — replays questions tagged `no_clue`, `concept_gap`, `command_term`, or `careless`.

Students preparing for unit tests, mock exams, or paper-specific practice also need a **configurable custom drill** where they can target exact combinations of:

- **One or more enrolled subjects**
- **Multiple selected units or subtopics** (e.g., all of Topic 2 + 4.1–4.3 in Physics)
- **Paper types** (e.g., Paper 1 MCQ vs Paper 2 extended response)
- **Difficulty levels** (`core`, `hard`, `enrichment`)
- **Attempt status** (`unseen`, `weak`, `due`, `all`)
- **Question count** and **optional timed exam pacing**

---

### UX Entry Points

1. **Dedicated Custom Drill Builder**
   - Accessible from:
     - **Today** (`TodayView`): `"Custom Drill"` button next to `"Start Drill"`.
     - **Drill** (`DrillView`): `"Custom Drill"` / `"Configure Drill"` action in the session header or empty-queue state.
     - **Topics** (`TopicsView`): Multi-select checkboxes on unit headers and subtopic rows alongside a sticky `"Drill selected topics (N)"` action bar, plus a `"Custom Drill"` drawer/panel for fine-tuning filters.
2. **Live Matching Question Count Preview**
   - As filters change, compute the matching eligible question count client-side in real time before launching.
   - Respect `isQuestionExcludedFromPractice(q)` and `isAudioMissingQuestion(q)` (from `src/lib/format.ts`) so sketching-only or audio-missing Paper 2 Listening items are excluded whenever playable items exist, matching `buildDailyQueue` and `buildTopicQueue`.
   - Display a clear warning banner when:
     - Filters yield **0 matching questions** (disable launch button and suggest broadening paper/status/difficulty filters).
     - Matching pool is smaller than the requested `count` (e.g., `"Only 6 matching questions available — drill will include 6."`).

---

### Planner & Data Specification (`src/lib/drillPlanner.ts`)

#### Configuration Interface

```ts
export type CustomDrillStatusFilter = "unseen" | "weak" | "due" | "all";

export interface CustomDrillConfig {
  subjectIds: string[];
  topicCodesBySubject: Record<string, string[]>; // empty array or omitted key => all visible topics in that subject
  papers: string[];                              // e.g. ["1", "2"]; empty => all papers
  difficulties: Difficulty[];                    // "core" | "hard" | "enrichment"; empty => all
  statusFilter: CustomDrillStatusFilter;         // "unseen" | "weak" | "due" | "all"
  count: number;                                 // target question cap (e.g. 5–50)
  shuffle: boolean;                              // deterministic/seeded shuffle vs urgency/paper order
  timedMode: boolean;
  minutesPerMark: number;                        // default e.g. 1.5; scales countdown by total marks
}
```

#### Queue Builder: `buildCustomDrillQueue(input)`

Add `BuildCustomDrillQueueInput` and `buildCustomDrillQueue(input): PlannedQuestion[]` to `src/lib/drillPlanner.ts`:

- **Inputs**:
  - `questions: QuestionRecord[]`
  - `userSubjects: UserSubject[]`
  - `manifest: Manifest | null`
  - `questionStates: QuestionStateRow[]`
  - `topicClarity: TopicClarityRow[]`
  - `config: CustomDrillConfig`
  - `now?: number`
  - `seed?: number` (optional deterministic seed when `config.shuffle` is `true`)
- **Deterministic Algorithm**:
  1. **Practice & audio eligibility**: Exclude `isQuestionExcludedFromPractice(q)` unconditionally; prefer `!isAudioMissingQuestion(q)` when playable items exist in the filtered pool.
  2. **Subject & SL/HL visibility filtering**:
     - Restrict to `config.subjectIds` (falling back to enrolled `userSubjects` if empty).
     - For each subject, look up the student's `UserSubject.level` (`"SL"` or `"HL"`) and filter allowed topic codes via `isTopicVisibleForLevel(topic, level)` (`src/lib/format.ts`) so SL students never receive HL-only topics unless explicitly enrolled at HL.
  3. **Topic, paper & difficulty filtering**:
     - If `config.topicCodesBySubject[q.subject]` is non-empty, require `q.topic` or an entry in `q.topicCodes` to match the selected codes.
     - If `config.papers.length > 0`, require `config.papers.includes(q.paper)`.
     - If `config.difficulties.length > 0`, require `config.difficulties.includes(q.difficulty)`.
  4. **Attempt status filtering (`statusFilter`)**:
     - `"unseen"`: no `QuestionStateRow` exists for `q.id`.
     - `"due"`: `state` exists and `state.nextDueAt <= now`.
     - `"weak"`: `state` exists with `lastClassification !== "got_it"` OR `topicClarity` for `(q.subject, q.topic)` has `clarityScore < 65`.
     - `"all"`: no status restriction.
  5. **Ordering & interleaving**:
     - When `config.shuffle` is `false`: rank by urgency (`due` with higher classification severity first -> lowest `clarityScore` -> unseen -> canonical paper/question order `paper`, `prov`, `id`).
     - When `config.shuffle` is `true`: apply a deterministic seeded shuffle within each `(subject, topic)` bucket.
     - Round-robin interleave across selected `(subject, topic)` buckets (extending the `interleaveBySubject` pattern) so multi-topic drills do not clump one subtopic back-to-back.
  6. **Cap**: Slice to `Math.max(1, config.count)` and tag each item with a descriptive `PlannedQuestion.reason` (e.g., `"Custom · Due review"`, `"Custom · Unseen"`, `"Custom · Weak topic"`).

#### URL Hash State & Saved Presets

- **Hash state**: Update `parseHashTab()` and navigation in `src/App.tsx` to support query parameters on `#drill`, e.g.:
  ```text
  #drill?mode=custom&subjects=phys,math_aa&topics=2.1,2.2&papers=2&status=unseen&count=15&timed=1
  ```
  Reloading or bookmarking the URL reconstructs `CustomDrillConfig` and rebuilds the queue cleanly once `questions` finish loading.
- **Saved drill presets (optional)**: Store up to N named `CustomDrillConfig` presets in `localStorage` (e.g., `doom-ed-custom-drill-presets`) so students can relaunch recurring mock/unit setups in one click from `Today` or `Drill`.

---

### Timed Mode Spec

- **Duration calculation**: Compute session budget from the sum of `question.total` across the built queue:
  `totalSeconds = Math.round(sum(q.total || fallbackPartMarks) * config.minutesPerMark * 60)` (defaulting `minutesPerMark` to `1.5`, matching typical IB Paper 2 pacing).
- **Non-intrusive HUD**:
  - Compact countdown chip in the `DrillView` top metadata bar (monospace `MM:SS`, subtle warning styling under 2 minutes remaining).
  - **Pause / Resume** toggle (hides/dims active prompt while paused so breaks do not inflate effective pacing).
  - **Submit / Finish Early** button to end the timed run immediately, plus an option at `00:00` to auto-lock answer editing and move into markscheme / AI review + self-classification.
- **Session summary**: Show elapsed time vs allocated time alongside marks reviewed when finishing the custom drill.

---

### Acceptance Criteria & Test Plan

- **Unit tests (`src/__tests__/drillPlanner.test.ts`)**:
  - Filters accurately by multiple `subjectIds`, `topicCodesBySubject` (including multi-tag `q.topicCodes`), `papers`, `difficulties`, and all four `statusFilter` values (`unseen`, `weak`, `due`, `all`).
  - Excludes HL-only topics for `"SL"` subjects via `isTopicVisibleForLevel`.
  - Excludes `isQuestionExcludedFromPractice` items and prefers playable questions over `isAudioMissingQuestion` items.
  - Interleaves round-robin across selected topics/subjects, produces deterministic output for identical inputs/seeds, and returns an empty array gracefully when filters yield 0 matches.
- **End-to-end Playwright smoke flow**:
  - Open `Topics`, check 2+ topics across units, confirm live preview count updates, launch `"Drill selected topics"`, verify `DrillView` renders the custom title and queue length.
  - Configure a zero-result filter combination in Custom Drill builder, verify warning appears and launch is disabled.
  - Open `#drill?mode=custom&...` directly, reload page, and confirm custom drill configuration persists.
  - Toggle `timedMode` on, verify HUD countdown ticks, pause/resume works, and early submit transitions cleanly to review/summary.
