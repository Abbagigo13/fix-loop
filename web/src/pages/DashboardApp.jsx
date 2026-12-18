import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Loader2, RefreshCw } from "lucide-react";
import Sidebar from "../components/Sidebar.jsx";
import NewRunPanel from "../components/NewRunPanel.jsx";
import RunView from "../components/RunView.jsx";
import HistoryView from "../components/HistoryView.jsx";
import ReportPage from "./ReportPage.jsx";
import VerifyPage from "./VerifyPage.jsx";
import Toasts from "../components/Toasts.jsx";
import ErrorBoundary from "../components/ErrorBoundary.jsx";
import {
  DEMO_SPEC,
  EVENT_TYPES,
  apiEventsUrl,
  apiGetHealth,
  apiGetRun,
  apiGetRuns,
  apiStartRun,
} from "../api.js";
import { eventsFromRecord } from "../utils/runData.js";
import { usePageMeta } from "../utils/usePageMeta.js";

function eventKey(event) {
  return [
    event.type,
    event.timestamp || "",
    event.attempt ?? "",
    event.contractAttempt ?? "",
    event.round ?? "",
    event.hash ?? "",
    event.findingId ?? "",
  ].join("|");
}

export default function DashboardApp() {
  const location = useLocation();
  const navigate = useNavigate();
  const pathname = location.pathname;

  const isDashboard = pathname === "/app" || pathname === "/app/";
  const isHistory = pathname === "/app/history" || pathname === "/app/history/";
  const isVerify = pathname === "/app/verify" || pathname === "/app/verify/";
  const reportMatch = pathname.match(/^\/app\/runs\/([^/]+)\/report\/?$/);
  const reportRunId = reportMatch ? decodeURIComponent(reportMatch[1]) : null;
  const isReport = Boolean(reportRunId);
  const savedMatch = pathname.match(/^\/app\/runs\/([^/]+)\/?$/);
  const routeRunId = savedMatch ? decodeURIComponent(savedMatch[1]) : null;
  const isSaved = Boolean(routeRunId);

  usePageMeta(
    isReport
      ? "Proof report — FixLoop"
      : isVerify
        ? "Verify receipt — FixLoop"
        : isSaved
          ? "Saved run — FixLoop"
          : isHistory
            ? "History — FixLoop"
            : "Dashboard — FixLoop",
    isReport
      ? "Shareable FixLoop proof report with hashes, attempts, findings, and contract source."
      : isVerify
        ? "Verify a FixLoop reportHash receipt on Arc Testnet without a wallet."
        : isSaved
          ? "Saved FixLoop run timeline and result."
          : isHistory
            ? "Past FixLoop runs with saved timelines and proof reports."
            : "Run FixLoop, watch live attempts, breaker findings, and saved proof reports."
  );

  const [serverOnline, setServerOnline] = useState(null);
  const [runsEnabled, setRunsEnabled] = useState(true);
  const [runLimitMessage, setRunLimitMessage] = useState("");
  const [runs, setRuns] = useState([]);
  const [runsLoading, setRunsLoading] = useState(true);
  const [runsError, setRunsError] = useState("");
  const [spec, setSpec] = useState("");
  const [formError, setFormError] = useState("");
  const [activeRun, setActiveRun] = useState(null);
  const [streamNonce, setStreamNonce] = useState(0);
  const [savedRun, setSavedRun] = useState(null);
  const [savedLoading, setSavedLoading] = useState(false);
  const [savedError, setSavedError] = useState("");
  const [toasts, setToasts] = useState([]);

  const pushToast = useCallback((type, title, message = "") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setToasts((previous) => [...previous, { id, type, title, message }]);
    setTimeout(() => {
      setToasts((previous) => previous.filter((toast) => toast.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((previous) => previous.filter((toast) => toast.id !== id));
  }, []);

  const loadRuns = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setRunsLoading(true);
      setRunsError("");
    }
    try {
      const data = await apiGetRuns();
      setRuns(Array.isArray(data) ? data : []);
      setServerOnline(true);
      if (!silent) setRunsError("");
    } catch (error) {
      setServerOnline(false);
      if (!silent) {
        setRunsError(error.message || "Could not reach the FixLoop server.");
      }
    } finally {
      if (!silent) setRunsLoading(false);
    }
  }, []);

  const loadHealth = useCallback(async () => {
    try {
      const health = await apiGetHealth();
      setRunsEnabled(health?.runsEnabled !== false);
      setServerOnline(true);
    } catch {
      setServerOnline(false);
    }
  }, []);

  useEffect(() => {
    loadRuns();
    loadHealth();
    const interval = setInterval(() => {
      loadRuns({ silent: true });
      loadHealth();
    }, 15000);
    return () => clearInterval(interval);
  }, [loadRuns, loadHealth]);

  useEffect(() => {
    if (isHistory) {
      loadRuns({ silent: true });
    }
  }, [isHistory, loadRuns]);

  const loadSavedRun = useCallback(async (id) => {
    setSavedLoading(true);
    setSavedError("");
    setSavedRun(null);
    try {
      const record = await apiGetRun(id);
      setSavedRun(record);
    } catch (error) {
      setSavedError(error.message || "Could not load this saved run.");
      if (error instanceof TypeError) setServerOnline(false);
    } finally {
      setSavedLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!routeRunId) {
      setSavedRun(null);
      setSavedError("");
      setSavedLoading(false);
      return;
    }
    loadSavedRun(routeRunId);
  }, [routeRunId, loadSavedRun]);

  const handleRunFinished = useCallback(
    (event) => {
      if (event.result === "passed") {
        pushToast(
          "success",
          "Run finished",
          `Result passed. Hardening: ${event.hardening || "unknown"}.`
        );
      } else {
        pushToast(
          "error",
          `Run ${event.result || "failed"}`,
          event.message || "The run did not pass."
        );
      }
      loadRuns({ silent: true });
    },
    [pushToast, loadRuns]
  );

  const activeRunId = activeRun?.id;
  const activeRunRunning = Boolean(activeRun?.running);

  useEffect(() => {
    if (!activeRunId || !activeRunRunning) return undefined;

    const source = new EventSource(apiEventsUrl(activeRunId));
    let closed = false;

    const handleEvent = (eventName) => (message) => {
      if (closed) return;
      let data;
      try {
        data = JSON.parse(message.data);
      } catch {
        return;
      }

      setActiveRun((previous) => {
        if (!previous || previous.id !== activeRunId) return previous;
        const key = eventKey(data);
        if (previous.events.some((event) => eventKey(event) === key)) {
          return previous;
        }
        const events = [...previous.events, data];
        const finished = data.type === "run_finished";
        return {
          ...previous,
          events,
          running: finished ? false : previous.running,
          finished: finished ? true : previous.finished,
          streamError: "",
          resultEvent: finished ? data : previous.resultEvent,
        };
      });

      if (data.type === "run_finished") {
        closed = true;
        source.close();
        handleRunFinished(data);
      }
    };

    const listeners = EVENT_TYPES.map((eventName) => {
      const listener = handleEvent(eventName);
      source.addEventListener(eventName, listener);
      return [eventName, listener];
    });

    source.onopen = () => {
      setActiveRun((previous) =>
        previous && previous.id === activeRunId
          ? { ...previous, streamError: "" }
          : previous
      );
    };

    source.onerror = () => {
      if (closed) return;
      setActiveRun((previous) =>
        previous && previous.id === activeRunId && previous.running
          ? {
              ...previous,
              streamError:
                "Lost connection to the run stream. The browser will retry automatically, or use Retry.",
            }
          : previous
      );
    };

    return () => {
      closed = true;
      for (const [eventName, listener] of listeners) {
        source.removeEventListener(eventName, listener);
      }
      source.close();
    };
  }, [activeRunId, activeRunRunning, streamNonce, handleRunFinished]);

  async function startRun({ spec: runSpec, demo }) {
    const cleanSpec = String(runSpec || "").trim();
    setFormError("");

    if (!cleanSpec) {
      setFormError("Enter a contract spec first.");
      return;
    }
    if (cleanSpec.length > 1500) {
      setFormError("Spec must be at most 1500 characters.");
      return;
    }
    if (activeRun?.running) {
      const message = "Another run is already in progress. Please wait for it to finish.";
      setFormError(message);
      pushToast("info", "Run already in progress", message);
      return;
    }

    try {
      const response = await apiStartRun({ spec: cleanSpec, demo });
      setActiveRun({
        id: response.id,
        spec: cleanSpec,
        demo: demo || null,
        events: [],
        running: true,
        finished: false,
        startedAt: new Date().toISOString(),
        streamError: "",
        resultEvent: null,
      });
      setRunLimitMessage("");
      navigate("/app");
      pushToast("info", "Run started", "Streaming live events from the engine.");
    } catch (error) {
      if (error.status === 409) {
        const message = "Another run is already in progress. Please wait for it to finish.";
        setFormError(message);
        pushToast("info", "Run already in progress", message);
      } else if (error.status === 429) {
        const message = error.message || "Run limit reached. Please try again later.";
        setFormError(message);
        setRunLimitMessage(message);
        pushToast("error", "Run limit reached", message);
      } else if (error.status === 503) {
        const message =
          error.message ||
          "New runs are temporarily disabled. History, reports, and verification remain available.";
        setFormError(message);
        setRunLimitMessage(message);
        setRunsEnabled(false);
        pushToast("info", "Runs disabled", message);
      } else {
        const message = error.message || "Could not start the run.";
        setFormError(message);
        pushToast("error", "Could not start run", message);
        if (error instanceof TypeError) setServerOnline(false);
      }
    }
  }

  const savedEvents = useMemo(
    () => (savedRun ? eventsFromRecord(savedRun) : []),
    [savedRun]
  );

  return (
    <div className="app-shell">
      <Sidebar serverOnline={serverOnline} />

      <main className="main">
        <div className="content">
          {isDashboard ? (
            <>
              <header className="page-header reveal" style={{ "--delay": "0ms" }}>
                <div>
                  <div className="eyebrow">FixLoop / Dashboard</div>
                  <h1 className="page-title">
                    Ship contracts,
                    <br />
                    stress-tested.
                  </h1>
                  <p className="page-subtitle">
                    Describe a contract in plain English. FixLoop writes the locked tests, builds the
                    contract, and runs an attacker pass before calling it done.
                  </p>
                </div>
                <div className="header-meta">
                  {activeRun?.running ? (
                    <span className="badge badge-accent">
                      <Loader2 size={12} />
                      Run in progress
                    </span>
                  ) : null}
                </div>
              </header>

              {serverOnline === false ? (
                <div className="inline-alert" role="alert" style={{ marginBottom: 20 }}>
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span style={{ flex: 1 }}>
                    Cannot reach the FixLoop server. Start it with{" "}
                    <code>npm run server</code>.
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => loadRuns()}
                  >
                    <RefreshCw size={13} />
                    Retry
                  </button>
                </div>
              ) : null}

              {!runsEnabled ? (
                <div className="inline-alert is-warning" role="status" style={{ marginBottom: 20 }}>
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span>
                    New runs are temporarily disabled. History, reports, and verification remain
                    available.
                  </span>
                </div>
              ) : null}

              {runsEnabled && runLimitMessage ? (
                <div className="inline-alert is-warning" role="status" style={{ marginBottom: 20 }}>
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span>{runLimitMessage}</span>
                </div>
              ) : null}

              <div className="dashboard-grid">
                <div className="stack">
                  <NewRunPanel
                    spec={spec}
                    onSpecChange={(value) => {
                      setSpec(value);
                      if (formError) setFormError("");
                    }}
                    onStartRun={(runSpec) => startRun({ spec: runSpec })}
                    onDemoRun={() => {
                      setSpec(DEMO_SPEC);
                      startRun({ spec: DEMO_SPEC, demo: "vulnerable-vault" });
                    }}
                    activeRunRunning={activeRunRunning}
                    runsDisabled={!runsEnabled}
                    formError={formError}
                  />
                </div>

                <div className="stack">
                  <ErrorBoundary scope="dashboard run view">
                    <RunView
                      events={activeRun?.events || []}
                      running={activeRunRunning}
                      initialSpec={activeRun?.spec}
                      initialStartedAt={activeRun?.startedAt}
                      streamError={activeRun?.streamError}
                      onRetryStream={() => {
                        setStreamNonce((value) => value + 1);
                        setActiveRun((previous) =>
                          previous ? { ...previous, streamError: "" } : previous
                        );
                      }}
                      onToast={pushToast}
                    />
                  </ErrorBoundary>
                </div>
              </div>
            </>
          ) : null}

          {isHistory ? (
            <HistoryView
              runs={runs}
              loading={runsLoading}
              error={runsError}
              onRetry={() => loadRuns()}
              onOpenRun={(id) => navigate(`/app/runs/${encodeURIComponent(id)}`)}
            />
          ) : null}

          {isVerify ? <VerifyPage /> : null}

          {isReport ? <ReportPage runId={reportRunId} onToast={pushToast} /> : null}

          {isSaved ? (
            <>
              <div className="page-toolbar reveal" style={{ "--delay": "0ms" }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => navigate("/app/history")}
                >
                  <ArrowLeft size={14} />
                  Back to history
                </button>
              </div>

              {savedLoading ? (
                <section className="card card-pad reveal" style={{ "--delay": "60ms" }}>
                  <div className="skeleton skeleton-line" style={{ width: "42%", height: 16 }} />
                  <div className="skeleton skeleton-line" style={{ width: "88%" }} />
                  <div className="skeleton skeleton-line" style={{ width: "76%" }} />
                  <div className="skeleton skeleton-line" style={{ width: "64%" }} />
                  <div className="skeleton skeleton-line" style={{ width: "92%", height: 180 }} />
                </section>
              ) : null}

              {!savedLoading && savedError ? (
                <section className="card card-pad reveal" style={{ "--delay": "60ms" }}>
                  <div className="empty-state">
                    <div className="empty-icon" aria-hidden="true">
                      <AlertTriangle size={24} />
                    </div>
                    <h2 className="empty-title">Could not load this run</h2>
                    <p className="empty-text">{savedError}</p>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => loadSavedRun(routeRunId)}
                    >
                      <RefreshCw size={15} />
                      Retry
                    </button>
                  </div>
                </section>
              ) : null}

              {!savedLoading && !savedError && savedRun ? (
                <>
                  <header className="page-header reveal" style={{ "--delay": "40ms" }}>
                    <div>
                      <div className="eyebrow">FixLoop / Saved run</div>
                      <h1 className="page-title">Run details</h1>
                      <p className="page-subtitle">{savedRun.spec}</p>
                    </div>
                    <div className="header-meta">
                      <span className="hash-pill">{savedRun.runId || routeRunId}</span>
                    </div>
                  </header>
                  <ErrorBoundary scope="saved run view">
                    <RunView events={savedEvents} running={false} onToast={pushToast} />
                  </ErrorBoundary>
                </>
              ) : null}
            </>
          ) : null}
        </div>
      </main>

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
