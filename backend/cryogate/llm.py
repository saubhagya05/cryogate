"""Optional LLM enrichment for the investigator brief (Bedrock Nova first, Gemini as backup).
The model receives only facts the deterministic engine already computed."""
from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request

KEYS = ("root_cause_en", "root_cause_hi", "pharmacist_brief_en", "pharmacist_brief_hi", "capa_recommendations")
_cache: dict[str, str] = {}

PROMPT = """You are a cold-chain investigator helping a district vaccine-store pharmacist in India.
You do NOT decide whether vaccines are released; deterministic rules and a pharmacist do that.
Using ONLY the facts below, return JSON with keys:
root_cause_en (2-3 sentences: what happened, where, and the most likely cause),
root_cause_hi (the same in clear, natural Hindi in Devanagari, as a pharmacist in North India would say it),
pharmacist_brief_en (one short action line per lot group, matching each lot's status exactly),
pharmacist_brief_hi (the same lines in natural Hindi in Devanagari; keep vaccine names and lot IDs in English),
capa_recommendations (3 short, specific preventive actions for this route and season).
Write temperatures with one decimal and "°C". Use only numbers that appear in the facts.
Never say a lot is safe or released unless its status says so.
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
    for k in KEYS:
        if k not in d:
            raise ValueError(f"missing {k}")
    return d


_NUM = re.compile(r"(?<![\w.])[-−]?\d+(?:\.\d+)?")


def _numbers(text: str) -> set[str]:
    text = re.sub(r"(?<=\d),(?=\d{3}\b)", "", text)  # 2,620 -> 2620
    return {f"{abs(float(n.replace('−', '-'))):g}" for n in _NUM.findall(text)}


def check_numbers(d: dict, facts: str) -> None:
    """The model may phrase, not compute: every number it writes must already be in the facts."""
    known = _numbers(facts) | {"0", "1", "2", "3", "4", "5", "15", "24", "60", "100"}  # counts and list numbering
    bad = sorted(_numbers(json.dumps({k: d[k] for k in KEYS}, ensure_ascii=False)) - known)
    if bad:
        raise ValueError(f"model introduced numbers not in the facts: {bad[:5]}")


def _bedrock(prompt: str) -> str:
    import boto3

    client = boto3.client("bedrock-runtime")
    resp = client.converse(
        modelId=os.environ.get("BEDROCK_MODEL_ID", "global.amazon.nova-2-lite-v1:0"),
        messages=[{"role": "user", "content": [{"text": prompt}]}],
        inferenceConfig={"maxTokens": 1200, "temperature": 0.2},
    )
    return resp["output"]["message"]["content"][0]["text"]


def _gemini_key() -> str:
    if "key" not in _cache:
        import boto3

        sm = boto3.client("secretsmanager")
        _cache["key"] = sm.get_secret_value(SecretId=os.environ["GEMINI_SECRET_ID"])["SecretString"].strip()
    return _cache["key"]


def _gemini_call(model: str, prompt: str) -> str:
    body = json.dumps({"contents": [{"parts": [{"text": prompt}]}],
                       "generationConfig": {"temperature": 0.2, "responseMimeType": "application/json"}}).encode()
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        data=body, headers={"Content-Type": "application/json", "x-goog-api-key": _gemini_key()})
    with urllib.request.urlopen(req, timeout=40) as r:
        d = json.loads(r.read())
    return d["candidates"][0]["content"]["parts"][0]["text"]


def _latest_flash() -> str:
    """Pick the newest Flash model this key can call, so a retired model name never breaks the demo."""
    req = urllib.request.Request("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200",
                                 headers={"x-goog-api-key": _gemini_key()})
    with urllib.request.urlopen(req, timeout=20) as r:
        models = json.loads(r.read()).get("models", [])
    names = [m["name"].split("/", 1)[1] for m in models
             if "generateContent" in m.get("supportedGenerationMethods", [])
             and re.fullmatch(r"gemini-[\d.]+-flash", m["name"].split("/", 1)[1])]
    if not names:
        raise RuntimeError("no Gemini Flash model available for this key")
    return max(names, key=lambda n: [int(x) for x in re.findall(r"\d+", n)])


def _gemini(prompt: str) -> tuple[str, str]:
    model = _cache.get("model") or os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
    try:
        text = _gemini_call(model, prompt)
    except urllib.error.HTTPError as e:
        if e.code != 404:
            raise
        model = _latest_flash()
        text = _gemini_call(model, prompt)
    _cache["model"] = model
    return text, model


def enrich(provider: str, shipment: dict, lots: list[dict], corr: dict, base: dict) -> dict:
    facts = _facts(shipment, lots, corr, base)
    prompt = PROMPT.format(facts=facts)
    if provider == "bedrock":
        text, label = _bedrock(prompt), f"bedrock · {os.environ.get('BEDROCK_MODEL_ID', 'nova')}"
    else:
        text, model = _gemini(prompt)
        label = f"gemini · {model}"
    d = _parse(text)
    check_numbers(d, facts)
    return {**base, **{k: d[k] for k in KEYS}, "provider": label}
