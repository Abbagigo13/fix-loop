export function apiUrl(pathname) {
  const normalized = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `/api${normalized}`;
}

export function apiEventsUrl(runId) {
  return apiUrl(`/runs/${encodeURIComponent(runId)}/events`);
}

export const DEMO_SPEC =
  "A vault where users deposit ETH and can withdraw only their own balance, never more than they deposited, and other users' funds can never be taken.";

export const EXAMPLE_SPECS = [
  {
    label: "Escrow",
    spec: "A simple escrow: a buyer deposits ETH for a seller, the buyer can release funds to the seller, and the seller cannot withdraw before release.",
  },
  {
    label: "Vesting",
    spec: "An ETH vesting contract: the owner creates one vesting schedule for a beneficiary by depositing ETH, with a cliff period and a total duration. Nothing can be claimed before the cliff. After the cliff, the beneficiary can claim the vested amount, which grows linearly until the full duration ends. The owner can revoke, which sends the unvested ETH back to the owner while the beneficiary can still claim what has already vested. Only the owner can revoke and only the beneficiary can claim.",
  },
  {
    label: "Vulnerable vault",
    spec: DEMO_SPEC,
  },
];

export const EVENT_TYPES = [
  "run_started",
  "tests_generated",
  "contract_generated",
  "attempt_started",
  "attempt_result",
  "tests_relocked",
  "breaker_started",
  "breaker_tests_generated",
  "breaker_result",
  "finding_detected",
  "finding_fixed",
  "breaker_finished",
  "run_finished",
];

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export async function apiGetHealth() {
  const response = await fetch(apiUrl("/health"), { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Server returned ${response.status}`);
  }
  return response.json();
}

export async function apiGetRuns() {
  const response = await fetch(apiUrl("/runs"), { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Server returned ${response.status}`);
  }
  return response.json();
}

export async function apiGetRun(id) {
  const response = await fetch(apiUrl(`/runs/${encodeURIComponent(id)}`), {
    cache: "no-store",
  });
  const data = await readJson(response);
  if (!response.ok) {
    throw new Error(data?.error || `Server returned ${response.status}`);
  }
  return data;
}

export async function apiGetReport(id) {
  const response = await fetch(apiUrl(`/runs/${encodeURIComponent(id)}/report`), {
    cache: "no-store",
  });
  const data = await readJson(response);
  if (!response.ok) {
    const error = new Error(data?.error || `Server returned ${response.status}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

export async function apiStartRun({ spec, demo }) {
  const payload = demo ? { spec, demo } : { spec };
  const response = await fetch(apiUrl("/runs"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await readJson(response);
  if (!response.ok) {
    const error = new Error(data?.error || `Server returned ${response.status}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}
