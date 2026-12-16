import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Cpu,
  Download,
  FileCheck2,
  Link2,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { apiGetReport } from "../api.js";
import CodeBlock from "../components/CodeBlock.jsx";
import OnChainReceiptPanel from "../components/OnChainReceiptPanel.jsx";
import { formatDuration, formatTime } from "../utils/format.js";

const VERIFY_CONTRACT = `node -e 'const fs=require("fs"),c=require("crypto");const r=JSON.parse(fs.readFileSync("report.json","utf8"));console.log(c.createHash("sha256").update(r.contractSource,"utf8").digest("hex"))'`;

const VERIFY_REPORT = `node -e 'const fs=require("fs"),c=require("crypto");const r=JSON.parse(fs.readFileSync("report.json","utf8"));const core={attemptsUsed:r.attemptsUsed,breakerTestHash:r.breakerTestHash,contractSha256:r.contractSha256,findingsCount:r.findingsCount,findingsFixedCount:r.findingsFixedCount,hardening:r.hardening,result:r.result,spec:r.spec,testHash:r.testHash};const canonical=JSON.stringify(core);console.log("canonical matches:",canonical===r.reportCanonical);console.log("reportHash:",c.createHash("sha256").update(canonical,"utf8").digest("hex"));console.log("expected:  ",r.reportHash);'`;

const VERIFY_TEST = `node -e 'const fs=require("fs"),c=require("crypto");console.log(c.createHash("sha256").update(fs.readFileSync("test/Generated.test.js")).digest("hex"))'`;

const VERIFY_BREAKER_TEST = `node -e 'const fs=require("fs"),c=require("crypto");console.log(c.createHash("sha256").update(fs.readFileSync("test/Breaker.test.js")).digest("hex"))'`;

function resultBadge(result) {
  if (result === "passed") return "badge-success";
  if (result === "stuck" || result === "interrupted") return "badge-warning";
  return "badge-danger";
}

function hardeningBadge(hardening) {
  if (hardening === "hardened") return "badge-success";
  if (hardening === "no_findings") return "badge-info";
  if (hardening === "unverified_risk") return "badge-warning";
  if (hardening === "unresolved") return "badge-danger";
  return "";
}

function CopyButton({ value, label = "Copy", onToast, className = "btn btn-ghost btn-sm" }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value || "");
      setCopied(true);
      onToast?.("success", "Copied", "Copied to your clipboard.");
    } catch {
      onToast?.("error", "Copy failed", "Your browser blocked clipboard access.");
    }
  }

  return (
    <button type="button" className={className} onClick={handleCopy} disabled={!value}>
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {copied ? "Copied" : label}
    </button>
  );
}

function LoadingReport() {
  return (
    <div className="report-page">
      <section className="report-hero">
        <div className="skeleton skeleton-line" style={{ width: "22%", height: 14 }} />
        <div className="skeleton skeleton-line" style={{ width: "62%", height: 42, marginTop: 14 }} />
        <div className="skeleton skeleton-line" style={{ width: "88%" }} />
        <div className="skeleton skeleton-line" style={{ width: "72%" }} />
        <div className="skeleton skeleton-line" style={{ width: "46%", height: 34, marginTop: 18 }} />
      </section>
      <section className="report-section">
        <div className="skeleton skeleton-line" style={{ width: "30%", height: 20 }} />
        <div className="report-grid">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="skeleton" style={{ height: 84, borderRadius: 12 }} />
          ))}
        </div>
      </section>
      <section className="report-section">
        <div className="skeleton skeleton-line" style={{ width: "24%", height: 20 }} />
        <div className="report-hash-grid">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="skeleton" style={{ height: 96, borderRadius: 12 }} />
          ))}
        </div>
      </section>
    </div>
  );
}

