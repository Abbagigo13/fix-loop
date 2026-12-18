import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, List } from "lucide-react";
import SiteNav from "../components/SiteNav.jsx";
import SiteFooter from "../components/SiteFooter.jsx";
import ArchitectureDiagram from "../components/ArchitectureDiagram.jsx";
import CodeBlock from "../components/CodeBlock.jsx";
import { FAQ_ITEMS } from "../content/faq.js";
import { usePageMeta } from "../utils/usePageMeta.js";

const SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "how-it-works", label: "How it works" },
  { id: "features", label: "Features" },
  { id: "architecture", label: "Architecture" },
  { id: "getting-started", label: "Getting started" },
  { id: "using-the-dashboard", label: "Using the dashboard" },
  { id: "api-reference", label: "API reference" },
  { id: "configuration", label: "Configuration" },
  { id: "security-and-limits", label: "Security and limits" },
  { id: "faq", label: "FAQ" },
];

const CURL_START = `curl -X POST "$ORIGIN/api/runs" \\
  -H "Content-Type: application/json" \\
  -d '{"spec":"A simple escrow: a buyer deposits ETH for a seller, the buyer can release funds to the seller, and the seller cannot withdraw before release."}'`;

const CURL_DEMO = `curl -X POST "$ORIGIN/api/runs" \\
  -H "Content-Type: application/json" \\
  -d '{"spec":"A vault where users deposit ETH and can withdraw only their own balance, never more than they deposited, and other users'\\'' funds can never be taken.","demo":"vulnerable-vault"}'`;

const CURL_LIST = `curl "$ORIGIN/api/runs"`;

const CURL_RECORD = `curl "$ORIGIN/api/runs/<run-id>"`;

const CURL_REPORT = `curl "$ORIGIN/api/runs/<run-id>/report"`;

const CURL_EVENTS = `curl -N "$ORIGIN/api/runs/<run-id>/events"`;

const EVENT_TYPES = [
  {
    name: "run_started",
    fields:
      "spec, seeded, seedFile, contractName, model, requestedModel, modelSource, maxAttempts, maxTestRegenerations, startedAt",
  },
  {
    name: "tests_generated",
    fields: "hash, testFile, model, regeneration",
  },
  {
    name: "contract_generated",
    fields:
      "file, model, requestedModel, reason (seed | initial | repair | breaker_fix), attempt, round (breaker_fix), seeded + source (seed)",
  },
  {
    name: "attempt_started",
    fields: "attempt, testHash, model",
  },
  {
    name: "attempt_result",
    fields:
      "attempt, contractAttempt, countedAsContractAttempt, maxAttempts, compileOk, passed, failed, success, classification (pass | broken_test | contract_failure), stuck, timeTakenMs, timeTakenSeconds, error, model, requestedModel",
  },
  {
    name: "tests_relocked",
    fields:
      "regeneration, maxTestRegenerations, oldHash, newHash, testFile, model, requestedModel, error, timeTakenMs, timeTakenSeconds",
  },
  {
    name: "breaker_started",
    fields:
      "maxRounds, maxTestRegenerations, testFile, model, heuristicWarnings (heuristic pre-check warnings)",
  },
  {
    name: "breaker_tests_generated",
    fields:
      "hash, testFile, model, regeneration; on re-lock also oldHash, relocked, reason, maxTestRegenerations, requestedModel, error, timeTakenMs, timeTakenSeconds",
  },
  {
    name: "breaker_result",
    fields:
      "round, maxRounds, findings, passed, failed, compileOk, success, timeTakenMs, timeTakenSeconds, error, model",
  },
  {
    name: "finding_detected",
    fields:
      "findingId, attack, source, whatHappened, error, round, classification, model",
  },
  {
    name: "finding_fixed",
    fields: "findingId, attack, source, round, detectedRound, model",
  },
  {
    name: "breaker_finished",
    fields:
      "status (hardened | unresolved | no_findings | unverified_risk), rounds, maxRounds, findings, fixedFindings, unresolvedFindings, heuristicWarnings, message, model",
  },
  {
    name: "run_finished",
    fields:
      "result (passed | failed | stuck), status, message, hardening, testHash, contractSource, attemptsUsed, maxAttempts, totalTimeMs, totalTimeSeconds, model, requestedModel, logFile; error path also includes error",
  },
];

