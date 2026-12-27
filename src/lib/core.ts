import { z } from "zod";
export const roles = [
  "SUPER_ADMIN",
  "INSTITUTION_ADMIN",
  "MANAGER",
  "COUNSELLOR",
  "STAFF",
] as const;
const staff = [
  "calls.read",
  "calls.initiate",
  "recordings.play",
  "leads.read",
  "followups.manage",
];
const counselor = [
  ...staff,
  "transcripts.read",
  "transcripts.generate",
  "insights.generate",
  "leads.write",
];
const manager = [
  ...counselor,
  "calls.read_all",
  "leads.assign",
  "analytics.read",
  "reports.export",
  "transcripts.export",
  "recordings.download",
  "recordings.bulk_download",
];
const admin = [...manager, "integrations.manage", "users.manage", "audit.read"];
export const grants = {
  STAFF: staff,
  COUNSELLOR: counselor,
  MANAGER: manager,
  INSTITUTION_ADMIN: admin,
  SUPER_ADMIN: admin,
};
export const stages = [
  "NEW_ENQUIRY",
  "CONTACTED",
  "INTERESTED",
  "FOLLOW_UP_SCHEDULED",
  "APPLICATION_STARTED",
  "ADMISSION_COMPLETED",
  "NOT_INTERESTED",
  "UNREACHABLE",
  "DUPLICATE",
  "CLOSED",
] as const;
export const intents = [
  "UNKNOWN",
  "HIGH_INTEREST",
  "MODERATE_INTEREST",
  "LOW_INTEREST",
  "INFORMATION_ONLY",
] as const;
export const languages = [
  "unknown",
  "en-IN",
  "hi-IN",
  "ta-IN",
  "te-IN",
  "kn-IN",
  "ml-IN",
  "bn-IN",
  "gu-IN",
  "mr-IN",
  "pa-IN",
  "or-IN",
] as const;
export const states = [
  "PENDING",
  "WAITING_FOR_RECORDING",
  "QUEUED",
  "PROCESSING",
  "COMPLETED",
  "FAILED",
  "RETRYING",
  "UNSUPPORTED",
  "CANCELLED",
];
export const isBusy = (s: string) =>
  ["PROCESSING", "QUEUED", "RETRYING", "WAITING_FOR_RECORDING"].includes(s);
export const options = z.object({
  transcriptDays: z.coerce.number().int().min(0).max(3650).default(0),
  audioDays: z.coerce.number().int().min(0).max(3650).default(0),
  notice: z
    .string()
    .max(400)
    .default("Confirm permission before sharing audio for transcription."),
  auto: z.boolean().default(false),
  daily: z.coerce.number().int().min(1).max(10000).default(50),
  monthly: z.coerce.number().int().positive().default(500),
  minimum: z.coerce.number().min(0).default(10),
  department: z.string().default(""),
  employee: z.string().default(""),
  direction: z.enum(["", "Incoming", "Outgoing"]).default(""),
  language: z.enum(languages).default("unknown"),
  refresh: z.coerce.number().int().min(15).max(600).default(60),
  downloads: z.boolean().default(true),
  regenerate: z.boolean().default(true),
  reminder: z.coerce.number().min(0).max(1440).default(30),
  courses: z.string().max(500).default("B.Tech, MBA, B.Com, BBA, B.Sc, MCA"),
  autoInsight: z.boolean().default(false),
  historyDays: z.coerce.number().int().min(1).max(365).default(30),
});
export class Problem extends Error {
  constructor(
    message: string,
    public code = 400,
  ) {
    super(message);
  }
}
export function check(
  condition: unknown,
  message = "Access denied",
  code = 403,
): asserts condition {
  if (!condition) throw new Problem(message, code);
}
export function normalize(s: string) {
  let v = s.replace(/[\s()+-]/g, "");
  if (/^0\d{10}$/.test(v)) v = v.slice(1);
  if (v.length === 10) v = "91" + v;
  check(/^\d{10,15}$/.test(v), "Check the phone number", 422);
  return "+" + v;
}
export const duration = (s: number) =>
  Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
export const rate = (a: number, b: number) =>
  b ? Math.round((a / b) * 1000) / 10 : null;
export const delta = (a: number, b: number) => rate(a - b, b);
export const day = (d = new Date()) =>
  new Date(+d + 19800000).toISOString().slice(0, 10);
export const midnight = (s: string) => new Date(s + "T00:00:00+05:30");
export const later = (tries: number) =>
  new Date(Date.now() + 2000 * 2 ** tries + Math.random() * 1500);
export const pretty = (s: string) =>
  s
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^\w| \w/g, (x) => x.toUpperCase());
export function dates(q: Record<string, string>) {
  const range = q.range || "Last 7 days",
    today = day(),
    now = +midnight(today),
    ms = 86400000;
  const start =
    range === "Custom"
      ? midnight(q.from)
      : range === "This month"
        ? midnight(today.slice(0, 8) + "01")
        : new Date(
            now -
              ms * ({ Yesterday: 1, Today: 0, "Last 30 days": 29 }[range] ?? 6),
          );
  const end =
    range === "Custom"
      ? new Date(+midnight(q.to) + ms)
      : new Date(now + (range === "Yesterday" ? 0 : ms));
  check(
    +end > +start && +end - +start <= 366 * ms,
    "Choose a valid range up to one year",
    422,
  );
  return { gte: start, lt: end };
}
