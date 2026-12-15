import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

dotenv.config({ quiet: true });

const API_URL = "https://api.fireworks.ai/inference/v1/chat/completions";
const FALLBACK_MODEL = "nexus";
const MAX_ATTEMPTS = 6;
const MAX_REGENERATIONS = 2;

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testPath = path.join(projectRoot, "test", "Generated.test.js");
const contractPath = path.join(projectRoot, "contracts", "Generated.sol");
const runsDir = path.join(projectRoot, "runs");
const hardhatCli = path.join(projectRoot, "node_modules", "hardhat", "dist", "src", "cli.js");

const testSystemPrompt = `You are an expert Solidity and Hardhat test engineer.
Return ONLY the complete contents of a Hardhat Mocha/Chai test file. Do not include prose or markdown fences.

Environment:
- Hardhat 3 project with ESM ("type": "module")
- ethers v6
- Mocha + Chai
- The test file will be saved at test/Generated.test.js
- The contract will be saved at contracts/Generated.sol and MUST be named Generated

Use exactly these imports:
import { expect } from "chai";
import { network } from "hardhat";

Verified Hardhat 3 guide (follow exactly):
- Get ethers and the time helpers from the same network connection:
  const { ethers, networkHelpers } = await network.getOrCreate();
  network.connect() also works in Hardhat 3.25.0 but is deprecated; prefer getOrCreate() or create().
- Signers: const [owner, beneficiary, other] = await ethers.getSigners();
- Deploy: const contract = await ethers.deployContract("Generated", [...args]); await contract.waitForDeployment();
- Contract address: await contract.getAddress() (ethers v6). Never use contract.address.
- Send ETH to a payable function: await contract.connect(sender).deposit({ value: ethers.parseEther("1") });
  Or send a plain transaction: await sender.sendTransaction({ to: await contract.getAddress(), value: amount });
- Time travel: await networkHelpers.time.increase(seconds);
  Other helpers: networkHelpers.time.increaseTo(timestamp), networkHelpers.time.latest(),
  networkHelpers.time.duration.days(30), hours(1), minutes(1), seconds(1).
- Each transaction mines a new block, so block.timestamp advances by at least 1 second when the next transaction executes.
- To test a revert strictly before a cliff/deadline, leave a safe margin (for example increase(cliff - 10)), never cliff - 1, because the claim transaction itself mines a later block.
- Do not assert exact equality for time-dependent vested amounts computed from increase() values. Transaction timestamps add a few seconds, so assert ranges/inequalities or a small tolerance instead.
- For linear vesting, prefer robust checks: vested is 0 before the cliff, vested is greater than 0 and less than total after the cliff, vested increases as time passes, and vested equals total after the full duration plus a margin.
- NEVER use network.provider.send("evm_increaseTime", ...), network.provider.send("evm_mine"),
  or any network.provider access. In Hardhat 3, network is the network manager, not an ethers provider.
- Check balances with await ethers.provider.getBalance(address).
- For revert checks, define and use this plain Chai helper instead of Hardhat Chai matchers:
  async function expectRevert(promise) {
    let reverted = false;
    try {
      await promise;
    } catch {
      reverted = true;
    }
    expect(reverted).to.equal(true);
  }

Test requirements:
- Write focused, deterministic tests for the user's spec.
- Use ESM imports only. Never use require() or module.exports.
- Use ethers v6 APIs such as ethers.parseEther, ethers.ZeroAddress, and ethers.getAddress.
- Do not import external packages other than chai and hardhat.
- Do not use Hardhat Chai matchers such as .reverted, .revertedWith, .revertedWithCustomError, .emit, or .changeEtherBalance. They are deprecated or version-sensitive.
- Avoid brittle assertions about exact gas costs or the sender's exact balance after paying gas.
- When an account sends a transaction, that account pays gas. Never assert that its balance increase equals the ETH it receives or claims. For example, if beneficiary calls claim(), do NOT assert beneficiaryAfter - beneficiaryBefore === claimedAmount. Assert after > before, use a tolerance, or check the contract balance/state instead.
- To verify an exact ETH transfer amount, inspect the transaction receipt/events or contract state, not the sender's balance delta.
- Include at least two meaningful tests, including every security property described in the spec.
- The tests must be self-contained and must pass with a correct contract implementing the spec.
- Do not write the contract. Only write the test file.`;

