"""Optional LLM enrichment for the investigator brief (Bedrock Nova first, Gemini as backup).
The model receives only facts the deterministic engine already computed."""
from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.request

KEYS = ("root_cause_en", "root_cause_hi", "pharmacist_brief_en", "pharmacist_brief_hi", "capa_recommendations")
_cache: dict[str, str] = {}

PROMPT = """You are a cold-chain investigator helping a district vaccine-store pharmacist in India.
You do NOT decide whether vaccines are released; deterministic rules and a pharmacist do that.
Using ONLY the facts below, return JSON with keys:
root_cause_en: 2-3 plain sentences: what happened, where on the route, and the most likely cause.
root_cause_hi: the same in clear, natural Hindi (Devanagari), as a pharmacist in North India would say it.
pharmacist_brief_en: exactly one line per lot, in the lots' order: "<vaccine> (<lot>): <action>". Use the lot's
  "action" text in plain words; you may add a short reason. Never write status codes such as AWAITING_SHAKE_TEST.
pharmacist_brief_hi: the same lines in natural Hindi, same count and order; keep vaccine names and lot IDs in English.
capa_recommendations: 3 short, specific preventive actions for this route and season.
Write temperatures with one decimal and "°C". Use only numbers that appear in the facts.
Never say a lot is safe or released unless its action says so.
FACTS:
{facts}"""


ACTION = {
    "AWAITING_PHARMACIST_APPROVAL": "safe to use once the pharmacist signs off",
    "AWAITING_SHAKE_TEST": "run the WHO Shake Test against a frozen control before any use",
    "AWAITING_POOLED_SHAKE_TEST": "run a pooled Shake Test (single-dose vials) before any use",
    "QUARANTINE_HEAT_REVIEW": "hold for a heat-stability review",
    "DESTROY": "quarantine and destroy; a replacement has been requested",
    "RELEASED": "released by the pharmacist",
    "RELEASE_BLOCKED": "release blocked by policy",
}


def _facts(shipment: dict, lots: list[dict], corr: dict, base: dict) -> str:
    return json.dumps({
        "route": [p["name"] for p in shipment["manifest"]["route"]],
        "thermal": shipment["thermal"],
        "matched_ambient": corr.get("matched"),
        "lots": [{"lot": l["lot_id"], "vaccine": l["vaccine"]["display_name"],
                  "action": ACTION.get(l["status"], l["status"]), "reason": l["reason"]} for l in lots],
        "deterministic_root_cause": base["root_cause_en"],
    }, indent=1, ensure_ascii=False)


def _parse(text: str) -> dict:
    s, e = text.find("{"), text.rfind("}")
    d = json.loads(text[s:e + 1])
    for k in KEYS:
        if k not in d:
            raise ValueError(f"missing {k}")
    en, hi = d["pharmacist_brief_en"], d["pharmacist_brief_hi"]
    if not (1 <= len(en) <= 10) or len(hi) != len(en) or len(set(hi)) != len(hi):
        raise ValueError("Hindi brief does not match the English brief line for line")
    if not 2 <= len(d["capa_recommendations"]) <= 5:
        raise ValueError("expected 2-5 CAPA recommendations")
    if re.search(r"\b(AWAITING|QUARANTINE|RELEASE_BLOCKED)_?[A-Z_]*\b", json.dumps(d)):
        raise ValueError("status codes leaked into the brief")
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


_STR = {"type": "STRING"}
_LIST = {"type": "ARRAY", "items": _STR}
SCHEMA = {"type": "OBJECT", "required": list(KEYS), "properties": {
    "root_cause_en": _STR, "root_cause_hi": _STR, "pharmacist_brief_en": _LIST,
    "pharmacist_brief_hi": _LIST, "capa_recommendations": _LIST}}

# Fast models first: the brief must land while the pharmacist is still looking at the screen.
FALLBACK_MODELS = ("gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash", "gemini-flash-latest")


