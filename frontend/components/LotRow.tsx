"use client";

import type { Lot } from "@/lib/types";
import { PLAIN, fmtC, fmtINR, fmtNum, minutesLabel, policyLabel, vaccineName } from "@/lib/format";
import { Bell, Check, Chevron, Lock, Shield, ShieldX, Thermo, Vial, X } from "./icons";

function Icon({ lot }: { lot: Lot }) {
  const s = lot.status;
  if (s === "RELEASED" || s === "AWAITING_PHARMACIST_APPROVAL") return <Check size={22} />;
  if (s === "AWAITING_SHAKE_TEST" || s === "AWAITING_POOLED_SHAKE_TEST") return <Vial size={22} />;
  if (s === "QUARANTINE_HEAT_REVIEW") return <Thermo size={22} />;
  if (s === "RELEASE_BLOCKED") return <Lock size={22} />;
  return <X size={22} />;
}

export default function LotRow({ lot, onShake, onApprove }: {
  lot: Lot;
  onShake: (lot: Lot) => void;
  onApprove: (lot: Lot) => void;
}) {
  const plain = PLAIN[lot.status] ?? { title: lot.status, tone: "muted" as const };
  const v = lot.vaccine;
  const fw = lot.breach?.freeze_window;
  const cedar = lot.approval?.cedar ?? lot.cedar_preview;
  const needsShake = lot.status === "AWAITING_SHAKE_TEST" || lot.status === "AWAITING_POOLED_SHAKE_TEST";
  const needsApproval = lot.status === "AWAITING_PHARMACIST_APPROVAL";
  const parked = (needsShake && lot.waiting_for === "shake") || (needsApproval && lot.waiting_for === "approval");
  const verdictColor = { safe: "var(--safe)", info: "var(--safe)", warn: "var(--warn)", danger: "var(--danger)", muted: "var(--text)" }[plain.tone];

  return (
    <article className="card lot" id={`lot-${lot.lot_id}`}>
      <div className={`lot-ic ${plain.tone}`}><Icon lot={lot} /></div>

      <div style={{ minWidth: 0 }}>
        <div className="lot-name">
          <b>{vaccineName(lot.vaccine_code)}</b>
          <span>{fmtNum(lot.doses)} doses · {fmtINR(lot.value_inr)}</span>
        </div>
        <div className="lot-verdict" style={{ color: verdictColor }}>{plain.title}</div>
        <div className="lot-reason">{lot.reason}</div>
      </div>

      <div className="lot-act">
        {needsShake && (
          <>
            <button className="btn warn" disabled={!parked} onClick={() => onShake(lot)}>
              {parked ? <><Vial size={16} /> Do the Shake Test</> : <><span className="spinner" /> One moment…</>}
            </button>
            <span className="note">{lot.status === "AWAITING_POOLED_SHAKE_TEST" ? "Small vials: pool them, then record the result" : "Takes a photo of two vials. About 10 minutes."}</span>
          </>
        )}
        {needsApproval && (
          <>
            <button className="btn safe" disabled={!parked} onClick={() => onApprove(lot)}>
              {parked ? <><Check size={16} /> Sign off &amp; release</> : <><span className="spinner" /> One moment…</>}
            </button>
            <span className="note">Only a pharmacist can release a vaccine</span>
          </>
        )}
        {lot.status === "DESTROY" && (
          <span className="note" style={{ display: "flex", gap: 7, alignItems: "center" }}>
            <Bell size={14} className="c-danger" />
            {lot.reorder ? <>Replacement of {fmtNum(lot.reorder.doses)} doses ordered</> : "Replacement being ordered"}
          </span>
        )}
        {lot.status === "RELEASED" && (
          <span className="note">Signed off by <b style={{ color: "var(--text)" }}>{lot.approval?.pharmacist}</b></span>
        )}
      </div>

      <details className="lot-more">
        <summary>Why? <Chevron size={14} /></summary>
        <div className="why">
          <div className="fact"><div className="k">Coldest it got</div><div className="v num" style={{ color: lot.min_temp_c <= 0 ? "var(--danger)" : undefined }}>{fmtC(lot.min_temp_c)}</div></div>
          <div className="fact">
            <div className="k">This vaccine&apos;s freeze limit</div>
            <div className="v num">{v.freeze_sensitive && v.freeze_threshold_c != null ? fmtC(v.freeze_threshold_c) : <span className="c-safe">Not harmed by cold</span>}</div>
          </div>
          <div className="fact">
            <div className="k">Time at or below the limit</div>
            <div className="v num">{fw && v.freeze_sensitive ? minutesLabel(fw.minutes) : "None"}</div>
          </div>
          <div className="fact">
            <div className="k">Shake Test possible?</div>
            <div className="v">{v.shake_test_applicable ? "Yes" : v.freeze_sensitive ? "No, damage is invisible" : "Not needed"}</div>
          </div>
          {lot.shake_test?.annotated_url && (
            <a className="why-wide" href={lot.shake_test.annotated_url} target="_blank" rel="noreferrer" title="Open the full Shake Test photo">
              <img className="thumb" src={lot.shake_test.annotated_url} alt={`Shake Test photo for ${lot.lot_id}, with the parts of each vial the computer measured`} />
            </a>
          )}
          {lot.shake_test && !lot.shake_test.annotated_url && (
            <div className="fact why-wide"><div className="k">Pooled Shake Test, recorded by the pharmacist</div>
              <div className="v" style={{ color: lot.shake_test.passed ? "var(--safe)" : "var(--danger)" }}>{lot.shake_test.passed ? "Passed" : "Failed"}</div></div>
          )}
          {cedar && (
            <div className="fact why-wide" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              {cedar.decision === "ALLOW" ? <Shield size={16} className="c-safe" /> : <ShieldX size={16} className="c-danger" />}
              <span className="muted" style={{ fontSize: 13 }}>Release rule check (Cedar):</span>
              <b style={{ color: cedar.decision === "ALLOW" ? "var(--safe)" : "var(--danger)" }}>{cedar.decision === "ALLOW" ? "allowed" : "blocked"}</b>
              {cedar.policies.slice(0, 2).map((p) => <span key={p} className="chip sm" title={p}>{policyLabel(p)}</span>)}
              <span className="faint mono" style={{ fontSize: 11, marginLeft: "auto" }}>{lot.lot_id}</span>
            </div>
          )}
        </div>
      </details>
    </article>
  );
}
