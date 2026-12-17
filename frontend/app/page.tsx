"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Lot, Policy, Preset, Shipment, ShipmentSummary } from "@/lib/types";
import { ago, fmtC, fmtINR, fmtNum, hhmm, dayMonth, minutesLabel } from "@/lib/format";
import ThermalChart from "@/components/ThermalChart";
import LotCard from "@/components/LotCard";
import SafetyWall from "@/components/SafetyWall";
import Investigator from "@/components/Investigator";
import AwsProof from "@/components/AwsProof";
import ShakeTestModal from "@/components/ShakeTestModal";
import ApproveModal from "@/components/ApproveModal";
import ReportButton from "@/components/ReportButton";
import { Check, Clock, Pin, Plus, Rupee, Snowflake, Thermo, Truck } from "@/components/icons";

const VACCINE_SHORT: Record<string, string> = {
  OPV: "OPV", IPV: "IPV", PENTAVALENT: "Penta", HEPB: "Hep B", DPT: "DPT", TT: "TT", BCG: "BCG", MEASLES_MR: "MR", PCV: "PCV",
};

function Rail({ presets, history, loaded, active, creating, onCreate, onOpen }: {
  presets: Preset[]; history: ShipmentSummary[]; loaded: boolean; active: string | null; creating: string | null;
  onCreate: (id: string) => void; onOpen: (id: string) => void;
}) {
  return (
    <aside className="rail">
      <div className="brand">
        <div className="brand-mark"><Snowflake size={18} style={{ color: "var(--frost)" }} /></div>
        <div>
          <div className="brand-name">CryoGate</div>
          <div className="brand-sub">Winter cold-chain freeze triage</div>
        </div>
      </div>

      <div>
        <div className="rail-h">Run a shipment</div>
        <div className="rail-list">
          {presets.map((p) => (
            <button key={p.preset_id} className="preset" disabled={!!creating} onClick={() => onCreate(p.preset_id)}>
              <div className="preset-title">
                <span>{p.title}</span>
                {creating === p.preset_id ? <span className="spinner" style={{ color: "var(--frost)" }} /> : <Plus size={15} style={{ color: "var(--frost)" }} />}
              </div>
              <div className="preset-route">{p.route.map((r) => r.name.split(" (")[0].replace(/ (Regional|District) Vaccine Store| District Hospital| Hill PHC/, "")).join(" → ")}</div>
              <div className="preset-lots">
                {p.lots.map((l) => <span key={l.lot_id} className="chip sm">{VACCINE_SHORT[l.vaccine_code] ?? l.vaccine_code} · {fmtNum(l.doses)}</span>)}
              </div>
            </button>
          ))}
          {!presets.length && <div className="skeleton" style={{ height: 96 }} />}
        </div>
      </div>

      <div>
        <div className="rail-h">Recent shipments</div>
        <div className="rail-list" style={{ gap: 2 }}>
          {history.slice(0, 12).map((h) => (
            <button key={h.shipment_id} className={`hist ${h.shipment_id === active ? "active" : ""}`} onClick={() => onOpen(h.shipment_id)}>
              <span className="hist-id">{h.shipment_id}</span>
              <span className={`chip sm ${h.status === "COMPLETE" ? "tone-safe" : h.status === "PROCESSING" ? "tone-frost" : "tone-warn"}`}>
                {h.status === "COMPLETE" ? "Done" : h.status === "PROCESSING" ? "Running" : "Action"}
              </span>
              <span className="hist-sub"><span>{h.title}</span><span>· {ago(h.created_at)}</span></span>
            </button>
          ))}
          {!history.length && (loaded ? <div className="faint" style={{ fontSize: 12 }}>No shipments yet.</div> : <div className="skeleton" style={{ height: 120 }} />)}
        </div>
      </div>

      <div className="faint" style={{ fontSize: 11, marginTop: "auto", lineHeight: 1.6 }}>
        Demo traces are modelled; weather is real (Open-Meteo archive). Decisions follow WHO guidance on freeze damage and the Shake Test.
      </div>
    </aside>
  );
}

