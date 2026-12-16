# Agent Guide

This file is for coding agents working on FixLoop. Read it before making changes.

## Project summary

FixLoop is a local, single-user tool that turns a plain-English contract spec into:

1. A locked Mocha/Chai test file (`test/Generated.test.js`)
2. A Solidity contract (`contracts/Generated.sol`) fixed against those tests
3. A breaker pass (`test/Breaker.test.js`) that attacks the contract
4. A saved run record and shareable proof report

It is an AI-assisted first draft, not a security audit.

## Commands

```bash
npm install
npm install --prefix web

npm run compile      # Hardhat compile
npm test             # Hardhat tests
npm run server       # Express API on 8787
npm run web          # Vite dev server on 5173
npm run web:build    # Production frontend build
```

CLI:

```bash
node fixloop.js "spec"
node fixloop.js "spec" --seed examples/VulnerableVault.sol
```

## Architecture map

- `src/engine.js` — core engine. Exports `runFixLoop(specInput, onEvent = () => {}, options = {})`.
  - Generates and locks tests, writes/fixes contract, runs main loop, runs breaker pass, emits events, saves `runs/<runId>.json`.
  - Main limits: `MAX_ATTEMPTS = 6`, `MAX_REGENERATIONS = 2`, `MAX_BREAKER_ROUNDS = 3`.
  - Prompts are built with `buildHardhat3Guide`, `buildTestSystemPrompt`, `buildBreakerSystemPrompt`, `buildContractSystemPrompt`.
- `fixloop.js` — thin CLI wrapper. Parses `--seed` and prints readable event output.
- `server/server.js` — Express API on port 8787.
  - `POST /api/runs`
  - `GET /api/runs`
  - `GET /api/runs/:id`
  - `GET /api/runs/:id/events` (SSE)
  - `GET /api/runs/:id/report` (normalized proof report + `reportHash`)
- `web/` — Vite + React 19 + React Router 7 frontend.
  - Routes: `/`, `/docs`, `/app`, `/app/history`, `/app/runs/:id`, `/app/runs/:id/report`, `/app/verify`.
  - Design tokens: `web/src/styles/tokens.css`.
  - Dashboard shell: `web/src/pages/DashboardApp.jsx`.
  - Report page: `web/src/pages/ReportPage.jsx`.
  - Verify page: `web/src/pages/VerifyPage.jsx`.
  - Wallet publish flow: `web/src/components/OnChainReceiptPanel.jsx`, `ConnectWalletModal.jsx`, `web/src/hooks/useWalletConnection.js`, `web/src/config/arc.js`.
  - Landing/docs: `web/src/pages/LandingPage.jsx`, `web/src/pages/DocsPage.jsx`.
- `contracts/` — `Counter.sol` sample, `Generated.sol` generated, `BreakerAttacker.sol` helper, `FixLoopRegistry.sol` on-chain receipt registry.
- `scripts/deploy-registry.js` — deploys `FixLoopRegistry` to Arc Testnet from root `.env`.
- `examples/VulnerableVault.sol` — intentionally vulnerable demo seed.
- `test/` — `Counter.js` sample, `Registry.test.js`, `Generated.test.js`, `Breaker.test.js`.
- `runs/` — saved JSON run records (ignored by git).
- `docs/sample-report.json` — real proof report for run `2026-12-16T09-11-24-207Z`.

## Non-negotiable rules

1. **Never commit `.env` or `web/.env` or secrets.** Both are ignored. `.env.example` and `web/.env.example` may contain placeholders only. `DEPLOYER_PRIVATE_KEY` is only for deploying the registry and should use a throwaway test wallet.
2. **The Fireworks key stays server-side.** Never send it to the browser, log it, or include it in events/responses.
3. **The server never holds a wallet key.** On-chain receipts are signed by the user's own wallet via EIP-6963. Do not use `window.ethereum` directly.
4. **Do not weaken tests to make a contract pass.** Locked test rules must stay intact.
5. **Only the engine may re-lock tests.** Contract repair prompts must only return contract source.
6. **Do not accept client file paths.** The server allowlists the exact demo id `vulnerable-vault` → `examples/VulnerableVault.sol`. Reject `seedContract`, `seed`, `seedFile`, `path`, `file`, `contractPath`.
7. **Keep one run at a time.** Return 409 if a run is active.
8. **Do not invent metrics, customers, logos, testimonials, or partners.** Use real run numbers only.
9. **Always show the disclaimer:** “AI-assisted first draft. Not a security audit.”
10. **No browser `alert()`.** Use in-app toasts.
11. **Respect reduced motion** in CSS and keep mobile layouts real, not squeezed desktop.

