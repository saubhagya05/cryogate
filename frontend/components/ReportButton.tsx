"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import type { Report, Shipment } from "@/lib/types";
import { Doc, Lock } from "./icons";

/** Renders the CAPA PDF on AWS, stores it write-once (S3 Object Lock) and opens it. */
export default function ReportButton({ ship, onMade, primary = false }: { ship: Shipment; onMade: () => void; primary?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Report | null>(null);
  const rep = fresh ?? ship.report ?? null;
  const done = ship.status === "COMPLETE";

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
    <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
      <button className={`btn ${primary ? "primary" : ""}`} onClick={make} disabled={busy || !ship.thermal}
        title="Creates a PDF report and stores it so that nobody can edit or delete it">
        {busy ? <span className="spinner" /> : <Doc size={16} />}
        {done ? "Download report (PDF)" : "Report so far (PDF)"}
      </button>
      {rep?.url && !busy && (
        <a className="chip tone-frost" href={rep.url} target="_blank" rel="noreferrer"
          title={`SHA-256 ${rep.sha256}\nLogger file SHA-256 ${rep.logger_sha256}\nLocked (${rep.lock_mode ?? "Object Lock"}) until ${rep.retain_until ?? "?"}`}>
          <Lock size={12} /> Locked copy · <span className="mono">{rep.sha256.slice(0, 8)}</span>
        </a>
      )}
      {err && <span className="chip tone-danger">{err}</span>}
    </div>
  );
}
