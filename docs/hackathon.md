# FixLoop — Hackathon Notes

## One-line pitch

FixLoop turns a plain-English contract spec into locked tests, a Solidity contract, an auto-fix loop, an attacker pass, and a shareable proof report.

## The problem

Small teams are shipping AI-written smart contracts with tests nobody trusts. If the same model writes both the contract and the tests, a passing suite proves less than it looks. Full audits are still necessary, but they are slow and expensive for catching basic issues early.

## What we built

A local-first pipeline with three surfaces:

1. **Engine (`src/engine.js`)** — generates tests from a spec, hashes and locks them, writes/fixes the contract against those tests, then runs a breaker pass that attacks the contract and fixes real findings.
2. **API server (`server/server.js`)** — Express API with SSE streaming, one-run-at-a-time locking, saved run history, the allowlisted vulnerable-vault demo seed, and a normalized proof report endpoint.
3. **Web app (`web/`)** — Vite + React landing page, docs, live dashboard, history, saved run view, printable proof report, and read-only `/app/verify` receipt lookup.
4. **On-chain receipt (Arc Testnet)** — `FixLoopRegistry` lets a user publish a report hash from their own EIP-6963 wallet; receipts cannot be overwritten.

Plus a CLI wrapper (`fixloop.js`) for running the engine directly.

## Why it is different

- **Tests are locked, not rewritten during contract fixes.** The engine checks the SHA-256 of the test file before every attempt. Contract repair prompts only return contract source.
- **Broken tests are handled separately.** Test-code `TypeError`/`ReferenceError`/`SyntaxError` triggers a controlled regeneration and re-lock (max 2), while assertion failures and unexpected reverts are treated as contract failures or real findings.
- **There is an attacker pass.** After the main loop passes, a second test file tries to break the contract: access control, ordering, duplicate calls, zero/extreme values, boundary timing, reentrancy via a malicious receiver, and funds stuck or drained.
- **The demo proves the breaker works.** The intentionally vulnerable vault in `examples/VulnerableVault.sol` triggers real reentrancy findings, the model fixes them, and the run finishes as `hardened`.
- **Proof is inspectable.** Every run is saved as JSON with hashes, attempts, breaker rounds, findings, and the final contract source. The report endpoint returns `reportCanonical` and `reportHash` so anyone can recompute the hash.
- **Honest reporting.** The UI always says: “AI-assisted first draft. Not a security audit.” Unresolved findings and no-finding runs are reported as-is.

## Real demo numbers

From saved run `2026-12-16T11-11-55-008Z` (seeded vulnerable-vault demo):

- 3 findings found and 3 fixed
- Breaker round 1: 11 tests passing, 3 failing
- Breaker round 2: 14 tests passing, 0 failing
- 1 contract attempt, 32.25s total time
- Hardening status: `hardened`

These numbers come from the actual run record. Results vary between runs because the models are non-deterministic. They are not invented metrics, customer logos, testimonials, or partner claims.

## Tech stack

- **Engine:** Node.js, Hardhat 3.25, ethers v6, Mocha/Chai, Fireworks chat completions API
- **Models:** `FIXLOOP_MODEL` when set, otherwise the `nexus` router fallback for open-weight Fireworks models
- **Server:** Express 5, CORS, express-rate-limit, Server-Sent Events
- **Frontend:** Vite 8, React 19, React Router 7, lucide-react, custom CSS design system
- **Storage:** `runs/<runId>.json`; generated files in `contracts/Generated.sol`, `test/Generated.test.js`, `test/Breaker.test.js`

## Built with Fireworks Nexus

The project was built with OpenCode connected to Nexus (Nexus Auto, open-weight models only). At runtime the engine calls the Fireworks chat API through the Nexus router model. Real model ids that appear in the saved run logs are `deepseek-v4p1-flash-1017-ultrafast`, `deepseek-v4p1-flash-1214-ultrafast`, `glm-5p3`, and the requested router `nexus`. The loop makes many model calls per run (test generation, contract writing, fixes, breaker test generation, and re-locks), so model speed matters. No benchmark or speedup claim is made beyond what is recorded in the run logs.

## 3-minute demo script

1. Show the landing page at `/` and the docs at `/docs`.
2. Open the dashboard at `/app`.
3. Click **Run the vulnerable-vault demo**.
4. Watch the live timeline:
   - tests generated and locked (hash shown)
   - seed contract loaded
   - test re-lock if the test generator needs a fix
   - attempt passes
   - heuristic pre-check warning for the vulnerable function
   - breaker phase finds reentrancy findings
   - contract hardened
   - breaker round 2 passes all tests
   - final result: `passed`, hardening: `hardened`
5. Open **Open proof report** from the result card.
6. Show the hashes, findings table, heuristic findings (Addressed/Still flagged), contract source, and “How to verify”.
7. Publish the on-chain receipt with your own wallet, then verify the report hash at `/app/verify` and open the explorer link.
8. Download JSON, or print/save as PDF, and show the history page and saved run.

## What is real vs. what is not

Real and working:

- Locked test hashing and verification
- Main fix loop and broken-test regeneration
- Breaker pass with combined original + breaker tests
- Finding detection, contract fixes, and hardening status
- Saved run logs and history
- SSE live timeline
- Proof report endpoint with canonical report hash
- On-chain receipt registry on Arc Testnet, EIP-6963 wallet publishing, and read-only `/app/verify`
- Landing page, docs, dashboard, history, saved run, report, and verify pages
- Server-side demo allowlist and path rejection

Not claimed:

- It is not an audit and cannot prove a contract is safe.
- There is no authentication; hosted mode relies on abuse limits and is not attack-proof.
- There is no mainnet deployment flow, fiat on-ramp, multi-user support, or formal verification.
- A receipt only proves that the exact report hash existed at that time from that wallet; it does not prove the contract is safe.
- There are no invented customers, partners, testimonials, or performance metrics.
- The breaker pass is best-effort and limited to 3 rounds.

## Suggested next steps

- Add a Playwright/Cypress end-to-end suite for the dashboard and report flows.
- Add a contract-diff view between attempts and breaker fixes.
- Add optional export of the full run bundle (test files + contract + report).
- Add more demo seeds that cover different vulnerability classes.
- Add dependency updates and a security review before any real deployment use.

## Submission checklist

- [x] Engine, CLI, server, web app, docs, and proof report
- [x] Intentionally vulnerable demo contract
- [x] Real demo run saved under `runs/`
- [x] `npm run web:build` succeeds
- [x] No API key in frontend or committed files
- [x] Honest limitations and disclaimers
- [x] README and docs
