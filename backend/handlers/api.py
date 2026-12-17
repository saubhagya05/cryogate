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
from botocore.config import Config

from cryogate import disposition as d
from cryogate import store
from cryogate.thermal import LoggerFormatError, parse_logger_csv

PRESETS = Path(__file__).resolve().parents[1] / "presets"
_ID = re.compile(r"^[A-Za-z0-9-]{3,64}$")
_sfn = boto3.client("stepfunctions")
_lambda = boto3.client("lambda")
_REGION = os.environ.get("AWS_REGION", "ap-south-1")
# Regional endpoint + SigV4, so presigned photo URLs validate for a bucket in ap-south-1.
_s3 = boto3.client("s3", region_name=_REGION, endpoint_url=f"https://s3.{_REGION}.amazonaws.com",
                   config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}))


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


def _from_builder(b: dict) -> tuple[dict, str]:
    """A shipment from the console's builder: a real route, the person's own vaccines, and either an uploaded
    logger file or a night shaped by two sliders (lowest temperature, time below 0 °C)."""
    from cryogate.simulate import night_trace, to_csv

    route_id = str(b.get("route_id", ""))
    p = PRESETS / route_id
    if not _ID.match(route_id) or not p.exists():
        raise ValueError("Unknown route.")
    base = json.loads((p / "manifest.json").read_text())
    lots, counts = [], {}
    for l in (b.get("lots") or [])[:8]:
        code = str(l.get("vaccine_code", "")).upper()
        counts[code] = counts.get(code, 0) + 1
        lots.append({"lot_id": f"LOT-{code.replace('_', '')[:6]}-{counts[code]:02d}", "vaccine_code": code,
                     "doses": int(l.get("doses", 0)), "vial_type": str(l.get("vial_type", "MULTI_DOSE"))})
    stops = " to ".join(r["name"].split(" (")[0].split(" ")[0] for r in (base["route"][0], base["route"][-1]))
    if b.get("csv"):
        csv_text = str(b["csv"])
        title, modelled = f"Uploaded logger · {stops}", False
    else:
        low, mins = float(b.get("low_c", -1)), float(b.get("below_min", 60))
        csv_text = to_csv(night_trace(route_id, low, mins))
        title, modelled = f"Your night · {stops} · {low:+.1f} °C".replace("-", "−"), True
    manifest = {"title": title, "route": base["route"], "lots": lots, "modelled": modelled,
                "logger_id": "LT-UPLOAD" if b.get("csv") else "LT-BUILDER"}
    _validate_manifest(manifest)
    return manifest, csv_text


_EVENT_LABEL = {
    "ExecutionStarted": "Workflow started", "ExecutionSucceeded": "Workflow finished",
    "ExecutionFailed": "Workflow failed", "TaskStateEntered": "Step", "ParallelStateEntered": "Run in parallel",
    "MapStateEntered": "One branch per lot", "MapIterationStarted": "Lot branch started",
    "MapIterationSucceeded": "Lot branch finished", "TaskSubmitted": "Paused, waiting for a person",
    "LambdaFunctionScheduled": "Lambda invoked", "LambdaFunctionSucceeded": "Lambda returned",
    "LambdaFunctionFailed": "Lambda failed", "TaskSucceeded": "Resumed",
}


