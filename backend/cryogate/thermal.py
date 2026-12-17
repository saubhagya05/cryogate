"""Deterministic thermal physics for a data-logger trace. No LLM touches these numbers."""
from __future__ import annotations

import csv
import io
import math
from dataclasses import dataclass, field
from datetime import datetime
from statistics import median
from typing import Callable, Optional

from .registry import FREEZE_MIN_DURATION_MIN, HEAT_MIN_DURATION_MIN, Vaccine

KELVIN = 273.15
DELTA_H_OVER_R = 10000.0  # USP <1079> default activation energy / R, in kelvin


@dataclass
class Reading:
    ts: datetime
    temp_c: float


@dataclass
class Window:
    start: datetime
    end: datetime
    minutes: float
    extreme_c: float

    def to_dict(self) -> dict:
        return {
            "start": self.start.isoformat(),
            "end": self.end.isoformat(),
            "minutes": round(self.minutes, 1),
            "extreme_c": round(self.extreme_c, 2),
        }


@dataclass
class ThermalSummary:
    readings: int
    start: datetime
    end: datetime
    interval_min: float
    min_c: float
    max_c: float
    mean_c: float
    mkt_c: float
    subzero_minutes: float
    longest_subzero: Optional[Window]
    series: list = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            "readings": self.readings,
            "start": self.start.isoformat(),
            "end": self.end.isoformat(),
            "interval_min": round(self.interval_min, 1),
            "min_c": round(self.min_c, 2),
            "max_c": round(self.max_c, 2),
            "mean_c": round(self.mean_c, 2),
            "mkt_c": round(self.mkt_c, 2),
            "subzero_minutes": round(self.subzero_minutes, 1),
            "longest_subzero": self.longest_subzero.to_dict() if self.longest_subzero else None,
        }


class LoggerFormatError(ValueError):
    pass


def parse_logger_csv(text: str) -> list[Reading]:
    """Parse the CryoGate logger CSV: lines starting with '#' are metadata, then
    a header row `timestamp,temperature_c` with ISO 8601 timestamps that carry an offset."""
    lines = [ln for ln in text.splitlines() if ln.strip() and not ln.lstrip().startswith("#")]
    if not lines:
        raise LoggerFormatError("The file has no readings.")
    reader = csv.DictReader(io.StringIO("\n".join(lines)))
    fields = [f.strip().lower() for f in (reader.fieldnames or [])]
    if "timestamp" not in fields or "temperature_c" not in fields:
        raise LoggerFormatError("Expected columns: timestamp,temperature_c")
    out: list[Reading] = []
    for i, row in enumerate(reader, start=2):
        row = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k}
        try:
            ts = datetime.fromisoformat(row["timestamp"])
            temp = float(row["temperature_c"])
        except (ValueError, KeyError) as exc:
            raise LoggerFormatError(f"Row {i} is not valid: {exc}") from exc
        if ts.tzinfo is None:
            raise LoggerFormatError(f"Row {i}: timestamp needs a UTC offset, e.g. +05:30")
        if not -60.0 <= temp <= 60.0:
            raise LoggerFormatError(f"Row {i}: temperature {temp} °C is outside the logger range")
        out.append(Reading(ts, temp))
    if len(out) < 2:
        raise LoggerFormatError("At least two readings are needed.")
    out.sort(key=lambda r: r.ts)
    for a, b in zip(out, out[1:]):
        if a.ts == b.ts:
            raise LoggerFormatError(f"Duplicate timestamp {a.ts.isoformat()}")
    return out


def _intervals_min(readings: list[Reading]) -> list[float]:
    """Each reading stands for the time until the next one; the last uses the median interval."""
    gaps = [(b.ts - a.ts).total_seconds() / 60.0 for a, b in zip(readings, readings[1:])]
    return gaps + [median(gaps)]


def mean_kinetic_temperature(temps_c: list[float]) -> float:
    """USP <1079> MKT with a numerically stable log-sum-exp (equal-interval readings)."""
    xs = [-DELTA_H_OVER_R / (t + KELVIN) for t in temps_c]
    m = max(xs)
    lse = m + math.log(sum(math.exp(x - m) for x in xs))
    mean_log = lse - math.log(len(xs))
    return DELTA_H_OVER_R / (-mean_log) - KELVIN


def windows(readings: list[Reading], predicate: Callable[[float], bool], extreme=min) -> list[Window]:
    """Continuous runs of readings that satisfy predicate, with durations from the readings' intervals."""
    ivs = _intervals_min(readings)
    out: list[Window] = []
    run: list[int] = []
    for i, r in enumerate(readings + [None]):  # sentinel flushes the last run
        if r is not None and predicate(r.temp_c):
            run.append(i)
            continue
        if run:
            first, last = run[0], run[-1]
            minutes = sum(ivs[j] for j in run)
            end = readings[last + 1].ts if last + 1 < len(readings) else readings[last].ts
            out.append(Window(readings[first].ts, end, minutes, extreme(readings[j].temp_c for j in run)))
            run = []
    return out


def summarize(readings: list[Reading]) -> ThermalSummary:
    temps = [r.temp_c for r in readings]
    ivs = _intervals_min(readings)
    subzero = windows(readings, lambda t: t < 0.0)
    return ThermalSummary(
        readings=len(readings),
        start=readings[0].ts,
        end=readings[-1].ts,
        interval_min=median(ivs),
        min_c=min(temps),
        max_c=max(temps),
        mean_c=sum(temps) / len(temps),
        mkt_c=mean_kinetic_temperature(temps),
        subzero_minutes=sum(ivs[i] for i, r in enumerate(readings) if r.temp_c < 0.0),
        longest_subzero=max(subzero, key=lambda w: w.minutes) if subzero else None,
        series=[{"ts": r.ts.isoformat(), "temp_c": r.temp_c} for r in readings],
    )


@dataclass
class BreachResult:
    freeze_breached: bool
    heat_breached: bool
    freeze_window: Optional[Window]
    heat_window: Optional[Window]

    def to_dict(self) -> dict:
        return {
            "freeze_breached": self.freeze_breached,
            "heat_breached": self.heat_breached,
            "freeze_window": self.freeze_window.to_dict() if self.freeze_window else None,
            "heat_window": self.heat_window.to_dict() if self.heat_window else None,
        }


def evaluate_breach(readings: list[Reading], vaccine: Vaccine) -> BreachResult:
    """Freeze breach: freeze-sensitive vaccine at/below its threshold for >= 15 continuous minutes.
    Heat breach: above the heat threshold for >= 60 continuous minutes."""
    freeze_w = None
    if vaccine.freeze_sensitive and vaccine.freeze_threshold_c is not None:
        cold = windows(readings, lambda t: t <= vaccine.freeze_threshold_c)
        long_cold = [w for w in cold if w.minutes >= FREEZE_MIN_DURATION_MIN]
        freeze_w = max(long_cold, key=lambda w: w.minutes) if long_cold else None
    hot = windows(readings, lambda t: t > vaccine.heat_threshold_c, extreme=max)
    long_hot = [w for w in hot if w.minutes >= HEAT_MIN_DURATION_MIN]
    heat_w = max(long_hot, key=lambda w: w.minutes) if long_hot else None
    return BreachResult(freeze_w is not None, heat_w is not None, freeze_w, heat_w)
