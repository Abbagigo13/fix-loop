function normalizeFindingSource(source, attack) {
  const attackText = String(attack || "");
  if (/\bBreaker\b/i.test(attackText) || /\battack tests\b/i.test(attackText)) {
    return "Breaker.test.js";
  }
  if (!source || source === "unknown") return "Breaker.test.js";
  return source;
}

function contractItemTitle(event) {
  if (event.reason === "seed") return "Seed contract loaded";
  if (event.reason === "initial") return "Contract generated";
  if (event.reason === "repair") {
    return event.attempt ? `Contract corrected (attempt ${event.attempt})` : "Contract corrected";
  }
  if (event.reason === "breaker_fix") {
    return event.round ? `Contract hardened (breaker round ${event.round})` : "Contract hardened";
  }
  return "Contract updated";
}

function fallbackRunFinished(record) {
  const result = record.result ?? (record.status === "passed" ? "passed" : record.status === "stuck" ? "stuck" : "failed");
  const hardening = record.hardening ?? record.breaker?.status ?? "not_run";
  return {
    type: "run_finished",
    result,
    status: record.status ?? result,
    hardening,
    testHash: record.testHash,
    contractSource: record.contractSource,
    attemptsUsed: record.attemptsUsed ?? record.attempts?.length ?? 0,
    totalTimeSeconds: record.totalTimeSeconds,
    model: record.model,
    requestedModel: record.requestedModel,
    message:
      result === "passed"
        ? `RESULT: PASSED on attempt ${record.attemptsUsed ?? 0}/${record.maxAttempts ?? 6}.`
        : record.status === "stuck"
          ? "RESULT: STUCK - same error output on two attempts in a row."
          : `RESULT: FAILED after ${record.maxAttempts ?? 6} attempts.`,
  };
}

