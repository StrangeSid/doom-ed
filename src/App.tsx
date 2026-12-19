import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  CsGamePlayRow,
  CsTerminlePuzzle,
  DrillSummaryResponse,
  Manifest,
  QuestionRecord,
  QuestionStateRow,
  TopicClarityRow,
  User,
  UserSubject,
} from "./types.ts";
import {
  getDrillSummary,
  getGameState,
  getMe,
  logout,
  type AuthProviders,
} from "./lib/api.ts";
import {
  loadCsTerminle,
  loadManifest,
  loadQuestionsForSubjects,
} from "./lib/data.ts";
import {
  buildDailyQueue,
  buildTopicQueue,
  type PlannedQuestion,
} from "./lib/drillPlanner.ts";
import { AuthScreen } from "./components/AuthScreen.tsx";
import { OnboardingModal, type OnboardingStep } from "./components/OnboardingModal.tsx";
import { TodayView } from "./components/TodayView.tsx";
import { DrillView } from "./components/DrillView.tsx";
import { TopicsView, type TopicFilterKind } from "./components/TopicsView.tsx";
import { WeakAreasView } from "./components/WeakAreasView.tsx";
import type { WeakAreaItem } from "./lib/weakAreas.ts";
import { CsTerminleView } from "./components/CsTerminleView.tsx";
import { FeatureRequestsView } from "./components/FeatureRequestsView.tsx";
import { LearnDrawer } from "./components/LearnDrawer.tsx";
import { BrandLogo } from "./components/BrandLogo.tsx";

type NavTab = "today" | "drill" | "topics" | "weak-areas" | "terminle" | "requests";
type Theme = "light" | "dark";

const EMPTY_SUMMARY: DrillSummaryResponse = {
  subjects: [],
  questionStates: [],
  topicClarity: [],
  clarityTrend: [],
  stats: {
    attemptsToday: 0,
    dueCount: 0,
    streakDays: 0,
    weakTopicsCount: 0,
  },
};

function parseHashTab(): NavTab {
  const hash = window.location.hash.replace(/^#/, "");
  if (
    hash === "drill" ||
    hash === "topics" ||
    hash === "weak-areas" ||
    hash === "terminle" ||
    hash === "requests" ||
    hash === "today"
  ) {
    return hash;
  }
  return "today";
}

function getInitialTheme(): Theme {
  try {
    const saved = localStorage.getItem("doom-ed-theme");
    if (saved === "dark" || saved === "light") return saved;
    if (
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches
    ) {
      return "dark";
    }
  } catch {
    // ignore storage errors
  }
  return "light";
}

function getInitialSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem("doom-ed-sidebar-collapsed") === "true";
  } catch {
    return false;
  }
}

