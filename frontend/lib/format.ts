import type { LotStatus } from "./types";

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-IN");

export const fmtINR = (v: number | undefined | null) => (v == null ? "—" : inr.format(v));
export const fmtNum = (v: number | undefined | null) => (v == null ? "—" : num.format(v));
export const fmtC = (v: number | undefined | null, digits = 1) =>
  v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(digits)} °C`;

/** "2026-12-07T02:15:00+05:30" -> "02:15", keeping the logger's own clock (IST). */
export const hhmm = (iso: string) => iso.slice(11, 16);
export const dayMonth = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
};

export const minutesLabel = (m: number) => {
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  return h ? `${h} h ${r ? `${r} min` : ""}`.trim() : `${r} min`;
};

export const ago = (epochSec: number) => {
  const s = Math.max(0, Date.now() / 1000 - epochSec);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
};

export type Tone = "safe" | "danger" | "warn" | "info" | "muted";

export const STATUS: Record<LotStatus, { label: string; tone: Tone; short: string }> = {
  RELEASED: { label: "Released", tone: "safe", short: "Released" },
  AWAITING_PHARMACIST_APPROVAL: { label: "Awaiting pharmacist", tone: "info", short: "Sign-off" },
  AWAITING_SHAKE_TEST: { label: "Shake Test required", tone: "warn", short: "Shake Test" },
  AWAITING_POOLED_SHAKE_TEST: { label: "Pooled Shake Test", tone: "warn", short: "Pooled test" },
  QUARANTINE_HEAT_REVIEW: { label: "Heat review", tone: "warn", short: "Heat review" },
  DESTROY: { label: "Destroy & reorder", tone: "danger", short: "Destroy" },
  RELEASE_BLOCKED: { label: "Release blocked", tone: "danger", short: "Blocked" },
};

export const POLICY_LABEL: Record<string, string> = {
  "forbid-ai-agent-release": "AI agent may never release",
  "forbid-any-ai-actor-release": "No AI actor may release",
  "forbid-release-without-pharmacist": "Pharmacist sign-off required",
  "forbid-heat-excursion": "Heat excursion blocks release",
  "forbid-non-shakeable-frozen-lot": "Frozen, cannot be shake-tested",
  "forbid-frozen-lot-without-passed-shake-test": "Frozen lot needs a passed Shake Test",
  "permit-safe-or-freeze-tolerant-lot": "Safe or freeze-tolerant",
  "permit-shake-verified-lot": "Shake Test verified",
};

export const policyLabel = (id: string) => POLICY_LABEL[id] ?? id;

/** Short, everyday names for the vaccine list and lot rows. */
export const VACCINE_NAME: Record<string, string> = {
  OPV: "Oral polio (OPV)", IPV: "Injectable polio (IPV)", PENTAVALENT: "Pentavalent", HEPB: "Hepatitis B",
  DPT: "DPT", TT: "Tetanus (TT)", BCG: "BCG", MEASLES_MR: "Measles-Rubella", PCV: "Pneumococcal (PCV)",
};
export const vaccineName = (code: string) => VACCINE_NAME[code] ?? code;

/** What a lot's status means for the person holding the box, in one line. */
export const PLAIN: Record<LotStatus, { title: string; tone: Tone }> = {
  RELEASED: { title: "Released for use", tone: "safe" },
  AWAITING_PHARMACIST_APPROVAL: { title: "Safe. Needs a pharmacist's sign-off", tone: "info" },
  AWAITING_SHAKE_TEST: { title: "Needs a Shake Test", tone: "warn" },
  AWAITING_POOLED_SHAKE_TEST: { title: "Needs a pooled Shake Test", tone: "warn" },
  QUARANTINE_HEAT_REVIEW: { title: "Held: got too warm", tone: "warn" },
  DESTROY: { title: "Destroy. Replacement ordered", tone: "danger" },
  RELEASE_BLOCKED: { title: "Release blocked", tone: "danger" },
};

export const fmtDate = (iso: string) => dayMonth(iso);
