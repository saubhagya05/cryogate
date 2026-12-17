"use client";

import { useEffect, useRef, useState } from "react";
import { API_URL, api } from "@/lib/api";
import type { Activity, Shipment } from "@/lib/types";
import { Bell, Bolt, Bucket, Cloud, Database, Flow, Lock, Pulse, Shield, Vial } from "./icons";

const istTime = (iso: string) => {
  const d = new Date(iso);
  const t = new Date(d.getTime() + 5.5 * 3600e3).toISOString();
  return t.slice(11, 23);
};

/** Real events from this shipment's Step Functions execution, refreshed while it runs. */
export default function LiveAws({ ship }: { ship: Shipment }) {
  const [act, setAct] = useState<Activity | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const sid = ship.shipment_id;
  const active = ship.status !== "COMPLETE";
  const stamp = ship.lots.map((l) => l.status).join();

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const a = await api.activity(sid);
        if (!stop) { setAct(a); setErr(null); }
      } catch (e) {
        if (!stop) setErr((e as Error).message);
      }
      if (!stop && active) timer = setTimeout(tick, 3000);
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [sid, active, stamp]);

  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [act?.events.length]);

  const execName = ship.execution_arn?.split(":").pop();
  const reorders = ship.lots.filter((l) => l.reorder);
  const shakes = ship.lots.filter((l) => l.shake_test?.metrics?.annotated_key);
  const services = [
    { icon: <Flow size={14} />, svc: "Step Functions", what: "Runs the steps; pauses for people", id: execName ?? "…" },
    { icon: <Bolt size={14} />, svc: "Lambda", what: "Temperature physics and release rules", id: ship.thermal ? `${ship.thermal.readings} readings analysed` : "…" },
    { icon: <Vial size={14} />, svc: "Lambda container", what: "Reads the Shake Test photo (OpenCV)", id: shakes.length ? `${shakes.length} photo${shakes.length > 1 ? "s" : ""} read` : "waiting for a photo" },
    { icon: <Shield size={14} />, svc: "Cedar", what: "Decides who may release a vaccine", id: ship.agent_probe ? `AI release test: ${ship.agent_probe.decision}` : "…" },
    { icon: <Database size={14} />, svc: "DynamoDB", what: "Shipments and each vaccine's state", id: `${ship.lots.length} lot records` },
    { icon: <Bucket size={14} />, svc: "S3", what: "Logger file, weather, photos", id: `raw/${sid}/logger.csv` },
    { icon: <Lock size={14} />, svc: "S3 Object Lock", what: "Report stored so nobody can edit it", id: ship.report ? `sha256 ${ship.report.sha256.slice(0, 14)}…` : "no report yet" },
    { icon: <Bell size={14} />, svc: "SNS", what: "Replacement orders", id: reorders.length ? `${reorders.length} sent` : "none needed" },
    { icon: <Lock size={14} />, svc: "Secrets Manager", what: "Holds the AI key", id: ship.investigator?.provider.split(" · ")[0] ?? "…" },
    { icon: <Cloud size={14} />, svc: "API Gateway + Amplify", what: "This page and its API, Mumbai region", id: API_URL.replace("https://", "").split(".")[0] },
  ];

  return (
    <section className="card">
      <div className="card-h">
        <div className="card-t"><span className="ico"><Pulse size={16} /></span>Behind the scenes, live from AWS</div>
        <span className="pill ok"><i className={`dot ${active ? "live" : ""}`} /> {act ? `${act.status.toLowerCase()} · ${act.region}` : "connecting…"}</span>
      </div>
      <div className="card-pad stack" style={{ gap: 14 }}>
        <div className="card-sub">Every line below is a real event from this shipment&apos;s workflow in AWS Step Functions, in India time.</div>
        <div className="feed" ref={box} aria-live="polite">
          {!act && !err && <div className="faint">Loading the event history…</div>}
          {err && <div className="c-danger">{err}</div>}
          {act?.events.map((e) => {
            const cls = e.type === "TaskSubmitted" ? "pause" : /Succeeded|TaskSucceeded/.test(e.type) ? "ok" : /Failed/.test(e.type) ? "bad" : "";
            return (
              <div key={e.id} className={`feed-row ${cls}`}>
                <span className="t">{istTime(e.at)}</span>
                <span className="l"><b>{e.label}</b>{e.detail ? ` · ${e.detail}` : ""}</span>
              </div>
            );
          })}
        </div>
        <div className="svc-list">
          {services.map((s) => (
            <div className="svc" key={s.svc}>
              <b>{s.icon}{s.svc}</b>
              <span>{s.what}</span>
              <div className="id" title={s.id}>{s.id}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
