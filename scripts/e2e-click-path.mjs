import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/api/health`, { cache: "no-store" });
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Server did not become healthy at ${baseUrl}`);
}

function assertRelativeRequest(baseUrl, requestUrl, expectedPath) {
  const parsed = new URL(requestUrl);
  if (parsed.origin !== baseUrl) {
    throw new Error(`Request was not same-origin/relative: ${requestUrl}`);
  }
  if (requestUrl.includes("localhost:8787")) {
    throw new Error(`Request contains forbidden localhost:8787 URL: ${requestUrl}`);
  }
  if (expectedPath instanceof RegExp) {
    if (!expectedPath.test(parsed.pathname)) {
      throw new Error(`Unexpected request path ${parsed.pathname} (expected ${expectedPath})`);
    }
  } else if (parsed.pathname !== expectedPath) {
    throw new Error(`Unexpected request path ${parsed.pathname} (expected ${expectedPath})`);
  }
}

async function assertNotBlank(page, label) {
  const text = (await page.locator("body").innerText()).trim();
  if (text.length < 20) {
    throw new Error(`${label} rendered a blank or nearly blank page.`);
  }
}

async function main() {
  const runsDir = await mkdtemp(path.join(os.tmpdir(), "fixloop-e2e-"));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["server/server.js"], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: "test",
      FIXLOOP_FAKE_RUN: "1",
      FIREWORKS_API_KEY: "",
      PORT: String(port),
      RUNS_DIR: runsDir,
      RUNS_ENABLED: "true",
      MAX_CUSTOM_RUNS_PER_IP_PER_HOUR: "50",
      MAX_DEMO_RUNS_PER_IP_PER_HOUR: "50",
      DAILY_RUN_CAP: "100",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let serverOutput = "";
  server.stdout.on("data", (chunk) => {
    serverOutput += chunk.toString();
  });
  server.stderr.on("data", (chunk) => {
    serverOutput += chunk.toString();
  });

  let browser;
  try {
    await waitForHealth(baseUrl);
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();

    const pageErrors = [];
    const consoleErrors = [];
    const failedRequests = [];
    const sameOriginRequests = [];

    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("requestfailed", (request) => {
      if (!request.url().startsWith(baseUrl)) return;
      const pathname = new URL(request.url()).pathname;
      const failureText = request.failure()?.errorText || "failed";
      if (/^\/api\/runs\/[^/]+\/events$/.test(pathname) && failureText === "net::ERR_ABORTED") {
        return;
      }
      failedRequests.push(`${request.method()} ${request.url()} ${failureText}`);
    });
    page.on("request", (request) => {
      if (request.url().startsWith(baseUrl)) {
        sameOriginRequests.push({
          method: request.method(),
          url: request.url(),
          pathname: new URL(request.url()).pathname,
        });
      }
    });

    await page.goto(`${baseUrl}/app`, { waitUntil: "networkidle" });
    const demoButton = page.getByRole("button", { name: /Run the vulnerable-vault demo/i });
    await demoButton.waitFor();
    await assertNotBlank(page, "dashboard");

    const demoPostPromise = page.waitForRequest(
      (request) =>
        request.method() === "POST" && new URL(request.url()).pathname === "/api/runs"
    );
    const demoEventsPromise = page.waitForRequest((request) =>
      /^\/api\/runs\/[^/]+\/events$/.test(new URL(request.url()).pathname)
    );
    await demoButton.click();
    const demoPost = await demoPostPromise;
    const demoEvents = await demoEventsPromise;
    assertRelativeRequest(baseUrl, demoPost.url(), "/api/runs");
    assertRelativeRequest(baseUrl, demoEvents.url(), /^\/api\/runs\/[^/]+\/events$/);
    await page.locator(".result-card").waitFor({ timeout: 15000 });
    await assertNotBlank(page, "demo run");

    const customSpec =
      "A counter that stores a number, lets anyone increment it by one, and exposes a read function.";
    await page.locator("#spec-input").fill(customSpec);
    const customPostPromise = page.waitForRequest(
      (request) =>
        request.method() === "POST" && new URL(request.url()).pathname === "/api/runs"
    );
    const customEventsPromise = page.waitForRequest((request) =>
      /^\/api\/runs\/[^/]+\/events$/.test(new URL(request.url()).pathname)
    );
    await page.getByRole("button", { name: /^Run FixLoop$/ }).click();
    const customPost = await customPostPromise;
    const customEvents = await customEventsPromise;
    assertRelativeRequest(baseUrl, customPost.url(), "/api/runs");
    assertRelativeRequest(baseUrl, customEvents.url(), /^\/api\/runs\/[^/]+\/events$/);
    await page.locator(".live-panel").filter({ hasText: customSpec }).locator(".result-card").waitFor({
      timeout: 15000,
    });
    await assertNotBlank(page, "custom run");

    await page.getByRole("link", { name: "History", exact: true }).click();
    await page.getByRole("heading", { name: "Past runs" }).waitFor();
    await page.locator(".history-card").filter({ hasText: customSpec }).waitFor();
    await assertNotBlank(page, "history");

    await page.getByRole("link", { name: /Open proof report/i }).first().click();
    await page.getByRole("heading", { name: "Shareable proof report" }).waitFor();
    await assertNotBlank(page, "report");

    await page.getByRole("link", { name: "Verify", exact: true }).click();
    await page.getByRole("heading", { name: "Verify on-chain receipt" }).waitFor();
    await assertNotBlank(page, "verify");

    const forbiddenRequests = sameOriginRequests.filter((request) =>
      request.url.includes("localhost:8787")
    );
    if (forbiddenRequests.length > 0) {
      throw new Error(`Forbidden request URLs: ${JSON.stringify(forbiddenRequests)}`);
    }
    if (pageErrors.length > 0) {
      throw new Error(`Page errors: ${pageErrors.join(" | ")}`);
    }
    if (failedRequests.length > 0) {
      throw new Error(`Failed requests: ${failedRequests.join(" | ")}`);
    }
    if (consoleErrors.length > 0) {
      throw new Error(`Console errors: ${consoleErrors.join(" | ")}`);
    }

    console.log("E2E click path passed.");
    console.log(`- demo POST: ${demoPost.url()}`);
    console.log(`- demo SSE: ${demoEvents.url()}`);
    console.log(`- custom POST: ${customPost.url()}`);
    console.log(`- custom SSE: ${customEvents.url()}`);
    console.log("- history, report, and verify pages rendered without errors.");
  } catch (error) {
    if (serverOutput.trim()) {
      console.error("Server output:\n" + serverOutput.trim());
    }
    throw error;
  } finally {
    if (browser) await browser.close();
    server.kill();
    await rm(runsDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
