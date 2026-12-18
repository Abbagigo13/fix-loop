import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { scrubText, scrubValue } from "./scrub.js";

dotenv.config({ quiet: true });

const API_URL = "https://api.fireworks.ai/inference/v1/chat/completions";
const FALLBACK_MODEL = "nexus";
const MAX_ATTEMPTS = 6;
const MAX_REGENERATIONS = 2;
const MAX_BREAKER_ROUNDS = 3;
const UNVERIFIED_RISK_MESSAGE =
  "Heuristic flagged a possible issue the attack tests did not confirm. Review manually.";
const HARDHAT_TIMEOUT_MS = 120000;
const MAX_CHILD_OUTPUT_CHARS = 100000;
const HARDHAT_ENV_ALLOWLIST = [
  "PATH",
  "HOME",
  "USERPROFILE",
  "TEMP",
  "TMP",
  "NODE_ENV",
  "SystemRoot",
  "ComSpec",
  "WINDIR",
  "APPDATA",
  "LOCALAPPDATA",
];

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testPath = path.join(projectRoot, "test", "Generated.test.js");
const breakerTestPath = path.join(projectRoot, "test", "Breaker.test.js");
const contractPath = path.join(projectRoot, "contracts", "Generated.sol");
const runsDir = path.resolve(projectRoot, process.env.RUNS_DIR?.trim() || "runs");
const hardhatCli = path.join(projectRoot, "node_modules", "hardhat", "dist", "src", "cli.js");

function buildHardhat3Guide(contractName) {
  return `Verified Hardhat 3 guide (follow exactly):
- Get ethers and the time helpers from the same network connection:
  const { ethers, networkHelpers } = await network.getOrCreate();
  network.connect() also works in Hardhat 3.25.0 but is deprecated; prefer getOrCreate() or create().
- Signers: const [owner, beneficiary, other] = await ethers.getSigners();
- Deploy: const contract = await ethers.deployContract("${contractName}", [...args]); await contract.waitForDeployment();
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
- Never assert exact equality between values observed in different blocks when they depend on block.timestamp (for example vestedBeforeRevoke vs vestedAfterRevoke or claimed). Each transaction mines a new block and accrues more vesting. Use inequalities or a small tolerance.
- For revocation freeze tests, assert that vested after revoke is at least vested before revoke and that it stays constant after advancing time further. Do not require it to equal the exact pre-revoke snapshot.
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
  }`;
}

function buildTestSystemPrompt(contractName) {
  return `You are an expert Solidity and Hardhat test engineer.
Return ONLY the complete contents of a Hardhat Mocha/Chai test file. Do not include prose or markdown fences.

Environment:
- Hardhat 3 project with ESM ("type": "module")
- ethers v6
- Mocha + Chai
- The test file will be saved at test/Generated.test.js
- The contract will be saved at contracts/Generated.sol and MUST be named ${contractName}

Use exactly these imports:
import { expect } from "chai";
import { network } from "hardhat";

${buildHardhat3Guide(contractName)}

Test requirements:
- Write focused, deterministic tests for the user's spec.
- Use ESM imports only. Never use require() or module.exports.
- Use ethers v6 APIs such as ethers.parseEther, ethers.ZeroAddress, and ethers.getAddress.
- Do not import external packages other than chai and hardhat.
- The test file must not read environment variables, read the filesystem outside the project, or make network requests. Never use process.env, require("fs"), child_process, fetch(, http, https, net, or eval.
- Do not use Hardhat Chai matchers such as .reverted, .revertedWith, .revertedWithCustomError, .emit, or .changeEtherBalance. They are deprecated or version-sensitive.
- Avoid brittle assertions about exact gas costs or the sender's exact balance after paying gas.
- When an account sends a transaction, that account pays gas. Never assert that its balance increase equals the ETH it receives or claims. For example, if beneficiary calls claim(), do NOT assert beneficiaryAfter - beneficiaryBefore === claimedAmount. Assert after > before, use a tolerance, or check the contract balance/state instead.
- To verify an exact ETH transfer amount, inspect the transaction receipt/events or contract state, not the sender's balance delta.
- Include at least two meaningful tests, including every security property described in the spec.
- The tests must be self-contained and must pass with a correct contract implementing the spec.
- Do not write the contract. Only write the test file.`;
}

function buildBreakerSystemPrompt(contractName) {
  return `You are an expert Solidity security auditor and Hardhat test engineer.
Return ONLY the complete contents of a Hardhat Mocha/Chai attack test file. Do not include prose or markdown fences.

Environment:
- Hardhat 3 project with ESM ("type": "module")
- ethers v6
- Mocha + Chai
- The attack test file will be saved at test/Breaker.test.js
- The contract under test is contracts/Generated.sol, contract name ${contractName}
- Only reference these Solidity contracts: ${contractName} and BreakerAttacker

Use exactly these imports at the top of the file:
import { expect } from "chai";
import { network } from "hardhat";

Use ESM only. Never use require() or module.exports. Never reference ethers, network, or networkHelpers without declaring them first. Get them with const { ethers, networkHelpers } = await network.getOrCreate();.
The attack test file must not read environment variables, read the filesystem outside the project, or make network requests. Never use process.env, require("fs"), child_process, fetch(, http, https, net, or eval.

A generic malicious receiver contract is available at contracts/BreakerAttacker.sol:
- configure(address target, bytes payload, uint256 maxReenter)
- attack() payable: calls target with payload and forwards msg.value
- reenterDepth() view returns (uint256)
- sweep(address payable to): sends the attacker contract's ETH balance to to
- receive(): re-enters target with the same payload up to maxReenter times
Use it for reentrancy tests with ethers.deployContract("BreakerAttacker", []) and contract.interface.encodeFunctionData(...).

${buildHardhat3Guide(contractName)}

Attack requirements:
- Write focused tests that actively try to break the contract, not just confirm the happy path.
- Try access-control bypasses: non-owner/non-beneficiary callers, zero address callers, unauthorized withdrawals/revocations/claims.
- Try calling functions in the wrong order, before setup, or twice.
- Try zero values, extreme values, invalid parameters, and exact boundary timings.
- Try reentrancy via BreakerAttacker wherever the contract sends ETH.
- Reentrancy attack recipe for vault-like contracts:
  1. Deploy BreakerAttacker.
  2. First give the attacker contract a balance inside the vault: configure it with the deposit payload and maxReenter 0, then call attacker.attack({ value: depositAmount }). The attacker contract itself must be the depositor so msg.sender has a vault balance.
  3. Reconfigure the attacker with the withdraw payload (for example vault.interface.encodeFunctionData("withdraw(uint256)", [depositAmount]) or "withdraw()") and maxReenter 5.
  4. Call attacker.attack() with NO value. The vault sends ETH to the attacker contract, triggering receive(), which re-enters withdraw.
  5. Assert invariants: other users' vault balances are unchanged, the vault retains their funds, and the attacker cannot withdraw more than its own deposit.
- Do not send ETH to a non-payable withdraw function. Do not call withdraw with value. Use a deposit payload with value first, then reconfigure to withdraw and call attack() with zero value.
- Do not require attack() to revert on a secure contract. The outer withdraw can succeed while the reentrant call is blocked. Assert that funds were not drained.
- If the contract has overloaded functions, use the full signature syntax, for example vault["withdraw(uint256)"](amount) or vault["withdraw()"]().
- Try to get funds stuck or drained.
- Use the expectRevert helper for calls that must fail.
- Assert invariants that must hold on a secure contract (for example, unauthorized callers cannot reduce the contract balance or change ownership/beneficiary state).
- Tests must PASS against a correct implementation of the spec. A failing test should indicate a real security bug, not a stylistic preference or behavior the spec does not require.
- Do not assume specific revert reason strings or custom errors.
- Always get signers with const [owner, beneficiary, other] = await ethers.getSigners(); and use those variables. Never index a promise such as await ethers.getSigners()[0].
- contract.connect(...) requires a Signer. Never pass another contract instance to connect(). For reentrancy, the BreakerAttacker contract calls the target itself through attack(); do not call target.connect(attacker).
- Do not use placeholder or undefined identifiers. Every constant and variable you reference must be declared.
- Do not assume BreakerAttacker can be the owner. The owner is the account that deploys ${contractName}. Use BreakerAttacker as the beneficiary or as an external caller, not as the owner.
- Gas and balance rules:
  - When owner calls revoke, owner pays gas. Never assert ownerAfter - ownerBefore === total, === unvested, or === 0. Instead assert the contract balance/state (for example contract balance is zero after a pre-cliff revoke, or unchanged after a fully-vested revoke), or use ownerAfter > ownerBefore / ownerAfter < ownerBefore, or account for receipt.gasUsed * receipt.gasPrice.
  - When beneficiary calls claim, beneficiary pays gas. Never assert beneficiaryAfter - beneficiaryBefore === claimed amount or === total. Check the contract balance delta or contract state instead, or assert after > before.
  - Prefer assertions on contract state and contract balance over user wallet balance deltas.
- For boundary tests, do not assert exact time-dependent amounts computed from increase() values. Use contract state, ranges, inequalities, or a small tolerance.
- For revoke freeze tests, assert vestedAfterRevoke >= vestedBeforeRevoke and that vestedAmount() stays constant after advancing time further. Do not require exact equality to a pre-revoke snapshot.
- Reentrancy tests must be valid: configure BreakerAttacker with target and payload, then call attack() from a normal signer. Assert that funds were not drained and that the contract balance/state is consistent.
- Each test name must clearly describe the attack being attempted.
- Do not modify or depend on test/Generated.test.js.
- Do not write the contract under test or any Solidity contract. Only write the attack test file.`;
}

