"""DynamoDB + S3 persistence. Item bodies are stored as JSON strings to keep floats exact."""
from __future__ import annotations

import json
import os
import time

import boto3

_ddb = boto3.resource("dynamodb")
_s3 = boto3.client("s3")


def _shipments():
    return _ddb.Table(os.environ["SHIPMENTS_TABLE"])


def _lots():
    return _ddb.Table(os.environ["LOTS_TABLE"])


def bucket() -> str:
    return os.environ["DATA_BUCKET"]


def put_shipment(sid: str, data: dict) -> None:
    _shipments().put_item(Item={
        "shipment_id": sid,
        "created_at": data.get("created_at") or int(time.time()),
        "status": data.get("status", "PROCESSING"),
        "body": json.dumps(data),
    })


def get_shipment(sid: str) -> dict | None:
    item = _shipments().get_item(Key={"shipment_id": sid}).get("Item")
    return json.loads(item["body"]) if item else None


def update_shipment(sid: str, **fields) -> dict:
    data = get_shipment(sid) or {"shipment_id": sid}
    data.update(fields)
    put_shipment(sid, data)
    return data


def list_shipments(limit: int = 25) -> list[dict]:
    items = _shipments().scan(Limit=200, ProjectionExpression="shipment_id, created_at, #s, body",
                              ExpressionAttributeNames={"#s": "status"}).get("Items", [])
    items.sort(key=lambda i: int(i.get("created_at", 0)), reverse=True)
    out = []
    for i in items[:limit]:
        b = json.loads(i["body"])
        out.append({k: b.get(k) for k in ("shipment_id", "created_at", "title", "preset_id", "status", "totals")})
    return out


def put_lot(sid: str, state: dict, task_token: str | None = None, token_kind: str | None = None) -> None:
    item = {"shipment_id": sid, "lot_id": state["lot_id"], "status": state["status"], "body": json.dumps(state)}
    if task_token:
        item["task_token"] = task_token
        item["token_kind"] = token_kind
    _lots().put_item(Item=item)


def get_lot_item(sid: str, lot_id: str) -> dict | None:
    return _lots().get_item(Key={"shipment_id": sid, "lot_id": lot_id}).get("Item")


def get_lots(sid: str) -> list[dict]:
    from boto3.dynamodb.conditions import Key

    items = _lots().query(KeyConditionExpression=Key("shipment_id").eq(sid)).get("Items", [])
    out = []
    for i in items:
        b = json.loads(i["body"])
        b["waiting_for"] = i.get("token_kind") if i.get("task_token") else None
        out.append(b)
    return sorted(out, key=lambda l: l["lot_id"])


def put_object(key: str, body: bytes | str, content_type: str) -> None:
    _s3.put_object(Bucket=bucket(), Key=key, Body=body, ContentType=content_type)


def get_text(key: str) -> str:
    return _s3.get_object(Bucket=bucket(), Key=key)["Body"].read().decode("utf-8")
