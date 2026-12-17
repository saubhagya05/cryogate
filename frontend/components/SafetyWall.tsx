"use client";

import type { Policy, Shipment } from "@/lib/types";
import { policyLabel } from "@/lib/format";
import { ShieldX } from "./icons";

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
  const shown = policies.filter((p) => p.id === "forbid-ai-agent-release" || p.id === "forbid-any-ai-actor-release");
  return (
    <section className="wall" aria-labelledby="wall-h">
      <div className="card-h" style={{ borderColor: "rgba(251,113,133,0.2)" }}>
        <div className="card-t" id="wall-h"><span className="ico" style={{ color: "var(--danger)" }}><ShieldX size={16} /></span>AI safety wall · live test</div>
        <span className="chip sm tone-danger mono">{probe.backend}</span>
      </div>
      <div className="wall-body">
        <div className="wall-q">
          On every shipment CryoGate asks Cedar to release <span className="mono" style={{ color: "var(--text)" }}>{probe.lot_id}</span> as
          the investigator AI, with every flag set in its favour: no breach, Shake Test passed, pharmacist approved.
        </div>
        <div className="wall-verdict">
          <span className="wall-deny">{probe.decision}</span>
          <span className="muted" style={{ fontSize: 12.5 }}>principal <span className="mono" style={{ color: "var(--text-2)" }}>{probe.principal}</span></span>
        </div>
        <div className="policy-list">
          {probe.policies.map((p) => (
            <div className="policy" key={p} title={p}><span className="chip sm tone-danger">forbid</span>{policyLabel(p)}</div>
          ))}
        </div>
        {shown.length > 0 && (
          <div className="code" aria-label="Cedar policy source">
            {shown.map((p, i) => <div key={p.id}>{i > 0 && "\n"}<span className="faint">// {p.id}</span>{"\n"}<Cedar text={p.text} /></div>)}
          </div>
        )}
        <div className="faint" style={{ fontSize: 11.5 }}>
          The AI can explain and recommend. Releasing a vaccine is reserved for a human pharmacist by policy, not by prompt.
        </div>
      </div>
    </section>
  );
}
