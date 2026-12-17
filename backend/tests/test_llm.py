import json

import pytest

from cryogate import llm

FACTS = json.dumps({"thermal": {"min_c": -3.4, "start": "2026-12-06T18:00:00+05:30", "subzero_minutes": 150.0},
                    "route": [{"name": "Kufri", "elevation_m": 2620}],
                    "deterministic_root_cause": "below 0 °C from 02:15 to 04:45, reaching -3.4 °C; air -3.5 °C"})


def _out(**over):
    d = {"root_cause_en": "Below 0 °C for 150 minutes from 02:15 to 04:45, down to −3.4 °C at 2,620 m on 6 Dec.",
         "root_cause_hi": "लॉगर 150 मिनट तक 0 °C से नीचे रहा।",
         "pharmacist_brief_en": ["Run the Shake Test."], "pharmacist_brief_hi": ["शेक टेस्ट करें।"],
         "capa_recommendations": ["Move boxes indoors.", "Condition ice packs.", "Add freeze indicators."]}
    d.update(over)
    return d


def test_numbers_from_facts_pass():
    llm.check_numbers(_out(), FACTS)


def test_invented_number_is_rejected():
    with pytest.raises(ValueError, match="not in the facts"):
        llm.check_numbers(_out(root_cause_en="It reached -7.9 °C."), FACTS)


def test_enrich_uses_model_text_and_labels_provider(monkeypatch):
    monkeypatch.setattr(llm, "_gemini", lambda prompt, facts: (_out(), "gemini-x-flash"))
    monkeypatch.setattr(llm, "_facts", lambda *a: FACTS)
    r = llm.enrich("gemini", {}, [], {}, {"provider": "deterministic", "root_cause_en": "x"})
    assert r["provider"] == "gemini · gemini-x-flash" and r["root_cause_hi"].startswith("लॉगर")


def test_falls_through_to_next_model(monkeypatch):
    calls = []

    def fake(model, prompt, timeout=30):
        calls.append(model)
        if len(calls) == 1:
            raise TimeoutError()
        return json.dumps(_out())

    monkeypatch.setattr(llm, "_gemini_call", fake)
    llm._cache.pop("model", None)
    d, model = llm._gemini("p", FACTS)
    assert calls == list(llm.FALLBACK_MODELS[:2]) and model == llm.FALLBACK_MODELS[1]


def test_all_models_failing_raises(monkeypatch):
    monkeypatch.setattr(llm, "_gemini_call", lambda *a, **k: json.dumps(_out(root_cause_en="It hit -9.9 °C.")))
    llm._cache.pop("model", None)
    with pytest.raises(RuntimeError, match="Gemini unavailable"):
        llm._gemini("p", FACTS)
