import json

import pytest

from cryogate import disposition as d
from cryogate.gate import LocalCedarGate
from cryogate.thermal import parse_logger_csv
from tests.conftest import PRESETS

GATE = LocalCedarGate()


def load(pid):
    p = PRESETS / pid
    return parse_logger_csv((p / "logger.csv").read_text()), json.loads((p / "manifest.json").read_text())


def assess_all(pid):
    readings, m = load(pid)
    return {l["lot_id"]: d.assess_lot(l, readings, GATE) for l in m["lots"]}


def test_shimla_three_way_split():
    lots = assess_all("shimla-kullu-dec2026")
    assert lots["LOT-OPV-2612A"]["status"] == d.AWAITING_APPROVAL
    assert lots["LOT-IPV-2612B"]["status"] == d.DESTROY
    assert "forbid-non-shakeable-frozen-lot" in lots["LOT-IPV-2612B"]["cedar_preview"]["policies"]
    assert lots["LOT-PENTA-2612C"]["status"] == d.AWAITING_SHAKE
    assert "forbid-frozen-lot-without-passed-shake-test" in lots["LOT-PENTA-2612C"]["cedar_preview"]["policies"]


def test_dehradun_four_way_split():
    lots = assess_all("dehradun-mussoorie-jan2026")
    assert lots["LOT-BCG-2601A"]["status"] == d.AWAITING_APPROVAL
    assert lots["LOT-HEPB-2601B"]["status"] == d.AWAITING_APPROVAL
    assert lots["LOT-DPT-2601C"]["status"] == d.AWAITING_SHAKE
    assert lots["LOT-TT-2601D"]["status"] == d.AWAITING_POOLED


def test_shake_pass_then_pharmacist_release():
    penta = assess_all("shimla-kullu-dec2026")["LOT-PENTA-2612C"]
    passed = d.apply_shake_result(penta, True, "opencv", {"settling_ratio": 0.3}, GATE)
    assert passed["status"] == d.AWAITING_APPROVAL
    released = d.release_lot(passed, "Dr. A. Sharma", GATE)
    assert released["status"] == d.RELEASED
    assert released["approval"]["cedar"]["policies"] == ["permit-shake-verified-lot"]


def test_shake_fail_destroys():
    penta = assess_all("shimla-kullu-dec2026")["LOT-PENTA-2612C"]
    assert d.apply_shake_result(penta, False, "opencv", None, GATE)["status"] == d.DESTROY


def test_cannot_release_without_name_or_from_wrong_state():
    lots = assess_all("shimla-kullu-dec2026")
    with pytest.raises(ValueError):
        d.release_lot(lots["LOT-OPV-2612A"], " ", GATE)
    with pytest.raises(ValueError):
        d.release_lot(lots["LOT-IPV-2612B"], "Dr. A. Sharma", GATE)


def test_ai_agent_is_always_denied():
    for lot in assess_all("shimla-kullu-dec2026").values():
        probe = d.agent_probe(lot, GATE)
        assert probe["decision"] == "DENY"
        assert "forbid-ai-agent-release" in probe["policies"]


def test_totals():
    lots = list(assess_all("shimla-kullu-dec2026").values())
    t = d.shipment_totals(lots)
    assert t["total_doses"] == 2400
    assert t["value_released_inr"] == 0  # nothing counts as saved before a pharmacist signs
    assert t["value_cleared_inr"] == 1200 * 18
    assert t["value_destroyed_inr"] == 400 * 165
    assert t["value_undecided_inr"] == 800 * 110
