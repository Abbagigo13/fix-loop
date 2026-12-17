import express from "express";
import { rateLimit } from "express-rate-limit";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { access, copyFile, mkdir, readFile, readdir } from "node:fs/promises";
import { runFixLoop, scanForReentrancyRisk, validateSpecText } from "../src/engine.js";
import { scrubText, scrubValue } from "../src/scrub.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const NODE_ENV = process.env.NODE_ENV || "development";
const PORT = parsePositiveInt(process.env.PORT, 8787);
const runsDir = path.resolve(projectRoot, process.env.RUNS_DIR?.trim() || "runs");
const seedRunsDir = path.join(projectRoot, "seed-runs");
const webDistDir = path.join(projectRoot, "web", "dist");
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGIN || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const RUNS_ENABLED = parseBoolean(process.env.RUNS_ENABLED, true);
const MAX_CUSTOM_RUNS_PER_IP_PER_HOUR = parseNonNegativeInt(
  process.env.MAX_CUSTOM_RUNS_PER_IP_PER_HOUR,
  3
);
const MAX_DEMO_RUNS_PER_IP_PER_HOUR = parseNonNegativeInt(
  process.env.MAX_DEMO_RUNS_PER_IP_PER_HOUR,
  6
);
const DAILY_RUN_CAP = parseNonNegativeInt(process.env.DAILY_RUN_CAP, 60);
const VERSION = JSON.parse(
  readFileSync(path.join(projectRoot, "package.json"), "utf8")
).version || "0.0.0";
const DEMO_SEEDS = {
  "vulnerable-vault": "examples/VulnerableVault.sol",
};
const FORBIDDEN_PATH_FIELDS = [
  "seedContract",
  "seed",
  "seedFile",
  "path",
  "file",
  "contractPath",
];
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseNonNegativeInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function parseBoolean(value, fallback) {
  if (value === undefined) return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    const sameOrigin = origin === `${req.protocol}://${req.get("host")}`;
    const allowed =
      sameOrigin ||
      (ALLOWED_ORIGINS.length > 0
        ? ALLOWED_ORIGINS.includes(origin)
        : origin === "http://localhost:5173");
    if (allowed) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    }
  }
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  return next();
});
app.use((req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = (payload) => originalJson(scrubValue(payload));
  next();
});
app.use(express.json({ limit: "16kb" }));
app.use(
  rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

const runLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
});

const runs = new Map();
const perIpHourlyRuns = new Map();
const globalRunTimestamps = [];
let activeRun = null;

function pruneTimestamps(list, windowMs) {
  const cutoff = Date.now() - windowMs;
  while (list.length > 0 && list[0] <= cutoff) {
    list.shift();
  }
}

function getRunLimitBlock(ip, isDemo) {
  pruneTimestamps(globalRunTimestamps, DAY_MS);
  if (globalRunTimestamps.length >= DAILY_RUN_CAP) {
    return {
      error: `The daily run limit (${DAILY_RUN_CAP} runs per day) has been reached. Please try again later.`,
    };
  }

  const key = ip || "unknown";
  let entry = perIpHourlyRuns.get(key);
  if (!entry) {
    entry = { custom: [], demo: [] };
    perIpHourlyRuns.set(key, entry);
  }
  pruneTimestamps(entry.custom, HOUR_MS);
  pruneTimestamps(entry.demo, HOUR_MS);

  if (isDemo) {
    if (entry.demo.length >= MAX_DEMO_RUNS_PER_IP_PER_HOUR) {
      return {
        error: `You have reached the hourly limit for demo runs (${MAX_DEMO_RUNS_PER_IP_PER_HOUR} per hour). Please try again later.`,
      };
    }
  } else if (entry.custom.length >= MAX_CUSTOM_RUNS_PER_IP_PER_HOUR) {
    return {
      error: `You have reached the hourly limit for custom runs (${MAX_CUSTOM_RUNS_PER_IP_PER_HOUR} per hour). Please try again later.`,
    };
  }
  return null;
}

function recordRunStart(ip, isDemo) {
  const now = Date.now();
  globalRunTimestamps.push(now);
  const key = ip || "unknown";
  let entry = perIpHourlyRuns.get(key);
  if (!entry) {
    entry = { custom: [], demo: [] };
    perIpHourlyRuns.set(key, entry);
  }
  (isDemo ? entry.demo : entry.custom).push(now);
}

