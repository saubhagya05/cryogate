"""Investigator narrative. Uses an LLM when one is available (AI_PROVIDER), otherwise a
deterministic summary so the product never depends on model access. The LLM only explains;
it never decides a lot's fate."""
from __future__ import annotations

import json
import os


def deterministic_brief(shipment: dict, lots: list[dict], corr: dict) -> dict:
    """Plain-language brief from the computed facts only, in English and Hindi. Used as-is when no AI
    provider is configured, and as the fallback when one fails."""
    th = shipment["thermal"]
    w = th.get("longest_subzero")
    matched = (corr or {}).get("matched")
    if not w:
        cause = "No sub-zero period was recorded."
        cause_hi = "शून्य से नीचे का कोई समय दर्ज नहीं हुआ।"
    else:
        start, end, mins, low = w["start"][11:16], w["end"][11:16], w["minutes"], th["min_c"]
        logged = (f"The logger stayed below 0 °C for {mins:.0f} minutes, from {start} "
                  f"to {end}, reaching {low:.1f} °C.")
        logged_hi = (f"लॉगर {start} से {end} तक, {mins:.0f} मिनट 0 °C से नीचे रहा "
                     f"और {low:.1f} °C तक पहुँचा।")
        amb = matched["ambient_min_c"] if matched else None
        if matched and amb is not None and amb < 0:
            cause = (f"{logged} Real weather data shows the outside air at {matched['name']} fell to "
                     f"{amb:.1f} °C in that window, so exposure to freezing air there is the likely cause.")
            cause_hi = (f"{logged_hi} मौसम के असली आँकड़ों के अनुसार उसी समय {matched['name']} पर "
                        f"बाहर की हवा {amb:.1f} °C तक ठंडी थी, इसलिए वहाँ जमा देने वाली हवा के संपर्क में "
                        "आना सबसे संभावित कारण है।")
        elif matched and amb is not None:
            cause = (f"{logged} The outside air along the route stayed at or above {amb:.1f} °C, "
                     "so weather alone does not explain it. Check for unconditioned ice packs touching the vials.")
            cause_hi = (f"{logged_hi} रास्ते में बाहर की हवा {amb:.1f} °C या उससे ऊपर रही, इसलिए "
                        "सिर्फ़ मौसम इसका कारण नहीं है। जाँचें कि बिना कंडीशन किए आइस पैक शीशियों "
                        "को छू तो नहीं रहे थे।")
        else:
            cause = f"{logged} Weather data was unavailable, so the cause could not be matched to the route."
            cause_hi = f"{logged_hi} मौसम के आँकड़े उपलब्ध नहीं थे, इसलिए कारण का रास्ते से मिलान नहीं हो सका।"
    by: dict[str, list[str]] = {}
    for l in lots:
        by.setdefault(l["status"], []).append(f"{l['vaccine']['display_name']} ({l['lot_id']})")
    shake = by.get("AWAITING_SHAKE_TEST", []) + by.get("AWAITING_POOLED_SHAKE_TEST", [])
    en, hi = [], []
    if by.get("AWAITING_PHARMACIST_APPROVAL"):
        names = ", ".join(by["AWAITING_PHARMACIST_APPROVAL"])
        en.append(f"Ready for your approval: {names}.")
        hi.append(f"आपकी मंज़ूरी के लिए तैयार: {names}।")
    if by.get("DESTROY"):
        names = ", ".join(by["DESTROY"])
        en.append(f"Quarantine and destroy, replacement requested: {names}.")
        hi.append(f"अलग रखें और नष्ट करें, नया स्टॉक मँगाया जा चुका है: {names}।")
    if shake:
        names = ", ".join(shake)
        en.append(f"Run the WHO Shake Test before use: {names}.")
        hi.append(f"इस्तेमाल से पहले WHO शेक टेस्ट करें: {names}।")
    if by.get("QUARANTINE_HEAT_REVIEW"):
        names = ", ".join(by["QUARANTINE_HEAT_REVIEW"])
        en.append(f"Hold for a heat-stability review: {names}.")
        hi.append(f"गर्मी से स्थिरता की जाँच तक रोक कर रखें: {names}।")
    return {
        "provider": "deterministic",
        "root_cause_en": cause,
        "root_cause_hi": cause_hi,
        "pharmacist_brief_en": en,
        "pharmacist_brief_hi": hi,
        "capa_recommendations": [
            "Avoid overnight halts on open ridges; if unavoidable, move cold boxes indoors.",
            "Condition ice packs before packing so they cannot freeze the vaccines.",
            "Add a freeze indicator to every cold box on winter hill routes.",
        ],
    }


def build_brief(shipment: dict, lots: list[dict], corr: dict) -> dict:
    base = deterministic_brief(shipment, lots, corr)
    provider = os.environ.get("AI_PROVIDER", "none")
    if provider == "none":
        return base
    try:
        from . import llm

        return llm.enrich(provider, shipment, lots, corr, base)
    except Exception as exc:  # the AI is advisory; fall back rather than fail the workflow
        base["provider"] = f"deterministic (AI unavailable: {type(exc).__name__})"
        return base
