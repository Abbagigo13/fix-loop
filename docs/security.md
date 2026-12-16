# Security and Limits

FixLoop is a local, single-user, AI-assisted contract hardening tool. It is **not a security audit** and cannot prove a contract is safe.

## Key handling

- `FIREWORKS_API_KEY` is read from `.env` by `dotenv` inside the server/engine process.
- The key stays on the server. It is never sent to the browser, written to run logs, included in SSE events, or returned by any API endpoint.
- `.env` is ignored by `.gitignore`. `.env.example` contains placeholders only.
- The frontend never asks for an API key.
- Do not expose the backend to the public internet. There is no authentication because this is designed as a local tool.

## Network and API hardening

- Backend binds to port `8787`; Vite dev server runs on port `5173`.
- CORS allows only `http://localhost:5173`.
- JSON request bodies are limited to `16kb`.
- Global rate limit: 120 requests per 60 seconds per IP.
- `POST /api/runs` has an additional limit of 10 requests per 60 seconds per IP.
- Run ids are validated against `^[0-9A-Za-z._-]+$` before reading files.
- Only one run can execute at a time. A second `POST /api/runs` returns HTTP 409.
- `POST /api/runs` validates that `spec` is a non-empty string of at most 1,500 characters.
- Client-supplied file paths are rejected. Fields such as `seedContract`, `seed`, `seedFile`, `path`, `file`, and `contractPath` return HTTP 400.
- The only demo seed is the fixed allowlist mapping `demo: "vulnerable-vault"` → `examples/VulnerableVault.sol`.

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

## LLM and prompt risks

- Models can make mistakes, miss bugs, or write brittle tests.
- Generated tests and contracts should be reviewed by a human.
- The breaker pass is best-effort and limited to 3 rounds; an unresolved finding is reported honestly as `unresolved`.
- A deterministic heuristic pre-check flags functions that appear to make an external call before updating state without a detected reentrancy guard. It is not a full analyzer. If the heuristic flags a risk but the breaker tests do not confirm it, hardening is `unverified_risk` and the exact warning is “Heuristic flagged a possible issue the attack tests did not confirm. Review manually.”
- The engine strips markdown code fences and constrains prompts, but it cannot guarantee model output is safe.
- Prompt injection from a spec is possible in principle; treat generated output as untrusted code.

## Dependency and supply-chain notes

- `npm audit` currently reports transitive advisories in the Hardhat/tooling dependency tree. Review and update dependencies before using this beyond a local demo.
- The project uses Hardhat 3.25, ethers 6, Mocha/Chai, Express 5, React 19, Vite 8, and React Router 7. Keep dependencies patched.
- The server executes Hardhat as a subprocess against generated files in the project workspace. Run it in a disposable local workspace, not on a shared production host.

## Plain-language limits

FixLoop is an AI-assisted first draft. It cannot prove a contract is safe. Passing tests, a green breaker pass, and a valid report hash do not replace a professional security audit, especially for anything holding real funds.
