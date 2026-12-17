"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Lot } from "@/lib/types";
import { fmtC, fmtINR, fmtNum, policyLabel, vaccineName } from "@/lib/format";
import { Check, Shield, ShieldX, X } from "./icons";

export default function ApproveModal({ sid, lot, onClose, onDone }: {
  sid: string;
  lot: Lot;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [attest, setAttest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<Lot | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const submit = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await api.approve(sid, lot.lot_id, name.trim());
      setDone(r);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const cedar = done?.approval?.cedar;
  const valid = name.trim().length >= 2 && attest;

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal narrow" role="dialog" aria-modal="true" aria-labelledby="ap-t">
        <div className="modal-h">
          <div>
            <div className="eyebrow">Pharmacist sign-off</div>
            <div className="modal-t" id="ap-t">{vaccineName(lot.vaccine_code)}</div>
            <div className="mono muted" style={{ fontSize: 12 }}>{lot.lot_id} · {fmtNum(lot.doses)} doses · {fmtINR(lot.value_inr)}</div>
          </div>
          <button className="x" onClick={onClose} disabled={busy} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="modal-b">
          {!done ? (
            <>
              <div className="lot-facts">
                <div className="fact"><div className="k">Lowest</div><div className="v">{fmtC(lot.min_temp_c)}</div></div>
                <div className="fact"><div className="k">Shake Test</div><div className="v" style={{ color: lot.shake_test ? (lot.shake_test.passed ? "var(--safe)" : "var(--danger)") : undefined }}>{lot.shake_test ? (lot.shake_test.passed ? "Passed" : "Failed") : "Not needed"}</div></div>
                <div className="fact"><div className="k">Release rules</div><div className="v" style={{ color: lot.cedar_preview.decision === "ALLOW" ? "var(--safe)" : "var(--danger)" }}>{lot.cedar_preview.decision === "ALLOW" ? "Allowed" : "Blocked"}</div></div>
              </div>
              <div className="lot-reason">{lot.reason}</div>
              <div className="field">
                <label htmlFor="ph-name">Pharmacist name</label>
                <input id="ph-name" className="input" value={name} maxLength={80} autoFocus autoComplete="off"
                  onChange={(e) => setName(e.target.value)} placeholder="Full name as on the register" />
              </div>
              <label className="check">
                <input type="checkbox" checked={attest} onChange={(e) => setAttest(e.target.checked)} />
                <span>I reviewed the temperature record{lot.shake_test ? " and the Shake Test result" : ""}, and I authorise release of this lot for use.</span>
              </label>
              <div className="faint" style={{ fontSize: 12 }}>Your name goes into the record and the report. The release rules are checked again on the server.</div>
            </>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                {cedar?.decision === "ALLOW" ? <Shield size={34} style={{ color: "var(--safe)" }} /> : <ShieldX size={34} style={{ color: "var(--danger)" }} />}
                <div>
                  <div className="verdict" style={{ fontSize: 24, color: cedar?.decision === "ALLOW" ? "var(--safe)" : "var(--danger)" }}>
                    {done.status === "RELEASED" ? "Released" : "Release blocked"}
                  </div>
                  <div className="muted" style={{ fontSize: 12.5 }}>Cedar {cedar?.decision} · principal <span className="mono">{cedar?.principal}</span></div>
                </div>
              </div>
              <div className="policy-list">
                {cedar?.policies.map((p) => (
                  <div className="policy" key={p}><span className={`chip sm ${p.startsWith("permit") ? "tone-safe" : "tone-danger"}`}>{p.startsWith("permit") ? "permit" : "forbid"}</span>{policyLabel(p)} <code>{p}</code></div>
                ))}
              </div>
              <div className="alert info">Saved. This vaccine is done; the workflow on AWS moved on.</div>
            </div>
          )}
          {err && <div className="alert danger">{err}</div>}
        </div>
        <div className="modal-f">
          {done ? <button className="btn primary" onClick={onClose}>Done</button> : (
            <>
              <button className="btn ghost" onClick={onClose} disabled={busy}>Cancel</button>
              <button className="btn safe" disabled={!valid || busy} onClick={submit}>
                {busy ? <><span className="spinner" /> Checking the rules…</> : <><Check size={15} /> Release for use</>}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
