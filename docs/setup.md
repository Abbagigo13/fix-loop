# Setup Guide

This project runs locally on Windows with Git Bash (it also works on macOS/Linux with the same commands) and can be hosted as one Express service. See the hosted/production section below.

## Requirements

- Node.js 24 recommended (project uses Hardhat 3.25 and Vite 8)
- npm (comes with Node.js)
- Git for Windows (Git Bash)
- A Fireworks API key with access to the configured model or the `nexus` router

Check your tools in Git Bash:

```bash
node --version
npm --version
git --version
```

## 1. Clone and install

```bash
git clone <your-repo-url> fixloop
cd fixloop
```

Install root dependencies (engine, server, Hardhat) and web dependencies:

```bash
npm install
npm install --prefix web
```

The root `package.json` and `web/package.json` are separate. `npm run web` runs Vite inside `web/`, so the second install is required.

## 2. Configure environment

Create `.env` in the project root:

```dotenv
FIREWORKS_API_KEY=your_fireworks_api_key_here
FIXLOOP_MODEL=nexus
ARC_RPC_URL=
DEPLOYER_PRIVATE_KEY=
```

- `FIREWORKS_API_KEY` is required and is read on the server only.
- `FIXLOOP_MODEL` is optional. If omitted, the engine falls back to `nexus`.
- `ARC_RPC_URL` and `DEPLOYER_PRIVATE_KEY` are only needed if you deploy `FixLoopRegistry` yourself. Use a throwaway test wallet for `DEPLOYER_PRIVATE_KEY`, never commit it, and never paste it into chat.
- Never commit `.env`. It is listed in `.gitignore`.
- `.env.example` contains placeholders only and is safe to commit.
- The frontend never asks for or receives the API key.

To enable the on-chain receipt UI, create `web/.env`:

```dotenv
VITE_REGISTRY_ADDRESS=0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB
```

`web/.env` must be exactly at `web/.env`, not the root `.env`, because Vite loads environment files from `web/`. `web/.env.example` has an empty placeholder. Never commit `web/.env`.

## 3. Start the app

Use two Git Bash terminals.

Terminal 1 — backend:

```bash
npm run server
```

Backend: `http://localhost:8787`

Terminal 2 — frontend:

```bash
npm run web
```

Frontend: `http://localhost:5173`

Open `http://localhost:5173`.

Routes:

- `/` — landing page
- `/docs` — documentation
- `/app` — dashboard
- `/app/history` — run history
- `/app/runs/:id` — saved run
- `/app/runs/:id/report` — proof report
- `/app/verify` — read-only on-chain receipt lookup by reportHash

## 4. Useful commands

```bash
npm run compile      # Hardhat compile
npm test             # Hardhat tests
npm run server       # Express API on 8787
npm run web          # Vite dev server on 5173
npm run web:build    # Production build of the frontend
```

Direct CLI usage:

```bash
node fixloop.js "A simple escrow: a buyer deposits ETH for a seller, the buyer can release funds to the seller, and the seller cannot withdraw before release."
```

Seeded vulnerable-vault demo from the CLI:

```bash
node fixloop.js "A vault where users deposit ETH and can withdraw only their own balance, never more than they deposited, and other users' funds can never be taken." --seed examples/VulnerableVault.sol
```

The same demo from the UI uses the server-side allowlisted id:

```json
{ "spec": "...", "demo": "vulnerable-vault" }
```

The server maps `vulnerable-vault` to `examples/VulnerableVault.sol`; client-supplied paths are rejected.

## 5. Deploy FixLoopRegistry (optional)

The deployed registry on Arc Testnet is `0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB` (chain ID `5042002`, explorer `https://explorer.testnet.arc.io/address/0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB`).

To deploy your own copy, put `ARC_RPC_URL=https://rpc.testnet.arc.io` and a throwaway wallet's `DEPLOYER_PRIVATE_KEY` in root `.env`, fund that wallet with testnet USDC from `https://faucet.circle.com`, then run:

```bash
npm run compile
node scripts/deploy-registry.js
```

The script prints the contract address and explorer link. Put the address in `web/.env` as `VITE_REGISTRY_ADDRESS=...` and restart `npm run web` if it is already running. The server never holds the deployer key.

## 6. Verify the API

List runs:

```bash
curl http://localhost:8787/api/runs
```

Fetch a proof report:

```bash
curl http://localhost:8787/api/runs/<run-id>/report
```

Stream events:

```bash
curl -N http://localhost:8787/api/runs/<run-id>/events
```

## 7. Troubleshooting

### Windows / Git Bash