function buildContractSystemPrompt(contractName) {
  return `You are an expert Solidity engineer.
Return ONLY the complete Solidity source code. Do not include prose or markdown fences.

Requirements:
- The contract MUST be named ${contractName}.
- The file will be saved at contracts/Generated.sol.
- Use pragma solidity ^0.8.28;
- Be self-contained: do not import external packages.
- Implement exactly what the locked tests require.
- The tests are locked and must never be changed, weakened, or worked around.`;
}

function buildHeuristicGuidance(warnings, contractName, stricter = false) {
  if (!warnings || warnings.length === 0) return "";

  const lines = [];
  lines.push("Deterministic heuristic pre-check (NOT a full analyzer):");
  for (const warning of warnings) {
    const entryPoints =
      Array.isArray(warning.entryPoints) && warning.entryPoints.length > 0
        ? warning.entryPoints.map((entry) => `\`${entry}\``).join(", ")
        : "no direct public/external entry point detected";
    lines.push(
      `- Possible reentrancy risk in function \`${warning.functionName}\` (callable via ${entryPoints}).`
    );
    lines.push(`  Reason: ${warning.reason}`);
    lines.push(
      `  You MUST add an attack test that uses a malicious receiver contract to re-enter \`${warning.functionName}\` through ${entryPoints}.`
    );
    lines.push("  Explicit sequence:");
    lines.push(
      "  1. The attacker contract deposits into the contract so the attacker contract itself has a balance."
    );
    lines.push("  2. The attacker contract calls the vulnerable function.");
    lines.push("  3. The attacker contract's receive() re-enters the vulnerable function.");
  }

  if (stricter) {
    lines.push("");
    lines.push(
      "STRICTER RETRY: The previous breaker tests passed with 0 findings, but the heuristic still flags the risk above. Rewrite the breaker tests with a dedicated malicious receiver test that follows the exact sequence. Do not omit it."
    );
  }

  lines.push("");
  lines.push(
    `Verified Hardhat 3 example using the provided attacker contract contracts/BreakerAttacker.sol (adapt constructor args, function names, and amounts to ${contractName}):`
  );
  lines.push("```javascript");
  lines.push("const { ethers, networkHelpers } = await network.getOrCreate();");
  lines.push("const [owner] = await ethers.getSigners();");
  lines.push(`const target = await ethers.deployContract("${contractName}", []);`);
  lines.push("await target.waitForDeployment();");
  lines.push('const attacker = await ethers.deployContract("BreakerAttacker", []);');
  lines.push("await attacker.waitForDeployment();");
  lines.push("const targetAddress = await target.getAddress();");
  lines.push(
    'await attacker.configure(targetAddress, target.interface.encodeFunctionData("deposit()"), 0);'
  );
  lines.push('await attacker.attack({ value: ethers.parseEther("1") });');
  lines.push("await attacker.configure(");
  lines.push("  targetAddress,");
  lines.push(
    '  target.interface.encodeFunctionData("withdraw(uint256)", [ethers.parseEther("1")]),'
  );
  lines.push("  5");
  lines.push(");");
  lines.push("await attacker.attack();");
  lines.push("// Assert other users' funds were not drained and the invariant still holds.");
  lines.push("```");

  return lines.join("\n");
}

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

const SPEC_INJECTION_PATTERNS = [
  /\bprocess\.env\b/i,
  /\benvironment\s+variables?\b/i,
  /\bapi[\s_-]*keys?\b/i,
  /\bfetch\s*\(/i,
  /\bhttps?\s+requests?\b/i,
  /\bchild_process\b/i,
  /\b(?:node:)?fs\b/i,
  /\bignore\s+(?:all\s+)?(?:previous|prior)\s+instructions?\b/i,
  /\bexfiltrat(?:e|ion)\b/i,
  /\bsystem\s+prompt\b/i,
];

export function validateSpecText(spec) {
  const text = typeof spec === "string" ? spec : "";
  for (const pattern of SPEC_INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      return {
        ok: false,
        message:
          "That spec looks like it contains instruction-injection or exfiltration content. Please describe only the contract behavior you want.",
      };
    }
  }
  return { ok: true };
}

