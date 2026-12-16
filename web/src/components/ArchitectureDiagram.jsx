export default function ArchitectureDiagram({ dark = false }) {
  return (
    <div className={`arch-diagram ${dark ? "is-dark" : ""}`}>
      <svg
        viewBox="0 0 980 360"
        role="img"
        aria-label="Architecture diagram: Browser dashboard connects to the Express API with SSE events, which runs the FixLoop engine, which uses Hardhat for compile and test and Fireworks models via Nexus."
      >
        <defs>
          <marker
            id="arch-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" className="arch-arrow-head" />
          </marker>
        </defs>

        <rect x="40" y="40" width="220" height="84" rx="16" className="arch-box" />
        <text x="60" y="72" className="arch-title">
          Browser dashboard
        </text>
        <text x="60" y="96" className="arch-sub">
          React + Vite · /app
        </text>

        <rect x="380" y="40" width="220" height="84" rx="16" className="arch-box arch-box-accent" />
        <text x="400" y="72" className="arch-title">
          Express API
        </text>
        <text x="400" y="96" className="arch-sub">
          SSE events · port 8787
        </text>

        <rect x="380" y="210" width="220" height="90" rx="16" className="arch-box arch-box-accent" />
        <text x="400" y="244" className="arch-title">
          FixLoop engine
        </text>
        <text x="400" y="268" className="arch-sub">
          locked tests · loop · breaker
        </text>

        <rect x="40" y="210" width="220" height="90" rx="16" className="arch-box" />
        <text x="60" y="244" className="arch-title">
          Hardhat
        </text>
        <text x="60" y="268" className="arch-sub">
          compile + test
        </text>

        <rect x="720" y="210" width="220" height="90" rx="16" className="arch-box" />
        <text x="740" y="244" className="arch-title">
          Fireworks via Nexus
        </text>
        <text x="740" y="268" className="arch-sub">
          open-weight models
        </text>

        <line x1="260" y1="68" x2="372" y2="68" className="arch-line" markerEnd="url(#arch-arrow)" />
        <text x="270" y="58" className="arch-label">
          POST /api/runs
        </text>

        <line
          x1="380"
          y1="96"
          x2="268"
          y2="96"
          className="arch-line arch-line-dashed"
          markerEnd="url(#arch-arrow)"
        />
        <text x="280" y="114" className="arch-label">
          SSE events
        </text>

        <line x1="490" y1="124" x2="490" y2="202" className="arch-line" markerEnd="url(#arch-arrow)" />
        <text x="504" y="168" className="arch-label">
          runFixLoop()
        </text>

        <line x1="380" y1="255" x2="268" y2="255" className="arch-line" markerEnd="url(#arch-arrow)" />
        <text x="276" y="243" className="arch-label">
          compile + test
        </text>

        <line x1="600" y1="255" x2="712" y2="255" className="arch-line" markerEnd="url(#arch-arrow)" />
        <text x="616" y="243" className="arch-label">
          generate + fix
        </text>
      </svg>
    </div>
  );
}
