import { AlertTriangle, ChevronRight, FileCheck2, FileText, History as HistoryIcon, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { formatDuration } from "../utils/format.js";

function resultClass(result) {
  if (result === "passed") return "badge-success";
  if (result === "stuck" || result === "interrupted" || result === "running") {
    return "badge-warning";
  }
  if (result === "failed") return "badge-danger";
  return "";
}

function resultLabel(result) {
  if (result === "interrupted") return "Interrupted";
  if (result === "running") return "Running";
  if (result === "passed") return "Passed";
  if (result === "failed") return "Failed";
  if (result === "stuck") return "Stuck";
  return result || "unknown";
}

function isFinishedRun(result) {
  return result === "passed" || result === "failed" || result === "stuck";
}

function SkeletonGrid() {
  return (
    <div className="history-grid" aria-label="Loading run history">
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="skeleton-card">
          <div className="skeleton skeleton-line" style={{ width: "38%" }} />
          <div className="skeleton skeleton-line" style={{ width: "92%", height: 16 }} />
          <div className="skeleton skeleton-line" style={{ width: "84%", height: 16 }} />
          <div className="skeleton skeleton-line" style={{ width: "62%", height: 16 }} />
          <div className="skeleton skeleton-line" style={{ width: "48%", marginBottom: 0 }} />
        </div>
      ))}
    </div>
  );
}

export default function HistoryView({ runs, loading, error, onRetry, onOpenRun }) {
  return (
    <>
      <header className="page-header reveal" style={{ "--delay": "0ms" }}>
        <div>
          <div className="eyebrow">FixLoop / History</div>
          <h1 className="page-title">Past runs</h1>
          <p className="page-subtitle">
            Every attempt, re-lock, finding, and hardening result saved by the engine.
          </p>
        </div>
        <div className="header-meta">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </header>

      {loading ? <SkeletonGrid /> : null}

      {!loading && error ? (
        <section className="card card-pad reveal" style={{ "--delay": "80ms" }}>
          <div className="empty-state">
            <div className="empty-icon" aria-hidden="true">
              <AlertTriangle size={24} />
            </div>
            <h2 className="empty-title">Could not load history</h2>
            <p className="empty-text">{error}</p>
            <button type="button" className="btn btn-primary" onClick={onRetry}>
              <RefreshCw size={15} />
              Retry
            </button>
          </div>
        </section>
      ) : null}

      {!loading && !error && runs.length === 0 ? (
        <section className="card card-pad reveal" style={{ "--delay": "80ms" }}>
          <div className="empty-state">
            <div className="empty-icon" aria-hidden="true">
              <HistoryIcon size={24} />
            </div>
            <h2 className="empty-title">No runs yet</h2>
            <p className="empty-text">
              Start your first run from the dashboard. Finished runs will show up here with their
              saved timeline and result.
            </p>
          </div>
        </section>
      ) : null}

      {!loading && !error && runs.length > 0 ? (
        <div className="history-grid">
          {runs.map((run, index) => (
            <article
              key={run.id}
              className="card hover-lift history-card reveal"
              style={{ "--delay": `${Math.min(index * 45, 360)}ms` }}
            >
              <button
                type="button"
                className="history-card-main"
                onClick={() => onOpenRun(run.id)}
              >
                <div className="history-card-top">
                  <span className={`badge ${resultClass(run.result)}`}>
                    {resultLabel(run.result)}
                  </span>
                  <span className="history-id">{run.id}</span>
                </div>
                <p className="history-spec">{run.spec}</p>
                <div className="history-meta">
                  <span className="badge badge-info">
                    <FileText size={11} />
                    {run.attempts} attempts
                  </span>
                  <span className="badge badge-info">{formatDuration(run.time)}</span>
                  <span className="history-open">
                    View run
                    <ChevronRight size={14} />
                  </span>
                </div>
              </button>
              {isFinishedRun(run.result) ? (
                <div className="history-card-actions">
                  <Link
                    to={`/app/runs/${encodeURIComponent(run.id)}/report`}
                    className="btn btn-secondary btn-sm"
                  >
                    <FileCheck2 size={14} />
                    Open proof report
                  </Link>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      ) : null}
    </>
  );
}
