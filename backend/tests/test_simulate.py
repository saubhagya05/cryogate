import pytest

from cryogate import thermal
from cryogate.simulate import night_trace, to_csv


@pytest.mark.parametrize("low,mins", [(-0.4, 60), (-0.6, 60), (-3.4, 150), (-2.0, 15), (-6.0, 480)])
def test_slider_night_matches_the_sliders(low, mins):
    readings = thermal.parse_logger_csv(to_csv(night_trace("shimla-kullu-dec2026", low, mins)))
    w = thermal.summarize(readings).longest_subzero
    assert w.minutes == mins and w.extreme_c == low


def test_mild_night_has_no_freeze():
    readings = thermal.parse_logger_csv(to_csv(night_trace("dehradun-mussoorie-jan2026", 1.0, 60)))
    assert thermal.summarize(readings).longest_subzero is None
    assert min(r.temp_c for r in readings) == 1.0


def test_rejects_out_of_range():
    with pytest.raises(ValueError):
        night_trace("shimla-kullu-dec2026", -20, 60)
    with pytest.raises(ValueError):
        night_trace("nowhere", -1, 60)
