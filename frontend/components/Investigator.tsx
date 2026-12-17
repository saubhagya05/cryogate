"use client";

import { useState } from "react";
import type { Shipment } from "@/lib/types";
import { Chevron, Sparkle } from "./icons";

export default function Investigator({ ship }: { ship: Shipment }) {
  const inv = ship.investigator;
  const [lang, setLang] = useState<"en" | "hi">("en");
  if (!inv) {
    return (
      <section className="card">
        <div className="card-h"><div className="card-t"><span className="ico"><Sparkle size={16} /></span>What went wrong</div></div>
        <div className="card-pad"><div className="skeleton" style={{ height: 130 }} /><div className="faint" style={{ fontSize: 13, marginTop: 10 }}>Looking up that night&apos;s weather along the route…</div></div>
      </section>
    );
  }
  const hi = lang === "hi";
  const hasHindi = (inv.pharmacist_brief_hi ?? []).length > 0;
  const brief = hi && hasHindi ? inv.pharmacist_brief_hi : inv.pharmacist_brief_en;
  const aiDown = /unavailable|deterministic/i.test(inv.provider);
  // "gemini · gemini-3.5-flash-lite · cached" -> "Gemini 3.5 Flash-Lite"
  const badge = inv.provider.split(" · cached")[0]
    .replace(/^gemini · gemini-/i, "Gemini ")
    .replace(/^bedrock · /i, "Bedrock ")
    .replace(/flash-lite/i, "Flash-Lite").replace(/\bflash\b/i, "Flash")
    .replace(/-latest/i, "").replace(/(\d)-(Flash)/, "$1 $2");

  return (
    <section className="card">
      <div className="card-h">
        <div className="card-t"><span className="ico"><Sparkle size={16} /></span>{hi ? "क्या गड़बड़ हुई" : "What went wrong"}</div>
        {hasHindi && (
          <div className="seg" role="group" aria-label="Language">
            <button className={!hi ? "on" : ""} onClick={() => setLang("en")}>English</button>
            <button className={`hi ${hi ? "on" : ""}`} onClick={() => setLang("hi")}>हिंदी</button>
          </div>
        )}
      </div>
      <div className="card-pad brief">
        <p className={hi && inv.root_cause_hi ? "hi" : ""}>{hi && inv.root_cause_hi ? inv.root_cause_hi : inv.root_cause_en}</p>
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>{hi ? "फ़ार्मासिस्ट के लिए" : "For the pharmacist"}</div>
          <ul className={hi ? "hi" : ""}>{brief.map((b, i) => <li key={i}>{b}</li>)}</ul>
        </div>
        {inv.capa_recommendations?.length > 0 && (
          <details>
            <summary className="c-ice" style={{ fontSize: 13, fontWeight: 550, display: "inline-flex", gap: 6, alignItems: "center" }}>
              How to stop it happening again <Chevron size={14} />
            </summary>
            <ul style={{ marginTop: 10 }}>{inv.capa_recommendations.map((c, i) => <li key={i}>{c}</li>)}</ul>
          </details>
        )}
        <div className="faint" style={{ fontSize: 12 }}>
          Written by {aiDown ? "CryoGate's rule engine (AI was unavailable)" : <>AI ({badge})</>} from the numbers above only.
          It explains; it cannot change any decision.
        </div>
      </div>
    </section>
  );
}