def activity(sid: str) -> dict:
    """The real Step Functions event history for a shipment, trimmed to what a person can follow."""
    ship = store.get_shipment(sid)
    if not ship or not ship.get("execution_arn"):
        raise LookupError("Shipment not found.")
    arn = ship["execution_arn"]
    desc = _sfn.describe_execution(executionArn=arn)
    events = _sfn.get_execution_history(executionArn=arn, maxResults=200, reverseOrder=True,
                                        includeExecutionData=False)["events"]
    out = []
    for e in reversed(events):
        typ = e["type"]
        if typ not in _EVENT_LABEL:
            continue
        detail = ""
        for k in ("stateEnteredEventDetails", "taskSubmittedEventDetails", "taskScheduledEventDetails",
                  "lambdaFunctionScheduledEventDetails"):
            if k in e:
                d = e[k]
                detail = d.get("name") or d.get("resource") or d.get("resourceType") or ""
                if "function:" in detail:
                    detail = detail.split("function:")[-1].split(":")[0]
        if typ == "TaskSubmitted":
            detail = "task token parked in DynamoDB"
        if "mapIterationStartedEventDetails" in e:
            detail = f"#{e['mapIterationStartedEventDetails'].get('index', 0) + 1}"
        out.append({"id": e["id"], "at": e["timestamp"].isoformat(), "type": typ,
                    "label": _EVENT_LABEL[typ], "detail": detail})
    return {"execution_arn": arn, "status": desc["status"], "started_at": desc["startDate"].isoformat(),
            "region": _REGION, "events": out[-60:]}


def create_shipment(body: dict) -> dict:
    if body.get("preset_id"):
        p = PRESETS / body["preset_id"]
        if not _ID.match(body["preset_id"]) or not p.exists():
            raise ValueError("Unknown preset.")
        manifest = json.loads((p / "manifest.json").read_text())
        csv_text = (p / "logger.csv").read_text()
    elif body.get("builder"):
        manifest, csv_text = _from_builder(body["builder"])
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
    for lot in ship["lots"]:
        key = ((lot.get("shake_test") or {}).get("metrics") or {}).get("annotated_key")
        if key:
            lot["shake_test"]["annotated_url"] = _s3.generate_presigned_url(
                "get_object", Params={"Bucket": store.bucket(), "Key": key}, ExpiresIn=3600)
    rep = ship.get("report")
    if rep and os.environ.get("REPORT_BUCKET"):
        rep["url"] = _presign(os.environ["REPORT_BUCKET"], rep["key"], 3600, f"CryoGate-CAPA-{sid}.pdf")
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


def _run_cv(sid: str, lot_id: str, body: dict) -> dict:
    raw = base64.b64decode(str(body["image_b64"]).split(",")[-1], validate=False)
    if not 1_000 <= len(raw) <= 5_000_000:
        raise ValueError("The photo must be between 1 KB and 5 MB.")
    stamp = time.strftime("%H%M%S", time.gmtime())
    image_key = f"raw/{sid}/shake/{lot_id}-{stamp}.jpg"
    store.put_object(image_key, raw, "image/jpeg")
    payload = {"image_key": image_key, "annotated_key": f"derived/{sid}/shake/{lot_id}-{stamp}.png"}
    if isinstance(body.get("boxes"), dict):
        payload["boxes"] = body["boxes"]
    resp = _lambda.invoke(FunctionName=os.environ["SHAKE_CV_FN"], Payload=json.dumps(payload).encode())
    result = json.loads(resp["Payload"].read())
    if resp.get("FunctionError"):
        raise RuntimeError(f"Shake Test reader failed: {result.get('errorMessage', 'unknown error')}")
    if result.get("annotated_key"):
        result["annotated_url"] = _s3.generate_presigned_url(
            "get_object", Params={"Bucket": store.bucket(), "Key": result["annotated_key"]}, ExpiresIn=3600)
    return result


def shake_test(sid: str, lot_id: str, body: dict) -> dict:
    state, token = _lot_with_token(sid, lot_id, "shake")
    if body.get("image_b64"):
        reading = _run_cv(sid, lot_id, body)
        if reading["verdict"] not in ("PASS", "FAIL"):
            return {"lot": state, "reading": reading, "applied": False}  # stays paused; retake the photo
        passed, method = reading["passed"], "opencv"
        metrics = {k: v for k, v in reading.items() if k != "annotated_url"}  # presigned URLs expire; keep the key
    elif state["status"] == d.AWAITING_POOLED:
        verdict = str(body.get("verdict", "")).upper()
        if verdict not in ("PASS", "FAIL"):
            raise ValueError("verdict must be PASS or FAIL.")
        passed, method, metrics, reading = verdict == "PASS", "manual-pooled", {"recorded_by": "pharmacist"}, None
    else:
        raise ValueError("Upload a photo of the control and test vials for an in-vial Shake Test.")
    state = d.apply_shake_result(state, passed, method, metrics)
    store.put_lot(sid, state)
    _sfn.send_task_success(taskToken=token, output=json.dumps({"status": state["status"]}))
    return {"lot": state, "reading": reading, "applied": True}


