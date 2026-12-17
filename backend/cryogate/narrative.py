"""Investigator narrative. Uses an LLM when one is available (AI_PROVIDER), otherwise a
deterministic summary so the product never depends on model access. The LLM only explains;
it never decides a lot's fate."""
from __future__ import annotations

import json
import os


def deterministic_brief(shipment: dict, lots: list[dict], corr: dict) -> dict:
    th = shipment["thermal"]
    w = th.get("longest_subzero")
    matched = (corr or {}).get("matched")
    if not w:
        cause = "No sub-zero period was recorded."
    else:
        logged = (f"The logger stayed below 0 C for {w['minutes']:.0f} minutes, from {w['start'][11:16]} "
                  f"to {w['end'][11:16]}, reaching {th['min_c']:.1f} C.")
        if matched and matched["ambient_min_c"] is not None and matched["ambient_min_c"] < 0:
            cause = (f"{logged} Real weather data shows the outside air at {matched['name']} fell to "
                     f"{matched['ambient_min_c']:.1f} C in that window, so a halt in freezing air is the likely cause.")
        elif matched:
            cause = (f"{logged} The outside air along the route stayed at or above {matched['ambient_min_c']:.1f} C, "
                     "so weather alone does not explain it. Check for unconditioned ice packs touching the vials.")
        else:
            cause = f"{logged} Weather data was unavailable, so the cause could not be matched to the route."
    by = {}
    for l in lots:
        by.setdefault(l["status"], []).append(f"{l['vaccine']['display_name']} ({l['lot_id']})")
    bullets = []
    if by.get("AWAITING_PHARMACIST_APPROVAL"):
        bullets.append("Ready for your approval: " + ", ".join(by["AWAITING_PHARMACIST_APPROVAL"]) + ".")
    if by.get("DESTROY"):
        bullets.append("Quarantine and destroy, replacement requested: " + ", ".join(by["DESTROY"]) + ".")
    if by.get("AWAITING_SHAKE_TEST") or by.get("AWAITING_POOLED_SHAKE_TEST"):
        bullets.append("Run the WHO Shake Test before use: " + ", ".join(
            by.get("AWAITING_SHAKE_TEST", []) + by.get("AWAITING_POOLED_SHAKE_TEST", [])) + ".")
    return {
        "provider": "deterministic",
        "root_cause_en": cause,
        "pharmacist_brief_en": bullets,
        "pharmacist_brief_hi": [],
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
