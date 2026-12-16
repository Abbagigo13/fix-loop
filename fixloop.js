#!/usr/bin/env node
import { runFixLoop } from "./src/engine.js";

const rawArgs = process.argv.slice(2);
let seedContract;
const specParts = [];

for (let i = 0; i < rawArgs.length; i++) {
  const arg = rawArgs[i];
  if (arg === "--seed") {
    if (i + 1 >= rawArgs.length || rawArgs[i + 1].startsWith("--")) {
      console.error("--seed requires a path.");
      process.exit(1);
    }
    seedContract = rawArgs[++i];
  } else if (arg.startsWith("--seed=")) {
    seedContract = arg.slice("--seed=".length);
    if (!seedContract) {
      console.error("--seed requires a path.");
      process.exit(1);
    }
  } else {
    specParts.push(arg);
  }
}

const spec = specParts.join(" ").trim();
if (!spec) {
  console.error('Usage: node fixloop.js "plain-English contract spec" [--seed path/to/Contract.sol]');
  process.exit(1);
}

function printEvent(event) {
  switch (event.type) {
    case "run_started":
      console.log("fixloop");
      console.log(`Spec: ${event.spec}`);
      if (event.seeded) {
        console.log(`Seed: ${event.seedFile}`);
      }
      console.log(`Model: ${event.requestedModel} (${event.modelSource})`);
      console.log(`Max attempts: ${event.maxAttempts}`);
      console.log(`Max test regenerations: ${event.maxTestRegenerations}`);
      console.log("");
      console.log("Generating locked test file...");
      break;
    case "tests_generated":
      console.log(`Locked test hash: ${event.hash}`);
      console.log("");
      break;
    case "contract_generated":
      if (event.reason === "seed") {
        console.log(`Using seed contract: ${event.source}`);
        console.log(`Wrote ${event.file}`);
        console.log("");
      } else if (event.reason === "initial") {
        console.log("Generating initial contract...");
        console.log(`Wrote ${event.file}`);
        console.log(`Resolved model: ${event.model}`);
        console.log("");
      } else if (event.reason === "breaker_fix") {
        console.log(`Asking model for a corrected contract (breaker round ${event.round})...`);
        console.log("");
      } else {
        console.log("Asking model for a corrected contract...");
        console.log("");
      }
      break;
    case "attempt_result":
      if (event.countedAsContractAttempt) {
        console.log(`Attempt ${event.contractAttempt}/${event.maxAttempts}`);
      } else {
        console.log("Test check (not counted as contract attempt)");
      }
      console.log(`  compile: ${event.compileOk ? "OK" : "FAILED"}`);
      console.log(`  tests: ${event.passed} passed, ${event.failed} failed`);
      console.log(`  time: ${event.timeTakenSeconds.toFixed(2)}s`);
      console.log(`  classification: ${event.classification}`);
      if (event.stuck) {
        console.log("  stuck: true");
      }
      if (event.success) {
        console.log("  result: PASS");
        console.log("");
      } else {
        console.log(`  error: ${event.error.replace(/\n/g, "\n         ")}`);
        console.log("");
      }
      break;
    case "tests_relocked":
      console.log(`Regenerating tests (${event.regeneration}/${event.maxTestRegenerations})...`);
      console.log(`  old hash: ${event.oldHash}`);
      console.log(`  new hash: ${event.newHash}`);
      console.log("");
      break;
    case "breaker_started":
      console.log(`Breaker phase started (max ${event.maxRounds} rounds)`);
      console.log("Generating breaker tests...");
      break;
    case "breaker_tests_generated":
      if (event.relocked) {
        console.log(`Regenerating breaker tests (${event.regeneration}/${event.maxTestRegenerations})...`);
        console.log(`  old hash: ${event.oldHash}`);
        console.log(`  new hash: ${event.hash}`);
        console.log("");
      } else {
        console.log(`Locked breaker test hash: ${event.hash}`);
        console.log("");
      }
      break;
    case "breaker_result":
      console.log(`Breaker round ${event.round}/${event.maxRounds}`);
      console.log(`  compile: ${event.compileOk ? "OK" : "FAILED"}`);
      console.log(`  tests: ${event.passed} passed, ${event.failed} failed`);
      console.log(`  findings: ${event.findings}`);
      console.log(`  time: ${event.timeTakenSeconds.toFixed(2)}s`);
      break;
    case "finding_detected":
      console.log(`  finding #${event.findingId} [${event.source}]: ${event.attack}`);
      console.log(`    what happened: ${event.whatHappened}`);
      break;
    case "finding_fixed":
      console.log(`  finding #${event.findingId} fixed: ${event.attack}`);
      break;
    case "breaker_finished":
      if (event.findings === 0) {
        console.log(`Breaker finished: ${event.status} (no findings)`);
      } else {
        console.log(
          `Breaker finished: ${event.status} (${event.findings} findings, ${event.fixedFindings} fixed, ${event.unresolvedFindings} unresolved)`
        );
      }
      console.log("");
      break;
    case "run_finished":
      if (event.result === "passed") {
        console.log(`RESULT: PASSED on attempt ${event.attemptsUsed}/${event.maxAttempts}.`);
      } else {
        console.log(event.message);
      }
      if (event.hardening && event.hardening !== "not_run") {
        console.log(`Hardening: ${event.hardening}`);
      }
      console.log(`Log: ${event.logFile}`);
      break;
  }
}

try {
  await runFixLoop(spec, printEvent, { seedContract });
} catch (error) {
  console.error(`fixloop error: ${error.message}`);
  process.exitCode = 1;
}