async function seedRunsIfMissing() {
  await mkdir(runsDir, { recursive: true });
  let files;
  try {
    files = await readdir(seedRunsDir);
  } catch {
    return;
  }
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    const target = path.join(runsDir, file);
    try {
      await access(target);
      continue;
    } catch {}
    try {
      await copyFile(path.join(seedRunsDir, file), target);
    } catch {}
  }
}

function isValidRunId(id) {
  return typeof id === "string" && /^[0-9A-Za-z._-]+$/.test(id);
}

function sha256Hex(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function canonicalStringify(value) {
  if (value === undefined) return "null";
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys
      .map((key) => `${JSON.stringify(key)}:${canonicalStringify(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function basenameOnly(value) {
  if (!value) return null;
  const parts = String(value).split(/[\\/]/);
  return parts[parts.length - 1] || null;
}

function normalizeFindingSource(source, attack) {
  const attackText = String(attack || "");
  if (/\bBreaker\b/i.test(attackText) || /\battack tests\b/i.test(attackText)) {
    return "Breaker.test.js";
  }
  if (!source || source === "unknown") return "Breaker.test.js";
  return basenameOnly(source) || "Breaker.test.js";
}

function buildReport(record, fallbackId) {
  const runId = record.runId || fallbackId;
  const spec = record.spec || "";
  const seeded = Boolean(record.seeded);
  const seedName = seeded ? basenameOnly(record.seedFile) : null;
  const attemptsRaw = Array.isArray(record.attempts) ? record.attempts : [];
  const attemptsUsed =
    record.attemptsUsed ??
    attemptsRaw.filter((attempt) => attempt.countedAsContractAttempt !== false).length;
  const totalTimeSeconds =
    record.totalTimeSeconds ??
    Number(
      attemptsRaw
        .reduce((sum, attempt) => sum + (attempt.timeTakenSeconds || 0), 0)
        .toFixed(2)
    );
  const totalTimeMs = record.totalTimeMs ?? Math.round(totalTimeSeconds * 1000);
  const startedAt = record.startedAt || null;
  const events = Array.isArray(record.events) ? record.events : [];
  const finishedEvent = [...events].reverse().find((event) => event.type === "run_finished");
  let result = record.result ?? record.status ?? "unknown";
  if (result === "running" && !finishedEvent) result = "interrupted";
  let finishedAt = finishedEvent?.timestamp || null;
  if (!finishedAt && startedAt && result !== "interrupted" && totalTimeMs > 0) {
    const startMs = Date.parse(startedAt);
    if (!Number.isNaN(startMs)) finishedAt = new Date(startMs + totalTimeMs).toISOString();
  }
  const hardening = record.hardening ?? record.breaker?.status ?? "not_run";

  const modelsUsed = new Set();
  for (const event of events) {
    if (event.type !== "run_started" && typeof event.model === "string" && event.model) {
      modelsUsed.add(event.model);
    }
  }
  for (const attempt of attemptsRaw) {
    if (typeof attempt.model === "string" && attempt.model) modelsUsed.add(attempt.model);
  }
  if (record.model) modelsUsed.add(record.model);

  const models = {
    requested: record.requestedModel || record.model || null,
    resolved: record.model || null,
    used: [...modelsUsed],
  };

  const testHash = record.testHash || null;
  const initialTestHash = record.initialTestHash || null;
  const testRelocks = (Array.isArray(record.tests_regenerated)
    ? record.tests_regenerated
    : []
  ).map((regen) => ({
    regeneration: regen.regeneration ?? null,
    oldHash: regen.oldHash ?? null,
    newHash: regen.newHash ?? null,
    model: regen.model ?? null,
    timeTakenSeconds: regen.timeTakenSeconds ?? null,
  }));

  const breaker = record.breaker || {};
  const breakerTestHash = breaker.testHash || null;
  const breakerInitialTestHash = breaker.initialTestHash || null;
  const breakerTestRelocks = (Array.isArray(breaker.tests_regenerated)
    ? breaker.tests_regenerated
    : []
  ).map((regen) => ({
    regeneration: regen.regeneration ?? null,
    oldHash: regen.oldHash ?? null,
    newHash: regen.newHash ?? null,
    model: regen.model ?? null,
    timeTakenSeconds: regen.timeTakenSeconds ?? null,
  }));

  const attempts = attemptsRaw.map((attempt, index) => {
    const passed = attempt.testsPassed ?? 0;
    const failed = attempt.testsFailed ?? 0;
    const compileOk = Boolean(attempt.compileOk);
    return {
      attempt: attempt.attempt ?? index + 1,
      contractAttempt: attempt.contractAttempt ?? null,
      countedAsContractAttempt: attempt.countedAsContractAttempt !== false,
      compileOk,
      passed,
      failed,
      classification:
        attempt.classification ??
        (compileOk && failed === 0 && passed > 0 ? "pass" : "contract_failure"),
      success: compileOk && failed === 0 && passed > 0,
      stuck: Boolean(attempt.stuck),
      timeTakenMs: attempt.timeTakenMs ?? null,
      timeTakenSeconds: attempt.timeTakenSeconds ?? null,
      model: attempt.model ?? null,
    };
  });

  const breakerRounds = (Array.isArray(breaker.runs) ? breaker.runs : [])
    .filter((run) => run.counted !== false && run.round != null)
    .map((run) => ({
      round: run.round,
      compileOk: Boolean(run.compileOk),
      passed: run.testsPassed ?? 0,
      failed: run.testsFailed ?? 0,
      findingsCount: run.findingsCount ?? 0,
      timeTakenMs: run.timeTakenMs ?? null,
      timeTakenSeconds: run.timeTakenSeconds ?? null,
    }));

  const findings = (Array.isArray(breaker.findings) ? breaker.findings : []).map(
    (finding) => ({
      id: finding.id ?? null,
      attack: finding.attack ?? "",
      testFile: normalizeFindingSource(finding.source, finding.attack),
      whatHappened: finding.whatHappened ?? "",
      fixed: Boolean(finding.fixed),
      round: finding.round ?? finding.detectedRound ?? null,
      detectedRound: finding.detectedRound ?? finding.round ?? null,
      fixedRound: finding.fixedRound ?? null,
      classification: finding.classification ?? "real_finding",
    })
  );

  const findingsCount = findings.length;
  const findingsFixedCount = findings.filter((finding) => finding.fixed).length;
  const heuristicSource = Array.isArray(record.heuristicWarnings)
    ? record.heuristicWarnings
    : Array.isArray(breaker.heuristicWarnings)
      ? breaker.heuristicWarnings
      : [];
  const contractSource = record.contractSource || "";
  const contractSha256 = sha256Hex(contractSource);
  const finalHeuristicWarnings = scanForReentrancyRisk(contractSource);
  const heuristicFindings = heuristicSource.map((warning, index) => {
    const stillFlagged = finalHeuristicWarnings.some(
      (finalWarning) => finalWarning.functionName === warning.functionName
    );
    const status = warning.status || (stillFlagged ? "still_flagged" : "addressed");
    const addressed =
      typeof warning.addressed === "boolean" ? warning.addressed : status === "addressed";
    const resolution =
      warning.resolution ||
      (addressed
        ? "Addressed: the final contract no longer matches this pattern"
        : "Still flagged: review manually");
    return {
      id: index + 1,
      functionName: warning.functionName ?? "",
      entryPoints: Array.isArray(warning.entryPoints) ? warning.entryPoints : [],
      reason: warning.reason ?? "",
      call: warning.call ?? "",
      stateUpdate: warning.stateUpdate ?? "",
      line: warning.line ?? null,
      heuristic: true,
      confirmed: false,
      status,
      addressed: Boolean(addressed),
      resolution,
    };
  });

  const core = {
    attemptsUsed,
    breakerTestHash,
    contractSha256,
    findingsCount,
    findingsFixedCount,
    hardening,
    result,
    spec,
    testHash,
  };
  const reportCanonical = canonicalStringify(core);
  const reportHash = sha256Hex(reportCanonical);

  return {
    runId,
    spec,
    seeded,
    seedName,
    timestamps: {
      startedAt,
      finishedAt,
    },
    result,
    hardening,
    attemptsUsed,
    totalTimeMs,
    totalTimeSeconds,
    models,
    testHash,
    initialTestHash,
    testRelocks,
    breakerTestHash,
    breakerInitialTestHash,
    breakerTestRelocks,
    attempts,
    breakerRounds,
    findings,
    findingsCount,
    findingsFixedCount,
    heuristicFindings,
    contractSource,
    contractSha256,
    reportCanonical,
    reportHash,
    reportCanonicalFields: Object.keys(core).sort(),
    reportCanonicalization:
      "Canonical JSON: object keys sorted alphabetically at every level, no whitespace; SHA-256 over UTF-8 bytes.",
  };
}

async function readRunRecord(id) {
  if (!isValidRunId(id)) return null;
  try {
    const raw = await readFile(path.join(runsDir, `${id}.json`), "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function listRuns() {
  let files;
  try {
    files = await readdir(runsDir);
  } catch {
    return [];
  }

  const list = [];
  for (const file of files) {
    if (!file.endsWith(".json")) continue;
    const id = file.slice(0, -5);
    if (!isValidRunId(id)) continue;
    try {
      const record = JSON.parse(await readFile(path.join(runsDir, file), "utf8"));
      const attempts =
        record.attemptsUsed ??
        (Array.isArray(record.attempts)
          ? record.attempts.filter((attempt) => attempt.countedAsContractAttempt !== false).length
          : 0);
      const time =
        record.totalTimeSeconds ??
        (Array.isArray(record.attempts)
          ? Number(
              record.attempts
                .reduce((sum, attempt) => sum + (attempt.timeTakenSeconds || 0), 0)
                .toFixed(2)
            )
          : 0);
      const recordId = record.runId || id;
      const hasFinishedEvent =
        Array.isArray(record.events) &&
        record.events.some((event) => event.type === "run_finished");
      const isActive = Boolean(activeRun && activeRun.id === recordId);
      let result = record.result ?? record.status ?? "unknown";
      if (
        (result === "running" || record.status === "running") &&
        !isActive &&
        !hasFinishedEvent
      ) {
        result = "interrupted";
      }
      list.push({
        id: recordId,
        spec: record.spec ?? "",
        result,
        attempts,
        time,
      });
    } catch {}
  }

  list.sort((a, b) => String(b.id).localeCompare(String(a.id)));
  return list;
}

function writeSse(res, event) {
  const safeEvent = scrubValue(event);
  res.write(`event: ${safeEvent.type}\n`);
  res.write(`data: ${JSON.stringify(safeEvent)}\n\n`);
}

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    version: VERSION,
    runsEnabled: RUNS_ENABLED,
  });
});

app.post("/api/runs", runLimiter, async (req, res) => {
  const body = req.body ?? {};
  const spec = body.spec;
  const demo = body.demo;

  if (!RUNS_ENABLED) {
    return res.status(503).json({
      error:
        "New runs are temporarily disabled. History, reports, and verification remain available.",
      runsEnabled: false,
    });
  }

  for (const field of FORBIDDEN_PATH_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      return res.status(400).json({ error: "Custom file paths are not accepted." });
    }
  }

  if (typeof spec !== "string" || spec.trim().length === 0) {
    return res.status(400).json({ error: "spec must be a non-empty string." });
  }
  if (spec.length > 1500) {
    return res.status(400).json({ error: "spec must be at most 1500 characters." });
  }

  const specCheck = validateSpecText(spec);
  if (!specCheck.ok) {
    return res.status(400).json({ error: specCheck.message });
  }

  let seedContract;
  if (demo !== undefined) {
    if (typeof demo !== "string" || !Object.prototype.hasOwnProperty.call(DEMO_SEEDS, demo)) {
      return res.status(400).json({ error: "Unknown demo id." });
    }
    seedContract = path.resolve(projectRoot, DEMO_SEEDS[demo]);
  }

  if (activeRun) {
    return res.status(409).json({ error: "A run is already in progress.", id: activeRun.id });
  }

  const isDemo = demo !== undefined;
  const limitBlock = getRunLimitBlock(req.ip, isDemo);
  if (limitBlock) {
    return res.status(429).json({ error: limitBlock.error });
  }
  recordRunStart(req.ip, isDemo);

  const cleanSpec = spec.trim();
  const run = {
    id: null,
    spec: cleanSpec,
    events: [],
    subscribers: new Set(),
    done: false,
    result: null,
  };

  let resolveStarted;
  const started = new Promise((resolve) => {
    resolveStarted = resolve;
  });

  const onEvent = (event) => {
    if (event.type === "run_started") {
      run.id = event.runId;
      runs.set(event.runId, run);
      resolveStarted(event.runId);
    }

    run.events.push(event);

    for (const subscriber of run.subscribers) {
      writeSse(subscriber, event);
    }

    if (event.type === "run_finished") {
      run.done = true;
      run.result = event;
      for (const subscriber of run.subscribers) {
        subscriber.end();
      }
      run.subscribers.clear();
    }
  };

  activeRun = run;

  const enginePromise = runFixLoop(cleanSpec, onEvent, seedContract ? { seedContract } : {})
    .then((result) => {
      run.done = true;
      run.result = result;
      for (const subscriber of run.subscribers) {
        subscriber.end();
      }
      run.subscribers.clear();
      return result;
    })
    .catch((error) => {
      run.done = true;
      run.error = error.message;
      for (const subscriber of run.subscribers) {
        subscriber.end();
      }
      run.subscribers.clear();
      throw error;
    })
    .finally(() => {
      if (activeRun === run) {
        activeRun = null;
      }
    });

  enginePromise.catch(() => {});

  try {
    const id = await new Promise((resolve, reject) => {
      started.then(resolve);
      enginePromise.then(
        () => reject(new Error("Run ended before it started.")),
        (error) => reject(error)
      );
    });
    res.status(201).json({ id });
  } catch (error) {
    if (!res.headersSent) {
      res.status(500).json({ error: error.message });
    }
  }
});

app.get("/api/runs/:id/events", async (req, res) => {
  const { id } = req.params;
  if (!isValidRunId(id)) {
    return res.status(400).json({ error: "Invalid run id." });
  }

  const run = runs.get(id);
  if (run) {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    if (typeof res.flushHeaders === "function") res.flushHeaders();

    for (const event of run.events) {
      writeSse(res, event);
    }

    if (run.done) {
      res.end();
      return;
    }

    run.subscribers.add(res);
    const heartbeat = setInterval(() => {
      res.write(": ping\n\n");
    }, 15000);

    req.on("close", () => {
      clearInterval(heartbeat);
      run.subscribers.delete(res);
    });
    return;
  }

  const record = await readRunRecord(id);
  if (!record) {
    return res.status(404).json({ error: "Run not found." });
  }

  const events = Array.isArray(record.events) ? record.events : [];
  if (events.length === 0) {
    return res.status(404).json({ error: "No events available for this run." });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  if (typeof res.flushHeaders === "function") res.flushHeaders();

  for (const event of events) {
    writeSse(res, event);
  }
  res.end();
});

app.get("/api/runs/:id/report", async (req, res) => {
  const { id } = req.params;
  if (!isValidRunId(id)) {
    return res.status(400).json({ error: "Invalid run id." });
  }
  if (activeRun && activeRun.id === id) {
    return res.status(409).json({ error: "Run is still running." });
  }

  const record = await readRunRecord(id);
  if (!record) {
    return res.status(404).json({ error: "Run not found." });
  }
  res.json(buildReport(record, id));
});

app.get("/api/runs/:id", async (req, res) => {
  const { id } = req.params;
  if (!isValidRunId(id)) {
    return res.status(400).json({ error: "Invalid run id." });
  }

  const record = await readRunRecord(id);
  if (!record) {
    return res.status(404).json({ error: "Run not found." });
  }
  res.json(record);
});

app.get("/api/runs", async (req, res) => {
  const list = await listRuns();
  res.json(list);
});

app.use("/api", (req, res) => {
  res.status(404).json({ error: "Not found." });
});

if (existsSync(webDistDir)) {
  app.use(express.static(webDistDir));
  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    return res.sendFile(path.join(webDistDir, "index.html"));
  });
}

app.use((error, req, res, next) => {
  console.error("[FixLoop] Server error:", scrubText(error?.message || "Unknown error"));
  if (res.headersSent) return next(error);
  return res.status(500).json({ error: "Internal server error." });
});

await seedRunsIfMissing();

app.listen(PORT, () => {
  console.log(`fixloop server listening on http://localhost:${PORT} (${NODE_ENV})`);
});