def approve(sid: str, lot_id: str, body: dict) -> dict:
    state, token = _lot_with_token(sid, lot_id, "approval")
    state = d.release_lot(state, body.get("pharmacist_name", ""))
    store.put_lot(sid, state)
    # Money follows decisions: move this lot into "released" now, not when the whole shipment finishes.
    store.update_shipment(sid, totals=d.shipment_totals(store.get_lots(sid)))
    _sfn.send_task_success(taskToken=token, output=json.dumps({"status": state["status"]}))
    return state


def _presign(bucket: str, key: str, expires: int = 3600, filename: str | None = None) -> str:
    params = {"Bucket": bucket, "Key": key}
    if filename:
        params["ResponseContentDisposition"] = f'inline; filename="{filename}"'
    return _s3.generate_presigned_url("get_object", Params=params, ExpiresIn=expires)


def make_report(sid: str) -> dict:
    """Render the CAPA PDF, store it write-once under S3 Object Lock and record its hash on the shipment."""
    from cryogate.report import build_pdf, sha256

    ship = get_shipment(sid)
    if not ship:
        raise LookupError("Shipment not found.")
    if not ship.get("thermal"):
        raise ValueError("The shipment is still being analysed.")
    logger_hash = sha256(store.get_text(f"raw/{sid}/logger.csv").encode())
    now = time.time()
    pdf = build_pdf(ship, logger_hash, now)
    digest = sha256(pdf)
    bucket = os.environ["REPORT_BUCKET"]
    key = f"reports/{sid}/capa-{time.strftime('%Y%m%dT%H%M%SZ', time.gmtime(now))}.pdf"
    put = _s3.put_object(Bucket=bucket, Key=key, Body=pdf, ContentType="application/pdf",
                         ChecksumAlgorithm="SHA256", Metadata={"sha256": digest, "logger-sha256": logger_hash})
    head = _s3.head_object(Bucket=bucket, Key=key)
    record = {"key": key, "sha256": digest, "logger_sha256": logger_hash, "version_id": put.get("VersionId"),
              "lock_mode": head.get("ObjectLockMode"),
              "retain_until": head["ObjectLockRetainUntilDate"].isoformat() if head.get("ObjectLockRetainUntilDate") else None,
              "generated_at": int(now), "final": ship.get("status") == "COMPLETE", "bytes": len(pdf)}
    store.update_shipment(sid, report=record)
    return {**record, "url": _presign(bucket, key, 900, f"CryoGate-CAPA-{sid}.pdf")}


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
        if method == "POST" and parts == ["warm"]:
            # Fire-and-forget: start a Shake Test container so the real reading skips the cold start.
            _lambda.invoke(FunctionName=os.environ["SHAKE_CV_FN"], InvocationType="Event", Payload=b'{"warm": true}')
            return _resp(202, {"warming": True})
        if method == "GET" and parts == ["policies"]:
            from cryogate.cedar.policies import POLICIES
            return _resp(200, [{"id": pid, "text": text.strip()} for pid, text in POLICIES])
        if parts[:1] == ["shipments"]:
            if method == "POST" and len(parts) == 1:
                return _resp(201, create_shipment(_body(event)))
            if method == "GET" and len(parts) == 1:
                return _resp(200, store.list_shipments())
            if len(parts) >= 2 and not _ID.match(parts[1]):
                return _resp(400, {"error": "Bad shipment id."})
            if method == "POST" and len(parts) == 3 and parts[2] == "report":
                return _resp(201, make_report(parts[1]))
            if method == "GET" and len(parts) == 3 and parts[2] == "activity":
                return _resp(200, activity(parts[1]))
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
    except RuntimeError as exc:
        return _resp(502, {"error": str(exc)})
