export const roles = [
  "SUPER_ADMIN",
  "ADMIN",
  "MANAGER",
  "COUNSELLOR",
  "STAFF",
];

export const stages = [
  "NEW_ENQUIRY",
  "CONTACTED",
  "INTERESTED",
  "FOLLOW_UP_REQUIRED",
  "APPLICATION_IN_PROGRESS",
  "ADMISSION_CONFIRMED",
  "NOT_INTERESTED",
  "CLOSED",
];

export const intents = [
  "HIGH_INTEREST",
  "POSSIBLE_INTEREST",
  "INFORMATION_ONLY",
  "LOW_INTEREST",
  "UNKNOWN",
];

export const states = [
  "PENDING",
  "QUEUED",
  "PROCESSING",
  "RETRYING",
  "COMPLETED",
  "FAILED",
];

export const languages = [
  "unknown",
  "en-IN",
  "hi-IN",
  "bn-IN",
  "gu-IN",
  "kn-IN",
  "ml-IN",
  "mr-IN",
  "od-IN",
  "pa-IN",
  "ta-IN",
  "te-IN",
];

export const isBusy = (s) => ["QUEUED", "PROCESSING", "RETRYING"].includes(s);

export const pretty = (s) =>
  String(s || "")
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());

export const duration = (n) => {
  const secs = Math.max(0, Math.round(n || 0));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
};

export const rate = (a, b) => (b ? Math.round((a * 1000) / b) / 10 : null);

export const delta = (a, b) => (b ? Math.round(((a - b) * 1000) / b) / 10 : null);

export const day = (d = new Date()) =>
  new Date(+d + 19800000).toISOString().slice(0, 10);
