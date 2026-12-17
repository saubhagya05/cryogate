"""Build a MODELLED logger trace from two numbers a person can reason about: how cold the box got and for how long.

The night is placed on one of the real routes so the weather lookup (Open-Meteo archive) still uses a real place and
date. Everything downstream (physics engine, Cedar, Step Functions) treats the trace exactly like an uploaded file.
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta

STEP_MIN = 15

# Coldest point of each real night, in IST: the dip is centred here.
NIGHTS = {
    "shimla-kullu-dec2026": "2026-12-07T03:30:00+05:30",
    "dehradun-mussoorie-jan2026": "2026-01-29T02:30:00+05:30",
}


def night_trace(route_id: str, low_c: float, below_min: float) -> list[tuple[datetime, float]]:
    if route_id not in NIGHTS:
        raise ValueError("Unknown route.")
    if not -8.0 <= low_c <= 3.0:
        raise ValueError("Lowest temperature must be between -8 °C and +3 °C.")
    if not 15 <= below_min <= 480:
        raise ValueError("Duration must be between 15 minutes and 8 hours.")

    k = max(1, round(below_min / STEP_MIN))  # readings in the cold window
    centre = datetime.fromisoformat(NIGHTS[route_id])
    dip_start = centre - timedelta(minutes=STEP_MIN * (k // 2))
    ramp_down = [3.1, 2.2, 1.4, 0.6]
    ramp_up = [0.5, 1.4, 2.5, 3.4]
    start = dip_start - timedelta(hours=5)
    end = dip_start + timedelta(minutes=STEP_MIN * k) + timedelta(hours=4)

    rows: list[tuple[datetime, float]] = []
    t, i = start, 0
    cold_end = dip_start + timedelta(minutes=STEP_MIN * k)
    while t <= end:
        before = (dip_start - t) // timedelta(minutes=STEP_MIN)  # steps until the dip starts
        after = (t - cold_end) // timedelta(minutes=STEP_MIN)  # steps since it ended
        if t < dip_start:
            v = ramp_down[-before] if before <= len(ramp_down) else 4.1 + 0.15 * math.sin(i * 1.7)
        elif t < cold_end:
            j = (t - dip_start) // timedelta(minutes=STEP_MIN)
            if j == k // 2:
                v = low_c
            else:
                frac = 1 - abs(j - k // 2) / (k // 2 + 1)
                v = low_c * (0.45 + 0.55 * frac) if low_c < 0 else low_c + 0.3 * (1 - frac)
                if low_c < 0:
                    v = min(v, -0.1)
        else:
            v = ramp_up[after] if after < len(ramp_up) else 4.0 + 0.15 * math.sin(i * 1.3)
        if low_c >= 0:  # a mild night never dips below the chosen lowest point
            v = max(v, low_c)
        rows.append((t, round(v, 1)))
        t += timedelta(minutes=STEP_MIN)
        i += 1
    return rows


def to_csv(rows: list[tuple[datetime, float]], logger_id: str = "LT-BUILDER") -> str:
    lines = ["# CryoGate logger export v1 (MODELLED: built in the console, not from a real truck)",
             f"# logger_id: {logger_id}", "timestamp,temperature_c"]
    lines += [f"{t.isoformat()},{v}" for t, v in rows]
    return "\n".join(lines) + "\n"
