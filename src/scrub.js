const SECRET_ENV_KEYS = ["FIREWORKS_API_KEY", "DEPLOYER_PRIVATE_KEY"];

function getSecretValues() {
  const values = [];
  for (const key of SECRET_ENV_KEYS) {
    const value = process.env[key];
    if (typeof value === "string" && value.length >= 4) {
      values.push(value);
    }
  }
  return values;
}

export function scrubText(text) {
  if (typeof text !== "string" || text.length === 0) return text;
  let output = text;
  for (const secret of getSecretValues()) {
    if (output.includes(secret)) {
      output = output.split(secret).join("[REDACTED]");
    }
  }
  return output;
}

export function scrubValue(value) {
  if (typeof value === "string") return scrubText(value);
  if (Array.isArray(value)) return value.map((item) => scrubValue(item));
  if (value && typeof value === "object") {
    const output = {};
    for (const [key, item] of Object.entries(value)) {
      output[key] = scrubValue(item);
    }
    return output;
  }
  return value;
}
