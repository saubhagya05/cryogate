"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { BuilderInput, Lot, Policy, Preset, Shipment, ShipmentSummary } from "@/lib/types";
import { ago, dayMonth, fmtC, fmtINR, fmtNum, hhmm, minutesLabel, vaccineName } from "@/lib/format";
import ThermalChart from "@/components/ThermalChart";
import LotRow from "@/components/LotRow";
import SafetyWall from "@/components/SafetyWall";
import Investigator from "@/components/Investigator";
import LiveAws from "@/components/LiveAws";
import NewCheck from "@/components/NewCheck";
import Overview, { type StartMode } from "@/components/Overview";
import ShakeTestModal from "@/components/ShakeTestModal";
import ApproveModal from "@/components/ApproveModal";
import ReportButton from "@/components/ReportButton";
import { ArrowLeft, Check, Hourglass, Plus, Pulse, Snowflake, Thermo, Vial } from "@/components/icons";

/* ---------- background ---------- */
function Background() {
  const [motion, setMotion] = useState(false);
  useEffect(() => setMotion(!window.matchMedia("(prefers-reduced-motion: reduce)").matches), []);
  return (
    <div className="bg" aria-hidden="true">
      {motion
        ? <video src="/bg.mp4" poster="/bg.jpg" autoPlay muted loop playsInline preload="auto" />
        : <img src="/bg.jpg" alt="" />}
    </div>
  );
}

/* ---------- sidebar ---------- */
const STATE: Record<string, { label: string; color: string }> = {
  COMPLETE: { label: "Done", color: "var(--ice)" },
  PROCESSING: { label: "Checking…", color: "var(--text-2)" },
  AWAITING_ACTIONS: { label: "Needs you", color: "var(--warn)" },
};

function Sidebar({ history, loaded, active, view, online, onHome, onNew, onOpen }: {
  history: ShipmentSummary[]; loaded: boolean; active: string | null; view: "home" | "new"; online: boolean | null;
  onHome: () => void; onNew: () => void; onOpen: (id: string) => void;
}) {
  return (
    <aside className="card side">
      <button className="brand" onClick={onHome} aria-label="CryoGate overview">
        <span className="brand-mark"><Snowflake size={20} /></span>
        <span>
          <div className="brand-name">CryoGate</div>
          <div className="brand-sub">Cold-chain freeze triage</div>
        </span>
      </button>

      <nav className="nav">
        <button className={`nav-i ${!active && view === "home" ? "on" : ""}`} onClick={onHome}><Pulse size={16} /> Overview</button>
        <button className={`nav-i ${!active && view === "new" ? "on" : ""}`} onClick={onNew}><Plus size={16} /> New freeze check</button>
      </nav>

      <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
        <div className="side-h">Recent checks</div>
        <div className="side-list">
          {history.slice(0, 30).map((h) => {
            const st = STATE[h.status] ?? STATE.AWAITING_ACTIONS;
            return (
              <button key={h.shipment_id} className={`hist ${h.shipment_id === active ? "active" : ""}`} onClick={() => onOpen(h.shipment_id)}>
                <i className="dot" style={{ color: st.color }} />
                <span className="t">{h.title}</span>
                <span className="s"><span style={{ color: st.color }}>{st.label}</span> · {ago(h.created_at)}</span>
              </button>
            );
          })}
          {!history.length && (loaded
            ? <div className="faint" style={{ fontSize: 13, padding: "4px 10px" }}>No checks yet.</div>
            : <div className="skeleton" style={{ height: 120 }} />)}
        </div>
      </div>

      <div className="side-foot">
        <div className="row">
          <i className={`dot ${online ? "live" : ""}`} style={{ color: online === false ? "var(--danger)" : online ? "var(--safe)" : "var(--faint)" }} />
          {online === false ? "Can't reach AWS" : online ? "Connected to AWS · Mumbai" : "Connecting…"}
        </div>
        <div>Example temperature logs are modelled; the weather is real.</div>
      </div>
    </aside>
  );
}

/* ---------- shipment page ---------- */
const ORDER = ["AWAITING_SHAKE_TEST", "AWAITING_POOLED_SHAKE_TEST", "AWAITING_PHARMACIST_APPROVAL", "QUARANTINE_HEAT_REVIEW", "RELEASE_BLOCKED", "DESTROY", "RELEASED"];
const names = (lots: Lot[]) => {
  const n = lots.map((l) => vaccineName(l.vaccine_code));
  return n.length <= 1 ? n.join("") : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
};

