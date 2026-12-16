import express from "express";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFile, readdir } from "node:fs/promises";
import { runFixLoop, scanForReentrancyRisk } from "../src/engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const runsDir = path.join(projectRoot, "runs");
const PORT = 8787;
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

const app = express();
app.disable("x-powered-by");
app.use(cors({ origin: "http://localhost:5173" }));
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
let activeRun = null;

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
  res.write(`event: ${event.type}\n`);
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

app.post("/api/runs", runLimiter, async (req, res) => {
  const body = req.body ?? {};
  const spec = body.spec;
  const demo = body.demo;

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

app.listen(PORT, () => {
  console.log(`fixloop server listening on http://localhost:${PORT}`);
});