- Run installers and Nexus/OpenCode setup commands in **Git Bash**, matching the rest of this guide.
- Restart the terminal after installing Node.js, Git, or other tools so PATH changes take effect.
- `VITE_REGISTRY_ADDRESS` must be in `web/.env` exactly at `web/.env`, not the root `.env`.
- Wallet network issues: use **Add / switch to Arc Testnet** in the app, or add it manually with Chain ID `5042002`, RPC `https://rpc.testnet.arc.io`, symbol `USDC`, and explorer `https://explorer.testnet.arc.io`.
- If no wallet appears in the chooser, the wallet must support EIP-6963; install/update a compatible wallet and refresh.

### Port already in use

- Backend uses `8787`; stop the other process or change the port in `server/server.js`.
- Frontend uses `5173` with `strictPort: true`. Stop any existing Vite process before running `npm run web`.

### Server says online/offline chip is offline

Start the backend with `npm run server`. The dashboard polls `GET /api/runs` every 15 seconds.

### `FIREWORKS_API_KEY is missing`

Create `.env` in the project root with `FIREWORKS_API_KEY=...`. Restart the backend after editing `.env`.

### Model access error

If the configured model is not available on your Fireworks plan, use `FIXLOOP_MODEL=nexus` or another model your account can access. The engine records both requested and resolved models.

### Tests fail unexpectedly

Generated tests are model output and can be brittle. Check the attempt timeline and error output. Broken test-code errors (`TypeError`, `ReferenceError`, `SyntaxError`) are regenerated up to 2 times; assertion failures are treated as contract failures.

### Hardhat or Vite version issues

Use Node.js 24. The project was built and tested with Hardhat 3.25, ethers 6, React 19, and Vite 8.

## 8. Project files you should know

- `src/engine.js` — core engine (`runFixLoop`)
- `fixloop.js` — CLI wrapper
- `server/server.js` — Express API, SSE, report endpoint
- `scripts/deploy-registry.js` — deploys `FixLoopRegistry` to Arc Testnet
- `contracts/FixLoopRegistry.sol` — on-chain report receipt registry
- `test/Registry.test.js` — registry tests
- `web/` — landing, docs, dashboard, report, verify page
- `web/.env` — frontend registry address (`VITE_REGISTRY_ADDRESS`), never committed
- `examples/VulnerableVault.sol` — intentionally vulnerable demo seed
- `contracts/Generated.sol`, `test/Generated.test.js`, `test/Breaker.test.js` — generated per run
- `runs/` — saved run JSON records (ignored by git)
- `web/src/styles/tokens.css` — shared design tokens
- `docs/sample-report.json` — real proof report for run `2026-12-16T09-11-24-207Z`

## 9. Hosted / production mode

Build the frontend first:

```bash
npm run web:build
```

Then run Express in production mode. It serves `web/dist` and the API on one port, with SPA fallback for `/docs`, `/app`, `/app/history`, `/app/verify`, and report routes:

```bash
NODE_ENV=production PORT=8787 RUNS_DIR=./runs ALLOWED_ORIGIN=http://localhost:8787 node server/server.js
```

Use `ALLOWED_ORIGIN` for the public browser origin if it differs from the server origin. Available hosting env vars:

- `PORT` — listen port (default `8787`)
- `RUNS_DIR` — run-log directory (default `./runs`), useful for a persistent volume
- `ALLOWED_ORIGIN` — allowed cross-origin browser origin (default same-origin and `http://localhost:5173`)
- `RUNS_ENABLED` — set to `false` to refuse new runs while keeping History, reports, and Verify working
- `MAX_CUSTOM_RUNS_PER_IP_PER_HOUR` — default `3`
- `MAX_DEMO_RUNS_PER_IP_PER_HOUR` — default `6`
- `DAILY_RUN_CAP` — default `60`

At startup, missing files from `seed-runs/` are copied into `RUNS_DIR` so the two demo runs remain available. Hardhat child processes run with a scrubbed environment (no `FIREWORKS_API_KEY`, `FIXLOOP_*`, `DEPLOYER_PRIVATE_KEY`, or `ARC_RPC_URL`), a 120-second timeout, a process-tree kill on timeout, and capped output. The hosted demo's model key is temporary and will stop working after the hackathon.

### Docker

`VITE_REGISTRY_ADDRESS` is read by Vite at build time, so pass it as a Docker build argument:

```bash
docker build \
  --build-arg VITE_REGISTRY_ADDRESS=0x7A22a4e39aeE6f600a337646DeA3B8b7f23cD2eB \
  -t fixloop .
```

Run as a non-root user with a persistent runs volume:

```bash
docker run --rm -p 8787:8787 \
  -e RUNS_DIR=/data/runs \
  -v fixloop-runs:/data/runs \
  -e ALLOWED_ORIGIN=http://localhost:8787 \
  fixloop
```

The container start command is `node server/server.js`.