const SSE_EXAMPLE = `event: attempt_result
data: {"type":"attempt_result","attempt":1,"contractAttempt":1,"countedAsContractAttempt":true,"maxAttempts":6,"compileOk":true,"passed":5,"failed":0,"success":true,"classification":"pass","stuck":false,"timeTakenMs":4770,"timeTakenSeconds":4.77,"error":"","model":"deepseek-v4p1-flash-1214-ultrafast","requestedModel":"nexus","runId":"2026-12-15T20-49-23-468Z","timestamp":"2026-12-15T20:49:36.612Z"}`;

const ENV_EXAMPLE = `FIREWORKS_API_KEY=your_fireworks_api_key_here
FIXLOOP_MODEL=nexus
ARC_RPC_URL=
DEPLOYER_PRIVATE_KEY=`;

const WEB_ENV_EXAMPLE = `VITE_REGISTRY_ADDRESS=0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB`;

function DocsSection({ id, eyebrow, title, children }) {
  return (
    <section id={id} className="docs-section">
      <div className="section-eyebrow">{eyebrow}</div>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export default function DocsPage() {
  usePageMeta(
    "Docs — FixLoop",
    "Documentation for FixLoop: how it works, API reference, configuration, security and limits."
  );

  const [activeId, setActiveId] = useState(SECTIONS[0].id);
  const [tocOpen, setTocOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      let current = SECTIONS[0].id;
      for (const section of SECTIONS) {
        const element = document.getElementById(section.id);
        if (element && element.getBoundingClientRect().top <= 140) {
          current = section.id;
        }
      }
      setActiveId(current);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div className="docs-page">
      <SiteNav />

      <main className="docs-shell">
        <header className="docs-hero">
          <div className="section-eyebrow">Documentation</div>
          <h1>FixLoop docs</h1>
          <p>
            How the engine works, how to run it locally, the real HTTP and SSE API, and the limits
            you should know before trusting a generated contract.
          </p>
        </header>

        <div className="docs-layout">
          <aside className={`docs-toc ${tocOpen ? "is-open" : ""}`}>
            <button
              type="button"
              className="docs-toc-toggle"
              aria-expanded={tocOpen}
              onClick={() => setTocOpen((value) => !value)}
            >
              <span>
                <List size={15} />
                On this page
              </span>
              <ChevronDown size={16} />
            </button>
            <div className="docs-toc-label mono">ON THIS PAGE</div>
            <nav className="docs-toc-list" aria-label="On this page">
              {SECTIONS.map((section) => (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  className={activeId === section.id ? "is-active" : ""}
                  onClick={() => setTocOpen(false)}
                >
                  {section.label}
                </a>
              ))}
            </nav>
          </aside>

          <div className="docs-content">
            <DocsSection id="overview" eyebrow="Overview" title="What FixLoop is">
              <p>
                FixLoop turns a plain-English contract spec into a locked test suite, a Solidity
                contract, and a breaker pass. It runs locally or can be hosted as one Express
                service that serves the built web app and API on the same origin. The dashboard at{" "}
                <Link to="/app">/app</Link> streams Server-Sent Events from the engine.
              </p>
              <p>
                It is an AI-assisted first draft, not a security audit. The engine keeps proof of
                what happened in each run: test hashes, attempts, breaker findings, and the final
                contract source.
              </p>
              <div className="docs-callout">
                <strong>Not an audit.</strong> FixLoop cannot prove a contract is safe. A
                professional audit is still needed for anything holding real funds.
              </div>
            </DocsSection>

            <DocsSection id="how-it-works" eyebrow="How it works" title="Locked tests, loop, breaker">
              <p>
                Every run has two phases. The first phase generates a contract that passes the
                original tests. The second phase attacks the passing contract and fixes real
                findings.
              </p>
              <h3>Main loop</h3>
              <ol className="docs-list">
                <li>
                  A model writes <code>test/Generated.test.js</code> from the spec. The engine hashes
                  the file and locks it.
                </li>
                <li>
                  The engine writes <code>contracts/Generated.sol</code> from the locked tests, unless
                  the run was started with the server-side vulnerable-vault demo seed.
                </li>
                <li>
                  Up to 6 contract attempts: compile, then run only the locked tests. On failure, the
                  contract and exact error output go back to the model for a corrected contract.
                </li>
                <li>
                  If the failure is a <code>TypeError</code>, <code>ReferenceError</code>, or{" "}
                  <code>SyntaxError</code> originating in test code, it is classified as{" "}
                  <code>broken_test</code>. The engine regenerates tests with the error fed back,
                  computes a new hash, and re-locks, up to 2 times per run. Regenerations are not
                  counted as contract attempts.
                </li>
                <li>
                  If the same normalized error output appears on two attempts in a row, the loop stops
                  early as <code>stuck</code>. Otherwise it stops on the first fully passing attempt
                  or after 6 attempts.
                </li>
              </ol>
              <h3>Breaker phase</h3>
              <ol className="docs-list">
                <li>
                  Before model-written attacks, a small deterministic heuristic scans the contract
                  for a function that makes an external call before updating state without a detected
                  reentrancy guard. It is a heuristic, not a full analyzer.
                </li>
                <li>
                  After the main loop passes, a model writes <code>test/Breaker.test.js</code> from
                  the spec and the current contract. The file is hashed and locked the same way, with
                  up to 2 broken-test regenerations. If the heuristic flagged a function, the prompt
                  names it and requires an attacker-contract test that re-enters it.
                </li>
                <li>
                  The engine runs the original locked tests and the breaker tests together.
                  Assertion failures and unexpected reverts are real findings; test-code errors are
                  broken tests.
                </li>
                <li>
                  If there are real findings, the contract and failing output go back to the model.
                  The fix must pass both locked test files. There are at most 3 breaker rounds.
                </li>
                <li>
                  The breaker finishes as <code>hardened</code>, <code>no_findings</code>,{" "}
                  <code>unverified_risk</code>, or <code>unresolved</code>. If the heuristic flagged
                  a risk and a breaker round reports 0 findings, the engine regenerates the breaker
                  tests once with a stricter prompt naming the flagged function. If the stricter
                  tests still find nothing, hardening is <code>unverified_risk</code> instead of{" "}
                  <code>no_findings</code>: “Heuristic flagged a possible issue the attack tests did
                  not confirm. Review manually.”
                </li>
                <li>
                  Every finding records the attack name, what happened, whether it was fixed, and the
                  round number. Heuristic warnings are recorded separately as unconfirmed
                  heuristic findings in the run log and proof report. After the breaker phase ends,
                  the final contract is re-scanned and each earlier warning keeps its original text
                  and is marked Addressed or Still flagged.
                </li>
              </ol>
            </DocsSection>

            <DocsSection id="features" eyebrow="Features" title="What the dashboard exposes">
              <ul className="docs-list">
                <li>
                  <strong>Locked tests:</strong> SHA-256 hash verified before every compile/test
                  attempt.
                </li>
                <li>
                  <strong>Broken-test detection and re-locking:</strong> test-code errors are
                  regenerated and re-locked with old and new hashes.
                </li>
                <li>
                  <strong>Breaker pass:</strong> access control, wrong order, duplicate calls, zero
                  and extreme values, timing edges, reentrancy via a malicious receiver contract,
                  and funds stuck or drained.
                </li>
                <li>
                  <strong>Live run timeline:</strong> SSE events for tests, contracts, attempts,
                  re-locks, breaker rounds, findings, and the final result.
                </li>
                <li>
                  <strong>Run history:</strong> saved runs under <code>runs/</code>, reopenable from
                  the dashboard.
                </li>
                <li>
                  <strong>Proof report:</strong> status, hardening, attempts, time, test hash, and
                  contract source with a copy button.
                </li>
                <li>
                  <strong>Open-weight models through Nexus:</strong> configured with{" "}
                  <code>FIXLOOP_MODEL</code> or the <code>nexus</code> fallback.
                </li>
              </ul>
            </DocsSection>

            <DocsSection id="architecture" eyebrow="Architecture" title="Small, local, inspectable">
              <p>
                The browser dashboard calls the Express API. The API starts the FixLoop engine and
                streams events over SSE. The engine shells out to Hardhat for compilation and tests,
                and calls Fireworks models through Nexus.
              </p>
              <ArchitectureDiagram dark />
              <ul className="docs-list">
                <li>The Fireworks API key is read on the server from <code>.env</code> and never leaves the server.</li>
                <li>Only one run can execute at a time; a second start returns HTTP 409.</li>
                <li>
                  Every run is saved as JSON at <code>runs/&lt;runId&gt;.json</code>, including
                  events, attempts, findings, hashes, and the final contract source.
                </li>
              </ul>
            </DocsSection>

            <DocsSection id="getting-started" eyebrow="Getting started" title="Run it on Windows with Git Bash">
              <ol className="docs-list">
                <li>
                  Install Node.js 24 and Git for Windows. Check them in Git Bash:
                  <CodeBlock language="bash" code={`node --version\nnpm --version`} />
                </li>
                <li>
                  Clone the repository and enter the folder:
                  <CodeBlock language="bash" code={`git clone <your-repo-url> fixloop\ncd fixloop`} />
                </li>
                <li>
                  Install dependencies for both the root project and the web app:
                  <CodeBlock language="bash" code={`npm install\nnpm install --prefix web`} />
                  <p>
                    The root install covers the engine, Express server, and Hardhat. The{" "}
                    <code>--prefix web</code> install covers Vite, React, React Router, and
                    lucide-react.
                  </p>
                </li>
                <li>
                  Create <code>.env</code> in the project root:
                  <CodeBlock language="dotenv" code={ENV_EXAMPLE} />
                  <p>
                    <code>FIREWORKS_API_KEY</code> is required. <code>FIXLOOP_MODEL</code> is
                    optional; if omitted, the engine falls back to <code>nexus</code>.{" "}
                    <code>ARC_RPC_URL</code> and <code>DEPLOYER_PRIVATE_KEY</code> are only needed to
                    deploy <code>FixLoopRegistry</code>; use a throwaway test wallet and never commit
                    it. Never commit <code>.env</code>; it is already listed in{" "}
                    <code>.gitignore</code>. <code>.env.example</code> contains placeholders only.
                  </p>
                </li>
                <li>
                  To enable the on-chain receipt UI, create <code>web/.env</code> (exactly at{" "}
                  <code>web/.env</code>, not the root <code>.env</code>):
                  <CodeBlock language="dotenv" code={WEB_ENV_EXAMPLE} />
                  <p>
                    Vite loads environment files from <code>web/</code>.{" "}
                    <code>web/.env.example</code> contains an empty placeholder. Never commit{" "}
                    <code>web/.env</code>.
                  </p>
                </li>
                <li>
                  Start the backend in one Git Bash terminal:
                  <CodeBlock language="bash" code={`npm run server`} />
                  <p>It listens on port 8787 by default; in production the same server also serves the built web app.</p>
                </li>
                <li>
                  Start the frontend in a second Git Bash terminal:
                  <CodeBlock language="bash" code={`npm run web`} />
                  <p>Vite serves the app on port 5173.</p>
                </li>
                <li>
                  Open the local Vite URL shown in the terminal. The landing page is at <code>/</code>, the
                  dashboard at <code>/app</code>, and these docs at <code>/docs</code>.
                </li>
              </ol>
              <p>
                Useful extra commands: <code>npm run web:build</code> builds the production frontend,{" "}
                <code>npm run compile</code> compiles Solidity, and <code>npm test</code> runs the
                Hardhat test suite.
              </p>
            </DocsSection>

            <DocsSection id="using-the-dashboard" eyebrow="Using the dashboard" title="Runs, timeline, history">
              <h3>New run</h3>
              <ul className="docs-list">
                <li>
                  The spec textarea accepts up to 1,500 characters and shows a live counter. Three
                  example chips fill it with the escrow, vesting, or vulnerable-vault spec.
                </li>
                <li>
                  <strong>Run FixLoop</strong> posts <code>{`{ spec }`}</code> to{" "}
                  <code>POST /api/runs</code>.
                </li>
                <li>
                  <strong>Run the vulnerable-vault demo</strong> posts{" "}
                  <code>{`{ spec, demo: "vulnerable-vault" }`}</code>. The server maps the fixed demo
                  id to <code>examples/VulnerableVault.sol</code>; the client never sends a file
                  path.
                </li>
              </ul>
              <h3>Live run view</h3>
              <p>
                The browser opens an <code>EventSource</code> to{" "}
                <code>GET /api/runs/:id/events</code>. The timeline shows locked tests, generated
                contract, each attempt with pass/fail counts, classification and time, re-locked
                tests, breaker rounds, findings, and the final result. The active step pulses and a
                timer runs until <code>run_finished</code>.
              </p>
              <h3>Result card</h3>
              <p>
                Shows the result badge (<code>passed</code>, <code>failed</code>, or{" "}
                <code>stuck</code>), hardening badge (<code>hardened</code>,{" "}
                <code>no_findings</code>, <code>unverified_risk</code>, <code>unresolved</code>),
                attempts used, total time, test hash, model, and contract source with a copy button.
                Heuristic findings keep their original warning text and are marked Addressed or Still
                flagged after the final contract re-scan. It always shows: “AI-assisted first draft.
                Not a security audit.”
              </p>
              <h3>On-chain receipt</h3>
              <p>
                <code>FixLoopRegistry</code> is deployed on Arc Testnet (chain ID 5042002) at{" "}
                <code>0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB</code>. The proof report page has a
                Publish button that discovers wallets via EIP-6963 and uses the user's own wallet.
                The server never holds a wallet key, and a receipt cannot be overwritten.{" "}
                <Link to="/app/verify">/app/verify</Link> looks up any <code>reportHash</code>{" "}
                read-only with no wallet. A receipt only proves that the exact report hash existed
                at that time from that wallet; it does not prove the contract is safe.
              </p>
              <h3>History and saved runs</h3>
              <p>
                <Link to="/app/history">/app/history</Link> lists saved runs from{" "}
                <code>GET /api/runs</code>. Click a card to open{" "}
                <code>/app/runs/:id</code>. Saved runs use the recorded event order, and stale logs
                marked <code>running</code> that are not the active run and have no{" "}
                <code>run_finished</code> event are shown as <strong>Interrupted</strong>.
              </p>
              <h3>Server status and errors</h3>
              <p>
                The sidebar status chip polls <code>GET /api/runs</code> every 15 seconds. If the
                server is offline, the dashboard shows an error banner with a Retry button. A 409
                “run already in progress” response is shown in-app as a toast and inline message; the
                UI never uses browser <code>alert()</code>.
              </p>
            </DocsSection>

            <DocsSection id="api-reference" eyebrow="API reference" title="Real endpoints from server/server.js">
              <p>
                Base URL: same origin in production (Express serves the built web app and API) or port
                8787 in development. The curl examples use an <code>ORIGIN</code> variable; set it to
                the server origin shown by the server. CORS allows <code>ALLOWED_ORIGIN</code>{" "}
                when set; otherwise same-origin and the local Vite dev origin on port 5173 for development.
                JSON bodies are limited to 16 KB. There is no authentication; hosted mode relies on
                abuse limits and is not attack-proof. The Fireworks key stays on the server. Rate
                limits apply per IP: 120 requests per minute globally and 10{" "}
                <code>POST /api/runs</code> requests per minute.
              </p>

              <h3>GET /api/health</h3>
              <p>
                Returns <code>{`{ ok, version, runsEnabled }`}</code> and never any secret.
              </p>

              <h3>POST /api/runs</h3>
              <p>
                Starts a run. Body: <code>{`{ "spec": "..." }`}</code> or{" "}
                <code>{`{ "spec": "...", "demo": "vulnerable-vault" }`}</code>. The spec must be a
                non-empty string of at most 1,500 characters. Specs containing obvious
                instruction-injection or exfiltration content are rejected. The only valid demo id
                is <code>vulnerable-vault</code>, mapped by the server to{" "}
                <code>examples/VulnerableVault.sol</code>.
              </p>
              <CodeBlock title="curl · start a run" language="bash" code={CURL_START} />
              <CodeBlock title="curl · start the vulnerable-vault demo" language="bash" code={CURL_DEMO} />
              <p>
                Returns HTTP 201 with <code>{`{ "id": "<run-id>" }`}</code>. Errors: HTTP 400 for an
                empty or too-long spec, an unknown demo id, an injection-like spec, or any
                client-supplied path field (<code>seedContract</code>, <code>seed</code>,{" "}
                <code>seedFile</code>, <code>path</code>, <code>file</code>,{" "}
                <code>contractPath</code>); HTTP 409 if a run is active; HTTP 429 when a per-IP
                hourly limit (<code>MAX_CUSTOM_RUNS_PER_IP_PER_HOUR</code> default 3,{" "}
                <code>MAX_DEMO_RUNS_PER_IP_PER_HOUR</code> default 6) or the global{" "}
                <code>DAILY_RUN_CAP</code> (default 60) is reached; HTTP 503 when{" "}
                <code>RUNS_ENABLED=false</code>.
              </p>

              <h3>GET /api/runs</h3>
              <p>
                Lists saved runs newest first as <code>{`[{ id, spec, result, attempts, time }]`}</code>
                . <code>attempts</code> is the number of counted contract attempts and <code>time</code>{" "}
                is seconds. A saved log with status <code>running</code>, no{" "}
                <code>run_finished</code> event, and no active run is reported as{" "}
                <code>interrupted</code>.
              </p>
              <CodeBlock title="curl · list runs" language="bash" code={CURL_LIST} />

              <h3>GET /api/runs/:id</h3>
              <p>
                Returns the saved JSON run record. Invalid ids return 400; unknown ids return 404.
                The record includes <code>runId</code>, <code>spec</code>, <code>seeded</code>,{" "}
                <code>seedFile</code>, <code>contractName</code>, <code>model</code>,{" "}
                <code>requestedModel</code>, <code>maxAttempts</code>,{" "}
                <code>maxTestRegenerations</code>, <code>testFile</code>,{" "}
                <code>initialTestHash</code>, <code>testHash</code>, <code>contractFile</code>,{" "}
                <code>contractSource</code>, <code>status</code>, <code>result</code>,{" "}
                <code>hardening</code>, <code>attemptsUsed</code>, <code>totalTimeMs</code>,{" "}
                <code>totalTimeSeconds</code>, <code>tests_regenerated</code>, <code>attempts</code>,{" "}
                <code>breaker</code>, and <code>events</code>.
              </p>
              <CodeBlock title="curl · saved run record" language="bash" code={CURL_RECORD} />

              <h3>GET /api/runs/:id/report</h3>
              <p>
                Returns a normalized shareable proof report built from the saved run. Unknown ids
                return 404; a run that is still active returns 409. The report includes the run id,
                spec, seeded flag and seed file name only, timestamps, result, hardening, attempts
                used, total time, requested/resolved/used models, locked test hash, test re-locks,
                breaker test hash and re-locks, attempts, breaker rounds, findings, final contract
                source, contract SHA-256, <code>reportCanonical</code>, and <code>reportHash</code>.
              </p>
              <p>
                <code>reportHash</code> is SHA-256 over <code>reportCanonical</code>: a JSON object
                with only these keys, sorted alphabetically at every level and serialized with no
                whitespace: <code>attemptsUsed</code>, <code>breakerTestHash</code>,{" "}
                <code>contractSha256</code>, <code>findingsCount</code>,{" "}
                <code>findingsFixedCount</code>, <code>hardening</code>, <code>result</code>,{" "}
                <code>spec</code>, and <code>testHash</code>. The response also includes{" "}
                <code>reportCanonicalFields</code> and <code>reportCanonicalization</code>.
              </p>
              <CodeBlock title="curl · proof report" language="bash" code={CURL_REPORT} />

              <h3>GET /api/runs/:id/events</h3>
              <p>
                Server-Sent Events stream. Replays earlier events for late joiners, then streams
                live events until <code>run_finished</code>. For a finished run it replays saved
                events and closes. Active streams receive a <code>: ping</code> comment every 15
                seconds. Unknown runs or runs with no events return 404. Each SSE message is:
              </p>
              <CodeBlock
                title="SSE format"
                language="text"
                code={`event: <event-type>\ndata: <JSON event>`}
              />
              <p>
                Every event includes <code>type</code>, <code>runId</code>, and{" "}
                <code>timestamp</code> in addition to the event-specific fields below.
              </p>
              <CodeBlock title="curl · SSE stream" language="bash" code={CURL_EVENTS} />
              <CodeBlock title="SSE example" language="text" code={SSE_EXAMPLE} />

              <h3>Event types and fields</h3>
              <div className="docs-events">
                {EVENT_TYPES.map((event) => (
                  <div key={event.name} className="docs-event">
                    <code>{event.name}</code>
                    <span>{event.fields}</span>
                  </div>
                ))}
              </div>
            </DocsSection>

            <DocsSection id="configuration" eyebrow="Configuration" title="Environment and real limits">
              <h3>Environment variables</h3>
              <ul className="docs-list">
                <li>
                  <code>FIREWORKS_API_KEY</code> — required. Read from <code>.env</code> by dotenv on
                  the server only.
                </li>
                <li>
                  <code>FIXLOOP_MODEL</code> — optional. If missing, the engine uses the{" "}
                  <code>nexus</code> router fallback. Set it in <code>.env</code>; see{" "}
                  <code>.env.example</code>.
                </li>
                <li>
                  <code>ARC_RPC_URL</code> — only needed to deploy <code>FixLoopRegistry</code>.
                  Arc Testnet RPC is <code>https://rpc.testnet.arc.io</code>.
                </li>
                <li>
                  <code>DEPLOYER_PRIVATE_KEY</code> — only needed to deploy the registry. Use a
                  throwaway test wallet, keep it in root <code>.env</code>, and never commit it.
                </li>
                <li>
                  <code>VITE_REGISTRY_ADDRESS</code> — public registry address for the frontend. Must
                  be in <code>web/.env</code> exactly at <code>web/.env</code>, not the root{" "}
                  <code>.env</code>.
                </li>
              </ul>
              <h3>Limits from the code</h3>
              <ul className="docs-list">
                <li>Spec length: maximum 1,500 characters.</li>
                <li>Contract attempts: maximum 6 (<code>MAX_ATTEMPTS</code>).</li>
                <li>
                  Test regenerations: maximum 2 for original tests and separately 2 for breaker tests
                  (<code>MAX_REGENERATIONS</code>).
                </li>
                <li>Breaker rounds: maximum 3 (<code>MAX_BREAKER_ROUNDS</code>).</li>
                <li>Active runs: 1 at a time; concurrent starts return HTTP 409.</li>
                <li>
                  Abuse limits: <code>MAX_CUSTOM_RUNS_PER_IP_PER_HOUR</code> default 3,{" "}
                  <code>MAX_DEMO_RUNS_PER_IP_PER_HOUR</code> default 6,{" "}
                  <code>DAILY_RUN_CAP</code> default 60. Over-limit starts return HTTP 429.
                </li>
                <li>
                  <code>RUNS_ENABLED=false</code> refuses new runs with HTTP 503 while History,
                  reports, and Verify remain available.
                </li>
                <li>JSON body limit: 16 KB.</li>
                <li>Rate limiting: 120 requests per 60 seconds globally; 10 run starts per 60 seconds.</li>
                <li>Hardhat child runs: 120-second timeout, process-tree kill, 100,000-character output cap.</li>
                <li>SSE heartbeat: every 15 seconds for active streams.</li>
                <li>
                  Hosting env: <code>PORT</code> (default 8787), <code>RUNS_DIR</code> (default{" "}
                  <code>./runs</code>), <code>ALLOWED_ORIGIN</code>, <code>RUNS_ENABLED</code>.
                </li>
                <li>
                  Files: <code>contracts/Generated.sol</code>, <code>test/Generated.test.js</code>,{" "}
                  <code>test/Breaker.test.js</code>, saved logs in <code>runs/&lt;runId&gt;.json</code>.
                </li>
              </ul>
            </DocsSection>

            <DocsSection id="security-and-limits" eyebrow="Security and limits" title="What it does and does not guarantee">
              <h3>Key handling</h3>
              <p>
                The Fireworks key is read from <code>FIREWORKS_API_KEY</code> in <code>.env</code> on
                the server. It is never sent to the browser, logged, or included in an event or API
                response. In production Express serves <code>web/dist</code> and the API as one
                service. There is no authentication; hosted mode relies on abuse limits and is not
                attack-proof. The hosted demo's model key is temporary and will stop working after
                the hackathon.
              </p>
              <h3>Hosted mode and limits</h3>
              <ul className="docs-list">
                <li>
                  One run at a time globally; over-limit starts return HTTP 429 with a plain
                  explanation, and <code>RUNS_ENABLED=false</code> returns a friendly 503 while
                  History, reports, and Verify keep working.
                </li>
                <li>
                  Defaults: <code>MAX_CUSTOM_RUNS_PER_IP_PER_HOUR=3</code>,{" "}
                  <code>MAX_DEMO_RUNS_PER_IP_PER_HOUR=6</code>, <code>DAILY_RUN_CAP=60</code>. The
                  server trusts one proxy hop for client IPs.
                </li>
                <li>
                  Hardhat compile/test runs with a scrubbed child environment: only allowlisted
                  system variables are passed, never the Fireworks key, <code>FIXLOOP_*</code>,{" "}
                  <code>DEPLOYER_PRIVATE_KEY</code>, or <code>ARC_RPC_URL</code>. Each run has a
                  120-second timeout, kills the child process tree, and caps captured output.
                </li>
                <li>
                  Specs that look like instruction-injection or exfiltration attempts are rejected.
                  Generated tests are statically rejected and regenerated once if they contain{" "}
                  <code>process.env</code>, <code>require("fs")</code>, <code>child_process</code>,{" "}
                  <code>fetch(</code>, <code>http</code>, <code>https</code>, <code>net</code>, or{" "}
                  <code>eval</code>.
                </li>
                <li>
                  Outgoing SSE events, run logs, error messages, and reports are scrubbed for exact
                  secret values. <code>GET /api/health</code> returns <code>ok</code>,{" "}
                  <code>version</code>, and <code>runsEnabled</code> with no secrets.
                </li>
                <li>
                  <code>ALLOWED_ORIGIN</code> configures the cross-origin browser origin; default is
                  same-origin plus the local Vite dev origin on port 5173 for development.{" "}
                  <code>PORT</code> and <code>RUNS_DIR</code> are configurable.
                </li>
              </ul>
              <h3>Locked-test rule</h3>
              <p>
                The engine verifies the locked test hash before every attempt. Contract repair
                prompts only return contract source, never an edit to the test files. If a locked
                file changes, the run stops. Only the engine can re-lock a test file after a
                broken-test regeneration, and it records the old and new hashes.
              </p>
              <h3>One run at a time</h3>
              <p>
                A single active run is allowed. A second <code>POST /api/runs</code> returns HTTP 409
                with the active run id. The frontend shows this as an in-app toast and inline message.
              </p>
              <h3>On-chain receipt</h3>
              <p>
                The server never holds a wallet key; the user signs with their own wallet discovered
                through EIP-6963. Receipts cannot be overwritten because <code>publish</code> reverts
                if a report hash already exists. A receipt only proves that the exact report hash
                existed at that time from that wallet. It does not prove the contract is safe.
              </p>
              <h3>Not a security audit</h3>
              <div className="docs-callout">
                FixLoop is an AI-assisted first draft. It cannot prove a contract is safe. Models can
                miss bugs, the breaker pass is best-effort, heuristic warnings are re-scanned on the
                final contract and marked Addressed or Still flagged, and passing tests do not
                replace a professional audit for anything holding real funds.
              </div>
            </DocsSection>

            <DocsSection id="faq" eyebrow="FAQ" title="Straight answers">
              <div className="docs-faq">
                {FAQ_ITEMS.map((item) => (
                  <div key={item.question} className="docs-faq-item">
                    <h3>{item.question}</h3>
                    <p>{item.answer}</p>
                  </div>
                ))}
              </div>
            </DocsSection>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
