"""Real historical weather from Open-Meteo (no API key) for each route point."""
from __future__ import annotations

import json
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta

ARCHIVE = "https://archive-api.open-meteo.com/v1/archive"
FORECAST = "https://api.open-meteo.com/v1/forecast"


def _get(url: str, params: dict, timeout: float = 8.0) -> dict:
    q = urllib.parse.urlencode(params)
    req = urllib.request.Request(f"{url}?{q}", headers={"User-Agent": "cryogate-hackathon/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def hourly_temperatures(lat: float, lon: float, start: date, end: date, elevation: float | None = None) -> tuple[list[dict], str]:
    params = {
        "latitude": lat, "longitude": lon, "hourly": "temperature_2m",
        "timezone": "Asia/Kolkata", "start_date": start.isoformat(), "end_date": end.isoformat(),
    }
    if elevation is not None:
        params["elevation"] = elevation  # Open-Meteo corrects the grid cell to the real altitude
    source = "open-meteo-archive"
    try:
        data = _get(ARCHIVE, params)
        temps = data.get("hourly", {}).get("temperature_2m") or []
        if not temps or all(t is None for t in temps):
            raise ValueError("archive empty")
    except Exception:
        source = "open-meteo-forecast-past-days"
        data = _get(FORECAST, {**params})
    h = data.get("hourly", {})
    rows = [{"ts": t, "temp_c": v} for t, v in zip(h.get("time", []), h.get("temperature_2m", [])) if v is not None]
    return rows, source


def route_weather(route: list[dict], start: datetime, end: datetime) -> list[dict]:
    """Ambient hourly temperatures for every route point over the logger window (IST)."""
    out = []
    for p in route:
        try:
            rows, source = hourly_temperatures(p["lat"], p["lon"], start.date(), end.date(), p.get("elevation_m"))
            rows = [r for r in rows if start.replace(tzinfo=None) - timedelta(hours=1)
                    <= datetime.fromisoformat(r["ts"]) <= end.replace(tzinfo=None) + timedelta(hours=1)]
            out.append({**p, "source": source, "hourly": rows,
                        "min_c": min((r["temp_c"] for r in rows), default=None)})
        except Exception as exc:  # weather is advisory; never block the workflow
            out.append({**p, "source": "unavailable", "error": str(exc)[:200], "hourly": [], "min_c": None})
    return out


def correlate(points: list[dict], window_start: datetime | None, window_end: datetime | None) -> dict:
    """Find the route point that was coldest during the logger's sub-zero window."""
    if not window_start:
        return {"matched": None, "note": "No sub-zero window in the logger trace."}
    ws, we = window_start.replace(tzinfo=None), window_end.replace(tzinfo=None)
    best = None
    for p in points:
        during = [r["temp_c"] for r in p["hourly"]
                  if ws - timedelta(hours=1) <= datetime.fromisoformat(r["ts"]) <= we + timedelta(hours=1)]
        if during:
            m = min(during)
            if best is None or m < best["ambient_min_c"]:
                best = {"name": p["name"], "role": p.get("role"), "ambient_min_c": m}
    return {"matched": best}