export function eventsFromRecord(record) {
  if (Array.isArray(record?.events) && record.events.length > 0) {
    return record.events;
  }

  if (!record) return [];

  const events = [];
  const startedAt = record.startedAt || new Date().toISOString();
  const initialHash = record.initialTestHash || record.testHash;

  events.push({
    type: "run_started",
    runId: record.runId,
    timestamp: startedAt,
    spec: record.spec,
    seeded: Boolean(record.seeded),
    seedFile: record.seedFile,
    model: record.requestedModel || record.model,
    requestedModel: record.requestedModel || record.model,
    maxAttempts: record.maxAttempts || 6,
    maxTestRegenerations: record.maxTestRegenerations || 2,
    startedAt,
  });

  if (initialHash) {
    events.push({
      type: "tests_generated",
      timestamp: startedAt,
      hash: initialHash,
      testFile: "test/Generated.test.js",
      model: record.model,
      regeneration: 0,
    });
  }

  events.push({
    type: "contract_generated",
    timestamp: startedAt,
    file: record.contractFile || "contracts/Generated.sol",
    model: record.seeded ? null : record.model,
    requestedModel: record.requestedModel || record.model,
    reason: record.seeded ? "seed" : "initial",
    source: record.seedFile,
    seeded: Boolean(record.seeded),
  });

  for (const attempt of record.attempts || []) {
    const success = Boolean(attempt.compileOk) && attempt.testsFailed === 0 && attempt.testsPassed > 0;
    events.push({
      type: "attempt_started",
      timestamp: startedAt,
      attempt: attempt.attempt,
      model: attempt.model || record.model,
    });
    events.push({
      type: "attempt_result",
      timestamp: startedAt,
      attempt: attempt.attempt,
      contractAttempt: attempt.contractAttempt,
      countedAsContractAttempt: attempt.countedAsContractAttempt !== false,
      maxAttempts: record.maxAttempts || 6,
      compileOk: Boolean(attempt.compileOk),
      passed: attempt.testsPassed ?? 0,
      failed: attempt.testsFailed ?? 0,
      success,
      classification: attempt.classification || (success ? "pass" : "contract_failure"),
      stuck: Boolean(attempt.stuck),
      timeTakenSeconds: attempt.timeTakenSeconds,
      error: attempt.errorText || "",
      model: attempt.model || record.model,
    });
  }

  for (const regen of record.tests_regenerated || []) {
    events.push({
      type: "tests_relocked",
      timestamp: startedAt,
      regeneration: regen.regeneration,
      oldHash: regen.oldHash,
      newHash: regen.newHash,
      maxTestRegenerations: record.maxTestRegenerations || 2,
      model: regen.model || record.model,
    });
  }

  if (record.breaker && record.breaker.status && record.breaker.status !== "not_run") {
    const breaker = record.breaker;
    events.push({
      type: "breaker_started",
      timestamp: startedAt,
      maxRounds: breaker.maxRounds || 3,
      maxTestRegenerations: breaker.maxTestRegenerations || 2,
      model: breaker.model || record.model,
    });
    if (breaker.testHash) {
      events.push({
        type: "breaker_tests_generated",
        timestamp: startedAt,
        hash: breaker.testHash,
        testFile: "test/Breaker.test.js",
        model: breaker.model || record.model,
        regeneration: 0,
      });
    }
    for (const run of breaker.runs || []) {
      if (run.counted === false) continue;
      events.push({
        type: "breaker_result",
        timestamp: startedAt,
        round: run.round,
        findings: run.findingsCount ?? 0,
        passed: run.testsPassed ?? 0,
        failed: run.testsFailed ?? 0,
        compileOk: Boolean(run.compileOk),
        success: run.findingsCount === 0 && run.testsFailed === 0,
        timeTakenSeconds: run.timeTakenSeconds,
        error: run.errorText || "",
        model: breaker.model || record.model,
      });
    }
    for (const finding of breaker.findings || []) {
      events.push({
        type: "finding_detected",
        timestamp: startedAt,
        findingId: finding.id,
        attack: finding.attack,
        source: normalizeFindingSource(finding.source, finding.attack),
        whatHappened: finding.whatHappened,
        error: finding.error,
        round: finding.round,
        classification: finding.classification,
        model: breaker.model || record.model,
      });
      if (finding.fixed) {
        events.push({
          type: "finding_fixed",
          timestamp: startedAt,
          findingId: finding.id,
          attack: finding.attack,
          source: normalizeFindingSource(finding.source, finding.attack),
          round: finding.fixedRound ?? finding.round,
          detectedRound: finding.round,
          model: breaker.model || record.model,
        });
      }
    }
    events.push({
      type: "breaker_finished",
      timestamp: startedAt,
      status: breaker.status,
      rounds: breaker.rounds,
      maxRounds: breaker.maxRounds || 3,
      findings: breaker.findings?.length ?? 0,
      fixedFindings: (breaker.findings || []).filter((finding) => finding.fixed).length,
      unresolvedFindings: (breaker.findings || []).filter((finding) => !finding.fixed).length,
      message: breaker.message,
      model: breaker.model || record.model,
    });
  }

  events.push({ ...fallbackRunFinished(record), timestamp: startedAt });
  return events;
}

function fallbackPlaceholder(lastType, seeded) {
  if (!lastType || lastType === "run_started") return "Generating tests from spec...";
  if (lastType === "tests_generated") {
    return seeded ? "Loading seed contract..." : "Generating contract...";
  }
  if (lastType === "tests_relocked") return "Preparing next attempt...";
  if (lastType === "contract_generated") return "Preparing next attempt...";
  if (lastType === "attempt_result") return "Preparing next step...";
  if (lastType === "breaker_started") return "Generating breaker tests...";
  if (lastType === "breaker_tests_generated") return "Running breaker tests...";
  return "Working...";
}

