# Architecture

FixLoop is a local pipeline made of three layers: a browser frontend, an Express API, and the FixLoop engine. The engine shells out to Hardhat and calls Fireworks models through Nexus.

```text
Browser (Vite + React, localhost:5173)
        │  POST /api/runs, GET /api/runs, GET /api/runs/:id
        │  EventSource /api/runs/:id/events
        ▼
Express API (server/server.js, localhost:8787)
        │  runFixLoop(spec, onEvent, options)
        ▼
FixLoop engine (src/engine.js)
        ├── Hardhat (compile + Mocha/Chai tests)
        └── Fireworks chat completions API (model calls)
```

## Components

### 1. Engine (`src/engine.js`)

Exports:

```js
runFixLoop(specInput, onEvent = () => {}, options = {})
```

`options.seedContract` optionally points to a Solidity seed file.

The engine owns all generated files and run logs:

- `contracts/Generated.sol` — final contract under test
- `test/Generated.test.js` — locked original tests
- `test/Breaker.test.js` — locked breaker tests
- `runs/<runId>.json` — saved run record

It emits structured events to `onEvent`. The CLI and server both consume those events.

#### Main loop

1. Generate `test/Generated.test.js` from the spec, hash it with SHA-256, and lock it.
2. Write `contracts/Generated.sol` from the locked tests, or copy the seed contract into it.
3. Up to 6 contract attempts:
   - Run `hardhat compile`.
   - Run `hardhat test test/Generated.test.js --no-compile`.
   - On failure, classify:
     - `broken_test` when test code has `TypeError`, `ReferenceError`, or `SyntaxError`
     - `contract_failure` otherwise
   - For `broken_test`: regenerate the test file with the error fed back, hash and re-lock it (max 2 regenerations per run, not counted as contract attempts).
   - For `contract_failure`: send the current contract and exact error output to the model and write only the corrected contract.
   - Stop early as `stuck` when normalized error output repeats on two consecutive attempts.
   - Stop on first fully passing attempt or after 6 attempts.

#### Breaker phase

Runs only after the main loop passes.

1. Run a deterministic heuristic pre-check (`scanForReentrancyRisk`) for functions that make an external call before updating state without a detected reentrancy guard. This is a heuristic, not a full analyzer. If it flags a function, the breaker prompt must name that function and require an attacker-contract test that re-enters it.
2. Generate `test/Breaker.test.js` from the spec and contract source. Hash and lock it.
3. Run the original locked tests and breaker tests together:
   - `hardhat test test/Generated.test.js test/Breaker.test.js --no-compile`
4. Classify failures:
   - Broken breaker tests are regenerated/re-locked with the same rule (max 2 regenerations, not counted as rounds).
   - Real findings are assertion failures or unexpected reverts.
5. For real findings, send the contract, both locked test files, and failing output to the model. The fix must pass both files.
6. If the heuristic flagged a risk and a breaker round reports 0 findings, regenerate the breaker tests once with a stricter prompt naming the flagged function and re-lock them (old/new hash logged). If it still finds nothing, finish as `unverified_risk` instead of `no_findings`.
7. Up to 3 breaker rounds. Hardening finishes as `hardened`, `no_findings`, `unverified_risk`, or `unresolved`.
8. After the breaker phase ends, re-run `scanForReentrancyRisk` on the final contract source. Earlier heuristic warnings are preserved and marked `Addressed` (green) or `Still flagged` (amber) with their original warning text kept as history.

A helper contract, `contracts/BreakerAttacker.sol`, provides a generic malicious receiver for reentrancy tests. It can be configured with a target, calldata payload, and max re-entry depth.

### 2. API server (`server/server.js`)

Express 5 server on port `8787`.

- CORS: only `http://localhost:5173`
- JSON body limit: `16kb`
- Global rate limit: 120 requests / 60 seconds
- Run-start rate limit: 10 requests / 60 seconds
- One active run at a time; second start returns HTTP 409