export function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    getInitialSidebarCollapsed,
  );
  const [tab, setTab] = useState<NavTab>(parseHashTab);
  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [providers, setProviders] = useState<AuthProviders>({
    google: false,
    emailOtp: true,
  });

  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [summary, setSummary] = useState<DrillSummaryResponse>(EMPTY_SUMMARY);
  const [summaryLoaded, setSummaryLoaded] = useState(false);
  const [questions, setQuestions] = useState<QuestionRecord[]>([]);
  const [questionsLoading, setQuestionsLoading] = useState(false);

  const [puzzles, setPuzzles] = useState<CsTerminlePuzzle[]>([]);
  const [todayPlays, setTodayPlays] = useState<CsGamePlayRow[]>([]);
  const [gameStreak, setGameStreak] = useState(0);

  const [subjectsModalStep, setSubjectsModalStep] = useState<OnboardingStep | null>(null);
  const subjectsModalOpen = subjectsModalStep !== null;
  const [customDrill, setCustomDrill] = useState<{
    title: string;
    items: PlannedQuestion[];
  } | null>(null);
  const [topicsFilter, setTopicsFilter] = useState<TopicFilterKind>("all");
  const [learnTarget, setLearnTarget] = useState<{
    subjectId: string;
    topicCode: string;
  } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: Theme = prev === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      try {
        localStorage.setItem("doom-ed-theme", next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => !prev);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(
        "doom-ed-sidebar-collapsed",
        sidebarCollapsed ? "true" : "false",
      );
    } catch {
      // Ignore storage errors
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== "d" && e.key !== "D") return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      toggleTheme();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleTheme]);

  useEffect(() => {
    const onHash = () => setTab(parseHashTab());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((next: NavTab) => {
    setTab(next);
    if (window.location.hash !== `#${next}`) {
      window.location.hash = `#${next}`;
    }
  }, []);

  useEffect(() => {
    getMe()
      .then((res) => {
        setUser(res.user);
        setProviders(res.providers);
      })
      .catch(() => {
        setUser(null);
      })
      .finally(() => {
        setAuthChecked(true);
      });
  }, []);

  const hasCs = useMemo(
    () => summary.subjects.some((s) => s.subjectId === "cs"),
    [summary.subjects],
  );

  // Redirect away from Terminle if CS is not an enrolled subject
  useEffect(() => {
    if (summaryLoaded && tab === "terminle" && !hasCs) {
      navigate("today");
    }
  }, [summaryLoaded, tab, hasCs, navigate]);

  const refreshWorkspace = useCallback(async () => {
    if (!user) return;
    setLoadError(null);
    const [sumRes, manRes] = await Promise.allSettled([
      getDrillSummary(),
      loadManifest(),
    ]);

    if (sumRes.status === "fulfilled") {
      setSummary(sumRes.value);
      setSummaryLoaded(true);
      if (sumRes.value.subjects.length === 0) {
        setSubjectsModalStep("subjects");
      }
    } else {
      setLoadError(
        sumRes.reason instanceof Error ? sumRes.reason.message : "Failed to load drill summary",
      );
    }

    if (manRes.status === "fulfilled") {
      setManifest(manRes.value);
    } else {
      setLoadError(
        manRes.reason instanceof Error ? manRes.reason.message : "Failed to load manifest",
      );
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      refreshWorkspace();
    }
  }, [user, refreshWorkspace]);

  // Only fetch Terminle puzzles & game state when CS is enrolled
  useEffect(() => {
    if (!user || !hasCs) {
      setPuzzles([]);
      setTodayPlays([]);
      setGameStreak(0);
      return;
    }
    let active = true;
    Promise.allSettled([loadCsTerminle(), getGameState()]).then(([termRes, gameRes]) => {
      if (!active) return;
      if (termRes.status === "fulfilled") {
        setPuzzles(termRes.value);
      }
      if (gameRes.status === "fulfilled") {
        setTodayPlays(gameRes.value.todayPlays);
        setGameStreak(gameRes.value.streak);
      }
    });
    return () => {
      active = false;
    };
  }, [user, hasCs]);

  useEffect(() => {
    if (!user || !manifest || summary.subjects.length === 0) {
      setQuestions([]);
      return;
    }
    let active = true;
    setQuestionsLoading(true);
    loadQuestionsForSubjects(manifest, summary.subjects)
      .then((qs) => {
        if (active) setQuestions(qs);
      })
      .catch((err) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : "Failed to load questions");
        }
      })
      .finally(() => {
        if (active) setQuestionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user, manifest, summary.subjects]);

  const dailyQueue = useMemo(
    () =>
      buildDailyQueue({
        questions,
        userSubjects: summary.subjects,
        questionStates: summary.questionStates,
        topicClarity: summary.topicClarity,
      }),
    [questions, summary.subjects, summary.questionStates, summary.topicClarity],
  );

  // Snapshot the daily queue when entering Drill so recording attempts mid-session
  // never recomputes/resets the active queue or wipes the classification state.
  useEffect(() => {
    if (tab === "drill" && !customDrill && dailyQueue.items.length > 0) {
      setCustomDrill({
        title: "Today's Drill",
        items: dailyQueue.items,
      });
    }
  }, [tab, customDrill, dailyQueue.items]);

  const startDailyDrill = () => {
    setCustomDrill(
      dailyQueue.items.length > 0
        ? { title: "Today's Drill", items: dailyQueue.items }
        : null,
    );
    navigate("drill");
  };

  const handleSignOut = async () => {
    await logout().catch(() => undefined);
    setUser(null);
    setSummary(EMPTY_SUMMARY);
    setSummaryLoaded(false);
    setQuestions([]);
    setPuzzles([]);
    setTodayPlays([]);
    setGameStreak(0);
    setCustomDrill(null);
  };

  const handleSubjectsSaved = (subjects: UserSubject[]) => {
    setSummary((prev) => ({ ...prev, subjects }));
    setSubjectsModalStep(null);
    setCustomDrill(null);
  };

  const handleAttemptRecorded = ({
    questionState,
    topicClarity,
  }: {
    questionState?: QuestionStateRow;
    topicClarity?: TopicClarityRow;
  }) => {
    setSummary((prev) => {
      const nextStates = questionState
        ? [
            ...prev.questionStates.filter(
              (s) => s.questionId !== questionState.questionId,
            ),
            questionState,
          ]
        : prev.questionStates;
      const nextClarity = topicClarity
        ? [
            ...prev.topicClarity.filter(
              (c) =>
                !(
                  c.subjectId === topicClarity.subjectId &&
                  c.topicCode === topicClarity.topicCode
                ),
            ),
            topicClarity,
          ]
        : prev.topicClarity;
      return {
        ...prev,
        questionStates: nextStates,
        topicClarity: nextClarity,
        stats: {
          ...prev.stats,
          attemptsToday: prev.stats.attemptsToday + 1,
        },
      };
    });
    getDrillSummary()
      .then((fresh) => setSummary(fresh))
      .catch(() => undefined);
  };

  const startTopicDrill = (subjectId: string, topicCode: string) => {
    const items = buildTopicQueue({
      questions,
      subjectId,
      topicCode,
      questionStates: summary.questionStates,
      topicClarity: summary.topicClarity,
    });
    setCustomDrill({
      title: `Topic ${topicCode}`,
      items,
    });
    navigate("drill");
  };

  const startWeakAreasDrill = (items: WeakAreaItem[], title: string) => {
    const planned: PlannedQuestion[] = [];
    for (const item of items) {
      if (!item.question) continue;
      const tag = item.state.lastClassification.replace("_", " ");
      planned.push({
        question: item.question,
        bucket: "due_retest",
        reason: item.isRecovered ? "Recovered check" : `Weak area (${tag})`,
      });
    }
    if (planned.length === 0) return;
    setCustomDrill({
      title,
      items: planned,
    });
    navigate("drill");
  };

  if (!authChecked) {
    return (
      <div className="auth-shell">
        <span className="muted">Checking session...</span>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        providers={providers}
        onAuthenticated={(u) => setUser(u)}
      />
    );
  }

  const needsOnboarding = summaryLoaded && summary.subjects.length === 0;
  const activeDrillQueue = customDrill?.items ?? dailyQueue.items;
  const activeDrillTitle = customDrill?.title ?? "Today's Drill";

  return (
    <div className={sidebarCollapsed ? "app-shell sidebar-collapsed" : "app-shell"}>
      <a className="skip-link" href="#mainContent">
        Skip to content
      </a>

      {/* Slim 216px Left Navigation Rail (Draft 3) */}
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="sidebar-top">
          <div className="brand-row">
            <button
              type="button"
              className="brand"
              title="doom-ed — Today"
              aria-label="doom-ed home"
              onClick={() => navigate("today")}
            >
              <BrandLogo size="sm" />
            </button>
            <button
              type="button"
              className="sidebar-toggle"
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!sidebarCollapsed}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={toggleSidebar}
            >
              <svg
                className="ico"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect width="18" height="18" x="3" y="3" rx="2" />
                <path d="M9 3v18" />
                {sidebarCollapsed ? (
                  <path d="m14 9 3 3-3 3" />
                ) : (
                  <path d="m16 15-3-3 3-3" />
                )}
              </svg>
            </button>
          </div>
        </div>

        <nav className="main-nav" aria-label="Primary views">
          <button
            type="button"
            className="nav-tab"
            aria-selected={tab === "today"}
            aria-label="Today"
            title="Today"
            onClick={() => navigate("today")}
          >
            <svg
              className="ico"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="4" width="18" height="18" rx="2" />
              <path d="M16 2v4M8 2v4M3 10h18" />
            </svg>
            <span>Today</span>
          </button>

          <button
            type="button"
            className="nav-tab"
            aria-selected={tab === "drill"}
            aria-label="Drill"
            title="Drill"
            onClick={startDailyDrill}
          >
            <svg
              className="ico"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
              <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
            </svg>
            <span>Drill</span>
          </button>

          <button
            type="button"
            className="nav-tab"
            aria-selected={tab === "topics"}
            aria-label="Topics"
            title="Topics"
            onClick={() => navigate("topics")}
          >
            <svg
              className="ico"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m9 11 3 3L22 4" />
              <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
            </svg>
            <span>Topics</span>
          </button>

          <button
            type="button"
            className="nav-tab"
            aria-selected={tab === "weak-areas"}
            aria-label="Weak Areas"
            title="Weak Areas"
            onClick={() => navigate("weak-areas")}
          >
            <svg
              className="ico"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <circle cx="12" cy="12" r="4" />
              <path d="M12 3v3M12 18v3M3 12h3M18 12h3" />
            </svg>
            <span>Weak Areas</span>
          </button>

          {hasCs && (
            <button
              type="button"
              className="nav-tab"
              aria-selected={tab === "terminle"}
              aria-label="Terminle"
              title="Terminle"
              onClick={() => navigate("terminle")}
            >
              <svg
                className="ico"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="4 17 10 11 4 5" />
                <line x1="12" y1="19" x2="20" y2="19" />
              </svg>
              <span>Terminle</span>
            </button>
          )}

          <button
            type="button"
            className="nav-tab"
            aria-selected={tab === "requests"}
            aria-label="Feature Requests"
            title="Feature Requests"
            onClick={() => navigate("requests")}
          >
            <svg
              className="ico"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            <span>Feature Requests</span>
          </button>

          <button
            type="button"
            className="nav-tab"
            aria-selected={subjectsModalOpen}
            aria-label="Subjects"
            title="Subjects"
            onClick={() => setSubjectsModalStep("subjects")}
          >
            <svg
              className="ico"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
            <span>Subjects</span>
          </button>
        </nav>

        <div className="sidebar-foot">
          <div className="sidebar-streak">
            Streak &middot; {summary.stats.streakDays}d
          </div>
          <div className="sidebar-user" title={user.email}>
            {user.name || user.email}
          </div>
          <div className="sidebar-foot-actions">
            <button
              type="button"
              className="theme-btn"
              title="Toggle theme (shortcut: d)"
              aria-label="Dark theme"
              aria-pressed={theme === "dark"}
              onClick={toggleTheme}
            >
              {theme === "dark" ? (
                <svg
                  className="ico"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2m-7.07-15.07 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41" />
                </svg>
              ) : (
                <svg
                  className="ico"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
                </svg>
              )}
              <span>{theme === "dark" ? "Light" : "Dark"}</span>
            </button>
            <button
              type="button"
              className="theme-btn"
              style={{ flex: "0 0 auto" }}
              onClick={handleSignOut}
              aria-label="Sign out"
              title="Sign out"
            >
              <svg
                className="ico"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              <span>Out</span>
            </button>
          </div>
        </div>
      </aside>

      <main className="main-pane" id="mainContent">
        {loadError && (
          <div className="banner banner-error" style={{ marginBottom: 18 }}>
            {loadError}
          </div>
        )}

        {tab === "today" && (
          <TodayView
            manifest={manifest}
            userSubjects={summary.subjects}
            summary={summary}
            dailyQueue={dailyQueue}
            puzzles={puzzles}
            todayPlays={todayPlays}
            questionsLoading={questionsLoading}
            onStartDailyDrill={startDailyDrill}
            onStartTopicDrill={startTopicDrill}
            onOpenTerminle={() => navigate("terminle")}
            onOpenTopics={() => {
              setTopicsFilter("all");
              navigate("topics");
            }}
            onOpenWeakAreas={() => navigate("weak-areas")}
            onEditScope={() => setSubjectsModalStep("scope")}
          />
        )}

        {tab === "drill" && (
          <DrillView
            queue={activeDrillQueue}
            title={activeDrillTitle}
            manifest={manifest}
            questionStates={summary.questionStates}
            onAttemptRecorded={handleAttemptRecorded}
            onOpenLearn={(subjectId, topicCode) =>
              setLearnTarget({ subjectId, topicCode })
            }
            onFinishSession={() => {
              setCustomDrill(null);
              navigate("today");
            }}
          />
        )}

        {tab === "topics" && (
          <TopicsView
            manifest={manifest}
            userSubjects={summary.subjects}
            questions={questions}
            questionStates={summary.questionStates}
            topicClarity={summary.topicClarity}
            initialFilter={topicsFilter}
            onDrillTopic={startTopicDrill}
            onOpenLearn={(subjectId, topicCode) =>
              setLearnTarget({ subjectId, topicCode })
            }
            onSubjectsUpdated={(next) => setSummary((prev) => ({ ...prev, subjects: next }))}
          />
        )}

        {tab === "weak-areas" && (
          <WeakAreasView
            manifest={manifest}
            userSubjects={summary.subjects}
            questions={questions}
            questionStates={summary.questionStates}
            questionsLoading={questionsLoading}
            onPracticeWeakAreas={startWeakAreasDrill}
            onOpenLearn={(subjectId, topicCode) =>
              setLearnTarget({ subjectId, topicCode })
            }
            onGoToDrill={() => {
              setCustomDrill(null);
              navigate("drill");
            }}
          />
        )}

        {tab === "terminle" && hasCs && (
          <CsTerminleView
            puzzles={puzzles}
            todayPlays={todayPlays}
            streak={gameStreak}
            onPlaySaved={(play) => {
              if (play.mode === "daily") {
                setTodayPlays((prev) => [
                  play,
                  ...prev.filter((p) => p.puzzleId !== play.puzzleId),
                ]);
              }
              getGameState()
                .then((gs) => {
                  setGameStreak(gs.streak);
                  setTodayPlays(gs.todayPlays);
                })
                .catch(() => undefined);
            }}
          />
        )}

        {tab === "requests" && <FeatureRequestsView />}
      </main>

      {(subjectsModalOpen || needsOnboarding) && manifest && (
        <OnboardingModal
          manifest={manifest}
          initialSubjects={summary.subjects}
          initialStep={subjectsModalStep ?? "subjects"}
          topicClarity={summary.topicClarity}
          canDismiss={!needsOnboarding}
          onClose={() => setSubjectsModalStep(null)}
          onSaved={handleSubjectsSaved}
        />
      )}

      <LearnDrawer
        open={Boolean(learnTarget)}
        subjectId={learnTarget?.subjectId ?? ""}
        topicCode={learnTarget?.topicCode ?? ""}
        manifest={manifest}
        topicClarity={summary.topicClarity}
        onClose={() => setLearnTarget(null)}
      />
    </div>
  );
}

export default App;