export function buildRunView(events, running = false) {
  const items = [];
  const attemptItems = new Map();
  const findingItems = new Map();
  let breakerPhaseItem = null;
  let heuristicItem = null;

  let runStarted = null;
  let runFinished = null;
  let testHash = "";
  let contractSource = "";
  let hardening = "not_run";
  let spec = "";
  let seeded = false;
  let seedFile = null;
  let requestedModel = "";
  let finalModel = "";
  let result = "";
  let status = "";
  let attemptsUsed = null;
  let totalTimeSeconds = null;
  let message = "";
  const models = new Set();

  events.forEach((event, index) => {
    if (event.type !== "run_started" && typeof event.model === "string" && event.model) {
      models.add(event.model);
    }

    switch (event.type) {
      case "run_started": {
        runStarted = event;
        spec = event.spec || "";
        seeded = Boolean(event.seeded);
        seedFile = event.seedFile || null;
        requestedModel = event.requestedModel || event.model || "";
        break;
      }
      case "tests_generated": {
        testHash = event.hash || testHash;
        items.push({
          id: `tests-${index}`,
          kind: "tests",
          title: "Tests generated and locked",
          status: "done",
          hash: event.hash,
          model: event.model,
          timestamp: event.timestamp,
        });
        break;
      }
      case "contract_generated": {
        items.push({
          id: `contract-${index}`,
          kind: "contract",
          title: contractItemTitle(event),
          status: "done",
          model: event.model,
          reason: event.reason,
          source: event.source,
          timestamp: event.timestamp,
        });
        break;
      }
      case "attempt_started": {
        const item = {
          id: `attempt-${event.attempt}`,
          kind: "attempt",
          attempt: event.attempt,
          title: `Attempt ${event.attempt}`,
          status: "active",
          model: event.model,
          timestamp: event.timestamp,
          startedAt: event.timestamp,
          success: null,
        };
        attemptItems.set(event.attempt, item);
        items.push(item);
        break;
      }
      case "attempt_result": {
        let item = attemptItems.get(event.attempt);
        if (!item) {
          item = {
            id: `attempt-${event.attempt}`,
            kind: "attempt",
            attempt: event.attempt,
            title: `Attempt ${event.attempt}`,
            status: "done",
            timestamp: event.timestamp,
          };
          attemptItems.set(event.attempt, item);
          items.push(item);
        }
        item.title = event.countedAsContractAttempt
          ? `Attempt ${event.contractAttempt}`
          : "Test check (not counted as contract attempt)";
        item.contractAttempt = event.contractAttempt;
        item.countedAsContractAttempt = event.countedAsContractAttempt;
        item.success = event.success;
        item.passed = event.passed;
        item.failed = event.failed;
        item.timeTakenSeconds = event.timeTakenSeconds;
        item.classification = event.classification;
        item.stuck = Boolean(event.stuck);
        item.error = event.error || "";
        item.model = event.model || item.model;
        item.timestamp = event.timestamp;
        if (event.success) {
          item.status = "done";
        } else if (event.classification === "broken_test") {
          item.status = "warning";
        } else {
          item.status = "danger";
        }
        break;
      }
      case "tests_relocked": {
        testHash = event.newHash || testHash;
        items.push({
          id: `relock-${index}`,
          kind: "relock",
          title: "Tests re-locked",
          status: "done",
          oldHash: event.oldHash,
          newHash: event.newHash,
          regeneration: event.regeneration,
          model: event.model,
          timestamp: event.timestamp,
        });
        break;
      }
      case "breaker_started": {
        const heuristic = Array.isArray(event.heuristicWarnings)
          ? event.heuristicWarnings
          : [];
        if (heuristic.length > 0) {
          heuristicItem = {
            id: "heuristic-precheck",
            kind: "heuristic",
            title: "Heuristic pre-check flagged a possible reentrancy risk",
            status: "warning",
            warnings: heuristic,
            timestamp: event.timestamp,
          };
          items.push(heuristicItem);
        }
        breakerPhaseItem = {
          id: "breaker-phase",
          kind: "breaker_phase",
          title: "Breaker phase started",
          status: "active",
          maxRounds: event.maxRounds,
          model: event.model,
          timestamp: event.timestamp,
        };
        items.push(breakerPhaseItem);
        break;
      }
      case "breaker_tests_generated": {
        items.push({
          id: `breaker-tests-${index}`,
          kind: "breaker_tests",
          title: event.relocked
            ? "Breaker tests re-locked"
            : "Breaker tests generated and locked",
          status: "done",
          hash: event.hash,
          oldHash: event.oldHash,
          regeneration: event.regeneration,
          model: event.model,
          error: event.error,
          timestamp: event.timestamp,
        });
        break;
      }
      case "breaker_result": {
        items.push({
          id: `breaker-round-${event.round}`,
          kind: "breaker_round",
          title: `Breaker round ${event.round}`,
          status: event.findings > 0 ? "warning" : "done",
          round: event.round,
          findings: event.findings,
          passed: event.passed,
          failed: event.failed,
          timeTakenSeconds: event.timeTakenSeconds,
          error: event.error,
          model: event.model,
          timestamp: event.timestamp,
        });
        break;
      }
      case "finding_detected": {
        const item = {
          id: `finding-${event.findingId}`,
          kind: "finding",
          findingId: event.findingId,
          title: "Finding detected",
          status: "warning",
          attack: event.attack,
          source: normalizeFindingSource(event.source, event.attack),
          whatHappened: event.whatHappened,
          error: event.error,
          round: event.round,
          fixed: false,
          model: event.model,
          timestamp: event.timestamp,
        };
        findingItems.set(event.findingId, item);
        items.push(item);
        break;
      }
      case "finding_fixed": {
        let item = findingItems.get(event.findingId);
        if (!item) {
          item = {
            id: `finding-${event.findingId}`,
            kind: "finding",
            findingId: event.findingId,
            title: "Finding fixed",
            status: "done",
            attack: event.attack,
            source: normalizeFindingSource(event.source, event.attack),
            round: event.detectedRound ?? event.round,
            fixed: true,
            timestamp: event.timestamp,
          };
          findingItems.set(event.findingId, item);
          items.push(item);
        }
        item.fixed = true;
        item.status = "done";
        item.title = "Finding fixed";
        item.fixedRound = event.round;
        item.timestamp = event.timestamp;
        break;
      }
      case "breaker_finished": {
        hardening = event.status || hardening;
        const finishedStatus =
          event.status === "unresolved"
            ? "danger"
            : event.status === "unverified_risk"
              ? "warning"
              : "done";
        if (breakerPhaseItem) {
          breakerPhaseItem.status = finishedStatus;
        }
        const finalHeuristicWarnings = Array.isArray(event.heuristicWarnings)
          ? event.heuristicWarnings
          : [];
        if (finalHeuristicWarnings.length > 0) {
          if (heuristicItem) {
            heuristicItem.warnings = finalHeuristicWarnings;
            heuristicItem.status = finalHeuristicWarnings.some(
              (warning) => !(warning.addressed === true || warning.status === "addressed")
            )
              ? "warning"
              : "done";
          } else {
            heuristicItem = {
              id: "heuristic-precheck",
              kind: "heuristic",
              title: "Heuristic pre-check flagged a possible reentrancy risk",
              status: finalHeuristicWarnings.some(
                (warning) => !(warning.addressed === true || warning.status === "addressed")
              )
                ? "warning"
                : "done",
              warnings: finalHeuristicWarnings,
              timestamp: event.timestamp,
            };
            items.push(heuristicItem);
          }
        }
        items.push({
          id: "breaker-finished",
          kind: "breaker_finished",
          title: `Breaker finished: ${event.status}`,
          status: finishedStatus,
          findings: event.findings,
          fixedFindings: event.fixedFindings,
          unresolvedFindings: event.unresolvedFindings,
          heuristicWarnings: event.heuristicWarnings,
          message: event.message,
          model: event.model,
          timestamp: event.timestamp,
        });
        break;
      }
      case "run_finished": {
        runFinished = event;
        result = event.result || result;
        status = event.status || status;
        hardening = event.hardening ?? hardening;
        testHash = event.testHash || testHash;
        contractSource = event.contractSource || contractSource;
        attemptsUsed = event.attemptsUsed ?? attemptsUsed;
        totalTimeSeconds = event.totalTimeSeconds ?? totalTimeSeconds;
        finalModel = event.model || finalModel;
        message = event.message || message;
        items.push({
          id: "final-result",
          kind: "final",
          title: "Final result",
          status: event.result === "passed" ? "done" : event.result === "stuck" ? "warning" : "danger",
          result: event.result,
          hardening: event.hardening,
          message: event.message,
          model: event.model,
          timestamp: event.timestamp,
        });
        break;
      }
      default:
        break;
    }
  });

  if (running) {
    const hasActive = items.some((item) => item.status === "active");
    if (!hasActive) {
      const lastType = events.length ? events[events.length - 1].type : null;
      items.push({
        id: "pending-active",
        kind: "pending",
        title: fallbackPlaceholder(lastType, seeded),
        status: "active",
        timestamp: new Date().toISOString(),
      });
    }
  }

  if (models.size === 0 && (finalModel || requestedModel)) {
    models.add(finalModel || requestedModel);
  }

  return {
    items,
    runStarted,
    runFinished,
    spec,
    seeded,
    seedFile,
    requestedModel,
    modelsUsed: [...models],
    testHash,
    contractSource,
    hardening,
    result,
    status,
    attemptsUsed,
    totalTimeSeconds,
    finalModel,
    message,
  };
}