function NextStep({ ship, onShake, onApprove, onChange }: {
  ship: Shipment; onShake: (l: Lot) => void; onApprove: (l: Lot) => void; onChange: () => void;
}) {
  const lots = ship.lots ?? [];
  const shake = lots.filter((l) => l.status === "AWAITING_SHAKE_TEST" || l.status === "AWAITING_POOLED_SHAKE_TEST");
  const sign = lots.filter((l) => l.status === "AWAITING_PHARMACIST_APPROVAL");
  const tot = ship.totals;

  if (!lots.length) {
    return (
      <div className="card next busy">
        <span className="ic"><span className="spinner" /></span>
        <div className="tx"><b>Checking the temperature log…</b><span>This takes about 10 seconds.</span></div>
      </div>
    );
  }
  if (shake.length) {
    const first = shake[0];
    const ready = first.waiting_for === "shake";
    return (
      <div className="card next warn">
        <span className="ic"><Vial size={24} /></span>
        <div className="tx">
          <b>{names(shake)} might be frozen. Do a Shake Test before anyone uses {shake.length > 1 ? "them" : "it"}.</b>
          <span>A frozen vaccine looks normal, but it settles faster when shaken. Take one photo of two vials and CryoGate reads it.</span>
        </div>
        <button className="btn warn lg" disabled={!ready} onClick={() => onShake(first)}>
          {ready ? <><Vial size={17} /> Do the Shake Test</> : <><span className="spinner" /> One moment…</>}
        </button>
      </div>
    );
  }
  if (sign.length) {
    const first = sign[0];
    const ready = first.waiting_for === "approval";
    return (
      <div className="card next info">
        <span className="ic"><Check size={24} /></span>
        <div className="tx">
          <b>{names(sign)} {sign.length > 1 ? "are" : "is"} safe to use. A pharmacist needs to sign off.</b>
          <span>CryoGate never releases a vaccine by itself. {sign.length > 1 ? `${sign.length} sign-offs left.` : "One sign-off left."}</span>
        </div>
        <button className="btn safe lg" disabled={!ready} onClick={() => onApprove(first)}>
          {ready ? <><Check size={17} /> Sign off {vaccineName(first.vaccine_code)}</> : <><span className="spinner" /> One moment…</>}
        </button>
      </div>
    );
  }
  if (ship.status !== "COMPLETE") {
    return (
      <div className="card next busy">
        <span className="ic"><span className="spinner" /></span>
        <div className="tx"><b>Saving the decision…</b><span>The workflow on AWS is finishing this step.</span></div>
      </div>
    );
  }
  return (
    <div className="card next done">
      <span className="ic"><Check size={24} /></span>
      <div className="tx">
        <b>Every vaccine has a decision.</b>
        <span>
          {fmtNum(tot?.doses_released ?? 0)} doses released
          {tot?.doses_destroyed ? `, ${fmtNum(tot.doses_destroyed)} destroyed and reordered` : ""}. Keep the report for your records.
        </span>
      </div>
      <ReportButton ship={ship} onMade={onChange} primary />
    </div>
  );
}

function Money({ ship }: { ship: Shipment }) {
  const t = ship.totals;
  const tiles = [
    { k: "Released", c: "var(--safe)", v: t?.value_released_inr, d: t?.doses_released, s: "signed off by a pharmacist" },
    { k: "Safe, waiting for sign-off", c: "var(--ice)", v: t?.value_cleared_inr, d: t?.doses_cleared, s: "not counted until signed" },
    { k: "Waiting for a test", c: "var(--warn)", v: t?.value_undecided_inr, d: t?.doses_undecided, s: "decided by the Shake Test" },
    { k: "Destroyed", c: "var(--danger)", v: t?.value_destroyed_inr, d: t?.doses_destroyed, s: "replacement ordered" },
  ];
  return (
    <div className="money">
      {tiles.map((x) => (
        <div key={x.k} className={`card tile ${!x.v ? "zero" : ""}`}>
          <div className="k"><i className="dot" style={{ color: x.c }} />{x.k}</div>
          <div className="v num" style={x.v ? { color: x.c } : undefined}>{fmtINR(x.v ?? 0)}</div>
          <div className="s">{fmtNum(x.d ?? 0)} doses · {x.s}</div>
        </div>
      ))}
    </div>
  );
}