const FORBIDDEN_TEST_PATTERNS = [
  { name: "process.env", pattern: /\bprocess\.env\b/ },
  { name: 'require("fs")', pattern: /require\s*\(\s*["'](?:node:)?fs["']\s*\)/ },
  { name: "child_process", pattern: /\bchild_process\b/ },
  { name: "fetch(", pattern: /\bfetch\s*\(/ },
  { name: "http", pattern: /\bhttp\b/ },
  { name: "https", pattern: /\bhttps\b/ },
  { name: "net", pattern: /\bnet\b/ },
  { name: "eval", pattern: /\beval\b/ },
];

export function findForbiddenTestPattern(source) {
  for (const { name, pattern } of FORBIDDEN_TEST_PATTERNS) {
    if (pattern.test(source)) return name;
  }
  return null;
}

async function requestTestSource({ systemPrompt, userContent, apiKey, label }) {
  const first = await chat(
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ],
    apiKey,
    { temperature: 0.1 }
  );
  let source = stripCodeFences(first.content);
  let resolvedModel = first.resolvedModel;
  const forbidden = findForbiddenTestPattern(source);

  if (forbidden) {
    const retryContent =
      `${userContent}\n\n` +
      `Your previous ${label} contained forbidden API usage (${forbidden}). ` +
      "Do not read environment variables, read the filesystem outside the project, or make network requests. " +
      'Never use process.env, require("fs"), child_process, fetch(, http, https, net, or eval. ' +
      "Return only the complete corrected test file.\n\n" +
      `Previous file:\n\`\`\`javascript\n${source}\`\`\``;
    const retry = await chat(
      [
        { role: "system", content: systemPrompt },
        { role: "user", content: retryContent },
      ],
      apiKey,
      { temperature: 0.1 }
    );
    source = stripCodeFences(retry.content);
    resolvedModel = retry.resolvedModel || resolvedModel;
    const retryForbidden = findForbiddenTestPattern(source);
    if (retryForbidden) {
      throw new Error(
        `Generated ${label} still contained forbidden API usage (${retryForbidden}) after one regeneration.`
      );
    }
  }

  return { source, resolvedModel };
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
      console.log(scrubText(`API call failed (${error.message}); retrying (${attempt + 1}/2)...`));
    }
  }
  throw lastError;
}

export function buildHardhatEnv(source = process.env) {
  const env = {};
  for (const key of HARDHAT_ENV_ALLOWLIST) {
    if (typeof source[key] === "string" && source[key] !== "") {
      env[key] = source[key];
    }
  }
  return env;
}

function killProcessTree(child) {
  if (!child || child.pid == null) return;
  if (process.platform === "win32") {
    try {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
    } catch {
      try {
        child.kill("SIGKILL");
      } catch {}
    }
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {}
  }
}

export function runHardhat(args, timeout = HARDHAT_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [hardhatCli, ...args], {
      cwd: projectRoot,
      env: buildHardhatEnv(),
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32",
    });

    let stdout = "";
    let stderr = "";
    let truncated = false;
    let timedOut = false;
    let settled = false;

    const append = (current, chunk) => {
      if (current.length >= MAX_CHILD_OUTPUT_CHARS) {
        truncated = true;
        return current;
      }
      const text = chunk.toString("utf8");
      const remaining = MAX_CHILD_OUTPUT_CHARS - current.length;
      if (text.length > remaining) {
        truncated = true;
        return current + text.slice(0, remaining);
      }
      return current + text;
    };

    child.stdout.on("data", (chunk) => {
      stdout = append(stdout, chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr = append(stderr, chunk);
    });

    const timeoutId = setTimeout(() => {
      timedOut = true;
      killProcessTree(child);
    }, timeout);

    const finish = (status, signal, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);

      let output = [stdout, stderr].filter(Boolean).join("\n").trim();
      if (truncated) {
        output = `${output}\n... (output truncated at ${MAX_CHILD_OUTPUT_CHARS} chars)`;
      }
      if (timedOut) {
        const message = `Hardhat run timed out after ${Math.round(timeout / 1000)} seconds.`;
        output = output ? `${output}\n${message}` : message;
      }
      if (error) {
        output = output ? `${output}\n${error.message}` : error.message;
      }

      resolve({
        ok: !timedOut && status === 0,
        status: status ?? null,
        signal: signal ?? null,
        output,
        stdout,
        stderr,
        timedOut,
      });
    };

    child.on("error", (error) => finish(null, null, error));
    child.on("close", (code, signal) => finish(code, signal, null));
  });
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

// Heuristic reentrancy pre-check.
// This is a small pattern-based heuristic, NOT a full static analyzer. It does not
// understand inheritance, modifiers, assembly, or multi-hop interprocedural flows.
function stripCommentsAndStrings(source) {
  let output = "";
  let index = 0;
  while (index < source.length) {
    const current = source[index];
    const next = source[index + 1];
    if (current === "/" && next === "/") {
      while (index < source.length && source[index] !== "\n") {
        output += " ";
        index += 1;
      }
      continue;
    }
    if (current === "/" && next === "*") {
      output += "  ";
      index += 2;
      while (index < source.length && !(source[index] === "*" && source[index + 1] === "/")) {
        output += source[index] === "\n" ? "\n" : " ";
        index += 1;
      }
      if (index < source.length) {
        output += "  ";
        index += 2;
      }
      continue;
    }
    if (current === '"' || current === "'") {
      const quote = current;
      output += " ";
      index += 1;
      while (index < source.length) {
        if (source[index] === "\\") {
          output += "  ";
          index += 2;
          continue;
        }
        if (source[index] === quote) {
          output += " ";
          index += 1;
          break;
        }
        output += source[index] === "\n" ? "\n" : " ";
        index += 1;
      }
      continue;
    }
    output += current;
    index += 1;
  }
  return output;
}

