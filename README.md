# FixLoop

**Ship contracts, stress-tested.**

FixLoop is a local, AI-assisted contract hardening workflow. Give it a plain-English spec and it:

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
- Vite + React web app: landing page, docs, dashboard, history, saved run view, and printable proof report
- Intentionally vulnerable demo contract: `examples/VulnerableVault.sol`
- Documentation in `docs/`

### Out of scope (not built)

- Real security auditing or formal verification
- Mainnet deployment, wallet integration, or transaction signing
- Multi-user accounts or authentication
- Cloud hosting, databases, or queues
- Guaranteed vulnerability coverage
- Frontend or API access to the Fireworks API key

## Real demo proof

The seeded vulnerable-vault demo uses `examples/VulnerableVault.sol`, which has an intentional reentrancy bug. In the saved demo run:

- 2 reentrancy findings found
- 2 findings fixed
- Breaker round 1: 13 tests passing, 2 failing
- Breaker round 2: 15 tests passing, 0 failing
- Hardening status: `hardened`

Those are real numbers from the saved run, not invented metrics.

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
```

`FIXLOOP_MODEL` is optional; if omitted, the engine falls back to `nexus`. Never commit `.env`. See `.env.example` for placeholders.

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

## API overview

Base URL: `http://localhost:8787`

- `POST /api/runs` — start a run with `{spec}` or `{spec, demo:"vulnerable-vault"}`
- `GET /api/runs` — list saved runs
- `GET /api/runs/:id` — saved run record
- `GET /api/runs/:id/events` — Server-Sent Events stream with replay for late joiners
- `GET /api/runs/:id/report` — normalized proof report with `reportCanonical` and `reportHash`

There is no authentication because this is a local tool. Do not expose the server to the public internet. The Fireworks API key stays on the server and is never sent to the browser, logged, or included in events.

## Proof report

`GET /api/runs/:id/report` returns a normalized JSON report with run metadata, seed name only, timestamps, result, hardening, attempts, time, models, hashes, re-locks, breaker rounds, findings, contract source, and `contractSha256`.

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

The report page at `/app/runs/:id/report` shows the hashes, findings, attempts, contract source, and exact Node/Git Bash commands to recompute the hashes. It also supports Download JSON, Print / Save as PDF, and Copy report link.

## Project structure

```text
fixloop/
├── src/engine.js               # Core engine: locked tests, fix loop, breaker pass
├── fixloop.js                  # CLI wrapper (supports --seed)
├── server/server.js            # Express API, SSE, demo allowlist, proof report
├── contracts/
│   ├── Counter.sol             # Tiny sample contract
│   ├── Generated.sol           # Generated contract from the latest run
│   └── BreakerAttacker.sol     # Generic malicious receiver for reentrancy tests
├── examples/
│   └── VulnerableVault.sol     # Intentionally vulnerable demo seed
├── test/
│   ├── Counter.js              # Sample test
│   ├── Generated.test.js       # Locked original tests from latest run
│   └── Breaker.test.js         # Locked breaker tests from latest run
├── runs/                       # Saved run JSON logs (git-ignored)
├── web/                        # Vite + React landing, docs, dashboard, report
└── docs/                       # Detailed project docs
```

## Documentation

- [Setup Guide](docs/setup.md) — local setup on Windows/Git Bash, commands, troubleshooting
- [Architecture](docs/architecture.md) — components, events, run lifecycle, report canonicalization
- [Testing](docs/testing.md) — engine, Hardhat, API, report hash, and frontend checks
- [Security and Limits](docs/security.md) — key handling, locked-test rules, report integrity, LLM risks
- [Hackathon Notes](docs/hackathon.md) — pitch, demo script, real numbers, scope
- [Agent Guide](docs/agents.md) — conventions and constraints for coding agents

## Security and limits

- The Fireworks API key is read from `.env` on the server only.
- `.env` is git-ignored; `.env.example` has placeholders only.
- CORS allows only `http://localhost:5173`.
- Rate limits: 120 requests/min globally, 10 run starts/min.
- One run at a time; concurrent starts return HTTP 409.
- Locked test hashes are verified before every attempt; contract repair prompts only return contract source.
- `reportHash` is a tamper-evident hash for the report content, not a signature or proof of correctness.
- Models can miss bugs. The breaker pass is best-effort, and the reentrancy pre-check is a heuristic, not a full analyzer. `unverified_risk` means manual review is needed. FixLoop is not a security audit and cannot prove a contract is safe.
- `npm audit` reports transitive advisories in the Hardhat/tooling dependency tree; review before any production use.
