import math
from datetime import datetime, timedelta, timezone

import pytest

from cryogate.registry import get_vaccine
from cryogate.thermal import (
    LoggerFormatError, Reading, evaluate_breach, mean_kinetic_temperature, parse_logger_csv, summarize,
)
from tests.conftest import PRESETS

IST = timezone(timedelta(hours=5, minutes=30))


def series(temps, step=15):
    t0 = datetime(2026, 12, 6, 18, 0, tzinfo=IST)
    return [Reading(t0 + timedelta(minutes=step * i), t) for i, t in enumerate(temps)]


def test_mkt_of_constant_is_that_constant():
    assert mean_kinetic_temperature([5.0] * 10) == pytest.approx(5.0, abs=1e-9)


def test_mkt_is_pulled_up_by_heat():
    temps = [2.0, 2.0, 2.0, 25.0]
    assert mean_kinetic_temperature(temps) > sum(temps) / len(temps)


def test_mkt_matches_direct_formula():
    temps = [3.0, 4.5, 8.2, -1.0]
    direct = 10000.0 / -math.log(sum(math.exp(-10000.0 / (t + 273.15)) for t in temps) / len(temps)) - 273.15
    assert mean_kinetic_temperature(temps) == pytest.approx(direct, abs=1e-9)


def test_parse_rejects_missing_offset():
    with pytest.raises(LoggerFormatError):
        parse_logger_csv("timestamp,temperature_c\n2026-12-06T18:00:00,4.2\n2026-12-06T18:15:00,4.1\n")


def test_parse_rejects_bad_columns():
    with pytest.raises(LoggerFormatError):
        parse_logger_csv("time,temp\n1,2\n")


def test_single_cold_spike_is_not_a_freeze_breach():
    # one 15-minute reading at -2 C is exactly 15 min, the minimum; a 0-length spike would not count
    r = series([4, 4, -2, 4, 4])
    assert evaluate_breach(r, get_vaccine("PENTAVALENT")).freeze_breached is True
    r5 = series([4, 4, -2, 4, 4], step=5)  # 5-minute spike
    assert evaluate_breach(r5, get_vaccine("PENTAVALENT")).freeze_breached is False


def test_freeze_tolerant_never_freeze_breaches():
    r = series([4, -10, -10, -10, 4])
    assert evaluate_breach(r, get_vaccine("OPV")).freeze_breached is False


def test_heat_breach_needs_60_minutes():
    assert evaluate_breach(series([4, 9, 9, 9, 4]), get_vaccine("OPV")).heat_breached is False
    assert evaluate_breach(series([4, 9, 9, 9, 9, 4]), get_vaccine("OPV")).heat_breached is True


def test_shimla_preset_physics():
    r = parse_logger_csv((PRESETS / "shimla-kullu-dec2026" / "logger.csv").read_text())
    s = summarize(r)
    assert s.readings == 65
    assert s.min_c == pytest.approx(-3.4)
    assert s.subzero_minutes == pytest.approx(150)
    assert s.longest_subzero.minutes == pytest.approx(150)


def test_dehradun_preset_stays_above_hepb_freezing_point():
    r = parse_logger_csv((PRESETS / "dehradun-mussoorie-jan2026" / "logger.csv").read_text())
    s = summarize(r)
    assert s.min_c == pytest.approx(-0.3)
    assert evaluate_breach(r, get_vaccine("HEPB")).freeze_breached is False
    assert evaluate_breach(r, get_vaccine("DPT")).freeze_breached is True
