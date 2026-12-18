"use client";

import type { ShipmentSummary } from "@/lib/types";
import { ago, fmtINR, fmtNum } from "@/lib/format";
import { ArrowRight, Check, Lock, Plus, Shield, Sliders, Truck, Upload, Vial } from "./icons";

export type StartMode = "upload" | "build" | "example";

/** What a check still needs from a person, from its money buckets. */
function needs(h: ShipmentSummary) {
  const t = h.totals;
  if (h.status === "PROCESSING" || !t) return { text: "Being checked…", tone: "var(--text-2)" };
  if (t.doses_undecided > 0) return { text: `Shake Test needed · ${fmtNum(t.doses_undecided)} doses on hold`, tone: "var(--warn)" };
  if (t.doses_cleared > 0) return { text: `Pharmacist sign-off needed · ${fmtNum(t.doses_cleared)} doses`, tone: "var(--safe)" };
  return { text: "Nothing left to do", tone: "var(--faint)" };
}

export default function Overview({ history, loaded, onNew, onOpen }: {
  history: ShipmentSummary[];
  loaded: boolean;
  onNew: (mode?: StartMode) => void;
  onOpen: (id: string) => void;
}) {
  const sum = (k: keyof NonNullable<ShipmentSummary["totals"]>) => history.reduce((a, h) => a + (h.totals?.[k] ?? 0), 0);
  const open = history.filter((h) => h.status !== "COMPLETE");
  const onHold = sum("value_undecided_inr") + sum("value_cleared_inr");
  const empty = loaded && history.length === 0;

  const kpis = [
    { k: "Doses checked", v: fmtNum(sum("total_doses")), s: `${history.length} check${history.length === 1 ? "" : "s"}`, c: undefined },
    { k: "Released for use", v: fmtINR(sum("value_released_inr")), s: `${fmtNum(sum("doses_released"))} doses, signed off`, c: "var(--safe)" },
    { k: "On hold", v: fmtINR(onHold), s: `${fmtNum(sum("doses_undecided") + sum("doses_cleared"))} doses waiting on a person`, c: "var(--warn)" },
    { k: "Destroyed", v: fmtINR(sum("value_destroyed_inr")), s: `${fmtNum(sum("doses_destroyed"))} doses, replacements ordered`, c: "var(--danger)" },
  ];

  return (
    <>
      <header className="page-h">
        <div>
          <h1>Freeze checks</h1>
          <p>
            After a cold night on the road, upload the cold box&apos;s temperature log. CryoGate tells you which vaccines are
            safe, which need a Shake Test, and which must be destroyed. Only a pharmacist can release a dose.
          </p>
        </div>
        <button className="btn primary lg" onClick={() => onNew("upload")}><Plus size={17} /> New freeze check</button>
      </header>

      {empty ? (
        <section className="card welcome">
          <div className="welcome-t">
            <b>Run your first freeze check</b>
            <span>Pick how you want to start. Each check takes about 10 seconds and runs on AWS in Mumbai.</span>
          </div>
          <div className="ways">
            <button className="way" onClick={() => onNew("upload")}>
              <span className="ico"><Upload size={18} /></span>
              <b>Upload a logger file</b><span>The CSV your data logger exports.</span>
            </button>
            <button className="way" onClick={() => onNew("build")}>
              <span className="ico"><Sliders size={18} /></span>
              <b>Simulate a night</b><span>Choose how cold and for how long.</span>
            </button>
            <button className="way" onClick={() => onNew("example")}>
              <span className="ico"><Truck size={18} /></span>
              <b>Use sample data</b><span>Two real winter routes in the hills.</span>
            </button>
          </div>
        </section>
      ) : (
        <div className="money">
          {kpis.map((x) => (
            <div key={x.k} className="card tile">
              <div className="k">{x.c && <i className="dot" style={{ color: x.c }} />}{x.k}</div>
              <div className="v num">{loaded ? x.v : "—"}</div>
              <div className="s">{loaded ? x.s : " "}</div>
            </div>
          ))}
        </div>
      )}

      <div className="grid-2">
        <section className="card">
          <div className="card-h">
            <div className="card-t">Needs your attention</div>
            {open.length > 0 && <span className="card-sub">{open.length} open</span>}
          </div>
          <div className="card-pad">
            {!loaded ? <div className="skeleton" style={{ height: 120 }} /> : open.length ? (
              <div className="queue">
                {open.slice(0, 8).map((h) => {
                  const n = needs(h);
                  return (
                    <button key={h.shipment_id} className="q-row" onClick={() => onOpen(h.shipment_id)}>
                      <i className="dot" style={{ color: n.tone }} />
                      <span className="q-main">
                        <b>{h.title}</b>
                        <span style={{ color: n.tone }}>{n.text}</span>
                      </span>
                      <span className="q-when">{ago(h.created_at)}</span>
                      <ArrowRight size={16} className="q-go" />
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="all-clear">
                <span className="ico"><Check size={18} /></span>
                <div><b>Nothing is waiting on you</b><span>{history.length ? "Every check is finished." : "Checks that need a Shake Test or a sign-off show up here."}</span></div>
              </div>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card-h"><div className="card-t">How a check works</div></div>
          <div className="card-pad">
            <ol className="flow">
              <li><span className="n">1</span><div><b>Read the log</b><span>Every reading is compared with each vaccine&apos;s WHO freeze limit, and with that night&apos;s real weather.</span></div></li>
              <li><span className="n">2</span><div><b>Test what&apos;s in doubt</b><span>A frozen vaccine looks normal. A phone photo of the Shake Test tells them apart.</span></div></li>
              <li><span className="n">3</span><div><b>A pharmacist decides</b><span>Nothing is released without a pharmacist&apos;s sign-off. The AI is blocked by rule.</span></div></li>
            </ol>
            <div className="trust">
              <span><Shield size={14} /> AI can never release a dose</span>
              <span><Lock size={14} /> Reports can&apos;t be edited or deleted</span>
              <span><Vial size={14} /> WHO Shake Test, read by camera</span>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