export default function ReportPage({ runId, onToast }) {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [errorStatus, setErrorStatus] = useState(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError("");
    setErrorStatus(null);
    try {
      const data = await apiGetReport(runId);
      setReport(data);
    } catch (err) {
      setReport(null);
      setError(err.message || "Could not load this report.");
      setErrorStatus(err.status || null);
    } finally {
      setLoading(false);
    }
  }, [runId]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  async function copyReportLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      onToast?.("success", "Report link copied", "Share this URL with the report.");
    } catch {
      onToast?.("error", "Copy failed", "Your browser blocked clipboard access.");
    }
  }

  function downloadJson() {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `fixloop-report-${report.runId}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    onToast?.("success", "Report downloaded", `Saved fixloop-report-${report.runId}.json`);
  }

  if (loading) {
    return <LoadingReport />;
  }

  if (error) {
    const notFound = errorStatus === 404;
    return (
      <section className="report-section report-state">
        <div className="empty-state">
          <div className="empty-icon" aria-hidden="true">
            <AlertTriangle size={24} />
          </div>
          <h2 className="empty-title">{notFound ? "Report not found" : "Could not load report"}</h2>
          <p className="empty-text">
            {notFound
              ? "No saved run exists for this id. It may have been removed or the link may be wrong."
              : errorStatus === 409
                ? "This run is still running. Wait for it to finish, then try again."
                : error}
          </p>
          <div className="hero-actions" style={{ marginTop: 8 }}>
            {!notFound ? (
              <button type="button" className="btn btn-primary" onClick={loadReport}>
                <RefreshCw size={15} />
                Retry
              </button>
            ) : null}
            <Link to="/app/history" className="btn btn-ghost">
              <ArrowLeft size={14} />
              Back to history
            </Link>
          </div>
        </div>
      </section>
    );
  }

  if (!report) return null;

  const findingsCount = report.findingsCount ?? report.findings?.length ?? 0;
  const findingsFixedCount =
    report.findingsFixedCount ?? (report.findings || []).filter((finding) => finding.fixed).length;

  return (
    <div className="report-page">
      <div className="report-actions no-print">
        <button type="button" className="btn btn-ghost btn-sm" onClick={copyReportLink}>
          <Link2 size={14} />
          Copy report link
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={downloadJson}>
          <Download size={14} />
          Download JSON
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()}>
          <Printer size={14} />
          Print / Save as PDF
        </button>
      </div>

      <section className="report-hero">
        <div className="section-eyebrow">Proof report</div>
        <h1 className="report-title">Shareable proof report</h1>
        <p className="report-spec">{report.spec}</p>

        <div className="report-badges">
          <span className={`badge ${resultBadge(report.result)}`}>{report.result}</span>
          <span className={`badge ${hardeningBadge(report.hardening)}`}>
            hardening: {report.hardening}
          </span>
          {report.seeded ? <span className="badge badge-accent">seeded</span> : null}
          {report.seeded && report.seedName ? (
            <span className="badge">seed: {report.seedName}</span>
          ) : null}
        </div>

        <div className="report-disclaimer">
          <ShieldAlert size={18} aria-hidden="true" />
          <span>AI-assisted first draft. Not a security audit.</span>
        </div>

        {report.hardening === "unverified_risk" ? (
          <div className="inline-alert is-warning" style={{ marginTop: 14 }}>
            <AlertTriangle size={16} aria-hidden="true" />
            <span>
              Heuristic flagged a possible issue the attack tests did not confirm. Review manually.
            </span>
          </div>
        ) : null}

        <div className="report-meta">
          <span className="hash-pill" title={report.runId}>
            {report.runId}
          </span>
          {report.timestamps?.startedAt ? (
            <span className="badge">
              <Clock size={11} />
              started {formatTime(report.timestamps.startedAt)}
            </span>
          ) : null}
          {report.timestamps?.finishedAt ? (
            <span className="badge">
              <Clock size={11} />
              finished {formatTime(report.timestamps.finishedAt)}
            </span>
          ) : null}
        </div>
      </section>

      <section className="report-section">
        <div className="report-section-head">
          <div>
            <div className="card-kicker">Summary</div>
            <h2>Verdict and run stats</h2>
          </div>
        </div>

        <div className="report-grid">
          <div className="report-metric">
            <div className="metric-label">Result</div>
            <div className="report-metric-value">
              <span className={`badge ${resultBadge(report.result)}`}>{report.result}</span>
            </div>
          </div>
          <div className="report-metric">
            <div className="metric-label">Hardening</div>
            <div className="report-metric-value">
              <span className={`badge ${hardeningBadge(report.hardening)}`}>
                {report.hardening}
              </span>
            </div>
          </div>
          <div className="report-metric">
            <div className="metric-label">Attempts used</div>
            <div className="report-metric-value">{report.attemptsUsed}</div>
          </div>
          <div className="report-metric">
            <div className="metric-label">Total time</div>
            <div className="report-metric-value">{formatDuration(report.totalTimeSeconds)}</div>
          </div>
          <div className="report-metric">
            <div className="metric-label">Findings</div>
            <div className="report-metric-value">
              {findingsCount} found · {findingsFixedCount} fixed
            </div>
          </div>
          <div className="report-metric">
            <div className="metric-label">Breaker rounds</div>
            <div className="report-metric-value">{report.breakerRounds?.length ?? 0}</div>
          </div>
          <div className="report-metric">
            <div className="metric-label">Seeded contract</div>
            <div className="report-metric-value mono">{report.seedName || "no"}</div>
          </div>
          <div className="report-metric">
            <div className="metric-label">Contract SHA-256</div>
            <div className="report-metric-value mono">{report.contractSha256?.slice(0, 16)}…</div>
          </div>
        </div>
      </section>

      <section className="report-section">
        <div className="report-section-head">
          <div>
            <div className="card-kicker">Hashes</div>
            <h2>Locked proofs</h2>
          </div>
        </div>

        <div className="report-hash-grid">
          {[
            { label: "Locked test hash", value: report.testHash, icon: FileCheck2 },
            { label: "Breaker test hash", value: report.breakerTestHash, icon: ShieldCheck },
            { label: "Contract SHA-256", value: report.contractSha256, icon: FileCheck2 },
            { label: "reportHash", value: report.reportHash, icon: ShieldAlert },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.label} className="report-hash-item">
                <div className="report-hash-top">
                  <span className="metric-label">
                    <Icon size={12} />
                    {item.label}
                  </span>
                  <CopyButton value={item.value || ""} onToast={onToast} />
                </div>
                <div className="report-hash-value mono">{item.value || "—"}</div>
              </div>
            );
          })}
        </div>
      </section>

      <OnChainReceiptPanel
        reportHash={report.reportHash}
        contractSha256={report.contractSha256}
        onToast={onToast}
      />

      <section className="report-section">
        <div className="report-section-head">
          <div>
            <div className="card-kicker">Re-locks</div>
            <h2>Test hash history</h2>
          </div>
        </div>

        <div className="report-relock-list">
          {(report.testRelocks || []).length === 0 ? (
            <p className="report-muted">No original-test re-locks recorded.</p>
          ) : (
            report.testRelocks.map((relock, index) => (
              <div key={`test-relock-${index}`} className="report-relock-item">
                <div className="report-relock-title">
                  <span className="badge badge-warning">original tests · regeneration {relock.regeneration}</span>
                  {relock.model ? <span className="badge">{relock.model}</span> : null}
                </div>
                <div className="report-relock-hashes">
                  <div>
                    <div className="metric-label">old hash</div>
                    <div className="mono">{relock.oldHash || "—"}</div>
                  </div>
                  <div>
                    <div className="metric-label">new hash</div>
                    <div className="mono">{relock.newHash || "—"}</div>
                  </div>
                </div>
              </div>
            ))
          )}

          {(report.breakerTestRelocks || []).length === 0 ? (
            <p className="report-muted">No breaker-test re-locks recorded.</p>
          ) : (
            report.breakerTestRelocks.map((relock, index) => (
              <div key={`breaker-relock-${index}`} className="report-relock-item">
                <div className="report-relock-title">
                  <span className="badge badge-warning">breaker tests · regeneration {relock.regeneration}</span>
                  {relock.model ? <span className="badge">{relock.model}</span> : null}
                </div>
                <div className="report-relock-hashes">
                  <div>
                    <div className="metric-label">old hash</div>
                    <div className="mono">{relock.oldHash || "—"}</div>
                  </div>
                  <div>
                    <div className="metric-label">new hash</div>
                    <div className="mono">{relock.newHash || "—"}</div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="report-section">
        <div className="report-section-head">
          <div>
            <div className="card-kicker">Attempts</div>
            <h2>Compile and test attempts</h2>
          </div>
        </div>

        <table className="report-table">
          <thead>
            <tr>
              <th>Attempt</th>
              <th>Contract #</th>
              <th>Compile</th>
              <th>Passed</th>
              <th>Failed</th>
              <th>Classification</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            {(report.attempts || []).map((attempt) => (
              <tr key={`attempt-${attempt.attempt}`}>
                <td data-label="Attempt">{attempt.attempt}</td>
                <td data-label="Contract #">{attempt.contractAttempt ?? "—"}</td>
                <td data-label="Compile">{attempt.compileOk ? "OK" : "FAILED"}</td>
                <td data-label="Passed">{attempt.passed}</td>
                <td data-label="Failed">{attempt.failed}</td>
                <td data-label="Classification">
                  <span
                    className={`badge ${
                      attempt.classification === "pass"
                        ? "badge-success"
                        : attempt.classification === "broken_test"
                          ? "badge-warning"
                          : "badge-danger"
                    }`}
                  >
                    {attempt.classification}
                  </span>
                </td>
                <td data-label="Time">{formatDuration(attempt.timeTakenSeconds)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="report-section">
        <div className="report-section-head">
          <div>
            <div className="card-kicker">Breaker</div>
            <h2>Breaker rounds</h2>
          </div>
        </div>

        {(report.breakerRounds || []).length === 0 ? (
          <p className="report-muted">No breaker rounds recorded.</p>
        ) : (
          <table className="report-table">
            <thead>
              <tr>
                <th>Round</th>
                <th>Compile</th>
                <th>Passed</th>
                <th>Failed</th>
                <th>Findings</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {report.breakerRounds.map((round) => (
                <tr key={`breaker-round-${round.round}`}>
                  <td data-label="Round">{round.round}</td>
                  <td data-label="Compile">{round.compileOk ? "OK" : "FAILED"}</td>
                  <td data-label="Passed">{round.passed}</td>
                  <td data-label="Failed">{round.failed}</td>
                  <td data-label="Findings">{round.findingsCount}</td>
                  <td data-label="Time">{formatDuration(round.timeTakenSeconds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="report-section">
        <div className="report-section-head">
          <div>
            <div className="card-kicker">Findings</div>
            <h2>Breaker findings</h2>
          </div>
        </div>

        {(report.findings || []).length === 0 ? (
          <p className="report-muted">The breaker found no findings for this run.</p>
        ) : (
          <table className="report-table report-findings-table">
            <thead>
              <tr>
                <th>Attack</th>
                <th>Test file</th>
                <th>What happened</th>
                <th>Status</th>
                <th>Rounds</th>
              </tr>
            </thead>
            <tbody>
              {report.findings.map((finding, index) => (
                <tr key={finding.id ?? index}>
                  <td data-label="Attack">
                    <span className="report-finding-attack">{finding.attack}</span>
                  </td>
                  <td data-label="Test file">
                    <span className="hash-pill">{finding.testFile}</span>
                  </td>
                  <td data-label="What happened">{finding.whatHappened}</td>
                  <td data-label="Status">
                    <span className={`badge ${finding.fixed ? "badge-success" : "badge-warning"}`}>
                      {finding.fixed ? "fixed" : "unresolved"}
                    </span>
                  </td>
                  <td data-label="Rounds">
                    round {finding.round ?? "—"}
                    {finding.fixedRound ? ` → fixed in ${finding.fixedRound}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="report-section">
        <div className="report-section-head">
          <div>
            <div className="card-kicker">Heuristic</div>
            <h2>Heuristic findings</h2>
          </div>
          <span className="badge badge-warning">heuristic · not confirmed</span>
        </div>

        <p className="report-muted">
          Static pre-check only — not a full analyzer and not a confirmed attack. Review manually.
        </p>

        {(report.heuristicFindings || []).length === 0 ? (
          <p className="report-muted">No heuristic reentrancy warnings recorded for this run.</p>
        ) : (
          <div className="heuristic-warning-list">
            {report.heuristicFindings.map((warning, index) => {
              const addressed =
                warning.addressed === true || warning.status === "addressed";
              const resolution =
                warning.resolution ||
                (addressed
                  ? "Addressed: the final contract no longer matches this pattern"
                  : "Still flagged: review manually");
              return (
                <div
                  key={warning.id ?? index}
                  className={`finding-card ${addressed ? "is-fixed" : ""}`}
                >
                  <div className="finding-top">
                    <div className="finding-name">{warning.functionName}</div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      <span className="badge badge-warning">heuristic</span>
                      <span
                        className={`badge ${addressed ? "badge-success" : "badge-warning"}`}
                      >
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
        )}
      </section>

      <section className="report-section">
        <div className="report-section-head">
          <div>
            <div className="card-kicker">Models</div>
            <h2>Models used</h2>
          </div>
        </div>

        <div className="report-models">
          <div className="report-model-item">
            <div className="metric-label">
              <Cpu size={12} />
              Requested
            </div>
            <div className="mono">{report.models?.requested || "—"}</div>
          </div>
          <div className="report-model-item">
            <div className="metric-label">
              <Cpu size={12} />
              Resolved
            </div>
            <div className="mono">{report.models?.resolved || "—"}</div>
          </div>
          <div className="report-model-item">
            <div className="metric-label">
              <Cpu size={12} />
              Used during run
            </div>
            <div className="report-model-list">
              {(report.models?.used || []).length === 0 ? (
                <span className="mono">—</span>
              ) : (
                report.models.used.map((model) => (
                  <span key={model} className="badge">
                    {model}
                  </span>
                ))
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="report-section">
        <div className="report-section-head">
          <div>
            <div className="card-kicker">Contract</div>
            <h2>Final contract source</h2>
          </div>
          <CopyButton
            value={report.contractSource || ""}
            label="Copy source"
            onToast={onToast}
          />
        </div>

        <div className="code-panel">
          <div className="code-panel-header">
            <div className="code-panel-title">
              <FileCheck2 size={14} />
              contracts/Generated.sol
            </div>
            <span className="hash-pill" title={report.contractSha256}>
              sha256 {report.contractSha256?.slice(0, 12)}…
            </span>
          </div>
          <pre className="code-block">{report.contractSource || "// Contract source unavailable."}</pre>
        </div>
      </section>

      <section className="report-section">
        <div className="report-section-head">
          <div>
            <div className="card-kicker">Verify</div>
            <h2>How to verify</h2>
          </div>
        </div>

        <p className="report-muted">
          The report contains the exact canonical string in <code>reportCanonical</code>. The{" "}
          <code>reportHash</code> is SHA-256 over that string. Only these core fields are included,
          with object keys sorted alphabetically at every level and no whitespace:
        </p>
        <div className="report-canonical-fields">
          {(report.reportCanonicalFields || []).map((field) => (
            <span key={field} className="hash-pill">
              {field}
            </span>
          ))}
        </div>

        <ol className="docs-list report-verify-list">
          <li>
            Download the report JSON and save it as <code>report.json</code> in the project root.
          </li>
          <li>
            Recompute the contract SHA-256 from <code>contractSource</code> and compare it to{" "}
            <code>contractSha256</code>:
            <CodeBlock title="verify contractSha256 · Git Bash / Node" language="bash" code={VERIFY_CONTRACT} />
          </li>
          <li>
            Recompute the canonical JSON and <code>reportHash</code>. The core object keys are
            inserted in alphabetical order, so <code>JSON.stringify(core)</code> produces the
            canonical string with no whitespace:
            <CodeBlock title="verify reportCanonical + reportHash · Git Bash / Node" language="bash" code={VERIFY_REPORT} />
            <div className="report-muted">Expected canonical string:</div>
            <CodeBlock title="reportCanonical" language="json" code={report.reportCanonical} />
          </li>
          <li>
            If you have the exact locked test files from the run, recompute their SHA-256 and compare
            to <code>testHash</code> and <code>breakerTestHash</code>:
            <CodeBlock title="verify locked test hash" language="bash" code={VERIFY_TEST} />
            <CodeBlock title="verify breaker test hash" language="bash" code={VERIFY_BREAKER_TEST} />
            <p>
              The working files may have changed after the run; the hashes identify the exact files
              that were locked for this report.
            </p>
          </li>
        </ol>
      </section>

      <div className="report-footer-note">
        <ShieldAlert size={15} aria-hidden="true" />
        AI-assisted first draft. Not a security audit.
      </div>
    </div>
  );
}
