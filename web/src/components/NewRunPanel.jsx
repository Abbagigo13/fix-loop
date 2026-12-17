import { AlertTriangle, Bug, Loader2, Play, Sparkles } from "lucide-react";
import { DEMO_SPEC, EXAMPLE_SPECS } from "../api.js";

const MAX_LENGTH = 1500;

export default function NewRunPanel({
  spec,
  onSpecChange,
  onStartRun,
  onDemoRun,
  activeRunRunning,
  runsDisabled,
  formError,
}) {
  const length = spec.length;
  const nearLimit = length > MAX_LENGTH * 0.9;
  const counterClass = length > MAX_LENGTH ? "is-over" : nearLimit ? "is-near" : "";
  const canRun = spec.trim().length > 0 && !activeRunRunning && !runsDisabled;

  return (
    <section className="card card-pad hover-lift reveal" style={{ "--delay": "80ms" }}>
      <div className="card-header">
        <div>
          <div className="card-kicker">New run</div>
          <h2 className="card-title">Describe the contract</h2>
          <p className="card-note">
            Plain English in. Locked tests, a Solidity draft, and a breaker pass out.
          </p>
        </div>
        <Sparkles size={18} color="var(--accent-2)" aria-hidden="true" />
      </div>

      <label className="field-label" htmlFor="spec-input">
        <span>Contract spec</span>
        <span className={`counter ${counterClass}`}>
          {length}/{MAX_LENGTH}
        </span>
      </label>

      <textarea
        id="spec-input"
        className="spec-textarea"
        value={spec}
        maxLength={MAX_LENGTH}
        onChange={(event) => onSpecChange(event.target.value)}
        placeholder="A simple escrow: a buyer deposits ETH for a seller, the buyer can release funds to the seller, and the seller cannot withdraw before release."
        spellCheck="false"
      />

      <div className="chips" aria-label="Example specs">
        {EXAMPLE_SPECS.map((example) => (
          <button
            key={example.label}
            type="button"
            className="chip"
            onClick={() => onSpecChange(example.spec)}
          >
            {example.label}
          </button>
        ))}
      </div>

      <div className="button-row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={!canRun}
          onClick={() => onStartRun(spec)}
        >
          {activeRunRunning ? <Loader2 size={16} className="spin" /> : <Play size={16} />}
          Run FixLoop
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={activeRunRunning || runsDisabled}
          onClick={onDemoRun}
          title={`Runs the fixed demo spec with the seed contract examples/VulnerableVault.sol`}
        >
          <Bug size={16} />
          Run the vulnerable-vault demo
        </button>
      </div>

      {activeRunRunning ? (
        <div className="inline-alert is-info">
          <Loader2 size={16} className="spin" aria-hidden="true" />
          <span>A run is in progress. Only one run can execute at a time.</span>
        </div>
      ) : null}

      {formError ? (
        <div className="inline-alert" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{formError}</span>
        </div>
      ) : null}

      <p className="card-note" style={{ marginTop: 16 }}>
        Demo spec: {DEMO_SPEC}
      </p>
    </section>
  );
}
