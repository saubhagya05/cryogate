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