## Engine behavior details

- Main test file: `test/Generated.test.js`.
- Breaker test file: `test/Breaker.test.js`.
- Contract file: `contracts/Generated.sol`.
- Seeded runs copy the seed into `contracts/Generated.sol` and use the seed contract name in prompts.
- Broken test classification: `TypeError`, `ReferenceError`, `SyntaxError` in test code (plus clear test-runner errors such as `require is not defined`). These trigger test regeneration and re-locking, max 2 per file, not counted as contract attempts.
- Assertion failures and unexpected reverts are contract failures or real findings.
- Stuck detection: normalized error output repeating on two consecutive attempts stops the run as `stuck`.
- Breaker findings record: `id`, `attack`, `source` (normalized to `Breaker.test.js` for breaker tests), `whatHappened`, `fixed`, `round`, `fixedRound`.
- Hardening statuses: `hardened`, `no_findings`, `unverified_risk`, `unresolved`; `not_run` if the main loop fails.
- Before breaker tests are generated, `scanForReentrancyRisk` runs a deterministic heuristic scan (external call before state update without a detected reentrancy guard). This is a heuristic, not a full analyzer. Heuristic warnings are recorded separately and never treated as confirmed findings.
- If the heuristic flags a risk and a breaker round reports 0 findings, the engine regenerates the breaker tests once with a stricter prompt naming the flagged function. If it still finds nothing, hardening is `unverified_risk` instead of `no_findings`.
- After the breaker phase ends, the final contract is re-scanned. Earlier heuristic warnings keep their original text and are marked `addressed` (green) or `still_flagged` (amber).
- Run logs include `events`, `attempts`, `breaker`, `contractSource`, `hardening`, `heuristicWarnings`, `finalHeuristicWarnings`, `result`, `attemptsUsed`, `totalTimeSeconds`.
- On-chain receipt: `FixLoopRegistry` is at `0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB` on Arc Testnet (chain ID `5042002`). A receipt proves only that the report hash existed at that time from that wallet; it does not prove the contract is safe. `reportHash` and contract SHA-256 are converted to bytes32 before publishing.

## Report canonicalization

`GET /api/runs/:id/report` returns `reportCanonical` and `reportHash`.

`reportHash = sha256(reportCanonical)`, where `reportCanonical` is canonical JSON (keys sorted alphabetically at every level, no whitespace) of only:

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

Do not change these fields without updating the server, the report page “How to verify” section, and the docs.

## Dashboard/history quirks

- Saved-run timeline uses event order, not timestamp sorting. `Breaker finished` is a separate timeline item after breaker rounds.
- Findings from the breaker must display `Breaker.test.js`.
- Stale logs with status `running`, no `run_finished`, and no active run are listed as `interrupted`. History shows “Interrupted”; do not show the proof-report button for running/interrupted runs.
- Result card and finished history cards show “Open proof report”.
- `web/src/styles/marketing.css` contains landing, docs, report, and print styles. `web/src/styles/app.css` contains dashboard shell styles. Shared tokens live in `web/src/styles/tokens.css`.

## Windows / Git Bash notes

- The project is developed on Windows with Git Bash. `path.relative` in engine events may use backslashes; that is expected.
- Vite runs with `strictPort: true` on 5173. If an old Vite process is still running, stop it before starting a new one.
- If you start background servers during testing, kill the actual node/vite process and verify ports 8787 and 5173 are closed.

## Change checklist

Before finishing a change:

1. Run `npm run web:build` if you touched `web/`.
2. Run `node --check` on modified `.js` files.
3. Run `npm run compile` and `npm test` if you touched contracts/engine/seed behavior.
4. Test API changes with `curl` against a running server.
5. Verify `/`, `/docs`, `/app`, `/app/history`, `/app/runs/:id`, and `/app/runs/:id/report` still load.
6. Check `git status` and ensure `.env`, `node_modules`, `runs/`, `artifacts/`, `cache/`, `types/`, and `web/dist/` are not staged.
7. Do not commit unrelated untracked files.
