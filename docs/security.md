# Security and Limits

FixLoop is an AI-assisted contract hardening tool that can run locally or be hosted as one Express service. It is **not a security audit** and cannot prove a contract is safe.

## Key handling

- `FIREWORKS_API_KEY` is read from `.env` by `dotenv` inside the server/engine process.
- The key stays on the server. It is never sent to the browser, written to run logs, included in SSE events, or returned by any API endpoint.
- `.env` is ignored by `.gitignore`. `.env.example` contains placeholders only.
- The frontend never asks for an API key.
- The app can be hosted publicly as one Express service (API plus built web app). There is no authentication; public hosting relies on the abuse limits below. These protections are not attack-proof.

## Network and API hardening

- Backend binds to `PORT` (default `8787`); Vite dev server runs on port `5173`.
- CORS allows `ALLOWED_ORIGIN` when set; otherwise same-origin and `http://localhost:5173` for development.
- JSON request bodies are limited to `16kb`.
- Global rate limit: 120 requests per 60 seconds per IP.
- `POST /api/runs` has an additional limit of 10 requests per 60 seconds per IP.
- Run ids are validated against `^[0-9A-Za-z._-]+$` before reading files.
- Only one run can execute at a time. A second `POST /api/runs` returns HTTP 409.
- `POST /api/runs` validates that `spec` is a non-empty string of at most 1,500 characters.
- Client-supplied file paths are rejected. Fields such as `seedContract`, `seed`, `seedFile`, `path`, `file`, and `contractPath` return HTTP 400.
- The only demo seed is the fixed allowlist mapping `demo: "vulnerable-vault"` → `examples/VulnerableVault.sol`.

## Hosted mode and abuse limits

- In production, Express serves `web/dist` and falls back to `index.html` for React Router routes such as `/docs`, `/app`, `/app/history`, and `/app/verify`.
- `ALLOWED_ORIGIN` configures the allowed cross-origin browser origin. By default, same-origin and `http://localhost:5173` are allowed for development.
- `PORT` configures the listen port (default `8787`). `RUNS_DIR` configures the run-log directory (default `./runs`) for a persistent volume.
- `RUNS_ENABLED=false` refuses new runs with a friendly message while History, reports, and Verify continue to work.
- Abuse limits are configurable by env vars with safe defaults:
  - `MAX_CUSTOM_RUNS_PER_IP_PER_HOUR=3`
  - `MAX_DEMO_RUNS_PER_IP_PER_HOUR=6`
  - `DAILY_RUN_CAP=60`
- One run at a time globally is still enforced; a concurrent start returns HTTP 409. Over-limit requests return HTTP 429 with a plain explanation.
- The server trusts one proxy hop (`app.set("trust proxy", 1)`) so per-IP limits use the forwarded client IP correctly.
- Hardhat compile and test runs as a child process with a scrubbed environment: only allowlisted system variables such as `PATH`, `HOME`/`USERPROFILE`, `TEMP`, `NODE_ENV`, and Windows system paths are passed. `FIREWORKS_API_KEY`, `FIXLOOP_*`, `DEPLOYER_PRIVATE_KEY`, `ARC_RPC_URL`, and other secrets are never present in that child environment.
- Each Hardhat run has a 120-second timeout. On timeout, the child process tree is killed and captured output is capped at 100,000 characters.
- Specs that look like instruction-injection or exfiltration attempts are rejected with a friendly message. Generated test files are statically checked for `process.env`, `require("fs")`, `child_process`, `fetch(`, `http`, `https`, `net`, and `eval`; a forbidden file is regenerated once.
- Outgoing SSE events, run logs, error messages, and reports pass through a secret scrubber that masks exact matches of the key values.

These protections reduce casual abuse and accidental leakage. They do **not** make the system attack-proof, prevent every prompt-injection variant, or guarantee model output is safe. The hosted demo's model key is temporary and will stop working after the hackathon.

## Locked-test rule

