from cryogate.report import _inr, build_pdf, sha256


def _ship(status="COMPLETE"):
    return {
        "shipment_id": "SHP-TEST-0001", "title": "Test run", "status": status,
        "manifest": {"route": [{"name": "A", "elevation_m": 300}, {"name": "B", "elevation_m": 2600}]},
        "thermal": {"start": "2026-12-06T18:00:00+05:30", "end": "2026-12-07T10:00:00+05:30", "readings": 65,
                    "interval_min": 15.0, "min_c": -3.4, "max_c": 4.3, "mkt_c": 3.09,
                    "longest_subzero": {"start": "2026-12-07T02:15:00+05:30", "end": "2026-12-07T04:45:00+05:30",
                                        "minutes": 150.0, "extreme_c": -3.4}},
        "totals": {"total_value_inr": 175600, "value_released_inr": 109600, "value_cleared_inr": 0,
                   "value_undecided_inr": 0, "value_destroyed_inr": 66000},
        "agent_probe": {"decision": "DENY", "policies": ["forbid-ai-agent-release"]},
        "investigator": {"root_cause_en": "Cold ridge.", "capa_recommendations": ["Move boxes indoors."]},
        "lots": [{"lot_id": "LOT-IPV", "doses": 400, "min_temp_c": -3.4, "status": "DESTROY", "reason": "Not adsorbed.",
                  "vaccine": {"display_name": "IPV"}, "shake_test": None, "approval": None,
                  "cedar_preview": {"decision": "DENY", "policies": ["forbid-non-shakeable-frozen-lot"]},
                  "reorder": {"sns_message_id": "abc-123-def-456"}}],
    }


def test_pdf_renders_and_hash_is_stable_for_same_input():
    a = build_pdf(_ship(), sha256(b"csv"), generated_at=1797500000)
    b = build_pdf(_ship(), sha256(b"csv"), generated_at=1797500000)
    assert a.startswith(b"%PDF") and len(a) > 2000
    assert sha256(a) == sha256(b)


def test_interim_report_for_open_shipment():
    assert build_pdf(_ship("AWAITING_ACTIONS"), sha256(b"csv"), generated_at=1797500000) != \
        build_pdf(_ship(), sha256(b"csv"), generated_at=1797500000)


def test_indian_grouping():
    assert _inr(175600) == "Rs 1,75,600" and _inr(4000) == "Rs 4,000" and _inr(12345678) == "Rs 1,23,45,678"
