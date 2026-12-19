# FixLoop

**Ship contracts, stress-tested.**

## Judge's guide: explore and test the app

**Fast path (hosted demo)**

1. Open the hosted deployment URL provided with the submission. The landing page explains the workflow.
2. Go to **Dashboard** (`/app`) and click **Run the vulnerable-vault demo**. No API key or wallet is needed.
3. Watch the **Run timeline** stream: locked test hash, seed contract, attempt result, breaker pass, findings, and final hardening result.
4. Click **Open proof report** from the result card. Inspect the hashes, attempts, findings, and final contract source, then copy the `reportHash`.
5. Go to **Verify** (`/app/verify`) and paste a `reportHash` to read its Arc Testnet receipt without a wallet. You can try the deployed demo receipt:
   `0x51db37df891871dda4189350e0f0eeea6135f777ef9db00f205c28b2b19ddbb5`
6. Open **History** (`/app/history`) to explore seeded runs and saved timelines.
7. Open **Docs** (`/docs`) for architecture, security limits, API reference, and setup details.
8. To test a custom prompt, enter a plain-English spec on Dashboard and click **Run FixLoop**. Only one run executes at a time; per-IP limits and `RUNS_ENABLED` may return friendly 429/503 messages.

**Run and verify it locally**

Requirements: Node.js 24 recommended, npm, and Git Bash (or macOS/Linux equivalents).

```bash
npm install
npm install --prefix web
cp .env.example .env
# Add FIREWORKS_API_KEY to .env
```

- Development: run `npm run server` and `npm run web`, then open the Vite URL printed in the terminal.
- Single-service production build: run `npm run web:build`, then `NODE_ENV=production node server/server.js` and open the server URL printed in the terminal (default port `8787`).
- Automated checks:

```bash
npm test
npm run web:build
npm run test:e2e
```

`npm run test:e2e` uses `FIXLOOP_FAKE_RUN=1` in test mode only (never in production), so it exercises the real click path without spending model credit.

**What to look for**

- **Locked tests:** original tests are generated once, hashed, and re-verified before every compile/test attempt; repairs never edit them.
- **Breaker pass:** adversarial tests try to break the contract; findings are tracked and fixed.
- **Proof report:** canonical `reportHash` and hashes let anyone verify the record.
- **Hosted limits:** the public demo has no login; abuse limits reduce casual misuse. FixLoop is not attack-proof and is not a security audit.

FixLoop is an AI-assisted contract hardening workflow that can run locally or as a hosted single-service app. Give it a plain-English spec and it:

1. Generates a Mocha/Chai test suite once, hashes it, and locks it
2. Writes or fixes a Solidity contract against those locked tests
3. Runs an attacker (“breaker”) pass to try to break the contract
4. Fixes real findings while never letting the model edit the locked tests
5. Saves a proof report with hashes, attempts, findings, and the final contract source

> **AI-assisted first draft. Not a security audit.** FixLoop cannot prove a contract is safe. A professional audit is still needed for anything holding real funds.

## Why this exists

Small teams are shipping AI-written contracts with tests nobody trusts. If the same model writes both the contract and the tests, a green test run proves less than it looks. Full audits are slow and expensive, but basic issues still need to be caught earlier.

FixLoop addresses that gap with a locked-test baseline and an adversarial pass:

- The original tests are generated once, hashed, and verified before every attempt.
- Contract repairs never receive an editable test target.
- Broken test-code errors are separated from contract failures and re-locked in a controlled way.
- A breaker pass actively tries access-control bypasses, wrong-order and duplicate calls, zero/extreme values, timing edges, reentrancy via a malicious receiver, and funds getting stuck or drained.
- Every run is saved as JSON with hashes, attempts, findings, and the final contract source.
- A shareable proof report exposes a canonical `reportHash` that anyone can recompute.

## Who it is for

- Hackathon judges and developers evaluating AI-assisted Solidity workflows
- Small teams prototyping contracts who want a local first-draft hardening loop
- Security-minded builders who want an inspectable record of what the model wrote, what tests were locked, and what the breaker found

It is **not** for production deployment, multi-user hosting, or replacing a professional audit.

## Scope

### In scope (built and working)