const contractSystemPrompt = `You are an expert Solidity engineer.
Return ONLY the complete Solidity source code. Do not include prose or markdown fences.

Requirements:
- The contract MUST be named Generated.
- The file will be saved at contracts/Generated.sol.
- Use pragma solidity ^0.8.28;
- Be self-contained: do not import external packages.
- Implement exactly what the locked tests require.
- The tests are locked and must never be changed, weakened, or worked around.`;

function stripCodeFences(text) {
  const fenced = text.match(/```[a-zA-Z0-9_+-]*\s*\r?\n([\s\S]*?)```/);
  if (fenced) {
    return fenced[1].trim() + "\n";
  }
  return text.trim() + "\n";
}

function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

async function chatOnce(messages, apiKey, { maxTokens = 65536, temperature = 0.2 } = {}) {
  const envModel = process.env.FIXLOOP_MODEL?.trim();
  const model = envModel || FALLBACK_MODEL;

  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature,
      max_tokens: maxTokens,
      reasoning_effort: "none",
    }),
    signal: AbortSignal.timeout(600000),
  });

  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Fireworks API error ${response.status}: ${raw.slice(0, 2000)}`);
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("Fireworks API returned invalid JSON.");
  }

  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    const finishReason = data?.choices?.[0]?.finish_reason ?? "unknown";
    const reasoningLength = data?.choices?.[0]?.message?.reasoning_content?.length ?? 0;
    throw new Error(
      `Fireworks API returned an empty message (finish_reason: ${finishReason}, reasoning chars: ${reasoningLength}).`
    );
  }
  return { content, resolvedModel: typeof data?.model === "string" ? data.model : undefined };
}

function isRetryableApiError(error) {
  if (!error) return false;
  const name = error.name || "";
  const message = error.message || "";
  return (
    name === "TimeoutError" ||
    name === "AbortError" ||
    /aborted due to timeout|fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up/i.test(message) ||
    /Fireworks API error (?:429|5\d\d)/.test(message)
  );
}

async function chat(messages, apiKey, options = {}) {
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await chatOnce(messages, apiKey, options);
    } catch (error) {
      lastError = error;
      if (attempt === 2 || !isRetryableApiError(error)) {
        throw error;
      }
      console.log(`API call failed (${error.message}); retrying (${attempt + 1}/2)...`);
    }
  }
  throw lastError;
}

function runHardhat(args, timeout = 180000) {
  const result = spawnSync(process.execPath, [hardhatCli, ...args], {
    cwd: projectRoot,
    encoding: "utf8",
    timeout,
    env: { ...process.env },
  });

  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  let output = [stdout, stderr].filter(Boolean).join("\n").trim();
  if (result.error) {
    output = [output, result.error.message].filter(Boolean).join("\n");
  }

  return { ok: result.status === 0, status: result.status, output, stdout, stderr };
}

function parseTestCounts(output) {
  const mochaIndex = output.indexOf("Running Mocha tests");
  const relevant = mochaIndex >= 0 ? output.slice(mochaIndex) : output;
  const passed = [...relevant.matchAll(/(\d+)\s+passing/g)].map((m) => Number(m[1]));
  const failed = [...relevant.matchAll(/(\d+)\s+failing/g)].map((m) => Number(m[1]));
  return {
    passed: passed.length ? Math.max(...passed) : 0,
    failed: failed.length ? Math.max(...failed) : 0,
  };
}

function shortError(text, limit = 1200) {
  const clean = text.trim();
  if (!clean) return "(no output)";
  return clean.length > limit ? clean.slice(0, limit) + "\n... (truncated)" : clean;
}

function stripAnsi(text) {
  return text.replace(/\x1b\[[0-9;]*m/g, "");
}

function normalizeErrorOutput(text) {
  return stripAnsi(text)
    .replace(/\(\d+(?:\.\d+)?(?:ms|s)\)/g, "(TIME)")
    .replace(/\r\n/g, "\n")
    .trim();
}

function classifyFailure(errorText) {
  const clean = stripAnsi(errorText);
  const hasTestCodeError = /\b(?:TypeError|ReferenceError|SyntaxError)\b/.test(clean);
  const mentionsTestFile = clean.includes("Generated.test.js");
  if (hasTestCodeError && mentionsTestFile) {
    return "broken_test";
  }
  return "contract_failure";
}

async function verifyLockedTest(expectedHash) {
  const current = await readFile(testPath, "utf8");
  const currentHash = sha256(current);
  if (currentHash !== expectedHash) {
    throw new Error(
      `Locked test file changed. Expected sha256 ${expectedHash}, found ${currentHash}. Stopping.`
    );
  }
}

async function writeLog(logPath, data) {
  await mkdir(runsDir, { recursive: true });
  await writeFile(logPath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

export async function runFixLoop(specInput, onEvent = () => {}) {
  const spec = typeof specInput === "string" ? specInput.trim() : "";
  if (!spec) {
    throw new Error("Spec must be a non-empty string.");
  }

  const apiKey = process.env.FIREWORKS_API_KEY;
  if (!apiKey) {
    throw new Error("FIREWORKS_API_KEY is missing. Add it to .env.");
  }

  const envModel = process.env.FIXLOOP_MODEL?.trim();
  const model = envModel || FALLBACK_MODEL;
  const modelSource = envModel ? "FIXLOOP_MODEL" : "fallback";

  const startedAt = new Date().toISOString();
  const runStartMs = Date.now();
  const runId = startedAt.replace(/[:.]/g, "-");
  const logPath = path.join(runsDir, `${runId}.json`);

  let activeModel = model;
  let testSource = "";
  let testHash = "";
  let initialTestHash = "";
  let contractAttempt = 0;
  let regenerationCount = 0;
  let evaluationNumber = 0;
  let previousErrorNormalized = null;
  let status = "running";
  let success = false;
  let successAttempt = 0;
  let finalMessage = "";
  let fatalError = null;

  const attempts = [];
  const testsRegenerated = [];
  const events = [];

  const emit = (event) => {
    const fullEvent = { ...event, runId, timestamp: new Date().toISOString() };
    events.push(fullEvent);
    try {
      onEvent(fullEvent);
    } catch {}
  };

  const currentResult = () => {
    if (success) return "passed";
    if (status === "stuck") return "stuck";
    if (status === "running") return null;
    return "failed";
  };

  const writeRunLog = async () => {
    const totalTimeMs = Date.now() - runStartMs;
    await writeLog(logPath, {
      runId,
      startedAt,
      spec,
      model: activeModel,
      requestedModel: model,
      modelSource,
      maxAttempts: MAX_ATTEMPTS,
      maxTestRegenerations: MAX_REGENERATIONS,
      testFile: "test/Generated.test.js",
      initialTestHash,
      testHash,
      contractFile: "contracts/Generated.sol",
      status,
      result: currentResult(),
      attemptsUsed: contractAttempt,
      totalTimeMs,
      totalTimeSeconds: Number((totalTimeMs / 1000).toFixed(2)),
      error: fatalError ? fatalError.message : undefined,
      tests_regenerated: testsRegenerated,
      attempts,
      events,
    });
  };

  const generateTestFile = async ({ previousTest, errorText, regeneration }) => {
    const userContent =
      regeneration > 0
        ? `The previous test file has a test-code bug (TypeError, ReferenceError, or SyntaxError in the test file itself), not a contract failure.\n\n` +
          `Spec:\n${spec}\n\n` +
          `Previous test file (test/Generated.test.js):\n\`\`\`javascript\n${previousTest}\`\`\`\n\n` +
          `Exact error output:\n${errorText}\n\n` +
          "Rewrite the complete test file for Hardhat 3 so the test-code error is fixed. Preserve the same spec coverage and security checks. Return only the complete corrected test file."
        : `Spec:\n${spec}\n\nWrite the locked test file now.`;

    const reply = await chat(
      [
        { role: "system", content: testSystemPrompt },
        { role: "user", content: userContent },
      ],
      apiKey,
      { temperature: 0.1 }
    );

    const source = stripCodeFences(reply.content);
    await mkdir(path.dirname(testPath), { recursive: true });
    await writeFile(testPath, source, "utf8");
    const hash = sha256(await readFile(testPath, "utf8"));
    return { source, hash, resolvedModel: reply.resolvedModel };
  };

  emit({
    type: "run_started",
    spec,
    model: activeModel,
    requestedModel: model,
    modelSource,
    maxAttempts: MAX_ATTEMPTS,
    maxTestRegenerations: MAX_REGENERATIONS,
    startedAt,
  });

  try {
    await writeRunLog();

    const initialTest = await generateTestFile({ regeneration: 0 });
    activeModel = initialTest.resolvedModel || activeModel;
    testSource = initialTest.source;
    testHash = initialTest.hash;
    initialTestHash = testHash;
    emit({
      type: "tests_generated",
      hash: testHash,
      testFile: "test/Generated.test.js",
      model: activeModel,
      regeneration: 0,
    });
    await writeRunLog();

    const contractReply = await chat(
      [
        { role: "system", content: contractSystemPrompt },
        {
          role: "user",
          content:
            `Spec:\n${spec}\n\n` +
            `Locked tests (test/Generated.test.js):\n\`\`\`javascript\n${testSource}\`\`\`\n\n` +
            "Write the complete contract now.",
        },
      ],
      apiKey,
      { temperature: 0.1 }
    );
    activeModel = contractReply.resolvedModel || activeModel;
    await mkdir(path.dirname(contractPath), { recursive: true });
    await writeFile(contractPath, stripCodeFences(contractReply.content), "utf8");
    emit({
      type: "contract_generated",
      file: path.relative(projectRoot, contractPath),
      model: activeModel,
      requestedModel: model,
      reason: "initial",
      attempt: null,
    });
    await writeRunLog();

    let stop = false;

    while (!stop && contractAttempt < MAX_ATTEMPTS) {
      await verifyLockedTest(testHash);

      evaluationNumber += 1;
      emit({
        type: "attempt_started",
        attempt: evaluationNumber,
        testHash,
        model: activeModel,
      });

      const attemptStarted = Date.now();
      const compile = runHardhat(["compile"]);
      let testResult = { ok: false, output: "", stdout: "", stderr: "" };
      let testsPassed = 0;
      let testsFailed = 0;
      let errorText = "";

      if (!compile.ok) {
        errorText = compile.output || "(compile produced no output)";
      } else {
        testResult = runHardhat(["test", "test/Generated.test.js", "--no-compile"]);
        const counts = parseTestCounts(testResult.output);
        testsPassed = counts.passed;
        testsFailed = counts.failed;

        if (!testResult.ok || testsFailed > 0 || testsPassed === 0) {
          errorText = testResult.output || "(tests produced no output)";
          if (testResult.ok && testsPassed === 0 && testsFailed === 0) {
            errorText = "No tests were collected from test/Generated.test.js.\n\n" + errorText;
          }
        }
      }

      const durationMs = Date.now() - attemptStarted;
      const passed = compile.ok && testResult.ok && testsFailed === 0 && testsPassed > 0;
      const classification = passed ? "pass" : classifyFailure(errorText);
      const normalizedError = passed ? null : normalizeErrorOutput(errorText);
      const stuck =
        !passed &&
        previousErrorNormalized !== null &&
        normalizedError === previousErrorNormalized;
      const countedAsContractAttempt = classification !== "broken_test";

      if (countedAsContractAttempt) {
        contractAttempt += 1;
      }

      attempts.push({
        attempt: evaluationNumber,
        contractAttempt: countedAsContractAttempt ? contractAttempt : null,
        countedAsContractAttempt,
        classification,
        stuck,
        compileOk: compile.ok,
        testsPassed,
        testsFailed,
        errorText: passed ? "" : errorText,
        timeTakenMs: durationMs,
        timeTakenSeconds: Number((durationMs / 1000).toFixed(2)),
        model: activeModel,
        requestedModel: model,
        compileOutput: compile.output,
        testOutput: testResult.output,
      });

      if (passed) {
        status = "passed";
        success = true;
        successAttempt = contractAttempt;
      } else {
        previousErrorNormalized = normalizedError;
      }

      emit({
        type: "attempt_result",
        attempt: evaluationNumber,
        contractAttempt: countedAsContractAttempt ? contractAttempt : null,
        countedAsContractAttempt,
        maxAttempts: MAX_ATTEMPTS,
        compileOk: compile.ok,
        passed: testsPassed,
        failed: testsFailed,
        success: passed,
        classification,
        stuck,
        timeTakenMs: durationMs,
        timeTakenSeconds: Number((durationMs / 1000).toFixed(2)),
        error: passed ? "" : shortError(errorText),
        model: activeModel,
        requestedModel: model,
      });
      await writeRunLog();

      if (passed) {
        stop = true;
        break;
      }

      if (stuck) {
        status = "stuck";
        finalMessage = "RESULT: STUCK - same error output on two attempts in a row.";
        stop = true;
        break;
      }

      if (classification === "broken_test") {
        if (regenerationCount >= MAX_REGENERATIONS) {
          status = "test_regeneration_limit";
          finalMessage = `RESULT: FAILED - tests are still broken after ${MAX_REGENERATIONS} regenerations.`;
          stop = true;
          break;
        }

        regenerationCount += 1;
        const regenStarted = Date.now();
        const oldHash = testHash;
        const regen = await generateTestFile({
          previousTest: testSource,
          errorText,
          regeneration: regenerationCount,
        });
        const regenDurationMs = Date.now() - regenStarted;
        activeModel = regen.resolvedModel || activeModel;
        testSource = regen.source;
        testHash = regen.hash;

        testsRegenerated.push({
          regeneration: regenerationCount,
          oldHash,
          newHash: testHash,
          errorText,
          timeTakenMs: regenDurationMs,
          timeTakenSeconds: Number((regenDurationMs / 1000).toFixed(2)),
          model: activeModel,
          requestedModel: model,
        });

        emit({
          type: "tests_relocked",
          regeneration: regenerationCount,
          maxTestRegenerations: MAX_REGENERATIONS,
          oldHash,
          newHash: testHash,
          testFile: "test/Generated.test.js",
          model: activeModel,
          requestedModel: model,
          error: shortError(errorText),
          timeTakenMs: regenDurationMs,
          timeTakenSeconds: Number((regenDurationMs / 1000).toFixed(2)),
        });
        await writeRunLog();
        continue;
      }

      if (contractAttempt < MAX_ATTEMPTS) {
        const currentContract = await readFile(contractPath, "utf8");
        const fixReply = await chat(
          [
            { role: "system", content: contractSystemPrompt },
            {
              role: "user",
              content:
                `The current contract failed attempt ${contractAttempt}. Fix it so the locked tests pass.\n\n` +
                `Spec:\n${spec}\n\n` +
                `Locked tests (test/Generated.test.js):\n\`\`\`javascript\n${testSource}\`\`\`\n\n` +
                `Current contract (contracts/Generated.sol):\n\`\`\`solidity\n${currentContract}\`\`\`\n\n` +
                `Exact error output:\n${errorText}\n\n` +
                "Return the corrected complete contract only. Do not change the tests.",
            },
          ],
          apiKey,
          { temperature: 0.1 }
        );
        activeModel = fixReply.resolvedModel || activeModel;
        await writeFile(contractPath, stripCodeFences(fixReply.content), "utf8");
        emit({
          type: "contract_generated",
          file: path.relative(projectRoot, contractPath),
          model: activeModel,
          requestedModel: model,
          reason: "repair",
          attempt: contractAttempt,
        });
        await writeRunLog();
      } else {
        status = "failed";
        stop = true;
        break;
      }
    }

    if (!success && !finalMessage) {
      if (status === "stuck") {
        finalMessage = "RESULT: STUCK - same error output on two attempts in a row.";
      } else if (status === "test_regeneration_limit") {
        finalMessage = `RESULT: FAILED - tests are still broken after ${MAX_REGENERATIONS} regenerations.`;
      } else {
        status = "failed";
        finalMessage = `RESULT: FAILED after ${MAX_ATTEMPTS} attempts.`;
      }
    }

    const totalTimeMs = Date.now() - runStartMs;
    const result = success ? "passed" : status === "stuck" ? "stuck" : "failed";
    const message = success
      ? `RESULT: PASSED on attempt ${successAttempt}/${MAX_ATTEMPTS}.`
      : finalMessage;

    emit({
      type: "run_finished",
      result,
      status,
      message,
      attemptsUsed: contractAttempt,
      maxAttempts: MAX_ATTEMPTS,
      totalTimeMs,
      totalTimeSeconds: Number((totalTimeMs / 1000).toFixed(2)),
      model: activeModel,
      requestedModel: model,
      logFile: path.relative(projectRoot, logPath),
    });
    await writeRunLog();

    return {
      runId,
      result,
      status,
      message,
      attemptsUsed: contractAttempt,
      totalTimeMs,
      totalTimeSeconds: Number((totalTimeMs / 1000).toFixed(2)),
      model: activeModel,
      requestedModel: model,
      logFile: path.relative(projectRoot, logPath),
      logPath,
    };
  } catch (error) {
    fatalError = error;
    status = "error";
    const totalTimeMs = Date.now() - runStartMs;
    const alreadyFinished = events.some((event) => event.type === "run_finished");
    if (!alreadyFinished) {
      emit({
        type: "run_finished",
        result: "failed",
        status,
        message: `fixloop error: ${error.message}`,
        error: error.message,
        attemptsUsed: contractAttempt,
        maxAttempts: MAX_ATTEMPTS,
        totalTimeMs,
        totalTimeSeconds: Number((totalTimeMs / 1000).toFixed(2)),
        model: activeModel,
        requestedModel: model,
        logFile: path.relative(projectRoot, logPath),
      });
    }
    try {
      await writeRunLog();
    } catch {}
    throw error;
  }
}
