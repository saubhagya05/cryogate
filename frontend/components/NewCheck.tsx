"use client";

import { useMemo, useState } from "react";
import type { BuilderInput, Preset } from "@/lib/types";
import { fmtC, fmtNum, minutesLabel, vaccineName } from "@/lib/format";
import { ArrowRight, Doc, Sliders, Snowflake, Truck, Upload } from "./icons";

type Mode = "example" | "build" | "upload";

const EXAMPLE_NOTE: Record<string, { low: string; line: string }> = {
  "shimla-kullu-dec2026": { low: "−3.4 °C", line: "The truck halted overnight at Kufri ridge (2,620 m). The box stayed below 0 °C for 2 h 30 min." },
  "dehradun-mussoorie-jan2026": { low: "−0.3 °C", line: "A short, shallow dip on the climb to Mussoorie. Below 0 °C for about an hour." },
};

/** Rules the engine applies, repeated here only to preview what the sliders will probably do. */
const VACCINES: { code: string; limit: number | null; shake: boolean; doses: number }[] = [
  { code: "OPV", limit: null, shake: false, doses: 1200 },
  { code: "HEPB", limit: -0.5, shake: true, doses: 500 },
  { code: "PENTAVALENT", limit: -0.5, shake: true, doses: 800 },
  { code: "IPV", limit: 0, shake: false, doses: 400 },
  { code: "DPT", limit: 0, shake: true, doses: 300 },
  { code: "TT", limit: 0, shake: true, doses: 200 },
  { code: "PCV", limit: 0, shake: true, doses: 250 },
  { code: "BCG", limit: null, shake: false, doses: 600 },
  { code: "MEASLES_MR", limit: null, shake: false, doses: 300 },
];
const DEFAULT_ON = new Set(["OPV", "HEPB", "PENTAVALENT", "IPV"]);
const ROUTES = [
  { id: "shimla-kullu-dec2026", label: "Chandigarh → Kullu", sub: "via Kufri ridge · night of 6 Dec 2026" },
  { id: "dehradun-mussoorie-jan2026", label: "Dehradun → Mussoorie", sub: "night of 28 Jan 2026" },
];
const LOW = { min: -8, max: 3 };

function expect(v: (typeof VACCINES)[number], low: number) {
  if (v.limit == null) return { text: "Not harmed by cold", cls: "tone-safe" };
  if (low > v.limit) return { text: `Stayed above its limit (${fmtC(v.limit)})`, cls: "tone-safe" };
  return v.shake ? { text: "Possibly frozen: Shake Test", cls: "tone-warn" } : { text: "Frozen: must be destroyed", cls: "tone-danger" };
}