function Pipeline({ ship }: { ship: Shipment | null }) {
  const steps = [
    { label: "Logger CSV stored in S3", done: !!ship },
    { label: "Physics + Cedar on Lambda", done: !!ship?.thermal },
    { label: "Per-lot Step Functions Map", done: !!ship?.lots?.length },
    { label: "Weather + investigator", done: !!ship?.investigator },
  ];
  const first = steps.findIndex((s) => !s.done);
  return (
    <div className="pipeline">
      {steps.map((s, i) => (
        <span key={s.label} className={`pipe ${s.done ? "done" : i === first ? "run" : ""}`}>
          {s.done ? <Check size={13} /> : i === first ? <span className="spinner" /> : <Clock size={13} />}{s.label}
        </span>
      ))}
    </div>
  );
}

function Hero({ presets, creating, onCreate }: { presets: Preset[]; creating: string | null; onCreate: (id: string) => void }) {
  return (
    <div className="empty">
      <div>
        <span className="chip tone-frost"><Snowflake size={13} /> Winter cold chain · India</span>
        <h1>A frozen vaccine looks exactly like a good one.</h1>
        <p>
          On cold hill routes, cold boxes slip below 0 °C overnight. Some vaccines shrug it off; others lose their potency
          without any visible change. CryoGate reads the data logger, decides lot by lot with physics and policy, has a camera
          read the WHO Shake Test, and leaves the final release to a pharmacist. No AI can release a vial.
        </p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 26, flexWrap: "wrap" }}>
          {presets.map((p, i) => (
            <button key={p.preset_id} className={`btn ${i === presets.length - 1 ? "primary" : ""}`} disabled={!!creating} onClick={() => onCreate(p.preset_id)}>
              {creating === p.preset_id ? <span className="spinner" /> : <Truck size={15} />} Run {p.title.split(" ")[0]}
            </button>
          ))}
        </div>
        <div className="triage">
          <div className="tri">
            <span className="chip sm tone-safe"><i className="dot" /> Release</span>
            <b>Freeze-tolerant</b>
            <span>OPV, BCG, MR shrug off the cold. A pharmacist signs off and they go out.</span>
          </div>
          <div className="tri">
            <span className="chip sm tone-warn"><i className="dot" /> Shake Test</span>
            <b>Aluminium-adsorbed</b>
            <span>Penta, DPT, Hep B, TT may be damaged. A phone photo of the WHO Shake Test decides.</span>
          </div>
          <div className="tri">
            <span className="chip sm tone-danger"><i className="dot" /> Destroy &amp; reorder</span>
            <b>Not adsorbed</b>
            <span>IPV damage is invisible. The lot is quarantined and a replacement ordered.</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function ShipmentView({ ship, policies, onShake, onApprove, onChange }: {
  ship: Shipment; policies: Policy[]; onShake: (l: Lot) => void; onApprove: (l: Lot) => void; onChange: () => void;
}) {
  const t = ship.thermal;
  const tot = ship.totals;
  const matched = ship.investigator?.correlation?.matched?.name;
  const route = ship.manifest?.route ?? [];
  const win = t?.longest_subzero;
  const order = ["AWAITING_SHAKE_TEST", "AWAITING_POOLED_SHAKE_TEST", "AWAITING_PHARMACIST_APPROVAL", "QUARANTINE_HEAT_REVIEW", "RELEASE_BLOCKED", "DESTROY", "RELEASED"];
  const lots = [...(ship.lots ?? [])].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  const open = lots.filter((l) => l.status.startsWith("AWAITING")).length;

  return (
    <>
      <header className="ship-head">
        <div style={{ minWidth: 0 }}>
          <div className="ship-meta">
            <span className="mono">{ship.shipment_id}</span>
            {ship.manifest?.shipment_ref && <><span className="sep">/</span><span>Ref {ship.manifest.shipment_ref}</span></>}
            {ship.manifest?.logger_id && <><span className="sep">/</span><span>Logger {ship.manifest.logger_id}</span></>}
            {t && <><span className="sep">/</span><span>{dayMonth(t.start)} {hhmm(t.start)} → {dayMonth(t.end)} {hhmm(t.end)} IST</span></>}
          </div>
          <h1 className="ship-title">{ship.title}</h1>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {ship.status === "COMPLETE"
              ? <span className="chip tone-safe"><Check size={13} /> All lots decided</span>
              : ship.status === "PROCESSING" ? <span className="chip tone-frost pulse"><i className="dot" /> Analysing</span>
                : <span className="chip tone-warn pulse"><i className="dot" /> {open} lot{open === 1 ? "" : "s"} need{open === 1 ? "s" : ""} a human</span>}
            {ship.manifest?.modelled && <span className="chip">Modelled logger trace · real weather</span>}
          </div>
          <div style={{ marginTop: 12 }}><ReportButton ship={ship} onMade={onChange} /></div>
        </div>
        <div className="route" aria-label="Route">
          {route.map((r, i) => (
            <div key={r.name} style={{ display: "flex", alignItems: "center" }}>
              {i > 0 && <span className="route-link" />}
              <div className={`route-stop ${r.name === matched ? "hot" : ""}`}>
                <span className="n">{r.name === matched && <Pin size={12} style={{ color: "var(--frost)", marginRight: 4, verticalAlign: -1 }} />}{r.name.split(" (")[0]}</span>
                <span className="e">{r.role} · {fmtNum(r.elevation_m ?? 0)} m</span>
              </div>
            </div>
          ))}
        </div>
      </header>

      {ship.status === "PROCESSING" && <Pipeline ship={ship} />}

      <div className="kpis">
        <div className={`card kpi ${t && t.min_c <= 0 ? "accent-danger" : ""}`}>
          <div className="k"><Thermo size={13} /> Lowest in the box</div>
          <div className="v">{fmtC(t?.min_c)}</div>
          <div className="s">MKT {fmtC(t?.mkt_c, 2)}</div>
        </div>
        <div className="card kpi accent-frost">
          <div className="k"><Snowflake size={13} /> Below 0 °C</div>
          <div className="v">{t ? minutesLabel(t.subzero_minutes) : "—"}</div>
          <div className="s">{win ? `${hhmm(win.start)}–${hhmm(win.end)} continuous` : "no freeze window"}</div>
        </div>
        <div className="card kpi">
          <div className="k"><Truck size={13} /> Doses in the box</div>
          <div className="v">{fmtNum(tot?.total_doses)}</div>
          <div className="s">{ship.lots?.length ?? 0} lots · {fmtINR(tot?.total_value_inr)}</div>
        </div>
        <div className="card kpi accent-safe">
          <div className="k"><Rupee size={13} /> Saved from the bin</div>
          <div className="v">{fmtINR(tot?.value_protected_inr)}</div>
          <div className="s">safe to use, pharmacist confirms</div>
        </div>
        <div className="card kpi accent-danger">
          <div className="k"><Rupee size={13} /> Destroyed</div>
          <div className="v">{fmtINR(tot?.value_destroyed_inr)}</div>
          <div className="s">replacement ordered</div>
        </div>
        <div className="card kpi accent-warn">
          <div className="k"><Clock size={13} /> Awaiting a test</div>
          <div className="v">{fmtINR(tot?.value_pending_inr)}</div>
          <div className="s">decided by the Shake Test</div>
        </div>
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="card-h">
            <div className="card-t"><span className="ico"><Thermo size={16} /></span>What the cold box went through</div>
            {t && <span className="muted" style={{ fontSize: 12 }}>{t.readings} readings · every {t.interval_min} min</span>}
          </div>
          <ThermalChart ship={ship} />
        </section>
        <SafetyWall ship={ship} policies={policies} />
      </div>

      <div>
        <div className="eyebrow" style={{ margin: "6px 2px 10px" }}>Lot-by-lot decision</div>
        <div className="lots">
          {lots.map((l) => <LotCard key={l.lot_id} lot={l} onShake={onShake} onApprove={onApprove} />)}
          {!lots.length && [0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 280 }} />)}
        </div>
      </div>

      <div className="grid-2 even">
        <Investigator ship={ship} />
        <AwsProof ship={ship} />
      </div>
    </>
  );
}