- Hardhat 3 + ethers v6 + Mocha/Chai engine (`src/engine.js`)
- CLI wrapper (`fixloop.js`) with optional `--seed`
- Locked test hashing and verification
- Main contract fix loop (max 6 attempts)
- Broken-test detection and re-locking (max 2 regenerations per test file)
- Stuck detection when the same normalized error repeats
- Breaker pass (max 3 rounds) with combined original + breaker tests
- Deterministic heuristic reentrancy pre-check; unconfirmed heuristic risks finish as `unverified_risk` instead of `no_findings`
- Findings tracking with attack name, test file, what happened, fixed state, and rounds
- Run logs saved under `runs/<runId>.json`
- Express API with SSE live events, one-run-at-a-time locking, rate limiting, and CORS for localhost only
- Server-side vulnerable-vault demo allowlist
- Normalized proof report endpoint with `reportCanonical` and `reportHash`
- On-chain receipt registry (`FixLoopRegistry`) on Arc Testnet, EIP-6963 wallet publishing on the report page, and read-only `/app/verify` lookup
- Proof report heuristic findings marked Addressed or Still flagged after the final contract is re-scanned
- Vite + React web app: landing page, docs, dashboard, history, saved run view, printable proof report, and verify page
- Intentionally vulnerable demo contract: `examples/VulnerableVault.sol`
- Documentation in `docs/`

### Out of scope (not built)

- Real security auditing or formal verification
- Mainnet deployment, fiat on-ramps, or production custody
- Multi-user accounts or authentication
- Cloud hosting, databases, or queues
- Guaranteed vulnerability coverage
- Frontend or API access to the Fireworks API key

## Real demo proof

The seeded vulnerable-vault demo uses `examples/VulnerableVault.sol`, which has an intentional reentrancy bug. In saved run `2026-12-16T11-11-55-008Z`:

- 3 findings found and 3 fixed
- Breaker round 1: 11 tests passing, 3 failing
- Breaker round 2: 14 tests passing, 0 failing
- 1 contract attempt, 32.25s total time
- Hardening status: `hardened`

These are real numbers read from that run log, not invented metrics. Results vary between runs because the models are non-deterministic.

## On-chain receipt (Arc Testnet)

FixLoopRegistry is deployed on Arc Testnet at:

- Contract: `0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB`
- Chain ID: `5042002`
- Explorer: https://explorer.testnet.arc.io/address/0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB

The proof report page has a **Publish on-chain receipt** button. Wallet discovery uses EIP-6963 (tested with Rabby), and the person signs with their own wallet. The server never holds a wallet key. A receipt cannot be overwritten: `FixLoopRegistry.publish` reverts if the same `reportHash` was already published. `/app/verify` looks up any `reportHash` read-only and needs no wallet.

A receipt only proves that this exact report hash existed at that time from that wallet. It does **not** prove the contract is safe.

Deployed demo receipt example for run `2026-12-16T09-11-24-207Z`:

- Report hash: `51db37df891871dda4189350e0f0eeea6135f777ef9db00f205c28b2b19ddbb5` (published as `0x51db37df891871dda4189350e0f0eeea6135f777ef9db00f205c28b2b19ddbb5`)
- Transaction: `0xe9fad2ce965d60f8bf66ee17c57b6b4a5cee1b96e28f2d559c82c32a75b9f16b`
- Explorer: https://explorer.testnet.arc.io/tx/0xe9fad2ce965d60f8bf66ee17c57b6b4a5cee1b96e28f2d559c82c32a75b9f16b

## Built with Fireworks Nexus

The project was built with OpenCode connected to Nexus (Nexus Auto, open-weight models only). At runtime the engine calls the Fireworks chat API through the Nexus router model (`FIXLOOP_MODEL`, falling back to `nexus`).

Real model ids that appear in the saved run logs:

- `deepseek-v4p1-flash-1017-ultrafast`
- `deepseek-v4p1-flash-1214-ultrafast`
- `glm-5p3`
- `nexus` (the requested router)

Nexus mattered because the loop makes many model calls per run: test generation, contract writing, fixes, breaker test generation, and re-locks. Speed matters when those calls are stacked in one run. No benchmark or speedup claim is made beyond what is recorded in the run logs.

## Quick start

Requirements: Node.js 24 recommended, npm, Git for Windows/Git Bash.

```bash
git clone <your-repo-url> fixloop
cd fixloop
npm install
npm install --prefix web
```

Create `.env` in the project root:

```dotenv
FIREWORKS_API_KEY=your_fireworks_api_key_here
FIXLOOP_MODEL=nexus
# Only needed for deploying FixLoopRegistry:
ARC_RPC_URL=
DEPLOYER_PRIVATE_KEY=
```