/** Same shape the server builds (cryogate/simulate.py), drawn small so people see what they are making. */
function NightPreview({ low, mins }: { low: number; mins: number }) {
  const k = Math.max(1, Math.round(mins / 15));
  const pts: number[] = [];
  for (let i = 0; i < 16; i++) pts.push(4.1 + 0.15 * Math.sin(i * 1.7));
  pts.push(3.1, 2.2, 1.4, 0.6);
  for (let j = 0; j < k; j++) {
    const c = Math.floor(k / 2);
    let v = low;
    if (j !== c) {
      const frac = 1 - Math.abs(j - c) / (c + 1);
      v = low < 0 ? Math.min(low * (0.45 + 0.55 * frac), -0.1) : low + 0.3 * (1 - frac);
    }
    pts.push(v);
  }
  pts.push(0.5, 1.4, 2.5, 3.4);
  for (let i = 0; i < 12; i++) pts.push(4 + 0.15 * Math.sin(i * 1.3));
  const W = 520, H = 96, lo = Math.min(-8.5, low - 0.5), hi = 6;
  const x = (i: number) => (i / (pts.length - 1)) * W;
  const y = (v: number) => 6 + ((hi - v) / (hi - lo)) * (H - 12);
  const d = pts.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(Math.max(lo, v)).toFixed(1)}`).join("");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" aria-label="Shape of the night you are building">
      <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="#8be9ff" strokeOpacity={0.5} strokeDasharray="5 4" />
      <text x={4} y={y(0) - 4} fontSize="11" fill="#8be9ff">0 °C</text>
      <path d={d} fill="none" stroke={low < 0 ? "#ff7a8a" : "#8be9ff"} strokeWidth={2.4} strokeLinejoin="round" />
    </svg>
  );
}

export default function NewCheck({ presets, creating, onPreset, onBuild }: {
  presets: Preset[];
  creating: string | null;
  onPreset: (id: string) => void;
  onBuild: (b: BuilderInput) => void;
}) {
  const [mode, setMode] = useState<Mode>("example");
  const [route, setRoute] = useState(ROUTES[0].id);
  const [low, setLow] = useState(-1.2);
  const [mins, setMins] = useState(120);
  const [doses, setDoses] = useState<Record<string, number>>(() => Object.fromEntries(VACCINES.map((v) => [v.code, v.doses])));
  const [on, setOn] = useState<Set<string>>(() => new Set(DEFAULT_ON));
  const [csv, setCsv] = useState<{ name: string; text: string; rows: number } | null>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);

  const chosen = VACCINES.filter((v) => on.has(v.code));
  const totalDoses = chosen.reduce((a, v) => a + (doses[v.code] || 0), 0);
  const busy = !!creating;
  const pct = ((low - LOW.min) / (LOW.max - LOW.min)) * 100;
  const zeroPct = ((0 - LOW.min) / (LOW.max - LOW.min)) * 100;
  const ready = chosen.length > 0 && chosen.every((v) => (doses[v.code] || 0) >= 1) && (mode !== "upload" || !!csv);

  const toggle = (code: string) => setOn((s) => {
    const n = new Set(s);
    if (n.has(code)) n.delete(code); else n.add(code);
    return n;
  });

  const readFile = async (f: File | undefined) => {
    setFileErr(null);
    if (!f) return;
    if (f.size > 2_000_000) return setFileErr("That file is over 2 MB. Export a single trip.");
    const text = await f.text();
    const rows = text.split(/\r?\n/).filter((l) => /^\d{4}-\d\d-\d\dT/.test(l.trim())).length;
    if (!/timestamp\s*,\s*temperature_c/i.test(text) || rows < 2) {
      return setFileErr("This doesn't look like a logger export: it needs a timestamp,temperature_c header and at least two rows.");
    }
    setCsv({ name: f.name, text, rows });
  };

  const run = () => {
    const lots = chosen.map((v) => ({
      vaccine_code: v.code, doses: doses[v.code],
      vial_type: v.code === "TT" ? "SINGLE_DOSE_0_5ML" : "MULTI_DOSE",
    }));
    onBuild(mode === "upload" ? { route_id: route, lots, csv: csv!.text } : { route_id: route, lots, low_c: low, below_min: mins });
  };

  const examples = useMemo(() => presets, [presets]);

  const vaccinePicker = (
    <div className="field">
      <span className="label">What was in the box?</span>
      <div className="vlist">
        {VACCINES.map((v) => {
          const sel = on.has(v.code);
          const e = expect(v, low);
          return (
            <label key={v.code} className={`vrow ${sel ? "on" : ""}`}>
              <input type="checkbox" checked={sel} onChange={() => toggle(v.code)} />
              <span style={{ minWidth: 0 }}>
                <span className="n">{vaccineName(v.code)}</span>
                {mode === "build" && sel
                  ? <span className={`chip sm ${e.cls}`} style={{ marginLeft: 8 }}>{e.text}</span>
                  : <span className="d" style={{ marginLeft: 8 }}>{v.limit == null ? "cold-tolerant" : `damaged at ${fmtC(v.limit)}`}</span>}
              </span>
              <input className="input num" type="number" min={1} max={100000} step={50} disabled={!sel} aria-label={`${vaccineName(v.code)} doses`}
                value={doses[v.code]}
                onChange={(ev) => setDoses((d) => ({ ...d, [v.code]: Math.max(0, Math.min(100000, Number(ev.target.value) || 0)) }))} />
            </label>
          );
        })}
      </div>
    </div>
  );

  const routePicker = (
    <div className="field">
      <span className="label">Which route? (we fetch that night&apos;s real weather)</span>
      <div className="examples" style={{ gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {ROUTES.map((r) => (
          <button key={r.id} type="button" className={`start-tab ${route === r.id ? "on" : ""}`} style={{ flex: "none" }} onClick={() => setRoute(r.id)}>
            <span><b>{r.label}</b><span>{r.sub}</span></span>
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <>
      <section className="card hero">
        <div>
          <div className="eyebrow" style={{ marginBottom: 12, color: "var(--ice)" }}>Vaccine cold chain · winter</div>
          <h1>Did the vaccines survive <em>the cold night?</em></h1>
          <p>
            A frozen vaccine can look exactly like a good one. Give CryoGate the temperature log from the cold box and it
            tells you, vaccine by vaccine, what is safe, what needs a quick test, and what must be thrown away.
          </p>
        </div>
        <div className="how">
          <div className="how-step"><span className="how-n">1</span><div><b>Add the temperature log</b><span>From the box&apos;s data logger, or build a night with two sliders.</span></div></div>
          <div className="how-step"><span className="how-n">2</span><div><b>Each vaccine gets a verdict</b><span>Using WHO freeze limits, checked on AWS in seconds.</span></div></div>
          <div className="how-step"><span className="how-n">3</span><div><b>A pharmacist decides</b><span>Photo Shake Test for the doubtful ones. Only a person can release.</span></div></div>
        </div>
      </section>

      <section className="card start">
        <div className="start-tabs" role="tablist" aria-label="How to start">
          <button className={`start-tab ${mode === "example" ? "on" : ""}`} onClick={() => setMode("example")} role="tab" aria-selected={mode === "example"}>
            <span className="ico"><Truck size={18} /></span><span><b>Try an example</b><span>Two winter nights in the hills</span></span>
          </button>
          <button className={`start-tab ${mode === "build" ? "on" : ""}`} onClick={() => setMode("build")} role="tab" aria-selected={mode === "build"}>
            <span className="ico"><Sliders size={18} /></span><span><b>Build your own night</b><span>Pick how cold and for how long</span></span>
          </button>
          <button className={`start-tab ${mode === "upload" ? "on" : ""}`} onClick={() => setMode("upload")} role="tab" aria-selected={mode === "upload"}>
            <span className="ico"><Upload size={18} /></span><span><b>Upload a logger file</b><span>CSV from a data logger</span></span>
          </button>
        </div>

        {mode === "example" && (
          <div className="examples">
            {examples.map((p) => {
              const note = EXAMPLE_NOTE[p.preset_id];
              return (
                <button key={p.preset_id} className="example" disabled={busy} onClick={() => onPreset(p.preset_id)}>
                  <div className="t">
                    <span>{p.route[0].name.split(" ")[0]} → {p.route[p.route.length - 1].name.split(" ")[0]}</span>
                    {creating === p.preset_id ? <span className="spinner c-ice" /> : <ArrowRight size={18} className="c-ice" />}
                  </div>
                  {note && <div className="big c-danger">{note.low}</div>}
                  <div className="muted" style={{ fontSize: 14 }}>{note?.line}</div>
                  <div className="r">{p.lots.map((l) => `${vaccineName(l.vaccine_code)} ${fmtNum(l.doses)}`).join(" · ")}</div>
                </button>
              );
            })}
            {!examples.length && [0, 1].map((i) => <div key={i} className="skeleton" style={{ height: 170 }} />)}
          </div>
        )}

        {mode === "build" && (
          <div className="builder">
            <div className="stack" style={{ gap: 14 }}>
              {routePicker}
              <div className="slider-block">
                <div className="slider-top">
                  <span className="label">Coldest it got inside the box</span>
                  <span className={`slider-val num ${low <= 0 ? "c-danger" : "c-ice"}`}>{fmtC(low)}</span>
                </div>
                <div className="track">
                  <div className="track-bg" style={{ background: "linear-gradient(90deg, #ff7a8a, #ffd166 60%, #8be9ff 75%, #6ef2b0)" }} />
                  <input type="range" min={LOW.min} max={LOW.max} step={0.1} value={low} aria-label="Lowest temperature"
                    onChange={(e) => setLow(Number(e.target.value))} style={{ ["--p" as string]: `${pct}%` }} />
                </div>
                <div className="marks">
                  <span className="mark" style={{ left: "0%", transform: "none" }}>−8 °C</span>
                  <span className="mark" style={{ left: `${zeroPct}%` }}>0 °C</span>
                  <span className="mark" style={{ left: "100%", transform: "translateX(-100%)" }}>+3 °C</span>
                </div>
              </div>
              <div className="slider-block">
                <div className="slider-top">
                  <span className="label">Time spent below 0 °C</span>
                  <span className="slider-val num">{minutesLabel(mins)}</span>
                </div>
                <div className="track">
                  <div className="track-bg" style={{ background: "rgba(255,255,255,0.14)" }} />
                  <input type="range" min={15} max={480} step={15} value={mins} aria-label="Minutes below zero"
                    onChange={(e) => setMins(Number(e.target.value))} disabled={low > 0} />
                </div>
                <NightPreview low={low} mins={low > 0 ? 15 : mins} />
              </div>
            </div>
            {vaccinePicker}
          </div>
        )}

        {mode === "upload" && (
          <div className="builder">
            <div className="stack" style={{ gap: 14 }}>
              {routePicker}
              <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); readFile(e.dataTransfer.files[0]); }}>
                <Doc size={26} className="c-ice" />
                {csv ? (
                  <>
                    <b style={{ color: "var(--text)" }}>{csv.name}</b>
                    <span>{fmtNum(csv.rows)} readings found. Click to choose another file.</span>
                  </>
                ) : (
                  <>
                    <b style={{ color: "var(--text)" }}>Drop the logger CSV here, or click to choose</b>
                    <span>Columns: timestamp (with +05:30), temperature_c</span>
                  </>
                )}
                <input type="file" accept=".csv,text/csv,text/plain" hidden onChange={(e) => readFile(e.target.files?.[0])} />
              </label>
              {fileErr && <div className="alert danger">{fileErr}</div>}
              <div className="faint" style={{ fontSize: 13 }}>
                No logger file to hand? <a href="/logger-template.csv" download="cryogate-logger-template.csv">Download a template</a> (the
                Shimla example), change a few temperatures, and upload it.
              </div>
            </div>
            {vaccinePicker}
          </div>
        )}

        {mode !== "example" && (
          <div className="start-foot">
            <span className="muted" style={{ fontSize: 14 }}>
              <Snowflake size={14} className="c-ice" style={{ verticalAlign: -2, marginRight: 6 }} />
              {chosen.length} vaccine{chosen.length === 1 ? "" : "s"} · {fmtNum(totalDoses)} doses
              {mode === "build" && <> · modelled night on real weather</>}
            </span>
            <button className="btn primary lg" disabled={!ready || busy} onClick={run}>
              {busy ? <><span className="spinner" /> Starting on AWS…</> : <>Check this box <ArrowRight size={17} /></>}
            </button>
          </div>
        )}
      </section>
    </>
  );
}
