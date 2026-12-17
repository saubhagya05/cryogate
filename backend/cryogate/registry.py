"""Vaccine registry.

Freeze rules follow the corrected spec (planning notes are kept outside this repo):
- Hepatitis B freezes at about -0.5 °C and freezing destroys potency (WHO, Temperature sensitivity of vaccines).
- WHO gives no single freezing point for IPV, DTP, TT or PCV, so CryoGate uses a conservative 0.0 °C.
- Freeze-tolerant vaccines (OPV, BCG, measles-rubella) are never freeze-breached.
Costs per dose are ILLUSTRATIVE values used only for the "value protected" estimate.
"""
from __future__ import annotations

from dataclasses import dataclass, asdict
from typing import Optional

HEAT_THRESHOLD_C = 8.0
FREEZE_MIN_DURATION_MIN = 15
HEAT_MIN_DURATION_MIN = 60


@dataclass(frozen=True)
class Vaccine:
    code: str
    display_name: str
    freeze_sensitive: bool
    freeze_threshold_c: Optional[float]
    aluminium_adsorbed: bool
    cost_per_dose_inr: int
    threshold_note: str
    heat_threshold_c: float = HEAT_THRESHOLD_C

    @property
    def shake_test_applicable(self) -> bool:
        """The WHO Shake Test detects freeze damage in aluminium-adsorbed suspensions only."""
        return self.freeze_sensitive and self.aluminium_adsorbed

    def to_dict(self) -> dict:
        d = asdict(self)
        d["shake_test_applicable"] = self.shake_test_applicable
        return d


_WHO_HEPB = "WHO: HepB vaccine freezes at about -0.5 °C and freezing destroys potency"
_CONSERVATIVE = "WHO gives no single freezing point; CryoGate uses a conservative 0.0 °C"

VACCINES: dict[str, Vaccine] = {
    v.code: v
    for v in [
        Vaccine("OPV", "Oral Polio Vaccine (bOPV)", False, None, False, 18, "Freeze-tolerant (stored frozen in EPI)"),
        Vaccine("BCG", "BCG (lyophilised)", False, None, False, 22, "Freeze-tolerant (lyophilised)"),
        Vaccine("MEASLES_MR", "Measles-Rubella (MR)", False, None, False, 45, "Freeze-tolerant (lyophilised)"),
        Vaccine("IPV", "Inactivated Polio Vaccine (IPV)", True, 0.0, False, 165, "WHO: liquid IPV should not be frozen. " + _CONSERVATIVE),
        Vaccine("PENTAVALENT", "Pentavalent (DTP-HepB-Hib)", True, -0.5, True, 110, _WHO_HEPB + " (HepB component)"),
        Vaccine("HEPB", "Hepatitis B (recombinant)", True, -0.5, True, 65, _WHO_HEPB),
        Vaccine("DPT", "Diphtheria-Pertussis-Tetanus (DPT)", True, 0.0, True, 40, _CONSERVATIVE),
        Vaccine("TT", "Tetanus Toxoid (TT/Td)", True, 0.0, True, 20, _CONSERVATIVE),
        Vaccine("PCV", "Pneumococcal Conjugate (PCV)", True, 0.0, True, 250, _CONSERVATIVE),
    ]
}

VIAL_TYPES = ("MULTI_DOSE", "SINGLE_DOSE_0_5ML")


def get_vaccine(code: str) -> Vaccine:
    try:
        return VACCINES[code.upper()]
    except KeyError as exc:
        raise ValueError(f"Unknown vaccine code: {code}") from exc
