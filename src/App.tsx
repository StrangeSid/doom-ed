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
import { OnboardingModal } from "./components/OnboardingModal.tsx";
import { TodayView } from "./components/TodayView.tsx";
import { DrillView } from "./components/DrillView.tsx";
import { TopicsView, type TopicFilterKind } from "./components/TopicsView.tsx";
import { CsTerminleView } from "./components/CsTerminleView.tsx";
import { LearnDrawer } from "./components/LearnDrawer.tsx";

type NavTab = "today" | "drill" | "topics" | "terminle";
type Theme = "light" | "dark";

const EMPTY_SUMMARY: DrillSummaryResponse = {
  subjects: [],
  questionStates: [],
  topicClarity: [],
  stats: {
    attemptsToday: 0,
    dueCount: 0,
    streakDays: 0,
    weakTopicsCount: 0,
  },
};

function parseHashTab(): NavTab {
  const hash = window.location.hash.replace(/^#/, "");
  if (hash === "drill" || hash === "topics" || hash === "terminle" || hash === "today") {
    return hash;
  }
  return "today";
}

function getInitialTheme(): Theme {
  try {
    return localStorage.getItem("doom-ed-theme") === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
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

  const [subjectsModalOpen, setSubjectsModalOpen] = useState(false);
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
        // Ignore storage errors in private browsing
      }
      return next;
    });
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  // Global keyboard shortcut `d` to toggle light/dark mode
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

  // Hash navigation sync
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

  // Auth bootstrap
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

  // Redirect away from CS Terminle if CS is not an enrolled subject
  useEffect(() => {
    if (summaryLoaded && tab === "terminle" && !hasCs) {
      navigate("today");
    }
  }, [summaryLoaded, tab, hasCs, navigate]);

  // Load workspace data after login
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
        setSubjectsModalOpen(true);
      }
    } else {
      setLoadError(sumRes.reason instanceof Error ? sumRes.reason.message : "Failed to load drill summary");
    }

    if (manRes.status === "fulfilled") {
      setManifest(manRes.value);
    } else {
      setLoadError(manRes.reason instanceof Error ? manRes.reason.message : "Failed to load manifest");
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      refreshWorkspace();
    }
  }, [user, refreshWorkspace]);

  // Only fetch CS Terminle puzzles & game state when CS is enrolled
  useEffect(() => {
    if (!user || !hasCs) {
      setPuzzles([]);
      setTodayPlays([]);
      setGameStreak(0);
      return;
    }
    let active = true;
    Promise.allSettled([loadCsTerminle(), getGameState()]).then(
      ([termRes, gameRes]) => {
        if (!active) return;
        if (termRes.status === "fulfilled") {
          setPuzzles(termRes.value);
        }
        if (gameRes.status === "fulfilled") {
          setTodayPlays(gameRes.value.todayPlays);
          setGameStreak(gameRes.value.streak);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [user, hasCs]);

  // Load question chunks whenever manifest or enrolled subjects change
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
    setSubjectsModalOpen(false);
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
    // Sync exact server stats in background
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
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="row" style={{ gap: 14, minWidth: 0 }}>
            <button
              type="button"
              className="brand"
              onClick={() => navigate("today")}
            >
              <span className="brand-mark">d</span>
              <span>doom-ed</span>
            </button>

            <nav className="nav-links" aria-label="Primary">
              <button
                type="button"
                className={`nav-tab ${tab === "today" ? "active" : ""}`}
                onClick={() => navigate("today")}
              >
                Today
              </button>
              <button
                type="button"
                className={`nav-tab ${tab === "drill" ? "active" : ""}`}
                onClick={() => {
                  setCustomDrill(null);
                  navigate("drill");
                }}
              >
                Drill
              </button>
              <button
                type="button"
                className={`nav-tab ${tab === "topics" ? "active" : ""}`}
                onClick={() => navigate("topics")}
              >
                Topics
              </button>
              {hasCs && (
                <button
                  type="button"
                  className={`nav-tab ${tab === "terminle" ? "active" : ""}`}
                  onClick={() => navigate("terminle")}
                >
                  CS Terminle
                </button>
              )}
              <button
                type="button"
                className="nav-tab"
                onClick={() => setSubjectsModalOpen(true)}
              >
                Subjects
              </button>
            </nav>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              title="Toggle theme (shortcut: d)"
              onClick={toggleTheme}
            >
              {theme === "dark" ? "Light" : "Dark"}
            </button>
            <span
              className="muted"
              style={{ fontSize: 12.5, maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
              title={user.email}
            >
              {user.name || user.email}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleSignOut}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="page-wrap stack-md">
        {loadError && <div className="banner banner-error">{loadError}</div>}

        {tab === "today" && (
          <TodayView
            manifest={manifest}
            userSubjects={summary.subjects}
            summary={summary}
            dailyQueue={dailyQueue}
            puzzles={puzzles}
            todayPlays={todayPlays}
            gameStreak={gameStreak}
            questionsLoading={questionsLoading}
            onStartDailyDrill={() => {
              setCustomDrill(null);
              navigate("drill");
            }}
            onStartTopicDrill={startTopicDrill}
            onOpenLearn={(subjectId, topicCode) =>
              setLearnTarget({ subjectId, topicCode })
            }
            onOpenTerminle={() => navigate("terminle")}
            onOpenTopicsWithFilter={(filter) => {
              setTopicsFilter(filter);
              navigate("topics");
            }}
          />
        )}

        {tab === "drill" && (
          <DrillView
            queue={activeDrillQueue}
            title={activeDrillTitle}
            manifest={manifest}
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
            onEditScope={() => setSubjectsModalOpen(true)}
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
      </main>

      {(subjectsModalOpen || needsOnboarding) && manifest && (
        <OnboardingModal
          manifest={manifest}
          initialSubjects={summary.subjects}
          canDismiss={!needsOnboarding}
          onClose={() => setSubjectsModalOpen(false)}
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
