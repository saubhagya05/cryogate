from cryogate.narrative import deterministic_brief

SHIP = {"thermal": {"min_c": -3.4, "longest_subzero": {"start": "2026-12-07T02:15:00+05:30",
                                                       "end": "2026-12-07T04:45:00+05:30", "minutes": 150}}}


def test_blames_weather_only_when_air_was_below_zero():
    cold = deterministic_brief(SHIP, [], {"matched": {"name": "Kufri", "ambient_min_c": -3.5}})
    assert "freezing air" in cold["root_cause_en"]
    mild = deterministic_brief(SHIP, [], {"matched": {"name": "Kufri", "ambient_min_c": 0.5}})
    assert "weather alone does not explain" in mild["root_cause_en"]
    assert "freezing air" not in mild["root_cause_en"]


def test_no_weather_is_said_plainly():
    assert "unavailable" in deterministic_brief(SHIP, [], {"matched": None})["root_cause_en"]


def test_brief_has_hindi_for_every_english_line():
    lots = [{"status": "DESTROY", "lot_id": "L1", "vaccine": {"display_name": "IPV"}},
            {"status": "AWAITING_SHAKE_TEST", "lot_id": "L2", "vaccine": {"display_name": "Penta"}}]
    b = deterministic_brief(SHIP, lots, {"matched": None})
    assert len(b["pharmacist_brief_hi"]) == len(b["pharmacist_brief_en"]) == 2
    assert all(any("ऀ" <= ch <= "ॿ" for ch in line) for line in b["pharmacist_brief_hi"])
    assert "°C" in b["root_cause_en"] and "°C" in b["root_cause_hi"]
