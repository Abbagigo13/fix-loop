# Testing FixLoop

This document covers how to test the engine, the Hardhat contracts, the API server, and the web app, plus what is currently verified and what is not.

> FixLoop is an AI-assisted first draft. Passing tests do not prove a contract is safe.

## Prerequisites

- Node.js 24 (recommended; the project uses Hardhat 3.25 and Vite 8)
- Git Bash on Windows
- Dependencies installed:

```bash
npm install
npm install --prefix web
```

- A `.env` file in the project root:

```dotenv
FIREWORKS_API_KEY=your_fireworks_api_key_here
FIXLOOP_MODEL=nexus
```

`FIXLOOP_MODEL` is optional; if omitted, the engine falls back to `nexus`. Never commit `.env`.

## 1. Hardhat sample tests

The project starts with a tiny sample contract and test:

- `contracts/Counter.sol`
- `test/Counter.js`

Run them with:

```bash
npm run compile
npm test
```

`npm test` runs all Mocha test files under `test/`, including generated files if they exist.

To run only the sample test:

```bash
npx hardhat test test/Counter.js
```

## 2. Engine CLI

The CLI is a thin wrapper around `src/engine.js`.

```bash
node fixloop.js "A simple escrow: a buyer deposits ETH for a seller, the buyer can release funds to the seller, and the seller cannot withdraw before release."
```

What the engine does:

1. Generates `test/Generated.test.js` from the spec.
2. Hashes it with SHA-256 and locks it.
3. Generates `contracts/Generated.sol` (or copies a seed contract).
4. Runs up to 6 compile/test attempts.
5. On failure, sends the contract and error output back to the model for a corrected contract only.
6. If the test file itself has a `TypeError`, `ReferenceError`, or `SyntaxError`, treats it as a broken test and regenerates/re-locks it (max 2 regenerations, not counted as contract attempts).
7. Stops early as `stuck` if the same normalized error repeats on two consecutive attempts.
8. After the main loop passes, runs a deterministic heuristic reentrancy pre-check, then the breaker phase (max 3 rounds) against `test/Breaker.test.js`. If the heuristic flags a risk and a breaker round reports 0 findings, the engine regenerates the breaker tests once with a stricter prompt. If it still finds nothing, hardening becomes `unverified_risk`. After the breaker phase ends, the final contract is re-scanned and earlier heuristic warnings are kept as history and marked Addressed or Still flagged.
9. Saves the run record to `runs/<runId>.json`.

The CLI prints a readable summary, including the breaker phase and hardening status.

### Seeded vulnerable-vault demo

```bash
node fixloop.js "A vault where users deposit ETH and can withdraw only their own balance, never more than they deposited, and other users' funds can never be taken." --seed examples/VulnerableVault.sol
```

`examples/VulnerableVault.sol` is intentionally vulnerable and must never be deployed. In saved run `2026-12-16T11-11-55-008Z`:

- Main tests passed after one broken-test check and 1 contract attempt.
- Breaker found 3 findings and fixed 3.
- Breaker round 1: 11 passed, 3 failed.
- Breaker round 2: 14 passed, 0 failed.
- Hardening: `hardened`.
- Total time: 32.25s.

LLM output is non-deterministic, so exact attempt counts, findings, or model names can vary between runs.

## 3. API server tests

Start the backend:

```bash
npm run server
```

It listens on `http://localhost:8787`.

### Validation and one-run-at-a-time

Reject an empty spec:

```bash
curl -s -w "\nHTTP %{http_code}\n" -X POST http://localhost:8787/api/runs \
  -H "Content-Type: application/json" \
  -d '{"spec":"   "}'
```

Expected: HTTP 400.

Reject a client-supplied file path:

```bash
curl -s -w "\nHTTP %{http_code}\n" -X POST http://localhost:8787/api/runs \
  -H "Content-Type: application/json" \
  -d '{"spec":"A vault test","seedContract":"examples/VulnerableVault.sol"}'
```

Expected: HTTP 400 with `{"error":"Custom file paths are not accepted."}`.

Start a run and immediately start another:

```bash
curl -s -X POST http://localhost:8787/api/runs \
  -H "Content-Type: application/json" \
  -d '{"spec":"A simple escrow: a buyer deposits ETH for a seller, the buyer can release funds to the seller, and the seller cannot withdraw before release."}'
```

