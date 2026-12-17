"use client";

import { useState } from "react";
import type { Shipment } from "@/lib/types";
import { fmtC } from "@/lib/format";
import { Sparkle } from "./icons";

export default function Investigator({ ship }: { ship: Shipment }) {
  const inv = ship.investigator;
  const [lang, setLang] = useState<"en" | "hi">("en");
  if (!inv) {
    return (
      <section className="card">
        <div className="card-h"><div className="card-t"><span className="ico"><Sparkle size={16} /></span>Root-cause investigator</div></div>
        <div className="card-pad"><div className="skeleton" style={{ height: 120 }} /></div>
      </section>
    );
  }
  const hasHindi = (inv.pharmacist_brief_hi ?? []).length > 0;
  const brief = lang === "hi" && hasHindi ? inv.pharmacist_brief_hi : inv.pharmacist_brief_en;
  const aiDown = /unavailable|deterministic/i.test(inv.provider);
  // "gemini · gemini-3.5-flash-lite · cached" -> "Gemini 3.5 Flash-Lite · cached"
  const badge = inv.provider
    .replace(/^gemini · gemini-/i, "Gemini ")
    .replace(/^bedrock · /i, "Bedrock ")
    .replace(/flash-lite/i, "Flash-Lite").replace(/\bflash\b/i, "Flash")
    .replace(/-latest/i, "").replace(/(\d)-(Flash)/, "$1 $2");
  const m = inv.correlation?.matched;

  return (
    <section className="card">
      <div className="card-h">
        <div className="card-t"><span className="ico"><Sparkle size={16} /></span>Root-cause investigator</div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span className={`chip sm ${aiDown ? "" : "tone-frost"}`} title={inv.provider}>{aiDown ? "Rules engine" : badge}</span>
          {hasHindi && (
            <div className="seg" role="group" aria-label="Language">
              <button className={lang === "en" ? "on" : ""} onClick={() => setLang("en")}>EN</button>
              <button className={`hi ${lang === "hi" ? "on" : ""}`} onClick={() => setLang("hi")}>हिं</button>
            </div>
          )}
        </div>
      </div>
      <div className="card-pad brief">
        {m && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <span className="chip tone-frost">Matched: {m.name}</span>
            <span className="chip" style={{ color: m.ambient_min_c < 0 ? "var(--danger)" : undefined }}>Outside air {fmtC(m.ambient_min_c)}</span>
          </div>
        )}
        <p className={lang === "hi" && inv.root_cause_hi ? "hi" : ""}>{lang === "hi" && inv.root_cause_hi ? inv.root_cause_hi : inv.root_cause_en}</p>
        <div>
          <div className="eyebrow" style={{ marginBottom: 7 }}>{lang === "hi" ? "फ़ार्मासिस्ट के लिए सारांश · आगमन पर" : "Pharmacist brief · at intake"}</div>
          <ul className={lang === "hi" ? "hi" : ""}>{brief.map((b, i) => <li key={i}>{b}</li>)}</ul>
        </div>
        {inv.capa_recommendations?.length > 0 && (
          <div>
            <div className="eyebrow" style={{ marginBottom: 7 }}>Corrective &amp; preventive actions</div>
            <ul>{inv.capa_recommendations.map((c, i) => <li key={i}>{c}</li>)}</ul>
          </div>
        )}
        <div className="faint" style={{ fontSize: 11.5 }}>
          Facts in, words out: the investigator only phrases numbers computed by the physics engine and weather data
          {inv.weather_sources?.length ? ` (${inv.weather_sources.join(", ")})` : ""}. It cannot change a verdict.
        </div>
      </div>
    </section>
  );
}
