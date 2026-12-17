"use client";

import type { Lot } from "@/lib/types";
import { STATUS, fmtC, fmtINR, fmtNum, minutesLabel, policyLabel } from "@/lib/format";
import { Bell, Check, Lock, Shield, ShieldX, Vial } from "./icons";

const EDGE: Record<string, string> = {
  safe: "linear-gradient(90deg, #34d399, rgba(52,211,153,0.1))",
  danger: "linear-gradient(90deg, #fb7185, rgba(251,113,133,0.1))",
  warn: "linear-gradient(90deg, #fbbf24, rgba(251,191,36,0.1))",
  info: "linear-gradient(90deg, #a5b4fc, rgba(165,180,252,0.1))",
  muted: "var(--line-2)",
};

export default function LotCard({ lot, onShake, onApprove }: {
  lot: Lot;
  onShake: (lot: Lot) => void;
  onApprove: (lot: Lot) => void;
}) {
  const st = STATUS[lot.status] ?? { label: lot.status, tone: "muted" as const, short: lot.status };
  const v = lot.vaccine;
  const fw = lot.breach?.freeze_window;
  const cedar = lot.approval?.cedar ?? lot.cedar_preview;
  const needsShake = lot.status === "AWAITING_SHAKE_TEST" || lot.status === "AWAITING_POOLED_SHAKE_TEST";
  const needsApproval = lot.status === "AWAITING_PHARMACIST_APPROVAL";
  const parked = (needsShake && lot.waiting_for === "shake") || (needsApproval && lot.waiting_for === "approval");

  return (
    <article className="card lot" style={{ ["--edge" as string]: EDGE[st.tone] }}>
      <div className="lot-top">
        <div className="lot-row">
          <div style={{ minWidth: 0 }}>
            <div className="lot-name">{v.display_name}</div>
            <div className="lot-id">{lot.lot_id} · {fmtNum(lot.doses)} doses · {lot.vial_type === "SINGLE_DOSE_0_5ML" ? "single-dose" : "multi-dose"}</div>
          </div>
          <span className={`chip tone-${st.tone} ${needsShake || needsApproval ? "pulse" : ""}`}><i className="dot" />{st.label}</span>
        </div>

        <div className="lot-facts">
          <div className="fact"><div className="k">Lowest</div><div className="v" style={{ color: lot.min_temp_c <= 0 ? "var(--danger)" : undefined }}>{fmtC(lot.min_temp_c)}</div></div>
          <div className="fact">
            <div className="k">Freeze limit</div>
            <div className="v">{v.freeze_sensitive && v.freeze_threshold_c != null ? fmtC(v.freeze_threshold_c) : <span style={{ color: "var(--safe)" }}>Tolerant</span>}</div>
          </div>
          <div className="fact"><div className="k">Value</div><div className="v">{fmtINR(lot.value_inr)}</div></div>
        </div>

        <div className="lot-reason">{lot.reason}</div>

        {fw && v.freeze_sensitive && (
          <div className="lot-cedar"><span className="chip sm tone-danger">Below limit {minutesLabel(fw.minutes)}</span>
            {v.shake_test_applicable ? <span className="chip sm">Aluminium-adsorbed · shake-testable</span> : <span className="chip sm">Not adsorbed · no Shake Test</span>}
          </div>
        )}

        {lot.shake_test?.annotated_url && (
          <a href={lot.shake_test.annotated_url} target="_blank" rel="noreferrer" title="Open the annotated Shake Test photo">
            <img className="thumb" src={lot.shake_test.annotated_url} alt={`Annotated Shake Test photo for ${lot.lot_id}`} />
          </a>
        )}
        {lot.shake_test && !lot.shake_test.annotated_url && (
          <div className="lot-cedar"><Vial size={14} /> Pooled Shake Test recorded by the pharmacist: <b style={{ color: lot.shake_test.passed ? "var(--safe)" : "var(--danger)" }}>{lot.shake_test.passed ? "PASS" : "FAIL"}</b></div>
        )}

        {cedar && (
          <div className="lot-cedar">
            {cedar.decision === "ALLOW" ? <Shield size={14} style={{ color: "var(--safe)" }} /> : <ShieldX size={14} style={{ color: "var(--danger)" }} />}
            <span>Cedar {lot.approval ? "decision" : "preview"}:</span>
            <b style={{ color: cedar.decision === "ALLOW" ? "var(--safe)" : "var(--danger)" }}>{cedar.decision}</b>
            {cedar.policies.slice(0, 2).map((p) => <span key={p} className="chip sm" title={p}>{policyLabel(p)}</span>)}
          </div>
        )}
      </div>

      <div className="lot-foot">
        {needsShake && (
          <>
            <span className="note">{lot.status === "AWAITING_POOLED_SHAKE_TEST" ? "Single-dose vials: pool and test" : "Workflow paused for the Shake Test"}</span>
            <button className="btn primary sm" disabled={!parked} onClick={() => onShake(lot)}>
              {parked ? <><Vial size={15} /> Run Shake Test</> : <><span className="spinner" /> Pausing workflow</>}
            </button>
          </>
        )}
        {needsApproval && (
          <>
            <span className="note">Only a pharmacist can release</span>
            <button className="btn safe sm" disabled={!parked} onClick={() => onApprove(lot)}>
              {parked ? <><Check size={15} /> Review &amp; release</> : <><span className="spinner" /> Pausing workflow</>}
            </button>
          </>
        )}
        {lot.status === "DESTROY" && (
          <span className="note" style={{ display: "flex", gap: 7, alignItems: "center" }}>
            <Bell size={14} style={{ color: "var(--danger)" }} />
            {lot.reorder ? <>Quarantined · replacement of {fmtNum(lot.reorder.doses)} doses requested via SNS <span className="mono faint">{lot.reorder.sns_message_id.slice(0, 8)}</span></> : "Quarantined · reorder pending"}
          </span>
        )}
        {lot.status === "RELEASED" && (
          <span className="note" style={{ display: "flex", gap: 7, alignItems: "center" }}>
            <Check size={14} style={{ color: "var(--safe)" }} /> Released by <b style={{ color: "var(--text)" }}>{lot.approval?.pharmacist}</b>
          </span>
        )}
        {lot.status === "RELEASE_BLOCKED" && (
          <span className="note" style={{ display: "flex", gap: 7, alignItems: "center" }}><Lock size={14} /> Cedar blocked the release</span>
        )}
        {lot.status === "QUARANTINE_HEAT_REVIEW" && (
          <span className="note">Held for manual heat-stability review (VVM check)</span>
        )}
      </div>
    </article>
  );
}
