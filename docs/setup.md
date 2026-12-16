# Setup Guide

This project is designed to run locally on Windows with Git Bash (it also works on macOS/Linux with the same commands).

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

Create a `.env` file in the project root:

```dotenv
FIREWORKS_API_KEY=your_fireworks_api_key_here
FIXLOOP_MODEL=nexus
```

- `FIREWORKS_API_KEY` is required and is read on the server only.
- `FIXLOOP_MODEL` is optional. If omitted, the engine falls back to `nexus`.
- Never commit `.env`. It is listed in `.gitignore`.
- `.env.example` contains placeholders only and is safe to commit.
- The frontend never asks for or receives the API key.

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

## 5. Verify the API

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

## 6. Troubleshooting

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

## 7. Project files you should know

- `src/engine.js` — core engine (`runFixLoop`)
- `fixloop.js` — CLI wrapper
- `server/server.js` — Express API, SSE, report endpoint
- `web/` — landing, docs, dashboard, report
- `examples/VulnerableVault.sol` — intentionally vulnerable demo seed
- `contracts/Generated.sol`, `test/Generated.test.js`, `test/Breaker.test.js` — generated per run
- `runs/` — saved run JSON records (ignored by git)
- `web/src/styles/tokens.css` — shared design tokens