function WhatHappened({ ship }: { ship: Shipment }) {
  const t = ship.thermal;
  const win = t?.longest_subzero;
  const matched = ship.investigator?.correlation?.matched;
  return (
    <section className="card">
      <div className="card-h">
        <div className="card-t"><span className="ico"><Thermo size={16} /></span>The night, from the box&apos;s thermometer</div>
        {t && <span className="card-sub">{t.readings} readings, every {t.interval_min} min</span>}
      </div>
      <div className="card-pad stack" style={{ gap: 14 }}>
        {t ? (
          <p className="story">
            {win
              ? <>Between <b>{hhmm(win.start)}</b> and <b>{hhmm(win.end)}</b> the box was below 0 °C, dropping to <b className="c-danger">{fmtC(win.extreme_c)}</b>.</>
              : <>The box never dropped below 0 °C. Its lowest point was <b>{fmtC(t.min_c)}</b>.</>}
            {matched && <> Outside, at <b>{matched.name}</b>, the air was <b className="c-ice">{fmtC(matched.ambient_min_c)}</b> that night.</>}
          </p>
        ) : <div className="skeleton" style={{ height: 22 }} />}
        <div className="stats">
          <div className="fact"><div className="k">Coldest inside the box</div><div className="v num" style={{ color: t && t.min_c <= 0 ? "var(--danger)" : undefined }}>{fmtC(t?.min_c)}</div></div>
          <div className="fact"><div className="k">Time below 0 °C</div><div className="v num">{t ? minutesLabel(t.subzero_minutes) : "—"}</div></div>
          <div className="fact"><div className="k">Outside air (real weather)</div><div className="v num c-ice">{matched ? fmtC(matched.ambient_min_c) : "—"}</div></div>
        </div>
        <ThermalChart ship={ship} />
      </div>
    </section>
  );
}

function Progress() {
  const steps = ["Storing the temperature log", "Checking each vaccine against its freeze limit", "Looking up that night's weather", "Writing the summary"];
  return (
    <section className="card progress">
      {steps.map((s, i) => (
        <div key={s} className={`prog-step ${i === 0 ? "done" : i === 1 ? "run" : ""}`}>
          <span className="b">{i === 0 ? <Check size={14} /> : i === 1 ? <span className="spinner" /> : <Hourglass size={13} />}</span>{s}
        </div>
      ))}
    </section>
  );
}