export default function Page() {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [history, setHistory] = useState<ShipmentSummary[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [sid, setSid] = useState<string | null>(null);
  const [ship, setShip] = useState<Shipment | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [shakeLot, setShakeLot] = useState<Lot | null>(null);
  const [approveLot, setApproveLot] = useState<Lot | null>(null);
  const [ready, setReady] = useState(false);
  const shipRef = useRef<Shipment | null>(null);
  shipRef.current = ship;

  const loadHistory = useCallback(() => api.shipments().then(setHistory).catch(() => {}).finally(() => setHistoryLoaded(true)), []);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("s");
    if (q) setSid(q);
    setReady(true);
    api.presets().then(setPresets).catch((e) => setErr(`Cannot reach the CryoGate API: ${e.message}`));
    api.policies().then(setPolicies).catch(() => {});
    loadHistory();
  }, [loadHistory]);

  const select = useCallback((id: string | null) => {
    setSid(id);
    setShip(null);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("s", id); else url.searchParams.delete("s");
    window.history.replaceState(null, "", url);
  }, []);

  const refresh = useCallback(async () => {
    if (!sid) return;
    try {
      const s = await api.shipment(sid);
      setShip(s);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [sid]);

  // Poll quickly while the workflow is moving; slowly once every lot is decided.
  useEffect(() => {
    if (!sid) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      await refresh();
      if (stop) return;
      const s = shipRef.current;
      const settling = !s || s.status !== "COMPLETE" || s.lots.some((l) => l.status.startsWith("AWAITING") && !l.waiting_for);
      timer = setTimeout(tick, settling ? 2500 : 15000);
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [sid, refresh]);

  // Start a Shake Test container as soon as a lot is waiting for one, so the reading skips the cold start.
  const warmed = useRef<string | null>(null);
  useEffect(() => {
    if (ship && warmed.current !== ship.shipment_id && ship.lots.some((l) => l.waiting_for === "shake")) {
      warmed.current = ship.shipment_id;
      api.warm();
    }
  }, [ship]);

  const create = async (presetId: string) => {
    setCreating(presetId); setErr(null);
    try {
      const r = await api.createFromPreset(presetId);
      select(r.shipment_id);
      loadHistory();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setCreating(null);
    }
  };

  const afterAction = () => { refresh(); loadHistory(); };

  return (
    <div className="shell">
      <Rail presets={presets} history={history} loaded={historyLoaded} active={sid} creating={creating} onCreate={create} onOpen={select} />
      <main className="main">
        <div className="main-inner">
          {err && <div className="alert danger">{err}</div>}
          {!ready ? null : !sid ? (
            <Hero presets={presets} creating={creating} onCreate={create} />
          ) : ship ? (
            <ShipmentView ship={ship} policies={policies} onShake={setShakeLot} onApprove={setApproveLot} onChange={refresh} />
          ) : (
            <>
              <div className="skeleton" style={{ height: 90 }} />
              <Pipeline ship={null} />
              <div className="skeleton" style={{ height: 320 }} />
            </>
          )}
        </div>
      </main>
      {shakeLot && sid && (
        <ShakeTestModal sid={sid} lot={shakeLot} onClose={() => { setShakeLot(null); refresh(); }} onDone={afterAction} />
      )}
      {approveLot && sid && (
        <ApproveModal sid={sid} lot={approveLot} onClose={() => { setApproveLot(null); refresh(); }} onDone={afterAction} />
      )}
    </div>
  );
}
