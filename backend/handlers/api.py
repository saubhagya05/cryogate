"""HTTP API (API Gateway HTTP API, payload v2)."""
from __future__ import annotations

import base64
import json
import os
import re
import secrets
import time
from pathlib import Path

import boto3

from cryogate import disposition as d
from cryogate import store
from cryogate.thermal import LoggerFormatError, parse_logger_csv

PRESETS = Path(__file__).resolve().parents[1] / "presets"
_ID = re.compile(r"^[A-Za-z0-9-]{3,64}$")
_sfn = boto3.client("stepfunctions")


def _resp(status: int, body) -> dict:
    return {"statusCode": status, "headers": {"content-type": "application/json"}, "body": json.dumps(body)}


def _body(event) -> dict:
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode("utf-8")
    if len(raw) > 6_000_000:
        raise ValueError("Request too large.")
    return json.loads(raw)


def _presets() -> list[dict]:
    out = []
    for p in sorted(PRESETS.iterdir()):
        if (p / "manifest.json").exists():
            m = json.loads((p / "manifest.json").read_text())
            out.append({"preset_id": m["preset_id"], "title": m["title"], "route": m["route"],
                        "lots": m["lots"], "modelled": m.get("modelled", True)})
    return out


def _validate_manifest(m: dict) -> None:
    from cryogate.registry import VIAL_TYPES, get_vaccine

    if not isinstance(m.get("lots"), list) or not 1 <= len(m["lots"]) <= 12:
        raise ValueError("The manifest needs 1 to 12 lots.")
    if not isinstance(m.get("route"), list) or not 1 <= len(m["route"]) <= 6:
        raise ValueError("The manifest needs 1 to 6 route points.")
    for p in m["route"]:
        float(p["lat"]), float(p["lon"]), str(p["name"])[:80]
    seen = set()
    for l in m["lots"]:
        if not _ID.match(str(l.get("lot_id", ""))) or l["lot_id"] in seen:
            raise ValueError(f"Bad or duplicate lot id: {l.get('lot_id')}")
        seen.add(l["lot_id"])
        get_vaccine(l["vaccine_code"])
        if not 1 <= int(l["doses"]) <= 1_000_000:
            raise ValueError("Doses must be between 1 and 1,000,000.")
        if l.get("vial_type", "MULTI_DOSE") not in VIAL_TYPES:
            raise ValueError(f"Vial type must be one of {VIAL_TYPES}.")


def create_shipment(body: dict) -> dict:
    if body.get("preset_id"):
        p = PRESETS / body["preset_id"]
        if not _ID.match(body["preset_id"]) or not p.exists():
            raise ValueError("Unknown preset.")
        manifest = json.loads((p / "manifest.json").read_text())
        csv_text = (p / "logger.csv").read_text()
    else:
        manifest, csv_text = body.get("manifest") or {}, body.get("csv") or ""
        manifest.setdefault("title", "Uploaded shipment")
        manifest["modelled"] = False
        _validate_manifest(manifest)
    parse_logger_csv(csv_text)  # fail fast with a clear message
    sid = f"SHP-{time.strftime('%y%m%d-%H%M%S', time.gmtime())}-{secrets.token_hex(2)}"
    store.put_object(f"raw/{sid}/logger.csv", csv_text, "text/csv")
    store.put_shipment(sid, {"shipment_id": sid, "created_at": int(time.time()), "status": "PROCESSING",
                             "title": manifest.get("title"), "preset_id": body.get("preset_id"),
                             "manifest": manifest})
    ex = _sfn.start_execution(stateMachineArn=os.environ["STATE_MACHINE_ARN"], name=sid,
                              input=json.dumps({"shipment_id": sid}))
    store.update_shipment(sid, execution_arn=ex["executionArn"])
    return {"shipment_id": sid, "execution_arn": ex["executionArn"]}


def get_shipment(sid: str) -> dict | None:
    ship = store.get_shipment(sid)
    if not ship:
        return None
    ship["lots"] = store.get_lots(sid)
    for name in ("series", "weather"):
        try:
            ship[name] = json.loads(store.get_text(f"derived/{sid}/{name}.json"))
        except Exception:
            ship[name] = None
    return ship


def _lot_with_token(sid: str, lot_id: str, kind: str):
    item = store.get_lot_item(sid, lot_id)
    if not item:
        raise LookupError("Lot not found.")
    state = json.loads(item["body"])
    if item.get("token_kind") != kind or not item.get("task_token"):
        raise ValueError(f"This lot is not waiting for {kind} (status {state['status']}).")
    return state, item["task_token"]


def shake_test(sid: str, lot_id: str, body: dict) -> dict:
    state, token = _lot_with_token(sid, lot_id, "shake")
    verdict = str(body.get("verdict", "")).upper()
    if verdict not in ("PASS", "FAIL"):
        raise ValueError("verdict must be PASS or FAIL.")
    method = "manual-pooled" if state["status"] == d.AWAITING_POOLED else body.get("method", "manual")
    state = d.apply_shake_result(state, verdict == "PASS", method, body.get("metrics"))
    store.put_lot(sid, state)
    _sfn.send_task_success(taskToken=token, output=json.dumps({"status": state["status"]}))
    return state


def approve(sid: str, lot_id: str, body: dict) -> dict:
    state, token = _lot_with_token(sid, lot_id, "approval")
    state = d.release_lot(state, body.get("pharmacist_name", ""))
    store.put_lot(sid, state)
    _sfn.send_task_success(taskToken=token, output=json.dumps({"status": state["status"]}))
    return state


def handler(event, _ctx):
    method = event["requestContext"]["http"]["method"]
    path = event.get("rawPath", "/")
    parts = [p for p in path.split("/") if p]
    try:
        if method == "GET" and parts == ["health"]:
            return _resp(200, {"ok": True, "cedar_backend": os.environ.get("CEDAR_BACKEND", "local"),
                               "ai_provider": os.environ.get("AI_PROVIDER", "none")})
        if method == "GET" and parts == ["presets"]:
            return _resp(200, _presets())
        if parts[:1] == ["shipments"]:
            if method == "POST" and len(parts) == 1:
                return _resp(201, create_shipment(_body(event)))
            if method == "GET" and len(parts) == 1:
                return _resp(200, store.list_shipments())
            if len(parts) >= 2 and not _ID.match(parts[1]):
                return _resp(400, {"error": "Bad shipment id."})
            if method == "GET" and len(parts) == 2:
                ship = get_shipment(parts[1])
                return _resp(200, ship) if ship else _resp(404, {"error": "Shipment not found."})
            if method == "POST" and len(parts) == 5 and parts[2] == "lots" and _ID.match(parts[3]):
                if parts[4] == "shake-test":
                    return _resp(200, shake_test(parts[1], parts[3], _body(event)))
                if parts[4] == "approve":
                    return _resp(200, approve(parts[1], parts[3], _body(event)))
        return _resp(404, {"error": "Not found."})
    except LookupError as exc:
        return _resp(404, {"error": str(exc)})
    except (ValueError, LoggerFormatError, json.JSONDecodeError, KeyError, TypeError) as exc:
        return _resp(400, {"error": str(exc)})