function ShipmentView({ ship, policies, onShake, onApprove, onChange }: {
  ship: Shipment; policies: Policy[]; onShake: (l: Lot) => void; onApprove: (l: Lot) => void; onChange: () => void;
}) {
  const t = ship.thermal;
  const route = ship.manifest?.route ?? [];
  const matched = ship.investigator?.correlation?.matched?.name;
  const lots = [...(ship.lots ?? [])].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  const total = ship.manifest?.lots?.reduce((a, l) => a + l.doses, 0) ?? 0;

  return (
    <>
      <header className="ship-head">
        <div style={{ minWidth: 0 }}>
          <h1>{ship.title}</h1>
          <div className="ship-route">
            {route.map((r, i) => (
              <span key={r.name} style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                {i > 0 && <span className="arrow">→</span>}
                <span className={r.name === matched ? "hot" : ""}>{r.name.split(" (")[0]}</span>
              </span>
            ))}
          </div>
          <div className="faint" style={{ fontSize: 13.5, marginTop: 6, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            {t && <span>{dayMonth(t.start)}–{dayMonth(t.end)} {t.end.slice(0, 4)}</span>}
            <span>{fmtNum(total)} doses · {ship.manifest?.lots?.length ?? 0} vaccines</span>
            {ship.manifest?.modelled && <span className="chip sm">Modelled temperature log · real weather</span>}
          </div>
        </div>
        {ship.status !== "COMPLETE" && t && <ReportButton ship={ship} onMade={onChange} />}
      </header>

      <NextStep ship={ship} onShake={onShake} onApprove={onApprove} onChange={onChange} />

      {!lots.length ? (
        <><Progress /><LiveAws ship={ship} /></>
      ) : (
        <>
          <Money ship={ship} />
          <div className="section-h"><h2>Vaccines in this box</h2><span className="faint" style={{ fontSize: 13 }}>Most urgent first</span></div>
          <div className="lots">
            {lots.map((l) => <LotRow key={l.lot_id} lot={l} onShake={onShake} onApprove={onApprove} />)}
          </div>
          <div className="grid-2">
            <WhatHappened ship={ship} />
            <div className="stack">
              <Investigator ship={ship} />
              <SafetyWall ship={ship} policies={policies} />
            </div>
          </div>
          <LiveAws ship={ship} />
        </>
      )}
    </>
  );
}

/* ---------- page ---------- */
export default function Page() {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [history, setHistory] = useState<ShipmentSummary[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [online, setOnline] = useState<boolean | null>(null);
  const [sid, setSid] = useState<string | null>(null);
  const [ship, setShip] = useState<Shipment | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [view, setView] = useState<"home" | "new">("home");
  const [startMode, setStartMode] = useState<StartMode>("upload");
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
    api.health().then(() => setOnline(true)).catch(() => setOnline(false));
    api.presets().then(setPresets).catch((e) => setErr(`Cannot reach the CryoGate API: ${e.message}`));
    api.policies().then(setPolicies).catch(() => {});
    loadHistory();
  }, [loadHistory]);

  const select = useCallback((id: string | null) => {
    setSid(id);
    setShip(null);
    setErr(null);
    setNotice(null);
    if (!id) setView("home");
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("s", id); else url.searchParams.delete("s");
    window.history.replaceState(null, "", url);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const refresh = useCallback(async () => {
    if (!sid) return;
    try {
      const s = await api.shipment(sid);
      setShip(s);
      setErr(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        // An old link to a check that was cleared: go back to the start page instead of polling forever.
        select(null);
        setNotice("That check isn't here any more. Practice checks are cleared from time to time. Start a new one below; it only takes a few seconds.");
        loadHistory();
        return;
      }
      setErr((e as Error).message);
    }
  }, [sid, select, loadHistory]);

  // Poll quickly while the workflow is moving; slowly once every lot is decided.
  useEffect(() => {
    if (!sid) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    let last = "";
    const tick = async () => {
      await refresh();
      if (stop) return;
      const s = shipRef.current;
      const settling = !s || s.status !== "COMPLETE" || s.lots.some((l) => l.status.startsWith("AWAITING") && !l.waiting_for);
      const now = s?.status ?? "";
      if (now !== last) { last = now; loadHistory(); }
      timer = setTimeout(tick, settling ? 2500 : 15000);
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [sid, refresh, loadHistory]);

  // Start a Shake Test container as soon as a lot is waiting for one, so the reading skips the cold start.
  const warmed = useRef<string | null>(null);
  useEffect(() => {
    if (ship && warmed.current !== ship.shipment_id && ship.lots.some((l) => l.waiting_for === "shake")) {
      warmed.current = ship.shipment_id;
      api.warm();
    }
  }, [ship]);

  const start = async (key: string, fn: () => Promise<{ shipment_id: string }>) => {
    setCreating(key); setErr(null);
    try {
      const r = await fn();
      select(r.shipment_id);
      loadHistory();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setCreating(null);
    }
  };
  const goNew = useCallback((mode: StartMode = "upload") => {
    select(null);
    setStartMode(mode);
    setView("new");
  }, [select]);
  const createPreset = (id: string) => start(id, () => api.createFromPreset(id));
  const createBuilt = (b: BuilderInput) => start("builder", () => api.createFromBuilder(b));
  const afterAction = () => { refresh(); loadHistory(); };

  return (
    <>
      <Background />
      <div className="shell">
        <Sidebar history={history} loaded={historyLoaded} active={sid} view={view} online={online} onHome={() => select(null)} onNew={() => goNew()} onOpen={select} />
        <main className="main">
          <div className="card topbar">
            <div className="crumbs">
              {sid ? (
                <>
                  <button className="linkish" onClick={() => select(null)} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><ArrowLeft size={15} /> Overview</button>
                  <span className="faint">/</span>
                  <b>{ship?.title ?? "Loading…"}</b>
                </>
              ) : view === "new" ? (
                <>
                  <button className="linkish" onClick={() => select(null)} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><ArrowLeft size={15} /> Overview</button>
                  <span className="faint">/</span>
                  <b>New freeze check</b>
                </>
              ) : <b>Overview</b>}
            </div>
            <span className={`pill ${online ? "ok" : ""}`}>
              <i className={`dot ${online ? "live" : ""}`} style={{ color: online === false ? "var(--danger)" : undefined }} />
              {online === false ? "Offline" : "Live on AWS"}
            </span>
          </div>

          {notice && <div className="alert info">{notice}</div>}
          {err && <div className="alert danger">{err}</div>}
          {!ready ? null : !sid && view === "new" ? (
            <>
              <header className="page-h">
                <div>
                  <h1>New freeze check</h1>
                  <p>Add the temperature log from the cold box and say what was inside. Results come back in about 10 seconds.</p>
                </div>
              </header>
              <NewCheck key={startMode} initial={startMode} presets={presets} creating={creating} onPreset={createPreset} onBuild={createBuilt} />
            </>
          ) : !sid ? (
            <Overview history={history} loaded={historyLoaded} onNew={goNew} onOpen={select} />
          ) : ship ? (
            <ShipmentView ship={ship} policies={policies} onShake={setShakeLot} onApprove={setApproveLot} onChange={refresh} />
          ) : (
            <>
              <div className="skeleton" style={{ height: 90 }} />
              <div className="skeleton" style={{ height: 84 }} />
              <div className="skeleton" style={{ height: 320 }} />
            </>
          )}
        </main>
      </div>
      {shakeLot && sid && (
        <ShakeTestModal sid={sid} lot={shakeLot} onClose={() => { setShakeLot(null); refresh(); }} onDone={afterAction} />
      )}
      {approveLot && sid && (
        <ApproveModal sid={sid} lot={approveLot} onClose={() => { setApproveLot(null); refresh(); }} onDone={afterAction} />
      )}
    </>
  );
}