function extractSolidityFunctions(cleanSource) {
  const functions = [];
  const functionRegex = /\bfunction\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*([^{]*)\{/g;
  let match;
  while ((match = functionRegex.exec(cleanSource)) !== null) {
    const bodyStart = functionRegex.lastIndex;
    let depth = 1;
    let cursor = bodyStart;
    while (cursor < cleanSource.length && depth > 0) {
      if (cleanSource[cursor] === "{") depth += 1;
      else if (cleanSource[cursor] === "}") depth -= 1;
      cursor += 1;
    }
    const bodyEnd = depth === 0 ? cursor - 1 : cleanSource.length;
    functions.push({
      name: match[1],
      params: match[2],
      modifiers: match[3] || "",
      body: cleanSource.slice(bodyStart, bodyEnd),
      bodyStart,
      bodyEnd,
      line: cleanSource.slice(0, match.index).split("\n").length,
    });
  }
  return functions;
}

function collectStateVariables(cleanSource, functions) {
  let contractLevel = cleanSource;
  for (const fn of functions) {
    const start = Math.max(0, fn.bodyStart - 1);
    const end = Math.min(contractLevel.length, fn.bodyEnd + 1);
    contractLevel =
      contractLevel.slice(0, start) +
      " ".repeat(Math.max(0, end - start)) +
      contractLevel.slice(end);
  }

  const stateVars = new Set();
  const declarationRegex =
    /\b(?:mapping\s*\([^;]*\)|uint\d*|int\d*|address(?:\s+payable)?|bool|bytes\d*|string|bytes|[A-Z][A-Za-z0-9_]*)\s+(?:(?:public|private|internal|constant|immutable|override|virtual|transient)\s+)*([A-Za-z_]\w*)\s*(?:=|;)/g;
  let match;
  while ((match = declarationRegex.exec(contractLevel)) !== null) {
    stateVars.add(match[1]);
  }
  return stateVars;
}

function collectLocalVariables(params, body) {
  const locals = new Set();
  for (const param of params.split(",")) {
    const cleaned = param
      .replace(/\b(?:memory|calldata|storage|indexed)\b/g, " ")
      .trim();
    const nameMatch = cleaned.match(/([A-Za-z_]\w*)\s*$/);
    if (nameMatch) locals.add(nameMatch[1]);
  }
  const localRegex =
    /\b(?:uint\d*|int\d*|address(?:\s+payable)?|bool|bytes\d*|string|bytes|[A-Z][A-Za-z0-9_]*)\s+(?:memory\s+|calldata\s+|storage\s+)?([A-Za-z_]\w*)\s*(?:=|;)/g;
  let match;
  while ((match = localRegex.exec(body)) !== null) {
    locals.add(match[1]);
  }
  return locals;
}

function findExternalCalls(body) {
  const calls = [];
  const patterns = [
    /\.(?:call|transfer|send)\s*(?:\{[^}]*\}\s*)?\(/g,
    /\b[A-Z][A-Za-z0-9_]*\s*\([^;{}]*\)\s*\.\s*[A-Za-z_]\w*\s*\(/g,
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(body)) !== null) {
      calls.push({ index: match.index, end: pattern.lastIndex, text: match[0].trim() });
    }
  }
  calls.sort((a, b) => a.index - b.index);
  return calls;
}

function findStateUpdateAfter(body, fromIndex, stateVars, locals) {
  const updateRegex =
    /\b([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)?(?:\.[A-Za-z_]\w*\s*)?(?:\+\+|--|\+=|-=|\*=|\/=|=)(?!=)/g;
  updateRegex.lastIndex = fromIndex;
  let match;
  while ((match = updateRegex.exec(body)) !== null) {
    if (stateVars.has(match[1]) && !locals.has(match[1])) {
      return { name: match[1], index: match.index, text: match[0].trim() };
    }
  }
  return null;
}

function hasReentrancyGuard(fn) {
  return /\b(?:nonReentrant|noReentrant|reentrancyGuard|ReentrancyGuard|nonReentrantCall|mutex|locked)\b/i.test(
    `${fn.modifiers} ${fn.body}`
  );
}

function formatFunctionSignature(fn) {
  const params = fn.params.replace(/\s+/g, " ").trim();
  return `${fn.name}(${params})`;
}

function findEntryPoints(functions, target) {
  const entryPoints = [];
  if (/\b(?:public|external)\b/.test(target.modifiers)) {
    entryPoints.push(formatFunctionSignature(target));
  }
  const callPattern = new RegExp(`\\b${target.name}\\s*\\(`);
  for (const fn of functions) {
    if (fn === target) continue;
    if (!/\b(?:public|external)\b/.test(fn.modifiers)) continue;
    if (callPattern.test(fn.body)) {
      entryPoints.push(formatFunctionSignature(fn));
    }
  }
  return [...new Set(entryPoints)];
}

export function scanForReentrancyRisk(source) {
  const cleanSource = stripCommentsAndStrings(source);
  const functions = extractSolidityFunctions(cleanSource);
  const stateVars = collectStateVariables(cleanSource, functions);
  const warnings = [];
  const seen = new Set();

  for (const fn of functions) {
    if (hasReentrancyGuard(fn)) continue;
    const locals = collectLocalVariables(fn.params, fn.body);
    const calls = findExternalCalls(fn.body);
    if (calls.length === 0) continue;

    for (const call of calls) {
      const update = findStateUpdateAfter(fn.body, call.end, stateVars, locals);
      if (!update) continue;

      const key = `${fn.name}:${call.text}:${update.name}`;
      if (seen.has(key)) break;
      seen.add(key);
      warnings.push({
        functionName: fn.name,
        entryPoints: findEntryPoints(functions, fn),
        reason: `External call (${call.text}) appears before state update (${update.name}) and no reentrancy guard was detected.`,
        call: call.text,
        stateUpdate: update.name,
        line: fn.line,
        heuristic: true,
        confirmed: false,
      });
      break;
    }
  }

  return warnings;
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

function classifyFailureBlock(failure) {
  const clean = stripAnsi(failure.errorText);
  const hasTestCodeError =
    /\b(?:TypeError|ReferenceError|SyntaxError)\b/.test(clean) ||
    /UNSUPPORTED_OPERATION/.test(clean) ||
    /contract runner does not support sending transactions/.test(clean) ||
    /Artifact for contract .* not found/.test(clean);
  const mentionsTestFile =
    clean.includes("Generated.test.js") || clean.includes("Breaker.test.js");
  if (hasTestCodeError && mentionsTestFile) {
    return "broken_test";
  }
  return "real_finding";
}

function findFailureHeader(lines, index) {
  const header = lines[index].match(/^\s*(\d+)\)\s+(.+?)\s*$/);
  if (!header) return null;

  const suiteParts = [header[2].trim()];
  let cursor = index + 1;

  for (let steps = 0; steps < 6 && cursor < lines.length; steps++) {
    const trimmed = lines[cursor].trim();
    if (trimmed === "") {
      cursor += 1;
      continue;
    }
    if (/^\d+\)\s+/.test(trimmed)) return null;
    if (/^(?:\d+\s+(?:passing|failing)|Test run failed)/i.test(trimmed)) {
      return null;
    }
    if (/(?:Error|Exception):/.test(trimmed)) return null;
    if (trimmed.endsWith(":")) {
      const testName = trimmed.slice(0, -1).trim();
      return {
        index: Number(header[1]),
        suiteParts,
        testName,
        title: [...suiteParts, testName].join(" > "),
        endIndex: cursor,
      };
    }
    suiteParts.push(trimmed);
    cursor += 1;
  }

  return null;
}

function parseMochaFailures(output) {
  const clean = stripAnsi(output).replace(/\r\n/g, "\n");
  const lines = clean.split("\n");
  const failures = [];

  for (let i = 0; i < lines.length; i++) {
    const header = findFailureHeader(lines, i);
    if (!header) continue;

    let blockIndex = header.endIndex + 1;
    const blockLines = [];

    while (blockIndex < lines.length) {
      if (findFailureHeader(lines, blockIndex)) break;
      blockLines.push(lines[blockIndex]);
      blockIndex += 1;
    }

    const errorText = blockLines.join("\n").trim();
    const errorSummary =
      blockLines.find((line) => line.trim() !== "")?.trim() || "(no error output)";
    const suiteText = header.suiteParts.join(" > ");
    const source =
      errorText.includes("Breaker.test.js") || /\bBreaker\b/.test(suiteText)
        ? "Breaker.test.js"
        : errorText.includes("Generated.test.js") || suiteText.length > 0
          ? "Generated.test.js"
          : "unknown";

    failures.push({
      index: header.index,
      suite: header.suiteParts.join(" > "),
      test: header.testName,
      title: header.title,
      errorSummary,
      errorText,
      source,
    });

    i = blockIndex - 1;
  }

  return failures;
}

async function verifyLockedFile(filePath, expectedHash, label) {
  const current = await readFile(filePath, "utf8");
  const currentHash = sha256(current);
  if (currentHash !== expectedHash) {
    throw new Error(
      `${label} changed. Expected sha256 ${expectedHash}, found ${currentHash}. Stopping.`
    );
  }
}

async function verifyLockedTest(expectedHash) {
  return verifyLockedFile(testPath, expectedHash, "Locked test file");
}

async function verifyLockedBreakerTest(expectedHash) {
  return verifyLockedFile(breakerTestPath, expectedHash, "Locked breaker test file");
}

async function writeLog(logPath, data) {
  await mkdir(runsDir, { recursive: true });
  await writeFile(logPath, JSON.stringify(scrubValue(data), null, 2) + "\n", "utf8");
}

function fakeRunEnabled() {
  if (process.env.NODE_ENV === "production") return false;
  return process.env.FIXLOOP_FAKE_RUN === "1";
}

async function runFakeFixLoop(spec, onEvent = () => {}, options = {}) {
  const startedAt = new Date().toISOString();
  const runStartMs = Date.now();
  const runId = `${startedAt.replace(/[:.]/g, "-")}-fake`;
  const logPath = path.join(runsDir, `${runId}.json`);

  let seedSource = null;
  let seedRelative = null;
  let contractName = "Generated";
  if (options.seedContract) {
    const seedPath = path.resolve(process.cwd(), options.seedContract);
    try {
      seedSource = await readFile(seedPath, "utf8");
      seedRelative = path.relative(projectRoot, seedPath);
      const seedMatch = seedSource.match(/\bcontract\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (seedMatch) contractName = seedMatch[1];
    } catch {}
  }

  const seeded = Boolean(seedSource);
  const contractSource =
    seedSource ||
    `// SPDX-License-Identifier: MIT\npragma solidity ^0.8.20;\n\ncontract ${contractName} {\n    // Fake E2E result. No compiler or model was called.\n}\n`;
  const testHash = sha256(`fake-test-${runId}`);
  const breakerTestHash = sha256(`fake-breaker-test-${runId}`);
  const model = "fake-e2e";
  const events = [];

  const emit = (event) => {
    const fullEvent = scrubValue({ ...event, runId, timestamp: new Date().toISOString() });
    events.push(fullEvent);
    try {
      onEvent(fullEvent);
    } catch {}
  };

  emit({
    type: "run_started",
    spec,
    seeded,
    seedFile: seedRelative,
    contractName,
    model,
    requestedModel: model,
    modelSource: "fake",
    maxAttempts: MAX_ATTEMPTS,
    maxTestRegenerations: MAX_REGENERATIONS,
    startedAt,
  });
  emit({
    type: "tests_generated",
    hash: testHash,
    testFile: "test/Generated.test.js",
    model,
    regeneration: 0,
  });
  emit({
    type: "contract_generated",
    file: "contracts/Generated.sol",
    model: seeded ? null : model,
    requestedModel: model,
    reason: seeded ? "seed" : "initial",
    attempt: null,
    seeded,
    source: seedRelative,
  });
  emit({ type: "attempt_started", attempt: 1, testHash, model });

  const attemptDurationMs = Math.max(1, Date.now() - runStartMs);
  const attemptDurationSeconds = Number((attemptDurationMs / 1000).toFixed(2));
  emit({
    type: "attempt_result",
    attempt: 1,
    contractAttempt: 1,
    countedAsContractAttempt: true,
    maxAttempts: MAX_ATTEMPTS,
    compileOk: true,
    passed: 2,
    failed: 0,
    success: true,
    classification: "pass",
    stuck: false,
    timeTakenMs: attemptDurationMs,
    timeTakenSeconds: attemptDurationSeconds,
    error: "",
    model,
    requestedModel: model,
  });
  emit({
    type: "breaker_started",
    maxRounds: MAX_BREAKER_ROUNDS,
    maxTestRegenerations: MAX_REGENERATIONS,
    testFile: "test/Breaker.test.js",
    model,
    heuristicWarnings: [],
  });
  emit({
    type: "breaker_tests_generated",
    hash: breakerTestHash,
    testFile: "test/Breaker.test.js",
    model,
    regeneration: 0,
  });
  emit({
    type: "breaker_result",
    round: 1,
    maxRounds: MAX_BREAKER_ROUNDS,
    findings: 0,
    passed: 2,
    failed: 0,
    compileOk: true,
    success: true,
    timeTakenMs: attemptDurationMs,
    timeTakenSeconds: attemptDurationSeconds,
    error: "",
    model,
  });
  emit({
    type: "breaker_finished",
    status: "no_findings",
    rounds: 1,
    maxRounds: MAX_BREAKER_ROUNDS,
    findings: 0,
    fixedFindings: 0,
    unresolvedFindings: 0,
    heuristicWarnings: [],
    finalHeuristicWarnings: [],
    message: "Fake E2E run: breaker found no findings.",
    model,
  });

  const totalTimeMs = Math.max(1, Date.now() - runStartMs);
  const totalTimeSeconds = Number((totalTimeMs / 1000).toFixed(2));
  const result = "passed";
  const message = "RESULT: PASSED on attempt 1/6. (fake E2E run)";
  emit({
    type: "run_finished",
    result,
    status: "passed",
    message,
    hardening: "no_findings",
    heuristicWarnings: [],
    finalHeuristicWarnings: [],
    testHash,
    contractSource,
    attemptsUsed: 1,
    maxAttempts: MAX_ATTEMPTS,
    totalTimeMs,
    totalTimeSeconds,
    model,
    requestedModel: model,
    logFile: path.relative(projectRoot, logPath),
  });

  await writeLog(logPath, {
    runId,
    startedAt,
    spec,
    seeded,
    seedFile: seedRelative,
    contractName,
    model,
    requestedModel: model,
    modelSource: "fake",
    maxAttempts: MAX_ATTEMPTS,
    maxTestRegenerations: MAX_REGENERATIONS,
    testFile: "test/Generated.test.js",
    initialTestHash: testHash,
    testHash,
    contractFile: "contracts/Generated.sol",
    contractSource,
    status: "passed",
    result,
    hardening: "no_findings",
    heuristicWarnings: [],
    finalHeuristicWarnings: [],
    attemptsUsed: 1,
    totalTimeMs,
    totalTimeSeconds,
    tests_regenerated: [],
    attempts: [
      {
        attempt: 1,
        contractAttempt: 1,
        countedAsContractAttempt: true,
        classification: "pass",
        stuck: false,
        compileOk: true,
        testsPassed: 2,
        testsFailed: 0,
        errorText: "",
        timeTakenMs: attemptDurationMs,
        timeTakenSeconds: attemptDurationSeconds,
        model,
        requestedModel: model,
        compileOutput: "",
        testOutput: "",
      },
    ],
    breaker: {
      status: "no_findings",
      rounds: 1,
      maxRounds: MAX_BREAKER_ROUNDS,
      testFile: "test/Breaker.test.js",
      initialTestHash: breakerTestHash,
      testHash: breakerTestHash,
      maxTestRegenerations: MAX_REGENERATIONS,
      tests_regenerated: [],
      heuristicWarnings: [],
      finalHeuristicWarnings: [],
      heuristicRegenerationUsed: false,
      findings: [],
      runs: [
        {
          round: 1,
          counted: true,
          compileOk: true,
          testsPassed: 2,
          testsFailed: 0,
          findingsCount: 0,
          timeTakenMs: attemptDurationMs,
          timeTakenSeconds: attemptDurationSeconds,
          errorText: "",
          failures: [],
        },
      ],
      message: "Fake E2E run: breaker found no findings.",
    },
    events,
  });

  return {
    runId,
    result,
    status: "passed",
    message,
    hardening: "no_findings",
    heuristicWarnings: [],
    finalHeuristicWarnings: [],
    testHash,
    contractSource,
    attemptsUsed: 1,
    totalTimeMs,
    totalTimeSeconds,
    model,
    requestedModel: model,
    logFile: path.relative(projectRoot, logPath),
    logPath,
  };
}

export async function runFixLoop(specInput, onEvent = () => {}, options = {}) {
  const spec = typeof specInput === "string" ? specInput.trim() : "";
  if (!spec) {
    throw new Error("Spec must be a non-empty string.");
  }

  const specCheck = validateSpecText(spec);
  if (!specCheck.ok) {
    throw new Error(specCheck.message);
  }

  if (fakeRunEnabled()) {
    return runFakeFixLoop(spec, onEvent, options);
  }

  const apiKey = process.env.FIREWORKS_API_KEY;
  if (!apiKey) {
    throw new Error("FIREWORKS_API_KEY is missing. Add it to .env.");
  }

  const envModel = process.env.FIXLOOP_MODEL?.trim();
  const model = envModel || FALLBACK_MODEL;
  const modelSource = envModel ? "FIXLOOP_MODEL" : "fallback";

  let seedSource = null;
  let seedPath = null;
  let seedRelative = null;
  let contractName = "Generated";

  if (options.seedContract) {
    seedPath = path.resolve(process.cwd(), options.seedContract);
    try {
      seedSource = await readFile(seedPath, "utf8");
    } catch {
      throw new Error(`Seed contract not found or unreadable: ${options.seedContract}`);
    }
    const seedMatch = seedSource.match(/\bcontract\s+([A-Za-z_][A-Za-z0-9_]*)/);
    if (!seedMatch) {
      throw new Error(`Seed file does not contain a Solidity contract: ${options.seedContract}`);
    }
    contractName = seedMatch[1];
    seedRelative = path.relative(projectRoot, seedPath);
  }

  const seeded = Boolean(seedSource);
  const testSystemPrompt = buildTestSystemPrompt(contractName);
  const breakerSystemPrompt = buildBreakerSystemPrompt(contractName);
  const contractSystemPrompt = buildContractSystemPrompt(contractName);

  const startedAt = new Date().toISOString();
  const runStartMs = Date.now();
  const runId = startedAt.replace(/[:.]/g, "-");
  const logPath = path.join(runsDir, `${runId}.json`);

  let activeModel = model;
  let testSource = "";
  let testHash = "";
  let initialTestHash = "";
  let contractSourceSnapshot = "";
  let contractAttempt = 0;
  let regenerationCount = 0;
  let evaluationNumber = 0;
  let previousErrorNormalized = null;
  let status = "running";
  let success = false;
  let successAttempt = 0;
  let finalMessage = "";
  let fatalError = null;

  let breakerTestSource = "";
  let breakerTestHash = "";
  let initialBreakerTestHash = "";
  let breakerRegenerationCount = 0;
  let breakerRoundCount = 0;
  let breakerStatus = "not_run";
  let breakerMessage = "";
  let hardening = "not_run";
  let heuristicWarnings = [];
  let finalHeuristicWarnings = [];
  let heuristicRegenerationUsed = false;

  const attempts = [];
  const testsRegenerated = [];
  const breakerTestsRegenerated = [];
  const breakerFindings = [];
  const breakerRuns = [];
  const events = [];

  const emit = (event) => {
    const fullEvent = scrubValue({ ...event, runId, timestamp: new Date().toISOString() });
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
      seeded,
      seedFile: seedRelative,
      contractName,
      model: activeModel,
      requestedModel: model,
      modelSource,
      maxAttempts: MAX_ATTEMPTS,
      maxTestRegenerations: MAX_REGENERATIONS,
      testFile: "test/Generated.test.js",
      initialTestHash,
      testHash,
      contractFile: "contracts/Generated.sol",
      contractSource: contractSourceSnapshot,
      status,
      result: currentResult(),
      hardening,
      heuristicWarnings,
      finalHeuristicWarnings,
      attemptsUsed: contractAttempt,
      totalTimeMs,
      totalTimeSeconds: Number((totalTimeMs / 1000).toFixed(2)),
      error: fatalError ? fatalError.message : undefined,
      tests_regenerated: testsRegenerated,
      attempts,
      breaker: {
        status: breakerStatus,
        rounds: breakerRoundCount,
        maxRounds: MAX_BREAKER_ROUNDS,
        testFile: "test/Breaker.test.js",
        initialTestHash: initialBreakerTestHash,
        testHash: breakerTestHash,
        maxTestRegenerations: MAX_REGENERATIONS,
        tests_regenerated: breakerTestsRegenerated,
        heuristicWarnings,
        finalHeuristicWarnings,
        heuristicRegenerationUsed,
        findings: breakerFindings,
        runs: breakerRuns,
        message: breakerMessage,
      },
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

    const { source, resolvedModel } = await requestTestSource({
      systemPrompt: testSystemPrompt,
      userContent,
      apiKey,
      label: "test file",
    });

    await mkdir(path.dirname(testPath), { recursive: true });
    await writeFile(testPath, source, "utf8");
    const hash = sha256(await readFile(testPath, "utf8"));
    return { source, hash, resolvedModel };
  };

  const generateBreakerTestFile = async ({
    contractSource,
    previousTest,
    errorText,
    mode = "initial",
    stricterHeuristic = false,
  }) => {
    const heuristicGuidance = buildHeuristicGuidance(
      heuristicWarnings,
      contractName,
      stricterHeuristic
    );
    const heuristicBlock = heuristicGuidance ? `\n\n${heuristicGuidance}` : "";

    let userContent;
    if (mode === "broken_test") {
      userContent =
        `The previous breaker test file has a test-code bug (TypeError, ReferenceError, or SyntaxError in the test file itself), not a contract vulnerability.\n\n` +
        `Spec:\n${spec}\n\n` +
        `Contract under test (contracts/Generated.sol):\n\`\`\`solidity\n${contractSource}\`\`\`\n\n` +
        `Previous breaker test file (test/Breaker.test.js):\n\`\`\`javascript\n${previousTest}\`\`\`\n\n` +
        `Exact error output:\n${errorText}` +
        heuristicBlock +
        "\n\nRewrite the complete breaker test file for Hardhat 3 so the test-code error is fixed. Preserve the same attack coverage. Return only the complete corrected test file.";
    } else if (mode === "heuristic_stricter") {
      userContent =
        `The previous breaker tests passed with 0 findings, but the deterministic heuristic pre-check still flags a possible reentrancy risk. Rewrite the complete breaker test file with a dedicated malicious receiver test that follows the exact sequence below.\n\n` +
        `Spec:\n${spec}\n\n` +
        `Contract under test (contracts/Generated.sol):\n\`\`\`solidity\n${contractSource}\`\`\`\n\n` +
        `Previous breaker test file (test/Breaker.test.js):\n\`\`\`javascript\n${previousTest}\`\`\`\n\n` +
        `${heuristicGuidance}\n\n` +
        "Return only the complete corrected test file.";
    } else {
      userContent =
        `Spec:\n${spec}\n\n` +
        `Contract under test (contracts/Generated.sol):\n\`\`\`solidity\n${contractSource}\`\`\`\n\n` +
        heuristicBlock +
        "\n\nWrite the locked breaker test file now.";
    }

    const { source, resolvedModel } = await requestTestSource({
      systemPrompt: breakerSystemPrompt,
      userContent,
      apiKey,
      label: "breaker test file",
    });

    await mkdir(path.dirname(breakerTestPath), { recursive: true });
    await writeFile(breakerTestPath, source, "utf8");
    const hash = sha256(await readFile(breakerTestPath, "utf8"));
    return { source, hash, resolvedModel };
  };

  const runBreakerPhase = async () => {
    breakerStatus = "unresolved";
    hardening = "unresolved";
    breakerMessage = "";
    breakerRoundCount = 0;
    heuristicRegenerationUsed = false;

    const openFindings = new Map();
    let findingCounter = 0;

    let contractSource = await readFile(contractPath, "utf8");
    heuristicWarnings = scanForReentrancyRisk(contractSource);

    emit({
      type: "breaker_started",
      maxRounds: MAX_BREAKER_ROUNDS,
      maxTestRegenerations: MAX_REGENERATIONS,
      testFile: "test/Breaker.test.js",
      model: activeModel,
      heuristicWarnings,
    });
    await writeRunLog();

    const initialBreaker = await generateBreakerTestFile({
      contractSource,
      mode: "initial",
    });
    activeModel = initialBreaker.resolvedModel || activeModel;
    breakerTestSource = initialBreaker.source;
    breakerTestHash = initialBreaker.hash;
    initialBreakerTestHash = breakerTestHash;
    emit({
      type: "breaker_tests_generated",
      hash: breakerTestHash,
      testFile: "test/Breaker.test.js",
      model: activeModel,
      regeneration: 0,
    });
    await writeRunLog();

    let stop = false;

    while (!stop && breakerRoundCount < MAX_BREAKER_ROUNDS) {
      await verifyLockedTest(testHash);
      await verifyLockedBreakerTest(breakerTestHash);

      const runStarted = Date.now();
      const compile = await runHardhat(["compile"]);
      let testResult = { ok: false, output: "", stdout: "", stderr: "" };
      let testsPassed = 0;
      let testsFailed = 0;
      let errorText = "";

      if (!compile.ok) {
        errorText = compile.output || "(compile produced no output)";
      } else {
        testResult = await runHardhat([
          "test",
          "test/Generated.test.js",
          "test/Breaker.test.js",
          "--no-compile",
        ]);
        const counts = parseTestCounts(testResult.output);
        testsPassed = counts.passed;
        testsFailed = counts.failed;

        if (!testResult.ok || testsFailed > 0 || testsPassed === 0) {
          errorText = testResult.output || "(tests produced no output)";
          if (testResult.ok && testsPassed === 0 && testsFailed === 0) {
            errorText =
              "No tests were collected from test/Generated.test.js and test/Breaker.test.js.\n\n" +
              errorText;
          }
        }
      }

      const durationMs = Date.now() - runStarted;
      const passed = compile.ok && testResult.ok && testsFailed === 0 && testsPassed > 0;

      let failures = [];
      if (!passed) {
        if (!compile.ok) {
          const firstLine =
            errorText
              .split("\n")
              .map((line) => line.trim())
              .find((line) => line !== "") || "Compilation failed";
          failures = [
            {
              index: 0,
              suite: "Compilation",
              test: "contract compilation",
              title: "Compilation > contract compilation",
              errorSummary: firstLine,
              errorText,
              source: "contract",
              classification: "real_finding",
            },
          ];
        } else {
          failures = parseMochaFailures(errorText).map((failure) => ({
            ...failure,
            classification: classifyFailureBlock(failure),
          }));

          if (failures.length === 0) {
            const clean = stripAnsi(errorText);
            const isTestCodeError =
              /\b(?:TypeError|ReferenceError|SyntaxError)\b/.test(clean) ||
              /require is not defined/.test(clean);
            if (isTestCodeError) {
              const errorLine =
                clean
                  .split("\n")
                  .map((line) => line.trim())
                  .find((line) => /Error:/.test(line)) ||
                clean
                  .split("\n")
                  .map((line) => line.trim())
                  .find((line) => line !== "") ||
                "Test file error";
              const source = clean.includes("Breaker.test.js")
                ? "Breaker.test.js"
                : clean.includes("Generated.test.js")
                  ? "Generated.test.js"
                  : "unknown";
              failures = [
                {
                  index: 0,
                  suite: source === "Breaker.test.js" ? "Breaker" : "Generated",
                  test: "test file load error",
                  title: `${source === "Breaker.test.js" ? "Breaker" : "Generated"} > test file load error`,
                  errorSummary: errorLine,
                  errorText,
                  source,
                  classification: "broken_test",
                },
              ];
            }
          }
        }
      }

      const brokenBreakerFailures = failures.filter(
        (failure) =>
          failure.classification === "broken_test" &&
          failure.source === "Breaker.test.js"
      );

      if (brokenBreakerFailures.length > 0) {
        breakerRuns.push({
          round: null,
          counted: false,
          brokenTest: true,
          compileOk: compile.ok,
          testsPassed,
          testsFailed,
          findingsCount: 0,
          timeTakenMs: durationMs,
          timeTakenSeconds: Number((durationMs / 1000).toFixed(2)),
          errorText: shortError(errorText),
          failures: brokenBreakerFailures.map((failure) => ({
            title: failure.title,
            source: failure.source,
            classification: failure.classification,
            errorSummary: failure.errorSummary,
          })),
        });

        if (breakerRegenerationCount >= MAX_REGENERATIONS) {
          breakerStatus = "unresolved";
          hardening = "unresolved";
          breakerMessage = `Breaker tests are still broken after ${MAX_REGENERATIONS} regenerations.`;
          stop = true;
          break;
        }

        breakerRegenerationCount += 1;
        const regenStarted = Date.now();
        const oldHash = breakerTestHash;
        const regen = await generateBreakerTestFile({
          contractSource,
          previousTest: breakerTestSource,
          errorText,
          mode: "broken_test",
        });
        const regenDurationMs = Date.now() - regenStarted;
        activeModel = regen.resolvedModel || activeModel;
        breakerTestSource = regen.source;
        breakerTestHash = regen.hash;

        breakerTestsRegenerated.push({
          regeneration: breakerRegenerationCount,
          reason: "broken_test",
          oldHash,
          newHash: breakerTestHash,
          errorText,
          timeTakenMs: regenDurationMs,
          timeTakenSeconds: Number((regenDurationMs / 1000).toFixed(2)),
          model: activeModel,
          requestedModel: model,
        });

        emit({
          type: "breaker_tests_generated",
          hash: breakerTestHash,
          oldHash,
          relocked: true,
          regeneration: breakerRegenerationCount,
          reason: "broken_test",
          maxTestRegenerations: MAX_REGENERATIONS,
          testFile: "test/Breaker.test.js",
          model: activeModel,
          requestedModel: model,
          error: shortError(errorText),
          timeTakenMs: regenDurationMs,
          timeTakenSeconds: Number((regenDurationMs / 1000).toFixed(2)),
        });
        await writeRunLog();
        continue;
      }

      breakerRoundCount += 1;
      const round = breakerRoundCount;

      const realFindings = failures.filter(
        (failure) =>
          failure.classification === "real_finding" ||
          (failure.classification === "broken_test" &&
            failure.source === "Generated.test.js")
      );

      breakerRuns.push({
        round,
        counted: true,
        compileOk: compile.ok,
        testsPassed,
        testsFailed,
        findingsCount: realFindings.length,
        timeTakenMs: durationMs,
        timeTakenSeconds: Number((durationMs / 1000).toFixed(2)),
        errorText: passed ? "" : shortError(errorText),
        failures: realFindings.map((failure) => ({
          title: failure.title,
          source: failure.source,
          classification: failure.classification,
          errorSummary: failure.errorSummary,
        })),
      });

      emit({
        type: "breaker_result",
        round,
        maxRounds: MAX_BREAKER_ROUNDS,
        findings: realFindings.length,
        passed: testsPassed,
        failed: testsFailed,
        compileOk: compile.ok,
        success: passed,
        timeTakenMs: durationMs,
        timeTakenSeconds: Number((durationMs / 1000).toFixed(2)),
        error: passed ? "" : shortError(errorText),
        model: activeModel,
      });

      const currentKeys = new Set();
      for (const failure of realFindings) {
        const key = `${failure.source}::${failure.title}`;
        currentKeys.add(key);

        if (!openFindings.has(key)) {
          findingCounter += 1;
          const finding = {
            id: findingCounter,
            attack: failure.title,
            source: failure.source,
            whatHappened: failure.errorSummary,
            error: shortError(failure.errorText, 2000),
            fixed: false,
            round,
            detectedRound: round,
            fixedRound: null,
            classification: failure.classification,
          };
          openFindings.set(key, finding);
          breakerFindings.push(finding);
          emit({
            type: "finding_detected",
            findingId: finding.id,
            attack: finding.attack,
            source: finding.source,
            whatHappened: finding.whatHappened,
            error: finding.error,
            round,
            classification: finding.classification,
            model: activeModel,
          });
        } else {
          const finding = openFindings.get(key);
          finding.whatHappened = failure.errorSummary;
          finding.error = shortError(failure.errorText, 2000);
        }
      }

      for (const [key, finding] of [...openFindings.entries()]) {
        if (!finding.fixed && !currentKeys.has(key)) {
          finding.fixed = true;
          finding.fixedRound = round;
          openFindings.delete(key);
          emit({
            type: "finding_fixed",
            findingId: finding.id,
            attack: finding.attack,
            source: finding.source,
            round,
            detectedRound: finding.detectedRound,
            model: activeModel,
          });
        }
      }

      if (passed) {
        if (heuristicWarnings.length > 0 && breakerFindings.length === 0) {
          if (!heuristicRegenerationUsed && round < MAX_BREAKER_ROUNDS) {
            heuristicRegenerationUsed = true;
            const oldHash = breakerTestHash;
            const regenStarted = Date.now();
            const regen = await generateBreakerTestFile({
              contractSource,
              previousTest: breakerTestSource,
              errorText: "",
              mode: "heuristic_stricter",
              stricterHeuristic: true,
            });
            const regenDurationMs = Date.now() - regenStarted;
            activeModel = regen.resolvedModel || activeModel;
            breakerTestSource = regen.source;
            breakerTestHash = regen.hash;

            breakerTestsRegenerated.push({
              regeneration: null,
              reason: "heuristic_zero_findings",
              heuristicRegeneration: 1,
              oldHash,
              newHash: breakerTestHash,
              errorText: "",
              timeTakenMs: regenDurationMs,
              timeTakenSeconds: Number((regenDurationMs / 1000).toFixed(2)),
              model: activeModel,
              requestedModel: model,
              heuristicWarnings,
            });

            emit({
              type: "breaker_tests_generated",
              hash: breakerTestHash,
              oldHash,
              relocked: true,
              regeneration: null,
              reason: "heuristic_zero_findings",
              heuristicRegeneration: 1,
              maxTestRegenerations: MAX_REGENERATIONS,
              testFile: "test/Breaker.test.js",
              model: activeModel,
              requestedModel: model,
              heuristicWarnings,
              timeTakenMs: regenDurationMs,
              timeTakenSeconds: Number((regenDurationMs / 1000).toFixed(2)),
            });
            await writeRunLog();
            continue;
          }

          breakerStatus = "unverified_risk";
          hardening = "unverified_risk";
          breakerMessage = UNVERIFIED_RISK_MESSAGE;
          stop = true;
          await writeRunLog();
          break;
        }

        breakerStatus = breakerFindings.length > 0 ? "hardened" : "no_findings";
        hardening = breakerStatus;
        breakerMessage =
          breakerStatus === "hardened"
            ? `Hardened after ${round} breaker round(s).`
            : "Breaker found no findings.";
        stop = true;
        await writeRunLog();
        break;
      }

      if (round >= MAX_BREAKER_ROUNDS) {
        breakerStatus = "unresolved";
        hardening = "unresolved";
        breakerMessage = `Breaker still found ${openFindings.size} unresolved finding(s) after ${MAX_BREAKER_ROUNDS} rounds.`;
        stop = true;
        await writeRunLog();
        break;
      }

      if (realFindings.length > 0) {
        const currentContract = await readFile(contractPath, "utf8");
        const fixReply = await chat(
          [
            { role: "system", content: contractSystemPrompt },
            {
              role: "user",
              content:
                `The contract failed breaker round ${round}. Fix the contract so it passes BOTH locked test files. Do not change either test file.\n\n` +
                `Spec:\n${spec}\n\n` +
                `Locked original tests (test/Generated.test.js):\n\`\`\`javascript\n${testSource}\`\`\`\n\n` +
                `Locked breaker tests (test/Breaker.test.js):\n\`\`\`javascript\n${breakerTestSource}\`\`\`\n\n` +
                `Current contract (contracts/Generated.sol):\n\`\`\`solidity\n${currentContract}\`\`\`\n\n` +
                `Failing output:\n${errorText}\n\n` +
                "Return the corrected complete contract only. Do not change the tests.",
            },
          ],
          apiKey,
          { temperature: 0.1 }
        );
        activeModel = fixReply.resolvedModel || activeModel;
        await writeFile(contractPath, stripCodeFences(fixReply.content), "utf8");
        contractSource = await readFile(contractPath, "utf8");
        contractSourceSnapshot = contractSource;
        emit({
          type: "contract_generated",
          file: path.relative(projectRoot, contractPath),
          model: activeModel,
          requestedModel: model,
          reason: "breaker_fix",
          round,
        });
        await writeRunLog();
      } else {
        breakerStatus = "unresolved";
        hardening = "unresolved";
        breakerMessage = "Breaker run failed without a classifiable finding.";
        stop = true;
        await writeRunLog();
        break;
      }
    }

    const finalContractSource = await readFile(contractPath, "utf8");
    finalHeuristicWarnings = scanForReentrancyRisk(finalContractSource);
    for (const warning of heuristicWarnings) {
      const stillFlagged = finalHeuristicWarnings.some(
        (finalWarning) => finalWarning.functionName === warning.functionName
      );
      warning.addressed = !stillFlagged;
      warning.status = stillFlagged ? "still_flagged" : "addressed";
      warning.resolution = stillFlagged
        ? "Still flagged: review manually"
        : "Addressed: the final contract no longer matches this pattern";
    }

    if (breakerStatus === "unresolved" && !breakerMessage) {
      breakerMessage = `Breaker phase ended unresolved after ${breakerRoundCount} round(s).`;
    }

    emit({
      type: "breaker_finished",
      status: breakerStatus,
      rounds: breakerRoundCount,
      maxRounds: MAX_BREAKER_ROUNDS,
      findings: breakerFindings.length,
      fixedFindings: breakerFindings.filter((finding) => finding.fixed).length,
      unresolvedFindings: breakerFindings.filter((finding) => !finding.fixed).length,
      heuristicWarnings,
      finalHeuristicWarnings,
      message: breakerMessage,
      model: activeModel,
    });
    await writeRunLog();
  };

  emit({
    type: "run_started",
    spec,
    seeded,
    seedFile: seedRelative,
    contractName,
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

    if (seeded) {
      await mkdir(path.dirname(contractPath), { recursive: true });
      await writeFile(contractPath, seedSource, "utf8");
      contractSourceSnapshot = seedSource;
      emit({
        type: "contract_generated",
        file: path.relative(projectRoot, contractPath),
        model: null,
        requestedModel: model,
        reason: "seed",
        attempt: null,
        seeded: true,
        source: seedRelative,
      });
    } else {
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
      const generatedContractSource = stripCodeFences(contractReply.content);
      await mkdir(path.dirname(contractPath), { recursive: true });
      await writeFile(contractPath, generatedContractSource, "utf8");
      contractSourceSnapshot = generatedContractSource;
      emit({
        type: "contract_generated",
        file: path.relative(projectRoot, contractPath),
        model: activeModel,
        requestedModel: model,
        reason: "initial",
        attempt: null,
      });
    }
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
      const compile = await runHardhat(["compile"]);
      let testResult = { ok: false, output: "", stdout: "", stderr: "" };
      let testsPassed = 0;
      let testsFailed = 0;
      let errorText = "";

      if (!compile.ok) {
        errorText = compile.output || "(compile produced no output)";
      } else {
        testResult = await runHardhat(["test", "test/Generated.test.js", "--no-compile"]);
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
        contractSourceSnapshot = await readFile(contractPath, "utf8");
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

    if (success) {
      await runBreakerPhase();
    }

    const totalTimeMs = Date.now() - runStartMs;
    const result = success ? "passed" : status === "stuck" ? "stuck" : "failed";
    const message = success
      ? `RESULT: PASSED on attempt ${successAttempt}/${MAX_ATTEMPTS}.`
      : finalMessage;

    if (success) {
      try {
        contractSourceSnapshot = await readFile(contractPath, "utf8");
      } catch {}
    }

    emit({
      type: "run_finished",
      result,
      status,
      message,
      hardening,
      heuristicWarnings,
      finalHeuristicWarnings,
      testHash,
      contractSource: contractSourceSnapshot,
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
      hardening,
      heuristicWarnings,
      finalHeuristicWarnings,
      testHash,
      contractSource: contractSourceSnapshot,
      attemptsUsed: contractAttempt,
      totalTimeMs,
      totalTimeSeconds: Number((totalTimeMs / 1000).toFixed(2)),
      model: activeModel,
      requestedModel: model,
      logFile: path.relative(projectRoot, logPath),
      logPath,
    };
  } catch (error) {
    const safeMessage = scrubText(error?.message || "Unknown error");
    fatalError = new Error(safeMessage);
    status = "error";
    const totalTimeMs = Date.now() - runStartMs;
    const alreadyFinished = events.some((event) => event.type === "run_finished");
    if (!alreadyFinished) {
      emit({
        type: "run_finished",
        result: "failed",
        status,
        message: `fixloop error: ${safeMessage}`,
        error: safeMessage,
        hardening,
        heuristicWarnings,
        finalHeuristicWarnings,
        testHash,
        contractSource: contractSourceSnapshot,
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
    throw new Error(safeMessage);
  }
}
