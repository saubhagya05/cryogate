"""Optional LLM enrichment for the investigator brief (Bedrock Nova first, Gemini as backup).
The model receives only facts the deterministic engine already computed."""
from __future__ import annotations

import json
import os
import urllib.request

PROMPT = """You are a cold-chain investigator helping a district vaccine-store pharmacist in India.
You do NOT decide whether vaccines are released; deterministic rules and a pharmacist do that.
Using ONLY the facts below, return JSON with keys:
root_cause_en (2-3 sentences), pharmacist_brief_en (3 short bullet strings),
pharmacist_brief_hi (the same 3 bullets in clear, natural Hindi in Devanagari),
capa_recommendations (3 short preventive actions).
Never invent numbers. Never say a lot is safe unless its status says so.
FACTS:
{facts}"""


def _facts(shipment: dict, lots: list[dict], corr: dict, base: dict) -> str:
    return json.dumps({
        "route": [p["name"] for p in shipment["manifest"]["route"]],
        "thermal": shipment["thermal"],
        "matched_ambient": corr.get("matched"),
        "lots": [{"lot": l["lot_id"], "vaccine": l["vaccine"]["display_name"], "status": l["status"],
                  "reason": l["reason"]} for l in lots],
        "deterministic_root_cause": base["root_cause_en"],
    }, indent=1)


def _parse(text: str) -> dict:
    s, e = text.find("{"), text.rfind("}")
    d = json.loads(text[s:e + 1])
    for k in ("root_cause_en", "pharmacist_brief_en", "pharmacist_brief_hi", "capa_recommendations"):
        if k not in d:
            raise ValueError(f"missing {k}")
    return d


def _bedrock(prompt: str) -> str:
    import boto3

    client = boto3.client("bedrock-runtime")
    resp = client.converse(
        modelId=os.environ.get("BEDROCK_MODEL_ID", "global.amazon.nova-2-lite-v1:0"),
        messages=[{"role": "user", "content": [{"text": prompt}]}],
        inferenceConfig={"maxTokens": 1200, "temperature": 0.2},
    )
    return resp["output"]["message"]["content"][0]["text"]


def _gemini(prompt: str) -> str:
    import boto3

    key = boto3.client("secretsmanager").get_secret_value(SecretId=os.environ["GEMINI_SECRET_ID"])["SecretString"]
    model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
    body = json.dumps({"contents": [{"parts": [{"text": prompt}]}],
                       "generationConfig": {"temperature": 0.2, "responseMimeType": "application/json"}}).encode()
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        data=body, headers={"Content-Type": "application/json", "x-goog-api-key": key.strip()})
    with urllib.request.urlopen(req, timeout=40) as r:
        d = json.loads(r.read())
    return d["candidates"][0]["content"]["parts"][0]["text"]


def enrich(provider: str, shipment: dict, lots: list[dict], corr: dict, base: dict) -> dict:
    prompt = PROMPT.format(facts=_facts(shipment, lots, corr, base))
    text = _bedrock(prompt) if provider == "bedrock" else _gemini(prompt)
    d = _parse(text)
    return {**base, **{k: d[k] for k in ("root_cause_en", "pharmacist_brief_en", "pharmacist_brief_hi",
                                          "capa_recommendations")}, "provider": provider}
