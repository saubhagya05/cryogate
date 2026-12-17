"""The Cedar gate: the only code path that may authorize ReleaseLot.

Backend "avp" calls Amazon Verified Permissions (policy store from CEDAR_POLICY_STORE_ID,
policy-id -> name map from CEDAR_POLICY_NAMES as JSON). Backend "local" evaluates the
same policies with the open-source Cedar engine. Either way the decision and the
determining policy names are returned for the audit trail."""
from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path

from .cedar.policies import POLICIES

AGENT_ID = "StrandsInvestigatorAgent"
ENGINE_ID = "DeterministicEngine"
_SCHEMA_PATH = Path(__file__).parent / "cedar" / "schema.json"


@dataclass
class LotFacts:
    lot_id: str
    vaccine_code: str
    freeze_sensitive: bool
    shake_test_applicable: bool
    single_dose: bool


@dataclass
class ReleaseContext:
    freeze_breached: bool
    heat_breached: bool
    min_temp_c: float
    shake_test_completed: bool = False
    shake_test_passed: bool = False
    pharmacist_approved: bool = False

    def to_cedar(self) -> dict:
        return {
            "freezeBreached": self.freeze_breached,
            "heatBreached": self.heat_breached,
            "minTempCentiC": int(round(self.min_temp_c * 100)),
            "shakeTestCompleted": self.shake_test_completed,
            "shakeTestPassed": self.shake_test_passed,
            "pharmacistApproved": self.pharmacist_approved,
        }


@dataclass
class GateDecision:
    decision: str  # "ALLOW" or "DENY"
    policies: list[str] = field(default_factory=list)
    backend: str = "local"
    principal: str = ""
    errors: list[str] = field(default_factory=list)

    @property
    def allowed(self) -> bool:
        return self.decision == "ALLOW"

    def to_dict(self) -> dict:
        return {
            "decision": self.decision,
            "policies": self.policies,
            "backend": self.backend,
            "principal": self.principal,
            "errors": self.errors,
        }


def _lot_attrs(lot: LotFacts) -> dict:
    return {
        "vaccineCode": lot.vaccine_code,
        "freezeSensitive": lot.freeze_sensitive,
        "shakeTestApplicable": lot.shake_test_applicable,
        "singleDose": lot.single_dose,
    }


class LocalCedarGate:
    backend = "local-cedar"

    def __init__(self) -> None:
        import cedarpy  # imported lazily so the AVP path has no native dependency

        self._cedarpy = cedarpy
        self._policy_text = "\n".join(text for _, text in POLICIES)
        self._names = {f"policy{i}": name for i, (name, _) in enumerate(POLICIES)}
        self._schema = _SCHEMA_PATH.read_text(encoding="utf-8")

    def authorize(self, actor_id: str, actor_type: str, lot: LotFacts, ctx: ReleaseContext) -> GateDecision:
        entities = [
            {"uid": {"type": "CryoGate::Actor", "id": actor_id}, "attrs": {"actorType": actor_type}, "parents": []},
            {"uid": {"type": "CryoGate::VaccineLot", "id": lot.lot_id}, "attrs": _lot_attrs(lot), "parents": []},
        ]
        request = {
            "principal": f'CryoGate::Actor::"{actor_id}"',
            "action": 'CryoGate::Action::"ReleaseLot"',
            "resource": f'CryoGate::VaccineLot::"{lot.lot_id}"',
            "context": ctx.to_cedar(),
        }
        res = self._cedarpy.is_authorized(request, self._policy_text, entities, schema=self._schema)
        decision = "ALLOW" if res.allowed else "DENY"
        reasons = [self._names.get(r, r) for r in res.diagnostics.reasons]
        errors = [str(e) for e in res.diagnostics.errors]
        return GateDecision(decision, sorted(reasons), self.backend, f"{actor_type}:{actor_id}", errors)


class AvpGate:
    backend = "amazon-verified-permissions"

    def __init__(self, policy_store_id: str, policy_names: dict[str, str], client=None) -> None:
        import boto3

        self._client = client or boto3.client("verifiedpermissions")
        self._store = policy_store_id
        self._names = policy_names

    @staticmethod
    def _attr(v):
        if isinstance(v, bool):
            return {"boolean": v}
        if isinstance(v, int):
            return {"long": v}
        return {"string": str(v)}

    def authorize(self, actor_id: str, actor_type: str, lot: LotFacts, ctx: ReleaseContext) -> GateDecision:
        entities = {
            "entityList": [
                {
                    "identifier": {"entityType": "CryoGate::Actor", "entityId": actor_id},
                    "attributes": {"actorType": self._attr(actor_type)},
                },
                {
                    "identifier": {"entityType": "CryoGate::VaccineLot", "entityId": lot.lot_id},
                    "attributes": {k: self._attr(v) for k, v in _lot_attrs(lot).items()},
                },
            ]
        }
        resp = self._client.is_authorized(
            policyStoreId=self._store,
            principal={"entityType": "CryoGate::Actor", "entityId": actor_id},
            action={"actionType": "CryoGate::Action", "actionId": "ReleaseLot"},
            resource={"entityType": "CryoGate::VaccineLot", "entityId": lot.lot_id},
            context={"contextMap": {k: self._attr(v) for k, v in ctx.to_cedar().items()}},
            entities=entities,
        )
        reasons = [self._names.get(p["policyId"], p["policyId"]) for p in resp.get("determiningPolicies", [])]
        errors = [e.get("errorDescription", "") for e in resp.get("errors", [])]
        return GateDecision(resp["decision"], sorted(reasons), self.backend, f"{actor_type}:{actor_id}", errors)


def get_gate():
    if os.environ.get("CEDAR_BACKEND", "local") == "avp":
        return AvpGate(os.environ["CEDAR_POLICY_STORE_ID"], json.loads(os.environ.get("CEDAR_POLICY_NAMES", "{}")))
    return LocalCedarGate()
