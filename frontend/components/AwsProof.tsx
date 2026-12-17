"use client";

import type { Shipment } from "@/lib/types";
import { API_URL } from "@/lib/api";
import { Bell, Bolt, Bucket, Cloud, Database, Flow, Lock, Shield, Vial } from "./icons";

export default function AwsProof({ ship }: { ship: Shipment }) {
  const reorders = ship.lots.filter((l) => l.reorder);
  const shakes = ship.lots.filter((l) => l.shake_test?.metrics?.annotated_key);
  const execName = ship.execution_arn?.split(":").pop();
  const items = [
    { icon: <Flow size={15} />, svc: "AWS Step Functions", what: "Parallel + Map per lot; waitForTaskToken pauses for the Shake Test and the pharmacist", id: execName ? `execution ${execName}` : "starting…" },
    { icon: <Bolt size={15} />, svc: "AWS Lambda · Python 3.13", what: "Physics engine: MKT, freeze windows, per-vaccine thresholds", id: ship.thermal ? `${ship.thermal.readings} readings · MKT ${ship.thermal.mkt_c} °C` : "…" },
    { icon: <Vial size={15} />, svc: "AWS Lambda · container image", what: "OpenCV reads the Shake Test photo and annotates it", id: shakes.length ? shakes.map((l) => l.shake_test!.metrics.annotated_key).join(", ") : "runs when a photo is submitted" },
    { icon: <Shield size={15} />, svc: "Cedar policy engine", what: "Every release decision; AI principals always forbidden", id: ship.agent_probe ? `agent probe ${ship.agent_probe.decision} · ${ship.agent_probe.backend}` : "…" },
    { icon: <Database size={15} />, svc: "Amazon DynamoDB", what: "Shipments and lots; task tokens parked per lot", id: `${ship.lots.length} lot items · on-demand` },
    { icon: <Bucket size={15} />, svc: "Amazon S3", what: "Raw logger CSV, derived series, weather, photos", id: `raw/${ship.shipment_id}/logger.csv` },
    { icon: <Lock size={15} />, svc: "Amazon S3 Object Lock", what: "CAPA report stored write-once (governance mode) with its SHA-256", id: ship.report ? `sha256 ${ship.report.sha256.slice(0, 16)}… · ${ship.report.lock_mode ?? ""}` : "generate a CAPA report" },
    { icon: <Bell size={15} />, svc: "Amazon SNS", what: "Quarantine alert and replacement order", id: reorders.length ? reorders.map((l) => l.reorder!.sns_message_id.slice(0, 13)).join(", ") : "no destroyed lots" },
    { icon: <Lock size={15} />, svc: "AWS Secrets Manager", what: "Gemini API key, readable only by the investigator Lambda", id: ship.investigator?.provider ?? "…" },
    { icon: <Lock size={15} />, svc: "Amazon API Gateway", what: "HTTP API, throttled to 10 req/s, CORS locked to this console", id: API_URL.replace("https://", "") },
    { icon: <Cloud size={15} />, svc: "AWS Amplify Hosting", what: "This console, served over HTTPS from ap-south-1 (Mumbai)", id: typeof window !== "undefined" ? window.location.host : "" },
  ];
  return (
    <section className="card">
      <div className="card-h">
        <div className="card-t"><span className="ico"><Cloud size={16} /></span>Running on AWS · live identifiers</div>
        <span className="chip sm mono">ap-south-1 · AWS CDK</span>
      </div>
      <div className="card-pad proof">
        {items.map((i) => (
          <div className="proof-item" key={i.svc}>
            <div className="svc"><span style={{ color: "var(--frost)", display: "inline-flex" }}>{i.icon}</span>{i.svc}</div>
            <div className="what">{i.what}</div>
            <div className="id" title={i.id}>{i.id}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
