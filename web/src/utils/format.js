export function shortenHash(hash, chars = 8) {
  if (!hash) return "—";
  if (hash.length <= chars * 2 + 1) return hash;
  return `${hash.slice(0, chars)}…${hash.slice(-chars)}`;
}

export function formatDuration(seconds) {
  if (seconds == null || Number.isNaN(Number(seconds))) return "—";
  const value = Number(seconds);
  if (value < 60) {
    return `${value.toFixed(value < 10 ? 2 : 1)}s`;
  }
  const minutes = Math.floor(value / 60);
  const remaining = Math.round(value % 60);
  return `${minutes}m ${remaining}s`;
}

export function formatClock(seconds) {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const minutes = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatTime(timestamp) {
  if (!timestamp) return "";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function truncateText(text, max = 900) {
  if (!text) return "";
  const clean = String(text).trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max)}\n... (truncated)`;
}
