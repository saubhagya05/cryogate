"""Step Functions task handlers."""
from __future__ import annotations

import json
import os
import time
from datetime import datetime

import boto3

from cryogate import disposition as d
from cryogate import store
from cryogate.narrative import build_brief
from cryogate.thermal import parse_logger_csv, summarize
from cryogate.weather import correlate, route_weather


def thermal_parse(event, _ctx):
    sid = event["shipment_id"]
    ship = store.get_shipment(sid)
    readings = parse_logger_csv(store.get_text(f"raw/{sid}/logger.csv"))
    summary = summarize(readings)
    store.put_object(f"derived/{sid}/series.json", json.dumps(summary.series), "application/json")
    lots = [d.assess_lot(l, readings) for l in ship["manifest"]["lots"]]
    for l in lots:
        store.put_lot(sid, l)
    probe_lot = next((l for l in lots if l["status"] == d.AWAITING_APPROVAL), lots[0])
    totals = d.shipment_totals(lots)
    store.update_shipment(sid, thermal=summary.to_dict(), totals=totals, status="AWAITING_ACTIONS",
                          agent_probe={"lot_id": probe_lot["lot_id"], **d.agent_probe(probe_lot)})
    return {"shipment_id": sid, "lots": [{"lot_id": l["lot_id"], "status": l["status"]} for l in lots]}


def wait_for_task(event, _ctx):
    """Called with waitForTaskToken: park the token on the lot until a human acts."""
    sid, lot_id, kind = event["shipment_id"], event["lot_id"], event["kind"]
    item = store.get_lot_item(sid, lot_id)
    state = json.loads(item["body"])
    store.put_lot(sid, state, task_token=event["task_token"], token_kind=kind)
    _refresh_totals(sid)
    return {"parked": kind}


def dispatch_reorder(event, _ctx):
    sid, lot_id = event["shipment_id"], event["lot_id"]
    state = json.loads(store.get_lot_item(sid, lot_id)["body"])
    msg = {
        "type": "QUARANTINE_AND_REORDER",
        "shipment_id": sid,
        "lot_id": lot_id,
        "vaccine": state["vaccine"]["display_name"],
        "doses_to_replace": state["doses"],
        "reason": state["reason"],
    }
    resp = boto3.client("sns").publish(
        TopicArn=os.environ["ALERT_TOPIC_ARN"],
        Subject=f"CryoGate: quarantine {lot_id}, replacement requested",
        Message=json.dumps(msg, indent=2),
    )
    state["reorder"] = {"sns_message_id": resp["MessageId"], "doses": state["doses"], "at": int(time.time())}
    store.put_lot(sid, state)
    _refresh_totals(sid)
    return {"sns_message_id": resp["MessageId"]}


def investigate(event, _ctx):
    sid = event["shipment_id"]
    ship = store.get_shipment(sid)
    th = ship["thermal"]
    start, end = datetime.fromisoformat(th["start"]), datetime.fromisoformat(th["end"])
    points = route_weather(ship["manifest"]["route"], start, end)
    w = th.get("longest_subzero")
    corr = correlate(points, datetime.fromisoformat(w["start"]) if w else None,
                     datetime.fromisoformat(w["end"]) if w else None)
    lots = store.get_lots(sid)
    brief = build_brief(ship, lots, corr)
    store.put_object(f"derived/{sid}/weather.json", json.dumps(points), "application/json")
    store.update_shipment(sid, investigator={**brief, "correlation": corr,
                                             "weather_sources": sorted({p["source"] for p in points})})
    return {"provider": brief["provider"]}


def complete(event, _ctx):
    sid = event["shipment_id"]
    _refresh_totals(sid, status="COMPLETE")
    return {"shipment_id": sid, "status": "COMPLETE"}


def _refresh_totals(sid: str, status: str | None = None):
    lots = store.get_lots(sid)
    fields = {"totals": d.shipment_totals(lots)}
    if status:
        fields["status"] = status
    store.update_shipment(sid, **fields)
