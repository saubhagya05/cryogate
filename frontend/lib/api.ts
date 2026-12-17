import type { Activity, BuilderInput, Lot, Policy, Preset, Report, ShakeReading, Shipment, ShipmentSummary } from "./types";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const res = await fetch(API_URL + path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON error page */
  }
  if (!res.ok) {
    const msg = (data as { error?: string; message?: string } | null)?.error
      ?? (data as { message?: string } | null)?.message
      ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

export const api = {
  health: () => call<{ ok: boolean; cedar_backend: string; ai_provider: string }>("GET", "/health"),
  presets: () => call<Preset[]>("GET", "/presets"),
  policies: () => call<Policy[]>("GET", "/policies"),
  warm: () => call<{ warming: boolean }>("POST", "/warm").catch(() => null),
  shipments: () => call<ShipmentSummary[]>("GET", "/shipments"),
  shipment: (id: string) => call<Shipment>("GET", `/shipments/${encodeURIComponent(id)}`),
  activity: (id: string) => call<Activity>("GET", `/shipments/${encodeURIComponent(id)}/activity`),
  createFromBuilder: (builder: BuilderInput) =>
    call<{ shipment_id: string; execution_arn: string }>("POST", "/shipments", { builder }),
  createFromPreset: (preset_id: string) =>
    call<{ shipment_id: string; execution_arn: string }>("POST", "/shipments", { preset_id }),
  shakeTestPhoto: (sid: string, lot: string, image_b64: string) =>
    call<{ lot: Lot; reading: ShakeReading; applied: boolean }>(
      "POST", `/shipments/${encodeURIComponent(sid)}/lots/${encodeURIComponent(lot)}/shake-test`, { image_b64 }),
  shakeTestPooled: (sid: string, lot: string, verdict: "PASS" | "FAIL") =>
    call<{ lot: Lot; reading: ShakeReading | null; applied: boolean }>(
      "POST", `/shipments/${encodeURIComponent(sid)}/lots/${encodeURIComponent(lot)}/shake-test`, { verdict }),
  report: (sid: string) => call<Report>("POST", `/shipments/${encodeURIComponent(sid)}/report`),
  approve: (sid: string, lot: string, pharmacist_name: string) =>
    call<Lot>("POST", `/shipments/${encodeURIComponent(sid)}/lots/${encodeURIComponent(lot)}/approve`, {
      pharmacist_name,
    }),
};