While it is active, a second `POST /api/runs` returns HTTP 409.

### Demo run through the API

```bash
curl -s -X POST http://localhost:8787/api/runs \
  -H "Content-Type: application/json" \
  -d '{"spec":"A vault where users deposit ETH and can withdraw only their own balance, never more than they deposited, and other users'\'' funds can never be taken.","demo":"vulnerable-vault"}'
```

The server maps the fixed demo id `vulnerable-vault` to `examples/VulnerableVault.sol`. The client never sends a file path.

### SSE event stream

Use the returned run id:

```bash
curl -N http://localhost:8787/api/runs/<run-id>/events
```

Expected event order for a seeded demo run:

```text
run_started
tests_generated
contract_generated
attempt_started
attempt_result
tests_relocked (if a broken test was regenerated)
attempt_started
attempt_result
breaker_started (includes heuristicWarnings)
breaker_tests_generated
breaker_tests_generated (re-lock with reason: heuristic_zero_findings if heuristic flagged a risk and 0 findings)
breaker_result
finding_detected (one or more)
contract_generated (breaker_fix)
breaker_result
finding_fixed (one or more)
breaker_finished (status: hardened | no_findings | unverified_risk | unresolved)
run_finished
```

Every event includes `type`, `runId`, and `timestamp`. See `docs/architecture.md` and the in-app Docs page for full event fields. Heuristic warnings are not confirmed findings; when the heuristic flags a risk and the stricter retry still finds nothing, the run ends with `hardening: "unverified_risk"` and the exact message “Heuristic flagged a possible issue the attack tests did not confirm. Review manually.” After the final contract re-scan, each warning keeps its original text and is marked `Addressed: the final contract no longer matches this pattern` or `Still flagged: review manually`.

### Saved runs and proof reports

List runs:

```bash
curl http://localhost:8787/api/runs
```

Fetch a saved record:

```bash
curl http://localhost:8787/api/runs/<run-id>
```

Fetch the normalized proof report:

```bash
curl http://localhost:8787/api/runs/<run-id>/report
```

Expected report behavior:

- Unknown id: HTTP 404
- Active run: HTTP 409 `{"error":"Run is still running."}`
- Stale log marked running with no `run_finished` and no active run: report result `interrupted`
- Finished run: HTTP 200 with `reportCanonical`, `reportHash`, hashes, attempts, breaker rounds, findings, contract source, and `contractSha256`

### Verify report hashes

Save the report JSON as `report.json`, then run:

```bash
node -e 'const fs=require("fs"),c=require("crypto");const r=JSON.parse(fs.readFileSync("report.json","utf8"));console.log(c.createHash("sha256").update(r.contractSource,"utf8").digest("hex"))'
```

Compare that to `contractSha256`.

Recompute the canonical report string and `reportHash`:

```bash
node -e 'const fs=require("fs"),c=require("crypto");const r=JSON.parse(fs.readFileSync("report.json","utf8"));const core={attemptsUsed:r.attemptsUsed,breakerTestHash:r.breakerTestHash,contractSha256:r.contractSha256,findingsCount:r.findingsCount,findingsFixedCount:r.findingsFixedCount,hardening:r.hardening,result:r.result,spec:r.spec,testHash:r.testHash};const canonical=JSON.stringify(core);console.log("canonical matches:",canonical===r.reportCanonical);console.log("reportHash:",c.createHash("sha256").update(canonical,"utf8").digest("hex"));console.log("expected:  ",r.reportHash);'
```

The canonical core fields are:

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

Keys are sorted alphabetically at every level and serialized with no whitespace.

## 4. On-chain receipt (Arc Testnet)

Registry: `0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB` on Arc Testnet (chain ID `5042002`). Explorer: https://explorer.testnet.arc.io/address/0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB.

Run the registry tests:

```bash
npx hardhat test test/Registry.test.js
```

Expected: publish stores publisher, timestamp and contract hash; `ReportPublished` is emitted; duplicate publish reverts; unknown hash returns an empty receipt.

Verify the saved demo receipt for report hash `51db37df891871dda4189350e0f0eeea6135f777ef9db00f205c28b2b19ddbb5`:

```bash
curl -s http://localhost:8787/api/runs/2026-12-16T09-11-24-207Z/report | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s);console.log(r.reportHash)})'
```

