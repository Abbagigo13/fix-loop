import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Bug,
  Check,
  CheckCircle2,
  CircleDot,
  Clock,
  Copy,
  Cpu,
  FileCheck2,
  FileCode2,
  Info,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { buildRunView } from "../utils/runData.js";
import {
  formatClock,
  formatDuration,
  formatTime,
  shortenHash,
  truncateText,
} from "../utils/format.js";

function useElapsedSeconds(startedAt, running, totalTimeSeconds) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [running]);

  if (!running) {
    if (totalTimeSeconds != null) return Number(totalTimeSeconds);
    if (!startedAt) return 0;
    return Math.max(0, (now - new Date(startedAt).getTime()) / 1000);
  }
  if (!startedAt) return 0;
  return Math.max(0, (now - new Date(startedAt).getTime()) / 1000);
}

function iconForItem(item) {
  switch (item.kind) {
    case "tests":
      return FileCheck2;
    case "contract":
      return FileCode2;
    case "attempt":
      return Play;
    case "relock":
      return RefreshCw;
    case "breaker_phase":
      return ShieldAlert;
    case "heuristic":
      return ShieldAlert;
    case "breaker_finished":
      return ShieldCheck;
    case "breaker_tests":
      return ShieldCheck;
    case "breaker_round":
      return ShieldAlert;
    case "finding":
      return Bug;
    case "final":
      return CheckCircle2;
    case "pending":
      return Loader2;
    default:
      return CircleDot;
  }
}

function resultBadge(result) {
  if (result === "passed") return { label: "passed", className: "badge-success" };
  if (result === "stuck") return { label: "stuck", className: "badge-warning" };
  return { label: result || "failed", className: "badge-danger" };
}

function hardeningBadge(hardening) {
  if (hardening === "hardened") return { label: "hardened", className: "badge-success" };
  if (hardening === "no_findings") return { label: "no_findings", className: "badge-info" };
  if (hardening === "unverified_risk") {
    return { label: "unverified_risk", className: "badge-warning" };
  }
  if (hardening === "unresolved") return { label: "unresolved", className: "badge-danger" };
  return { label: hardening || "not_run", className: "" };
}

function classificationBadge(classification) {
  if (classification === "pass") return "badge-success";
  if (classification === "broken_test") return "badge-warning";
  return "badge-danger";
}

function HashPair({ oldHash, newHash }) {
  return (
    <div className="timeline-details">
      <span className="hash-pill" title={oldHash}>
        {shortenHash(oldHash)}
      </span>
      <ArrowRight size={13} color="var(--text-dim)" aria-hidden="true" />
      <span className="hash-pill" title={newHash}>
        {shortenHash(newHash)}
      </span>
    </div>
  );
}