- The original test file `test/Generated.test.js` is generated once from the spec, hashed with SHA-256, and locked.
- The engine verifies the locked test hash before every compile/test attempt. If the file changes, the run stops with an error.
- Contract repair prompts only ask for corrected contract source and write only to `contracts/Generated.sol`. The model is never asked to edit the locked tests.
- The breaker test file `test/Breaker.test.js` is also hashed and locked with the same rule.
- Broken tests are the only re-lock path: when a failure is a `TypeError`, `ReferenceError`, or `SyntaxError` in test code, the engine regenerates that test file, computes a new hash, and re-locks it. The limit is 2 regenerations per test file per run, and regenerations are not counted as contract attempts.
- Assertion failures and unexpected reverts are treated as contract failures or real breaker findings, not test bugs.
- If the same normalized error output appears on two consecutive attempts, the loop stops early as `stuck`.

## Seeded demo contract

`examples/VulnerableVault.sol` is intentionally vulnerable. It contains a classic reentrancy bug and exists only to demonstrate that the breaker pass can find and fix a real issue.

Never deploy it. The engine copies it into `contracts/Generated.sol` only when the server receives the allowlisted `demo: "vulnerable-vault"` id.

## Proof report integrity

- `GET /api/runs/:id/report` returns a normalized report built from the saved run.
- `contractSha256` is SHA-256 over the exact `contractSource` string.
- `reportHash` is SHA-256 over `reportCanonical`: a canonical JSON object containing only:
  - `attemptsUsed`
  - `breakerTestHash`
  - `contractSha256`
  - `findingsCount`
  - `findingsFixedCount`
  - `hardening`
  - `result`
  - `spec`
  - `testHash`
- Canonical JSON sorts object keys alphabetically at every level and uses no whitespace.
- `reportCanonical` is returned so anyone can recompute `reportHash`.
- This is a tamper-evident integrity check for the report content. It is **not** a digital signature, notarization, or proof that the contract is correct.

## On-chain receipt (Arc Testnet)

- `FixLoopRegistry` is deployed on Arc Testnet (chain ID `5042002`) at `0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB` (https://explorer.testnet.arc.io/address/0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB).
- Publishing uses the user's own wallet discovered through EIP-6963. The server never holds a wallet key or signs for the user.
- `publish` reverts if the same `reportHash` was already published, so receipts cannot be overwritten.
- `/app/verify` reads receipts with a public read-only RPC endpoint and needs no wallet.
- `DEPLOYER_PRIVATE_KEY` is only needed for deploying the registry. Use a throwaway test wallet, keep it in root `.env`, and never commit it. `VITE_REGISTRY_ADDRESS` is public and belongs in `web/.env` exactly at `web/.env`.
- A receipt proves only that this exact report hash existed at that time from that wallet. It does **not** prove the contract is safe.

## LLM and prompt risks

- Models can make mistakes, miss bugs, or write brittle tests.
- Generated tests and contracts should be reviewed by a human.
- The breaker pass is best-effort and limited to 3 rounds; an unresolved finding is reported honestly as `unresolved`.
- A deterministic heuristic pre-check flags functions that appear to make an external call before updating state without a detected reentrancy guard. It is not a full analyzer. If the heuristic flags a risk but the breaker tests do not confirm it, hardening is `unverified_risk` and the exact warning is “Heuristic flagged a possible issue the attack tests did not confirm. Review manually.” After the breaker phase, the final contract is re-scanned and earlier warnings are kept as history and marked Addressed or Still flagged.
- The engine strips markdown code fences and constrains prompts, but it cannot guarantee model output is safe.
- Prompt injection from a spec is possible in principle; treat generated output as untrusted code.

## Dependency and supply-chain notes

- `npm audit` currently reports transitive advisories in the Hardhat/tooling dependency tree. Review and update dependencies before using this beyond a local demo.
- The project uses Hardhat 3.25, ethers 6, Mocha/Chai, Express 5, React 19, Vite 8, and React Router 7. Keep dependencies patched.
- The server executes Hardhat as a subprocess against generated files in the project workspace. Run it in a disposable local workspace, not on a shared production host.

## Plain-language limits

FixLoop is an AI-assisted first draft. It cannot prove a contract is safe. Passing tests, a green breaker pass, and a valid report hash do not replace a professional security audit, especially for anything holding real funds.