`FIXLOOP_MODEL` is optional; if omitted, the engine falls back to `nexus`. `ARC_RPC_URL` and `DEPLOYER_PRIVATE_KEY` are only needed if you deploy the registry yourself. Use a throwaway test wallet for `DEPLOYER_PRIVATE_KEY`, never commit it, and never paste it into chat. Never commit `.env`. See `.env.example` for placeholders.

To show the on-chain receipt UI, set the deployed registry address in `web/.env`:

```dotenv
VITE_REGISTRY_ADDRESS=0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB
```

`web/.env` must be exactly at `web/.env` (not the root `.env`) because Vite loads environment files from `web/`. `web/.env.example` contains an empty placeholder. Never commit `web/.env`.

Start the backend and frontend in two terminals:

```bash
# Terminal 1
npm run server
```

```bash
# Terminal 2
npm run web
```

Open `http://localhost:5173`.

Routes:

- `/` — landing page
- `/docs` — documentation
- `/app` — dashboard
- `/app/history` — run history
- `/app/runs/:id` — saved run
- `/app/runs/:id/report` — printable proof report
- `/app/verify` — read-only on-chain receipt lookup by reportHash

## Demo script (60–90 seconds)

1. Open the landing page at `/`.
2. Go to `/app` and click **Run the vulnerable-vault demo**.
3. Watch the live timeline: locked tests, seed contract, attempts, breaker rounds, heuristic warning, findings, and final result.
4. Open **Open proof report** from the result card.
5. In **Publish on-chain receipt**, choose your wallet, confirm the transaction, and wait for the receipt.
6. Copy the report hash and verify it at `/app/verify`.
7. Open the explorer link to see the receipt transaction on Arc Testnet.

## CLI usage

```bash
node fixloop.js "A simple escrow: a buyer deposits ETH for a seller, the buyer can release funds to the seller, and the seller cannot withdraw before release."
```

Seeded vulnerable-vault demo:

```bash
node fixloop.js "A vault where users deposit ETH and can withdraw only their own balance, never more than they deposited, and other users' funds can never be taken." --seed examples/VulnerableVault.sol
```

The server exposes the same demo through the fixed id `vulnerable-vault`:

```json
{ "spec": "...", "demo": "vulnerable-vault" }
```

The server maps that id to `examples/VulnerableVault.sol`; client-provided file paths are rejected.

## Useful commands

```bash
npm run compile      # Hardhat compile
npm test             # Hardhat tests
npm run server       # Express API on http://localhost:8787
npm run web          # Vite dev server on http://localhost:5173
npm run web:build    # Production frontend build
```

## Hosted mode (single service)

In production, Express serves `web/dist` and the API together. Build the frontend and start with:

```bash
npm run web:build
NODE_ENV=production PORT=8787 RUNS_DIR=./runs ALLOWED_ORIGIN=https://your-domain.example node server/server.js
```

Routes such as `/docs`, `/app`, `/app/history`, `/app/verify`, and `/app/runs/:id/report` work on refresh through SPA fallback. The frontend uses relative `/api` URLs.

Abuse limits (configurable by env):

- `MAX_CUSTOM_RUNS_PER_IP_PER_HOUR` — default `3`
- `MAX_DEMO_RUNS_PER_IP_PER_HOUR` — default `6`
- `DAILY_RUN_CAP` — default `60`
- `RUNS_ENABLED` — set `false` to refuse new runs with a friendly message while History, reports, and Verify still work
- One run at a time globally; concurrent starts return HTTP 409
- Over-limit starts return HTTP 429 with a plain explanation

The server sets `trust proxy` to `1`, so per-IP limits use forwarded client IPs correctly behind one proxy. `GET /api/health` returns `{ ok, version, runsEnabled }` and never any secret.

Security hardening in hosted mode:

- Hardhat compile/test runs in a child process with a scrubbed environment: only allowlisted system variables such as `PATH`, `HOME`/`USERPROFILE`, `TEMP`, `NODE_ENV`, and Windows system paths are passed. Secrets (`FIREWORKS_API_KEY`, `FIXLOOP_*`, `DEPLOYER_PRIVATE_KEY`, `ARC_RPC_URL`) are not present in that environment.
- Each Hardhat run has a 120-second timeout, kills the whole process tree on timeout, and caps captured output at 100,000 characters.
- Obvious instruction-injection/exfiltration specs are rejected. Generated test files are statically rejected and regenerated once if they contain `process.env`, `require("fs")`, `child_process`, `fetch(`, `http`, `https`, `net`, or `eval`.
- Outgoing SSE events, run logs, error messages, and reports are scrubbed for exact secret values.
- At startup, missing files from `seed-runs/` are copied into `RUNS_DIR`.

