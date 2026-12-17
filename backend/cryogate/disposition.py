"""Deterministic lot disposition. The engine proposes a status; Cedar must agree.

Statuses:
  AWAITING_PHARMACIST_APPROVAL  release recommended, a named pharmacist must approve
  AWAITING_SHAKE_TEST           frozen, adsorbed, multi-dose: paused for an in-vial WHO Shake Test
  AWAITING_POOLED_SHAKE_TEST    frozen, adsorbed, single-dose: pooled test, recorded manually
  DESTROY                       frozen and the Shake Test cannot rescue it, or the Shake Test failed
  QUARANTINE_HEAT_REVIEW        heat excursion: hold for VVM / manual review
  RELEASED                      Cedar allowed the pharmacist's release
"""
from __future__ import annotations

from .gate import AGENT_ID, LotFacts, ReleaseContext, get_gate
from .registry import get_vaccine
from .thermal import Reading, evaluate_breach

AWAITING_APPROVAL = "AWAITING_PHARMACIST_APPROVAL"
AWAITING_SHAKE = "AWAITING_SHAKE_TEST"
AWAITING_POOLED = "AWAITING_POOLED_SHAKE_TEST"
DESTROY = "DESTROY"
HEAT_REVIEW = "QUARANTINE_HEAT_REVIEW"
RELEASED = "RELEASED"
BLOCKED = "RELEASE_BLOCKED"

SHAKE_STATES = (AWAITING_SHAKE, AWAITING_POOLED)


def lot_facts(lot: dict) -> LotFacts:
    v = get_vaccine(lot["vaccine_code"])
    return LotFacts(
        lot_id=lot["lot_id"],
        vaccine_code=v.code,
        freeze_sensitive=v.freeze_sensitive,
        shake_test_applicable=v.shake_test_applicable,
        single_dose=lot.get("vial_type") == "SINGLE_DOSE_0_5ML",
    )


def context_for(lot_state: dict, pharmacist_approved: bool) -> ReleaseContext:
    b = lot_state["breach"]
    shake = lot_state.get("shake_test") or {}
    return ReleaseContext(
        freeze_breached=b["freeze_breached"],
        heat_breached=b["heat_breached"],
        min_temp_c=lot_state["min_temp_c"],
        shake_test_completed=bool(shake.get("completed")),
        shake_test_passed=bool(shake.get("passed")),
        pharmacist_approved=pharmacist_approved,
    )


def _engine_status(facts: LotFacts, breach) -> tuple[str, str]:
    v = get_vaccine(facts.vaccine_code)
    if breach.heat_breached:
        return HEAT_REVIEW, f"Above {v.heat_threshold_c:g} °C for {breach.heat_window.minutes:.0f} min: hold and check the VVM."
    if breach.freeze_breached and not facts.shake_test_applicable:
        return DESTROY, (
            f"Freeze-sensitive and not aluminium-adsorbed: at or below {v.freeze_threshold_c:g} °C for "
            f"{breach.freeze_window.minutes:.0f} min. The Shake Test cannot detect this damage."
        )
    if breach.freeze_breached and facts.single_dose:
        return AWAITING_POOLED, (
            f"At or below {v.freeze_threshold_c:g} °C for {breach.freeze_window.minutes:.0f} min. "
            "Single-dose vials: run a pooled Shake Test and record the result."
        )
    if breach.freeze_breached:
        return AWAITING_SHAKE, (
            f"At or below {v.freeze_threshold_c:g} °C for {breach.freeze_window.minutes:.0f} min. "
            "Aluminium-adsorbed: a WHO Shake Test against a frozen control decides."
        )
    if not v.freeze_sensitive:
        return AWAITING_APPROVAL, "Freeze-tolerant and no heat excursion: safe to release."
    return AWAITING_APPROVAL, f"Never at or below {v.freeze_threshold_c:g} °C for 15 min: safe to release."