function TimelineBody({ item }) {
  if (item.kind === "tests") {
    return (
      <>
        <div className="timeline-sub">Locked at test/Generated.test.js</div>
        <div className="timeline-details">
          <span className="hash-pill" title={item.hash}>
            {shortenHash(item.hash)}
          </span>
          {item.model ? (
            <span className="badge">
              <Cpu size={11} />
              {item.model}
            </span>
          ) : null}
        </div>
      </>
    );
  }

  if (item.kind === "contract") {
    return (
      <>
        <div className="timeline-sub">
          {item.reason === "seed"
            ? `Copied from ${item.source} into contracts/Generated.sol`
            : "Saved at contracts/Generated.sol"}
        </div>
        {item.model ? (
          <div className="timeline-details">
            <span className="badge">
              <Cpu size={11} />
              {item.model}
            </span>
          </div>
        ) : null}
      </>
    );
  }

  if (item.kind === "attempt") {
    if (item.status === "active") {
      return (
        <>
          <div className="timeline-sub">Compiling and running the locked tests...</div>
          {item.model ? (
            <div className="timeline-details">
              <span className="badge">
                <Cpu size={11} />
                {item.model}
              </span>
            </div>
          ) : null}
        </>
      );
    }
    return (
      <>
        <div className="timeline-details">
          <span className={`badge ${item.success ? "badge-success" : "badge-danger"}`}>
            {item.success ? "pass" : "fail"}
          </span>
          <span className="badge badge-success">{item.passed ?? 0} passed</span>
          <span className={`badge ${item.failed ? "badge-danger" : ""}`}>
            {item.failed ?? 0} failed
          </span>
          <span className="badge badge-info">
            <Clock size={11} />
            {formatDuration(item.timeTakenSeconds)}
          </span>
          <span className={`badge ${classificationBadge(item.classification)}`}>
            {item.classification}
          </span>
          {item.stuck ? <span className="badge badge-warning">stuck</span> : null}
        </div>
        {item.error ? (
          <pre className="timeline-error">{truncateText(item.error, 900)}</pre>
        ) : null}
      </>
    );
  }

  if (item.kind === "relock") {
    return (
      <>
        <div className="timeline-sub">
          Regeneration {item.regeneration} re-locked the test file.
        </div>
        <HashPair oldHash={item.oldHash} newHash={item.newHash} />
      </>
    );
  }

  if (item.kind === "heuristic") {
    return (
      <>
        <div className="timeline-sub">
          Heuristic pre-check only — not a confirmed attack. Original warnings stay visible as
          history.
        </div>
        <div className="heuristic-warning-list">
          {(item.warnings || []).map((warning, index) => {
            const addressed =
              warning.addressed === true || warning.status === "addressed";
            const resolution =
              warning.resolution ||
              (addressed
                ? "Addressed: the final contract no longer matches this pattern"
                : "Still flagged: review manually");
            return (
              <div key={index} className={`finding-card ${addressed ? "is-fixed" : ""}`}>
                <div className="finding-top">
                  <div className="finding-name">{warning.functionName}</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    <span className="badge badge-warning">heuristic</span>
                    <span className={`badge ${addressed ? "badge-success" : "badge-warning"}`}>
                      {addressed ? "addressed" : "still flagged"}
                    </span>
                  </div>
                </div>
                <div className="finding-what">{warning.reason}</div>
                <div className="timeline-sub">{resolution}</div>
                <div className="timeline-details">
                  {warning.entryPoints?.length ? (
                    <span className="badge">entry: {warning.entryPoints.join(", ")}</span>
                  ) : null}
                  {warning.line ? <span className="badge">line {warning.line}</span> : null}
                  <span className="badge">not confirmed attack</span>
                </div>
              </div>
            );
          })}
        </div>
      </>
    );
  }

  if (item.kind === "breaker_phase" || item.kind === "breaker_finished") {
    return (
      <>
        <div className="timeline-sub">
          {item.status === "active"
            ? "Attacker tests are being generated and run against the contract..."
            : item.message ||
              `${item.findings ?? 0} findings, ${item.fixedFindings ?? 0} fixed, ${
                item.unresolvedFindings ?? 0
              } unresolved`}
        </div>
        {item.status !== "active" ? (
          <div className="timeline-details">
            <span className="badge badge-info">{item.findings ?? 0} findings</span>
            <span className="badge badge-success">{item.fixedFindings ?? 0} fixed</span>
            <span
              className={`badge ${
                item.unresolvedFindings ? "badge-danger" : "badge-success"
              }`}
            >
              {item.unresolvedFindings ?? 0} unresolved
            </span>
          </div>
        ) : null}
      </>
    );
  }

  if (item.kind === "breaker_tests") {
    return (
      <>
        <div className="timeline-sub">Locked at test/Breaker.test.js</div>
        {item.oldHash ? (
          <HashPair oldHash={item.oldHash} newHash={item.hash} />
        ) : (
          <div className="timeline-details">
            <span className="hash-pill" title={item.hash}>
              {shortenHash(item.hash)}
            </span>
          </div>
        )}
        {item.error ? (
          <pre className="timeline-error">{truncateText(item.error, 600)}</pre>
        ) : null}
      </>
    );
  }

  if (item.kind === "breaker_round") {
    return (
      <div className="timeline-details">
        <span className={`badge ${item.findings ? "badge-warning" : "badge-success"}`}>
          {item.findings ?? 0} findings
        </span>
        <span className="badge badge-success">{item.passed ?? 0} passed</span>
        <span className={`badge ${item.failed ? "badge-danger" : ""}`}>
          {item.failed ?? 0} failed
        </span>
        <span className="badge badge-info">
          <Clock size={11} />
          {formatDuration(item.timeTakenSeconds)}
        </span>
      </div>
    );
  }

  if (item.kind === "finding") {
    return (
      <div className={`finding-card ${item.fixed ? "is-fixed" : ""}`}>
        <div className="finding-top">
          <div className="finding-name">{item.attack}</div>
          <span className={`badge ${item.fixed ? "badge-success" : "badge-warning"}`}>
            {item.fixed ? "fixed" : "unresolved"}
          </span>
        </div>
        <div className="finding-what">{item.whatHappened}</div>
        <div className="timeline-details">
          <span className="badge">round {item.round}</span>
          {item.source ? <span className="badge">{item.source}</span> : null}
          {item.fixed && item.fixedRound ? (
            <span className="badge badge-success">fixed in round {item.fixedRound}</span>
          ) : null}
        </div>
      </div>
    );
  }

  if (item.kind === "final") {
    const status = resultBadge(item.result);
    const hard = hardeningBadge(item.hardening);
    return (
      <>
        <div className="timeline-details">
          <span className={`badge ${status.className}`}>{status.label}</span>
          <span className={`badge ${hard.className}`}>hardening: {hard.label}</span>
        </div>
        {item.message ? <div className="timeline-sub">{item.message}</div> : null}
      </>
    );
  }

  return <div className="timeline-sub">Waiting for the next event...</div>;
}