These protections are not attack-proof. There is no authentication, and the hosted demo's model key is temporary and will stop working after the hackathon.

### Docker

`VITE_REGISTRY_ADDRESS` is baked in at build time:

```bash
docker build \
  --build-arg VITE_REGISTRY_ADDRESS=0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB \
  -t fixloop .
```

```bash
docker run --rm -p 8787:8787 \
  -e RUNS_DIR=/data/runs \
  -v fixloop-runs:/data/runs \
  -e ALLOWED_ORIGIN=http://localhost:8787 \
  fixloop
```

The image runs as the non-root `node` user, compiles Solidity during the build to cache the compiler, and starts with `node server/server.js`.

## API overview

Base URL: `http://localhost:8787`

- `POST /api/runs` — start a run with `{spec}` or `{spec, demo:"vulnerable-vault"}`
- `GET /api/runs` — list saved runs
- `GET /api/runs/:id` — saved run record
- `GET /api/runs/:id/events` — Server-Sent Events stream with replay for late joiners
- `GET /api/runs/:id/report` — normalized proof report with `reportCanonical` and `reportHash`

The app can be hosted publicly as one Express service: Express serves the built `web/dist` app and the API on the same port, with SPA fallback for `/docs`, `/app`, `/app/history`, `/app/verify`, and report routes. The Fireworks API key stays on the server and is never sent to the browser, logged, or included in events.

Hosted mode has no authentication. It relies on abuse limits, not user accounts: one run globally at a time, `MAX_CUSTOM_RUNS_PER_IP_PER_HOUR` (default 3), `MAX_DEMO_RUNS_PER_IP_PER_HOUR` (default 6), `DAILY_RUN_CAP` (default 60), and `RUNS_ENABLED` to disable new runs while History, reports, and Verify keep working. Over-limit starts return HTTP 429; disabled starts return HTTP 503. `GET /api/health` reports `{ ok, version, runsEnabled }`. `PORT`, `RUNS_DIR`, and `ALLOWED_ORIGIN` are configurable. Hardhat compile/test child processes get a scrubbed environment with no secrets, a 120-second timeout, process-tree kill, and capped output. These protections reduce casual abuse and accidental leakage but do not make the system attack-proof. The hosted demo's model key is temporary and will stop working after the hackathon.

## Proof report

`GET /api/runs/:id/report` returns a normalized JSON report with run metadata, seed name only, timestamps, result, hardening, attempts, time, models, hashes, re-locks, breaker rounds, findings, heuristic findings, contract source, and `contractSha256`.

Hardening statuses are `hardened`, `no_findings`, `unresolved`, and `unverified_risk`. After the breaker phase ends, the engine re-runs the heuristic scan on the final contract source. Earlier heuristic warnings are kept visible and marked **Addressed** or **Still flagged**; `unverified_risk` means the heuristic flagged a risk the attack tests did not confirm and manual review is needed.

`reportHash` is SHA-256 over `reportCanonical`, which contains only these fields, sorted alphabetically at every level with no whitespace:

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

The report page at `/app/runs/:id/report` shows the hashes, findings, heuristic findings, attempts, contract source, and exact Node/Git Bash commands to recompute the hashes. It also supports Download JSON, Print / Save as PDF, and Copy report link.

### Sample report

A real report for run `2026-12-16T09-11-24-207Z` is saved at [docs/sample-report.json](docs/sample-report.json). It contains no API key, private key, or local file paths.

Verify `contractSha256` from `docs/sample-report.json`:

```bash
node -e 'const fs=require("fs"),c=require("crypto");const r=JSON.parse(fs.readFileSync("docs/sample-report.json","utf8"));console.log(c.createHash("sha256").update(r.contractSource,"utf8").digest("hex"))'
```

Verify `reportCanonical` and `reportHash`:

