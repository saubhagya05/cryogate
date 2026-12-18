"""End-to-end Shake Test check against the deployed API.

Starts the Shimla-Kullu preset twice and sends real phone photos (backend/tests/fixtures/shake):
the first Pentavalent lot gets a just-shaken photo (must stay paused: too early), then a PASS photo
(then pharmacist approval); the second gets a FAIL photo (lot destroyed).
Run from the repo root with the repo .venv: python scripts/shake_e2e.py
"""
import base64
import json
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "backend/tests/fixtures/shake"

API = json.loads((ROOT / "build/outputs.json").read_text())["CryoGate"]["ApiUrl"].rstrip("/")


def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method, headers={"content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def start():
    _, d = call("POST", "/shipments", {"preset_id": "shimla-kullu-dec2026"})
    sid = d["shipment_id"]
    for _ in range(40):
        time.sleep(3)
        _, s = call("GET", f"/shipments/{sid}")
        lot = next((l for l in s["lots"] if "PENTA" in l["lot_id"]), None)
        if lot and lot.get("waiting_for"):
            return sid, lot["lot_id"]
    raise SystemExit(f"{sid}: Penta lot never parked")


def wait_for(sid, lot_id, kind):
    for _ in range(20):
        _, s = call("GET", f"/shipments/{sid}")
        lot = next(l for l in s["lots"] if l["lot_id"] == lot_id)
        if lot.get("waiting_for") == kind or kind is None:
            return s, lot
        time.sleep(2)
    return s, lot


def photo(name):
    return base64.b64encode((FIXTURES / f"{name}.jpg").read_bytes()).decode()


ok = True
# PASS path
sid, lot = start()
code, r = call("POST", f"/shipments/{sid}/lots/{lot}/shake-test", {"image_b64": photo("a-0min")})
print("Too-early photo ->", code, r.get("reading", {}).get("verdict"), "applied", r.get("applied"))
ok &= code == 200 and r.get("applied") is False and r["reading"]["verdict"] == "INCONCLUSIVE_CONTROL_NOT_SETTLED"
code, r = call("POST", f"/shipments/{sid}/lots/{lot}/shake-test", {"image_b64": photo("a-5min")})
print("PASS photo ->", code, r.get("reading", {}).get("verdict"), "applied", r.get("applied"))
ok &= code == 200 and r.get("applied") is True and r["reading"]["verdict"] == "PASS"
s, l = wait_for(sid, lot, "approval")
print("  annotated_url present:", bool((l.get("shake_test") or {}).get("annotated_url")))
code, r = call("POST", f"/shipments/{sid}/lots/{lot}/approve", {"pharmacist_name": "Demo Pharmacist"})
print("  approve ->", code, r.get("status"), (r.get("release_decision") or {}).get("policies") if isinstance(r.get("release_decision"), dict) else "")
ok &= code == 200

# FAIL path
sid2, lot2 = start()
code, r = call("POST", f"/shipments/{sid2}/lots/{lot2}/shake-test", {"image_b64": photo("b-5min")})
print("FAIL photo ->", code, r.get("reading", {}).get("verdict"), "applied", r.get("applied"))
ok &= code == 200 and r["reading"]["verdict"] == "FAIL"
time.sleep(6)
_, s = call("GET", f"/shipments/{sid2}")
print("  lot status:", next(l for l in s["lots"] if l["lot_id"] == lot2)["status"])

code, r = call("POST", f"/shipments/{sid2}/lots/LOT-NOPE/shake-test", {"image_b64": photo("a-5min")})
print("unknown lot ->", code)
print("ALL OK" if ok else "SOMETHING FAILED")