Endpoints:

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/runs` | Start a run with `{spec}` or `{spec, demo:"vulnerable-vault"}` |
| GET | `/api/runs` | List saved runs, newest first |
| GET | `/api/runs/:id` | Saved run record |
| GET | `/api/runs/:id/events` | SSE stream with replay for late joiners |
| GET | `/api/runs/:id/report` | Normalized shareable proof report |

The server maps the fixed demo id `vulnerable-vault` to `examples/VulnerableVault.sol` and rejects client path fields. It never exposes `FIREWORKS_API_KEY`.

Stale logs with status `running`, no `run_finished` event, and no active run are listed as `interrupted`.

### 3. Frontend (`web/`)

Vite 8 + React 19 + React Router 7.

Routes:

| Route | Page |
| --- | --- |
| `/` | Landing page |
| `/docs` | Documentation |
| `/app` | Dashboard |
| `/app/history` | Run history |
| `/app/runs/:id` | Saved run timeline/result |
| `/app/runs/:id/report` | Printable proof report and on-chain publish panel |
| `/app/verify` | Read-only on-chain receipt lookup by reportHash |

Key modules:

- `web/src/App.jsx` — router and scroll manager
- `web/src/pages/DashboardApp.jsx` — dashboard shell, SSE connection, run start, history/saved run state
- `web/src/pages/LandingPage.jsx` — public landing page
- `web/src/pages/DocsPage.jsx` — docs with sticky “On this page” TOC
- `web/src/pages/ReportPage.jsx` — proof report, download/print/copy, verification commands
- `web/src/pages/VerifyPage.jsx` — read-only receipt lookup on Arc Testnet
- `web/src/components/OnChainReceiptPanel.jsx` — publish receipt flow, timeouts, error mapping
- `web/src/components/ConnectWalletModal.jsx` — EIP-6963 wallet chooser modal
- `web/src/hooks/useWalletConnection.js` — EIP-6963 discovery and provider-scoped connection
- `web/src/config/arc.js` — Arc Testnet details, registry address, ABI, explorer helpers
- `web/src/utils/runData.js` — event-to-timeline reducer
- `web/src/api.js` — API client
- `web/src/styles/tokens.css` — design tokens
- `web/src/styles/app.css` — dashboard/report-adjacent shell styles
- `web/src/styles/marketing.css` — landing, docs, report, and print styles

### 4. On-chain receipt (Arc Testnet)

`FixLoopRegistry` is deployed at `0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB` on Arc Testnet (chain ID `5042002`). Explorer: https://explorer.testnet.arc.io/address/0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB.

- The report page discovers wallets via EIP-6963 and uses the user's own wallet to call `publish(bytes32 reportHash, bytes32 contractHash)`.
- The server never holds a wallet key.
- `publish` reverts if the `reportHash` was already published, so a receipt cannot be overwritten.
- `/app/verify` uses a read-only RPC provider and needs no wallet.
- A receipt proves only that this exact report hash existed at that time from that wallet. It does not prove the contract is safe.

## Event system

The engine emits events through `onEvent`. Every event includes `type`, `runId`, and `timestamp` (added by the engine emit helper). The server forwards events over SSE as:

```text
event: <type>
data: <JSON>
```

Event types:

- `run_started`
- `tests_generated`
- `contract_generated`
- `attempt_started`
- `attempt_result`
- `tests_relocked`
- `breaker_started`
- `breaker_tests_generated`
- `breaker_result`
- `finding_detected`
- `finding_fixed`
- `breaker_finished`
- `run_finished`

`breaker_finished` and `run_finished` can report hardening status `unverified_risk` when the heuristic pre-check flagged a risk but the breaker tests did not confirm it. `breaker_started` and `breaker_finished` carry `heuristicWarnings`; these are heuristic warnings, not confirmed findings.

The dashboard consumes these events via `EventSource`. For late joiners, the server replays buffered events; for finished runs, it replays saved events and closes. Active streams receive a `: ping` comment every 15 seconds.

## Run record

Saved at `runs/<runId>.json`. Key fields:

- `runId`, `startedAt`, `spec`, `seeded`, `seedFile`, `contractName`
- `model`, `requestedModel`, `modelSource`
- `maxAttempts`, `maxTestRegenerations`
- `testFile`, `initialTestHash`, `testHash`
- `contractFile`, `contractSource`
- `status`, `result`, `hardening`, `heuristicWarnings`, `finalHeuristicWarnings`, `attemptsUsed`, `totalTimeMs`, `totalTimeSeconds`
- `tests_regenerated`, `attempts`
- `breaker`: status, rounds, hashes, re-locks, `heuristicWarnings` (with `status`, `addressed`, `resolution`), `finalHeuristicWarnings`, `heuristicRegenerationUsed`, findings, runs
- `events`

## Proof report canonicalization

`GET /api/runs/:id/report` builds a normalized report from the saved run, including:

- run metadata, spec, seeded flag and basename-only seed name
- timestamps, result, hardening, attempts used, total time
- requested/resolved/used models
- locked test hash, initial hash, all re-locks
- breaker test hash and re-locks
- attempts, breaker rounds, findings
- separate `heuristicFindings` from the deterministic pre-check (labelled heuristic, not confirmed, marked `addressed` or `still_flagged` after the final contract re-scan)
- final contract source and `contractSha256`
- `reportCanonical` and `reportHash`

`reportCanonical` is canonical JSON (object keys sorted alphabetically at every level, no whitespace) of only:

```text
attemptsUsed
breakerTestHash
contractSha256
findingsCount
findingsFixedCount
hardening
result
spec
testHash
```

`reportHash = sha256(reportCanonical)` over UTF-8 bytes.

## Design system

`web/src/styles/tokens.css` is the single source of design tokens:

- Near-black background (`#0d0605` family) and warm off-white text
- Orange-to-coral accent family (`#ff5a2c` to `#ff8a5c`)
- Serif display font (Fraunces), sans body (Inter), mono labels/hashes/code (JetBrains Mono)
- Light-section tokens for alternating landing/docs sections
- Spacing, radii, shadows, motion, and breakpoint values

Motion uses staggered fade-up with `IntersectionObserver` on the landing page, CSS transitions, and reduced-motion overrides. The dashboard uses a bottom tab bar on small screens and tables that become stacked cards on mobile. The proof report has a dedicated light print stylesheet.

## Data flow for a run

1. User submits spec (or demo button) in `/app`.
2. `POST /api/runs` validates input and starts `runFixLoop`.
3. Server returns `{id}` after `run_started`.
4. Browser opens `EventSource /api/runs/:id/events`.
5. Engine generates tests/contract, runs attempts, runs breaker, emits events.
6. Engine writes `runs/<id>.json` throughout and at completion.
7. Browser updates timeline and result card; run is added to history.
8. User can open `/app/runs/:id/report` for the shareable proof report.

## Local-only topology

There is no database, auth layer, or cloud deployment in the current scope. Everything runs locally:

- Vite dev server on `5173`
- Express API on `8787`
- Hardhat in-process/subprocess inside the engine
- Fireworks models called over HTTPS from the server only