export default function RunView({
  events,
  running,
  initialSpec,
  initialStartedAt,
  streamError,
  onRetryStream,
  onToast,
}) {
  const view = useMemo(() => buildRunView(events, running), [events, running]);
  const startedAt = view.runStarted?.startedAt || initialStartedAt;
  const elapsed = useElapsedSeconds(
    startedAt,
    running,
    view.runFinished?.totalTimeSeconds ?? view.totalTimeSeconds
  );
  const [copied, setCopied] = useState(false);

  const spec = view.spec || initialSpec || "";
  const result = view.result || view.runFinished?.result;
  const hardening = view.hardening || view.runFinished?.hardening || "not_run";
  const contractSource = view.contractSource || view.runFinished?.contractSource || "";
  const testHash = view.testHash || view.runFinished?.testHash || "";
  const attemptsUsed = view.attemptsUsed ?? view.runFinished?.attemptsUsed;
  const totalTimeSeconds = view.totalTimeSeconds ?? view.runFinished?.totalTimeSeconds;
  const runId = view.runStarted?.runId || view.runFinished?.runId || "";

  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  if (!events.length && !running) {
    return (
      <section className="card card-pad live-panel reveal" style={{ "--delay": "140ms" }}>
        <div className="empty-state">
          <div className="empty-icon" aria-hidden="true">
            <Terminal size={24} />
          </div>
          <h2 className="empty-title">No active run yet</h2>
          <p className="empty-text">
            Describe a contract or run the vulnerable-vault demo to watch the engine generate tests,
            build the contract, and run the breaker pass live.
          </p>
        </div>
      </section>
    );
  }

  const status = resultBadge(result);
  const hard = hardeningBadge(hardening);

  async function handleCopy() {
    if (!contractSource) return;
    try {
      await navigator.clipboard.writeText(contractSource);
      setCopied(true);
      onToast?.("success", "Contract source copied", "The generated Solidity is on your clipboard.");
    } catch {
      onToast?.("error", "Copy failed", "Your browser blocked clipboard access.");
    }
  }

  return (
    <section className="card card-pad live-panel reveal" style={{ "--delay": "140ms" }}>
      <div className="live-header">
        <div style={{ minWidth: 0 }}>
          <div className="card-kicker">{running ? "Live run" : "Saved run"}</div>
          <h2 className="card-title">Run timeline</h2>
          {spec ? <p className="card-note">{spec}</p> : null}
        </div>
        <div className="timer">
          <Clock size={13} />
          {formatClock(elapsed)}
        </div>
      </div>

      <div className="live-meta">
        {view.runStarted?.runId ? (
          <span className="hash-pill" title={view.runStarted.runId}>
            {view.runStarted.runId}
          </span>
        ) : null}
        {view.seeded ? (
          <span className="badge badge-accent">seeded</span>
        ) : null}
        {view.seeded && view.seedFile ? (
          <span className="hash-pill" title={view.seedFile}>
            {view.seedFile}
          </span>
        ) : null}
        {view.modelsUsed.map((model) => (
          <span key={model} className="badge">
            <Cpu size={11} />
            {model}
          </span>
        ))}
        {running ? <span className="badge badge-accent">streaming</span> : null}
      </div>

      {streamError ? (
        <div className="inline-alert" role="alert" style={{ marginBottom: 16 }}>
          <AlertTriangle size={16} aria-hidden="true" />
          <span style={{ flex: 1 }}>{streamError}</span>
          {onRetryStream ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onRetryStream}>
              <RotateCcw size={13} />
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      {running ? <div className="live-progress" aria-label="Run in progress" /> : null}

      <div className="timeline">
        {view.items.map((item) => {
          const Icon = item.status === "active" ? Loader2 : iconForItem(item);
          return (
            <div key={item.id} className={`timeline-item is-${item.status}`}>
              <div className="timeline-rail">
                <div className="timeline-dot">
                  <Icon size={14} />
                </div>
              </div>
              <div className="timeline-body">
                <div className="timeline-top">
                  <div className="timeline-title">{item.title}</div>
                  {item.timestamp ? (
                    <div className="timeline-time">{formatTime(item.timestamp)}</div>
                  ) : null}
                </div>
                <TimelineBody item={item} />
              </div>
            </div>
          );
        })}
      </div>

      {view.runFinished ? (
        <div className="card card-pad result-card">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <div className="card-kicker">Final result</div>
              <h3 className="card-title">Run summary</h3>
            </div>
            <div className="header-meta">
              <span className={`badge ${status.className}`}>{status.label}</span>
              <span className={`badge ${hard.className}`}>hardening: {hard.label}</span>
              {runId ? (
                <Link
                  to={`/app/runs/${encodeURIComponent(runId)}/report`}
                  className="btn btn-secondary btn-sm"
                >
                  <FileCheck2 size={14} />
                  Open proof report
                </Link>
              ) : null}
            </div>
          </div>

          <div className="result-grid">
            <div className="metric">
              <div className="metric-label">Attempts used</div>
              <div className="metric-value">{attemptsUsed ?? "—"}</div>
            </div>
            <div className="metric">
              <div className="metric-label">Total time</div>
              <div className="metric-value">{formatDuration(totalTimeSeconds)}</div>
            </div>
            <div className="metric">
              <div className="metric-label">Hardening</div>
              <div className="metric-value">{hardening}</div>
            </div>
            <div className="metric">
              <div className="metric-label">Model used</div>
              <div className="metric-value mono">
                {view.finalModel || view.modelsUsed[view.modelsUsed.length - 1] || "—"}
              </div>
            </div>
          </div>

          <div className="metric" style={{ marginBottom: 4 }}>
            <div className="metric-label">Test hash</div>
            <div className="metric-value mono">{testHash || "—"}</div>
          </div>

          {view.message && result !== "passed" ? (
            <div className="inline-alert" style={{ marginTop: 14 }}>
              <Info size={16} aria-hidden="true" />
              <span>{view.message}</span>
            </div>
          ) : null}

          {hardening === "unverified_risk" ? (
            <div className="inline-alert is-warning" style={{ marginTop: 14 }}>
              <AlertTriangle size={16} aria-hidden="true" />
              <span>
                Heuristic flagged a possible issue the attack tests did not confirm. Review manually.
              </span>
            </div>
          ) : null}

          <div className="disclaimer">
            <ShieldAlert size={16} aria-hidden="true" style={{ flex: "0 0 auto", marginTop: 1 }} />
            <span>AI-assisted first draft. Not a security audit.</span>
          </div>

          <div className="code-panel">
            <div className="code-panel-header">
              <div className="code-panel-title">
                <FileCode2 size={14} />
                contracts/Generated.sol
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleCopy}
                disabled={!contractSource}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="code-block">
              {contractSource || "// Contract source unavailable for this saved run."}
            </pre>
          </div>
        </div>
      ) : null}
    </section>
  );
}
