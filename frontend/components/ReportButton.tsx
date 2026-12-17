"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import type { Report, Shipment } from "@/lib/types";
import { Doc, External, Lock } from "./icons";

export default function ReportButton({ ship, onMade }: { ship: Shipment; onMade: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Report | null>(null);
  const rep = fresh ?? ship.report ?? null;
  const stale = rep && !rep.final && ship.status === "COMPLETE";

  const make = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await api.report(ship.shipment_id);
      setFresh(r);
      onMade();
      if (r.url) window.open(r.url, "_blank", "noopener");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <button className="btn sm" onClick={make} disabled={busy || !ship.thermal}
        title="Render the CAPA report and store it write-once in S3 Object Lock">
        {busy ? <span className="spinner" /> : <Doc size={14} />}
        {rep && !stale ? "New CAPA report" : ship.status === "COMPLETE" ? "CAPA report (PDF)" : "Interim CAPA report"}
      </button>
      {rep?.url && (
        <a className="chip tone-frost" href={rep.url} target="_blank" rel="noreferrer"
          title={`SHA-256 ${rep.sha256}\nLogger SHA-256 ${rep.logger_sha256}\n${rep.lock_mode ?? "Object Lock"} until ${rep.retain_until ?? "?"}`}>
          <Lock size={12} /> {rep.lock_mode === "GOVERNANCE" ? "Object Lock" : "Stored"} · sha256 <span className="mono">{rep.sha256.slice(0, 10)}…</span>
          <External size={12} />
        </a>
      )}
      {err && <span className="chip tone-danger">{err}</span>}
    </div>
  );
}