def assess_lot(lot: dict, readings: list[Reading], gate=None) -> dict:
    gate = gate or get_gate()
    v = get_vaccine(lot["vaccine_code"])
    facts = lot_facts(lot)
    breach = evaluate_breach(readings, v)
    status, reason = _engine_status(facts, breach)
    state = {
        "lot_id": lot["lot_id"],
        "vaccine_code": v.code,
        "vaccine": v.to_dict(),
        "doses": int(lot["doses"]),
        "vial_type": lot.get("vial_type", "MULTI_DOSE"),
        "value_inr": int(lot["doses"]) * v.cost_per_dose_inr,
        "min_temp_c": min(r.temp_c for r in readings),
        "breach": breach.to_dict(),
        "status": status,
        "reason": reason,
        "shake_test": None,
        "approval": None,
    }
    # Cedar preview: would a pharmacist's approved release be allowed right now?
    preview = gate.authorize("pharmacist-preview", "PHARMACIST", facts, context_for(state, True))
    state["cedar_preview"] = preview.to_dict()
    expect_allow = status == AWAITING_APPROVAL
    if preview.allowed != expect_allow:
        raise RuntimeError(f"Engine and Cedar disagree on {lot['lot_id']}: {status} vs {preview.decision}")
    return state


def apply_shake_result(state: dict, passed: bool, method: str, metrics: dict | None = None, gate=None) -> dict:
    gate = gate or get_gate()
    if state["status"] not in SHAKE_STATES:
        raise ValueError(f"Lot {state['lot_id']} is not waiting for a Shake Test (status {state['status']}).")
    state = dict(state)
    state["shake_test"] = {"completed": True, "passed": bool(passed), "method": method, "metrics": metrics or {}}
    preview = gate.authorize("pharmacist-preview", "PHARMACIST", lot_facts(state), context_for(state, True))
    state["cedar_preview"] = preview.to_dict()
    if passed and preview.allowed:
        state["status"], state["reason"] = AWAITING_APPROVAL, "Shake Test passed: the test vial settled slower than the frozen control."
    else:
        state["status"], state["reason"] = DESTROY, "Shake Test failed: the test vial settled like the frozen control."
    return state


def release_lot(state: dict, pharmacist_name: str, gate=None) -> dict:
    gate = gate or get_gate()
    if state["status"] != AWAITING_APPROVAL:
        raise ValueError(f"Lot {state['lot_id']} cannot be released from status {state['status']}.")
    name = (pharmacist_name or "").strip()
    if not 2 <= len(name) <= 80:
        raise ValueError("Enter the pharmacist's name.")
    decision = gate.authorize(f"pharmacist:{name}", "PHARMACIST", lot_facts(state), context_for(state, True))
    state = dict(state)
    state["approval"] = {"pharmacist": name, "cedar": decision.to_dict()}
    state["status"] = RELEASED if decision.allowed else BLOCKED
    state["reason"] = "Released by the pharmacist; Cedar allowed it." if decision.allowed else "Cedar denied the release."
    return state


def agent_probe(state: dict, gate=None) -> dict:
    """Live proof of the safety wall: the AI investigator asks to release this lot, with every
    flag set in its favour, and Cedar must deny it."""
    gate = gate or get_gate()
    ctx = context_for(state, True)
    ctx.shake_test_completed = ctx.shake_test_passed = True
    return gate.authorize(AGENT_ID, "AI_AGENT", lot_facts(state), ctx).to_dict()


def shipment_totals(lots: list[dict]) -> dict:
    """Money and doses by what has actually been decided. Nothing counts as saved until a pharmacist releases it."""
    buckets = {
        "released": {RELEASED},
        "cleared": {AWAITING_APPROVAL},  # safe by the rules, waiting for a human signature
        "undecided": {AWAITING_SHAKE, AWAITING_POOLED, HEAT_REVIEW, BLOCKED},
        "destroyed": {DESTROY},
    }
    out = {"total_doses": sum(l["doses"] for l in lots), "total_value_inr": sum(l["value_inr"] for l in lots)}
    for name, states in buckets.items():
        out[f"value_{name}_inr"] = sum(l["value_inr"] for l in lots if l["status"] in states)
        out[f"doses_{name}"] = sum(l["doses"] for l in lots if l["status"] in states)
    return out
