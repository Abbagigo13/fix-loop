import { useState } from "react";
import { Contract, JsonRpcProvider } from "ethers";
import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  ARC_TESTNET,
  REGISTRY_ABI,
  REGISTRY_ADDRESS,
  explorerAddressUrl,
  normalizeBytes32Hex,
} from "../config/arc.js";

function formatTimestamp(timestamp) {
  if (!timestamp) return "—";
  const date = new Date(Number(timestamp) * 1000);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toISOString();
}

export default function VerifyPage() {
  const [input, setInput] = useState("");
  const [receipt, setReceipt] = useState(null);
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");
  const [lastQuery, setLastQuery] = useState("");

  async function lookup(value = input) {
    setError("");
    setReceipt(null);

    const raw = String(value || "").trim();
    if (!raw) {
      setStatus("error");
      setError("Paste a reportHash first.");
      return;
    }

    let reportHashBytes;
    try {
      reportHashBytes = normalizeBytes32Hex(raw);
    } catch (validationError) {
      setStatus("error");
      setError(validationError.message);
      return;
    }

    setLastQuery(reportHashBytes);
    setStatus("loading");
    try {
      const provider = new JsonRpcProvider(ARC_TESTNET.rpcUrl);
      const contract = new Contract(REGISTRY_ADDRESS, REGISTRY_ABI, provider);
      const result = await contract.getReceipt(reportHashBytes);
      if (!result.exists) {
        setStatus("empty");
        return;
      }
      setReceipt({
        publisher: result.publisher,
        timestamp: Number(result.timestamp),
        contractHash: result.contractHash,
        reportHash: reportHashBytes,
      });
      setStatus("found");
    } catch {
      setStatus("error");
      setError("Could not read from the registry. Check the Arc Testnet RPC and try again.");
    }
  }

  return (
    <div className="report-page verify-page">
      <header className="page-header reveal" style={{ "--delay": "0ms" }}>
        <div>
          <div className="eyebrow">FixLoop / Verify</div>
          <h1 className="page-title">Verify on-chain receipt</h1>
          <p className="page-subtitle">
            Paste a reportHash to read the receipt from FixLoopRegistry on Arc Testnet. No wallet
            needed.
          </p>
        </div>
      </header>

      <section className="report-section">
        <div className="report-section-head">
          <div>
            <div className="card-kicker">Read-only lookup</div>
            <h2>Look up a reportHash</h2>
          </div>
          <span className="badge">
            <ShieldCheck size={12} />
            Arc Testnet · {ARC_TESTNET.chainId}
          </span>
        </div>

        {!REGISTRY_ADDRESS ? (
          <div className="inline-alert is-warning">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>Registry not deployed yet.</span>
          </div>
        ) : (
          <>
            <div className="verify-form">
              <input
                className="verify-input mono"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") lookup();
                }}
                placeholder="0x… or 64 hex characters"
                spellCheck="false"
                aria-label="Report hash"
              />
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => lookup()}
                disabled={status === "loading"}
              >
                {status === "loading" ? (
                  <Loader2 size={15} className="spin" />
                ) : (
                  <Search size={15} />
                )}
                {status === "loading" ? "Looking up..." : "Look up receipt"}
              </button>
            </div>

            {status === "loading" ? (
              <div className="inline-alert is-info">
                <Loader2 size={16} className="spin" aria-hidden="true" />
                <span>Reading receipt from FixLoopRegistry on Arc Testnet...</span>
              </div>
            ) : null}

            {status === "empty" ? (
              <div className="verify-state">
                <div className="empty-icon" aria-hidden="true">
                  <Search size={22} />
                </div>
                <h3>No receipt found</h3>
                <p>
                  No receipt has been published for this reportHash on Arc Testnet. Check the hash
                  and try again.
                </p>
                <div className="hash-pill">{lastQuery}</div>
              </div>
            ) : null}

            {status === "error" ? (
              <div className="verify-state">
                <div className="empty-icon" aria-hidden="true">
                  <AlertTriangle size={22} />
                </div>
                <h3>Lookup failed</h3>
                <p>{error}</p>
                <div className="hero-actions" style={{ marginTop: 4 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => lookup(lastQuery || input)}
                  >
                    <RefreshCw size={14} />
                    Retry
                  </button>
                </div>
              </div>
            ) : null}

            {status === "found" && receipt ? (
              <div className="onchain-receipt-card">
                <div className="onchain-receipt-head">
                  <div>
                    <ShieldCheck size={17} aria-hidden="true" />
                    <strong>Receipt found</strong>
                  </div>
                  <span className="badge badge-success">published on-chain</span>
                </div>
                <div className="report-grid onchain-grid">
                  <div className="report-metric">
                    <div className="metric-label">Publisher</div>
                    <div className="report-metric-value mono">{receipt.publisher}</div>
                  </div>
                  <div className="report-metric">
                    <div className="metric-label">Block timestamp</div>
                    <div className="report-metric-value">{formatTimestamp(receipt.timestamp)}</div>
                  </div>
                  <div className="report-metric">
                    <div className="metric-label">Contract hash</div>
                    <div className="report-metric-value mono">{receipt.contractHash}</div>
                  </div>
                  <div className="report-metric">
                    <div className="metric-label">Report hash</div>
                    <div className="report-metric-value mono">{receipt.reportHash}</div>
                  </div>
                </div>
                <div className="report-link-row" style={{ marginTop: 14 }}>
                  <a
                    className="btn btn-secondary btn-sm"
                    href={explorerAddressUrl(REGISTRY_ADDRESS)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View registry on explorer
                    <ExternalLink size={13} />
                  </a>
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