```bash
node -e 'const fs=require("fs"),c=require("crypto");const r=JSON.parse(fs.readFileSync("docs/sample-report.json","utf8"));const core={attemptsUsed:r.attemptsUsed,breakerTestHash:r.breakerTestHash,contractSha256:r.contractSha256,findingsCount:r.findingsCount,findingsFixedCount:r.findingsFixedCount,hardening:r.hardening,result:r.result,spec:r.spec,testHash:r.testHash};const canonical=JSON.stringify(core);console.log("canonical matches:",canonical===r.reportCanonical);console.log("reportHash:",c.createHash("sha256").update(canonical,"utf8").digest("hex"));console.log("expected:  ",r.reportHash);'
```

## Project structure

```text
fixloop/
├── src/engine.js               # Core engine: locked tests, fix loop, breaker pass
├── fixloop.js                  # CLI wrapper (supports --seed)
├── server/server.js            # Express API, SSE, demo allowlist, proof report
├── scripts/deploy-registry.js  # Deploys FixLoopRegistry to Arc Testnet
├── contracts/
│   ├── Counter.sol             # Tiny sample contract
│   ├── Generated.sol           # Generated contract from the latest run
│   ├── BreakerAttacker.sol     # Generic malicious receiver for reentrancy tests
│   └── FixLoopRegistry.sol     # On-chain report receipt registry
├── examples/
│   └── VulnerableVault.sol     # Intentionally vulnerable demo seed
├── test/
│   ├── Counter.js              # Sample test
│   ├── Registry.test.js        # FixLoopRegistry tests
│   ├── Generated.test.js       # Locked original tests from latest run
│   └── Breaker.test.js         # Locked breaker tests from latest run
├── runs/                       # Saved run JSON logs (git-ignored)
├── web/                        # Vite + React landing, docs, dashboard, report, verify
└── docs/                       # Detailed project docs and sample-report.json
```

## Troubleshooting (Windows)

- Run installers and Nexus/OpenCode setup commands in **Git Bash**, matching the rest of this guide.
- Restart the terminal after installing Node.js, Git, or other tools so PATH changes take effect.
- `VITE_REGISTRY_ADDRESS` must be in `web/.env` (exactly at `web/.env`), not the root `.env`.
- If the wallet is on the wrong network, use **Add / switch to Arc Testnet** or add it manually: Chain ID `5042002`, RPC `https://rpc.testnet.arc.io`, symbol `USDC`, explorer `https://explorer.testnet.arc.io`.
- If no wallet appears in the chooser, the wallet must support EIP-6963; install/update a compatible wallet and refresh the page.

## Documentation

- [Setup Guide](docs/setup.md) — local setup on Windows/Git Bash, commands, troubleshooting
- [Architecture](docs/architecture.md) — components, events, run lifecycle, report canonicalization
- [Testing](docs/testing.md) — engine, Hardhat, API, report hash, and frontend checks
- [Security and Limits](docs/security.md) — key handling, locked-test rules, report integrity, LLM risks
- [Hackathon Notes](docs/hackathon.md) — pitch, demo script, real numbers, scope
- [Agent Guide](docs/agents.md) — conventions and constraints for coding agents
- [Sample Report](docs/sample-report.json) — real proof report for run `2026-12-16T09-11-24-207Z`

## Security and limits

- The Fireworks API key is read from `.env` on the server only.
- The server never holds a wallet private key. On-chain receipts are signed by the user's own wallet.
- `.env` and `web/.env` are git-ignored; `.env.example` and `web/.env.example` have placeholders only. `DEPLOYER_PRIVATE_KEY` is only for deploying the registry and should use a throwaway test wallet.
- An on-chain receipt only proves that the exact report hash existed at that time from that wallet. It does not prove the contract is safe.
- CORS allows only `http://localhost:5173`.
- Rate limits: 120 requests/min globally, 10 run starts/min.
- One run at a time; concurrent starts return HTTP 409.
- Locked test hashes are verified before every attempt; contract repair prompts only return contract source.
- `reportHash` is a tamper-evident hash for the report content, not a signature or proof of correctness.
- Models can miss bugs. The breaker pass is best-effort, and the reentrancy pre-check is a heuristic, not a full analyzer. After the breaker phase, the final contract is re-scanned and earlier heuristic warnings are marked Addressed or Still flagged. `unverified_risk` means manual review is needed. FixLoop is not a security audit and cannot prove a contract is safe.
- `npm audit` reports transitive advisories in the Hardhat/tooling dependency tree; review before any production use.
