"""Generate the two MODELLED demo logger traces and manifests (not from a real truck)."""
import json
import math
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "data" / "presets"
IST = "+05:30"


def trace(start: str, end: str, keys: list[tuple[str, float]], step_min=15):
    t0, t1 = datetime.fromisoformat(start + IST), datetime.fromisoformat(end + IST)
    kts = [(datetime.fromisoformat(k + IST), v) for k, v in keys]
    out, t, i = [], t0, 0
    while t <= t1:
        for (a, va), (b, vb) in zip(kts, kts[1:]):
            if a <= t <= b:
                v = va + (vb - va) * (t - a).total_seconds() / max((b - a).total_seconds(), 1)
                break
        if abs(v) > 1.0 and all(t != k for k, _ in kts):  # jitter, never near 0 C or on keyframes
            v += 0.08 * math.sin(i * 1.7)
        out.append((t, round(v, 1)))
        t += timedelta(minutes=step_min)
        i += 1
    return out


def write(pid: str, meta: dict, rows):
    d = ROOT / pid
    d.mkdir(parents=True, exist_ok=True)
    lines = [
        "# CryoGate logger export v1 (MODELLED demo trace, not from a real truck)",
        f"# logger_id: {meta['logger_id']}",
        f"# shipment: {meta['shipment_ref']}",
        "timestamp,temperature_c",
    ] + [f"{t.isoformat()},{v}" for t, v in rows]
    (d / "logger.csv").write_text("\n".join(lines) + "\n", encoding="utf-8")
    (d / "manifest.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")


shimla = trace(
    "2026-12-06T18:00", "2026-12-07T10:00",
    [("2026-12-06T18:00", 4.2), ("2026-12-07T01:00", 4.0), ("2026-12-07T02:00", 0.6),
     ("2026-12-07T02:15", -0.2), ("2026-12-07T03:30", -3.4), ("2026-12-07T04:30", -0.3),
     ("2026-12-07T04:45", 0.4), ("2026-12-07T06:00", 3.0), ("2026-12-07T06:30", 3.8),
     ("2026-12-07T10:00", 4.3)],
)
write("shimla-kullu-dec2026", {
    "preset_id": "shimla-kullu-dec2026",
    "title": "Shimla-Kullu overnight freeze",
    "shipment_ref": "HP-CVS-2612-017",
    "logger_id": "LT-DEMO-0417",
    "modelled": True,
    "route": [
        {"name": "Chandigarh Regional Vaccine Store", "lat": 30.7333, "lon": 76.7794, "elevation_m": 321, "role": "origin"},
        {"name": "Kufri ridge halt (near Shimla)", "lat": 31.0977, "lon": 77.2676, "elevation_m": 2620, "role": "hub"},
        {"name": "Kullu District Hospital", "lat": 31.9579, "lon": 77.1095, "elevation_m": 1220, "role": "destination"},
    ],
    "lots": [
        {"lot_id": "LOT-OPV-2612A", "vaccine_code": "OPV", "doses": 1200, "vial_type": "MULTI_DOSE"},
        {"lot_id": "LOT-IPV-2612B", "vaccine_code": "IPV", "doses": 400, "vial_type": "MULTI_DOSE"},
        {"lot_id": "LOT-PENTA-2612C", "vaccine_code": "PENTAVALENT", "doses": 800, "vial_type": "MULTI_DOSE"},
    ],
}, shimla)

dehradun = trace(
    "2026-01-28T20:00", "2026-01-29T09:00",
    [("2026-01-28T20:00", 3.9), ("2026-01-29T00:30", 2.8), ("2026-01-29T01:45", 0.3),
     ("2026-01-29T02:00", -0.1), ("2026-01-29T02:30", -0.3), ("2026-01-29T02:45", -0.1),
     ("2026-01-29T03:00", 0.4), ("2026-01-29T05:00", 3.2), ("2026-01-29T09:00", 4.1)],
)
write("dehradun-mussoorie-jan2026", {
    "preset_id": "dehradun-mussoorie-jan2026",
    "title": "Dehradun-Mussoorie shallow dip",
    "shipment_ref": "UK-DVS-2601-009",
    "logger_id": "LT-DEMO-0109",
    "modelled": True,
    "route": [
        {"name": "Dehradun District Vaccine Store", "lat": 30.3165, "lon": 78.0322, "elevation_m": 640, "role": "origin"},
        {"name": "Mussoorie Hill PHC", "lat": 30.4598, "lon": 78.0644, "elevation_m": 2000, "role": "destination"},
    ],
    "lots": [
        {"lot_id": "LOT-BCG-2601A", "vaccine_code": "BCG", "doses": 600, "vial_type": "MULTI_DOSE"},
        {"lot_id": "LOT-HEPB-2601B", "vaccine_code": "HEPB", "doses": 500, "vial_type": "MULTI_DOSE"},
        {"lot_id": "LOT-DPT-2601C", "vaccine_code": "DPT", "doses": 300, "vial_type": "MULTI_DOSE"},
        {"lot_id": "LOT-TT-2601D", "vaccine_code": "TT", "doses": 200, "vial_type": "SINGLE_DOSE_0_5ML"},
    ],
}, dehradun)
print("presets written")