The on-chain transaction is `0xe9fad2ce965d60f8bf66ee17c57b6b4a5cee1b96e28f2d559c82c32a75b9f16b` on Arc Testnet. The report page publish flow was tested with Rabby via EIP-6963. Manual checks for the publish flow:

- No wallet installed: friendly empty state with install links.
- Wrong network: one message and Add/switch button; no transaction sent.
- Zero native USDC balance: faucet message and link.
- `estimateGas` failure: friendly message.
- Waiting for wallet confirmation with Cancel; 60s timeout shows Retry.
- Pending state with transaction hash and explorer link; 90s timeout says still pending and links to the explorer.
- Rejected, insufficient funds, wrong network, already published, and unknown errors map to human messages; technical details go to the console only.
- `/app/verify` works read-only with no wallet and shows empty/error/found states.

A receipt only proves that the exact report hash existed at that time from that wallet. It does not prove the contract is safe.

## 5. Frontend checks

Start the frontend in a second terminal:

```bash
npm run web
```

Open:

- `http://localhost:5173/` — landing page
- `http://localhost:5173/docs` — docs
- `http://localhost:5173/app` — dashboard
- `http://localhost:5173/app/history` — history
- `http://localhost:5173/app/runs/<run-id>` — saved run
- `http://localhost:5173/app/runs/<run-id>/report` — printable proof report

Production build check:

```bash
npm run web:build
```

Manual checks:

- Landing page nav and mobile menu work.
- `/docs` table of contents highlights sections while scrolling and collapses on mobile.
- Dashboard New Run panel has a live 1500-character counter and example chips.
- The vulnerable-vault demo starts from the secondary button.
- Live timeline receives SSE events, shows active pulsing state, models, timer, findings, and final result.
- Result card shows the contract source with copy button and “Open proof report”.
- History shows finished runs with “Open proof report”; interrupted/running runs do not show it.
- Proof report buttons download JSON, copy the report link, and print/save as PDF with the light print stylesheet.
- Server status chip polls `GET /api/runs` every 15 seconds.
- Server offline shows an error state with retry.
- One-run-at-a-time 409 shows an in-app toast/inline message, never a browser `alert()`.

## 6. Current verification status

Verified manually during development:

- `npm run compile` and `npm test` pass with the sample tests and generated demo tests.
- `npm run web:build` succeeds.
- Seeded vulnerable-vault demo run `2026-12-16T11-11-55-008Z`:
  - Main tests passed after 1 contract attempt.
  - Breaker found 3 findings and fixed 3.
  - Breaker round 1: 11 passed, 3 failed.
  - Breaker round 2: 14 passed, 0 failed.
  - Hardening status: `hardened`.
  - Total time: 32.25s.
- Proof report endpoint returned a report for the saved demo run; `contractSha256` and `reportHash` recomputed correctly with the documented Node commands.
- `docs/sample-report.json` is a real report for run `2026-12-16T09-11-24-207Z` and contains no API key, private key, or local file paths.
- Report endpoint returned 404 for an unknown id and 409 while a run was active.
- Server list marked a stale running log as `interrupted`.
- `/`, `/docs`, `/app`, `/app/history`, `/app/runs/:id`, `/app/runs/:id/report`, and `/app/verify` served the SPA during local testing.
- `FixLoopRegistry` tests pass (`test/Registry.test.js`), including publish, duplicate revert, event emission, and unknown receipt.
- The on-chain receipt for run `2026-12-16T09-11-24-207Z` was confirmed via Arc Testnet RPC: report hash `51db37df891871dda4189350e0f0eeea6135f777ef9db00f205c28b2b19ddbb5`, transaction `0xe9fad2ce965d60f8bf66ee17c57b6b4a5cee1b96e28f2d559c82c32a75b9f16b`.

## 7. Known gaps

- There is no automated browser E2E suite (Playwright/Cypress) yet.
- LLM behavior is non-deterministic; test counts and model names can vary.
- The breaker pass is best-effort and can miss bugs. The deterministic reentrancy pre-check is a small heuristic, not a full static analyzer; its warnings are recorded separately and `unverified_risk` means manual review is still needed.
- Generated tests can be brittle if the model writes exact timestamp or gas-sensitive assertions; the prompts include guidance, but model output still varies.
- `npm audit` reports transitive advisories in the Hardhat/tooling dependency tree; review before production use.
- Nothing here replaces a professional security audit.
