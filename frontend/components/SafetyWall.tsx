"use client";

import type { Policy, Shipment } from "@/lib/types";
import { Chevron, ShieldX } from "./icons";

/** Tiny Cedar highlighter: keywords, entity references, strings. */
function Cedar({ text }: { text: string }) {
  const parts = text.split(/(\bforbid\b|\bpermit\b|\bunless\b|\bwhen\b|\bprincipal\b|\bresource\b|\baction\b|"[^"]*"|CryoGate::\w+)/g);
  return (
    <>
      {parts.map((p, i) =>
        /^(forbid|permit|unless|when)$/.test(p) ? <span key={i} className="kw">{p}</span>
          : /^"/.test(p) ? <span key={i} className="str">{p}</span>
            : /^(CryoGate::|principal|resource|action)/.test(p) ? <span key={i} className="ent">{p}</span>
              : p,
      )}
    </>
  );
}

export default function SafetyWall({ ship, policies }: { ship: Shipment; policies: Policy[] }) {
  const probe = ship.agent_probe;
  if (!probe) return null;
  const shown = policies.filter((p) => p.id === "forbid-ai-agent-release");
  return (
    <section className="card safety" aria-labelledby="wall-h">
      <div className="card-t" id="wall-h"><span className="ico" style={{ color: "var(--danger)" }}><ShieldX size={16} /></span>Can the AI release a vaccine?</div>
      <div className="a">
        <span className="deny">NO</span>
        <span className="muted" style={{ fontSize: 13.5, flex: "1 1 200px" }}>
          We test it on every shipment. The AI just asked to release <b style={{ color: "var(--text)" }}>{probe.lot_id}</b> with
          everything in its favour, and the rules said <b className="c-danger">{probe.decision}</b>.
        </span>
      </div>
      {shown.length > 0 && (
        <details>
          <summary className="c-ice" style={{ fontSize: 13, fontWeight: 550, display: "inline-flex", gap: 6, alignItems: "center" }}>
            See the rule <Chevron size={14} />
          </summary>
          <div className="code" style={{ marginTop: 10 }} aria-label="Cedar policy source">
            {shown.map((p) => <div key={p.id}><span className="faint">{"// "}{p.id}</span>{"\n"}<Cedar text={p.text} /></div>)}
          </div>
          <div className="faint" style={{ fontSize: 12, marginTop: 8 }}>Checked by Cedar on the server ({probe.backend}). A prompt cannot change it.</div>
        </details>
      )}
    </section>
  );
}