def _gemini_call(model: str, prompt: str, timeout: float = 30) -> str:
    body = json.dumps({"contents": [{"parts": [{"text": prompt}]}],
                       "generationConfig": {"temperature": 0.2, "maxOutputTokens": 2048,
                                            "responseMimeType": "application/json", "responseSchema": SCHEMA}}).encode()
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        data=body, headers={"Content-Type": "application/json", "x-goog-api-key": _gemini_key()})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        d = json.loads(r.read())
    return "".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"] if not p.get("thought"))


def _gemini(prompt: str, facts: str, budget_s: float = 110) -> tuple[dict, str]:
    """Try fast models in turn until one returns a valid, number-faithful brief within the budget."""
    deadline = time.monotonic() + budget_s
    first = os.environ.get("GEMINI_MODEL")
    models = list(dict.fromkeys(([first] if first else []) + ([_cache["model"]] if "model" in _cache else [])
                                + list(FALLBACK_MODELS)))
    errors, key_refreshed = [], False
    for model in models:
        left = deadline - time.monotonic()
        if left < 5:
            break
        try:
            d = _parse(_gemini_call(model, prompt, timeout=min(30, left)))
            check_numbers(d, facts)
            _cache["model"] = model
            return d, model
        except urllib.error.HTTPError as e:
            if e.code in (400, 401, 403) and not key_refreshed:  # the key may have been rotated since caching
                _cache.pop("key", None)
                key_refreshed = True
            elif e.code in (429, 503) and deadline - time.monotonic() > 15:  # overloaded: one short retry
                time.sleep(2)
                try:
                    d = _parse(_gemini_call(model, prompt, timeout=min(30, deadline - time.monotonic())))
                    check_numbers(d, facts)
                    _cache["model"] = model
                    return d, model
                except Exception as e2:  # noqa: BLE001 - any failure moves on to the next model
                    errors.append(f"{model}:{getattr(e2, 'code', type(e2).__name__)}")
                    continue
            errors.append(f"{model}:{e.code}")
        except (TimeoutError, urllib.error.URLError, ValueError, KeyError, IndexError) as e:
            errors.append(f"{model}:{type(e).__name__}")
    raise RuntimeError("Gemini unavailable (" + ", ".join(errors) + ")")


PROMPT_VERSION = "2"


def _cache_key(provider: str, facts: str) -> str:
    import hashlib

    return hashlib.sha256(f"{PROMPT_VERSION}|{provider}|{facts}".encode()).hexdigest()


def _cached(key: str) -> dict | None:
    if not os.environ.get("DATA_BUCKET"):
        return None
    try:
        from . import store

        return json.loads(store.get_text(f"ai-cache/{key}.json"))
    except Exception:  # noqa: BLE001 - a miss or any storage error just means "call the model"
        return None


def _remember(key: str, value: dict) -> None:
    if os.environ.get("DATA_BUCKET"):
        try:
            from . import store

            store.put_object(f"ai-cache/{key}.json", json.dumps(value, ensure_ascii=False), "application/json")
        except Exception:  # noqa: BLE001
            pass


def enrich(provider: str, shipment: dict, lots: list[dict], corr: dict, base: dict) -> dict:
    """Ask the model to phrase the engine's facts. Identical facts reuse the last verified answer, which keeps
    repeated demo runs instant and stops a public URL from spending the model quota."""
    facts = _facts(shipment, lots, corr, base)
    key = _cache_key(provider, facts)
    hit = _cached(key)
    if hit:
        return {**base, **{k: hit[k] for k in KEYS}, "provider": f"{hit['provider']} · cached"}
    prompt = PROMPT.format(facts=facts)
    if provider == "bedrock":
        text, label = _bedrock(prompt), f"bedrock · {os.environ.get('BEDROCK_MODEL_ID', 'nova')}"
        d = _parse(text)
        check_numbers(d, facts)
    else:
        d, model = _gemini(prompt, facts)
        label = f"gemini · {model}"
    _remember(key, {**{k: d[k] for k in KEYS}, "provider": label})
    return {**base, **{k: d[k] for k in KEYS}, "provider": label}
