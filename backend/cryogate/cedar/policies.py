"""CryoGate Cedar policies. Each entry is (policy_id, cedar_text). The same texts are
deployed to Amazon Verified Permissions when it is available, and evaluated with the
open-source Cedar engine (cedarpy) otherwise."""

RELEASE = 'action == CryoGate::Action::"ReleaseLot"'

POLICIES: list[tuple[str, str]] = [
    (
        "forbid-ai-agent-release",
        f'forbid (principal == CryoGate::Actor::"StrandsInvestigatorAgent", {RELEASE}, resource);',
    ),
    (
        "forbid-any-ai-actor-release",
        f'forbid (principal, {RELEASE}, resource) when {{ principal.actorType == "AI_AGENT" }};',
    ),
    (
        "forbid-release-without-pharmacist",
        f'forbid (principal, {RELEASE}, resource) '
        f'unless {{ principal.actorType == "PHARMACIST" && context.pharmacistApproved }};',
    ),
    (
        "forbid-heat-excursion",
        f'forbid (principal, {RELEASE}, resource) when {{ context.heatBreached }};',
    ),
    (
        "forbid-non-shakeable-frozen-lot",
        f'forbid (principal, {RELEASE}, resource) when {{ context.freezeBreached && '
        f'resource.freezeSensitive && !resource.shakeTestApplicable }};',
    ),
    (
        "forbid-frozen-lot-without-passed-shake-test",
        f'forbid (principal, {RELEASE}, resource) when {{ context.freezeBreached && '
        f'resource.freezeSensitive && resource.shakeTestApplicable && '
        f'!(context.shakeTestCompleted && context.shakeTestPassed) }};',
    ),
    (
        "permit-safe-or-freeze-tolerant-lot",
        f'permit (principal, {RELEASE}, resource) when {{ principal.actorType == "PHARMACIST" && '
        f'context.pharmacistApproved && !context.heatBreached && '
        f'(!context.freezeBreached || !resource.freezeSensitive) }};',
    ),
    (
        "permit-shake-verified-lot",
        f'permit (principal, {RELEASE}, resource) when {{ principal.actorType == "PHARMACIST" && '
        f'context.pharmacistApproved && !context.heatBreached && context.freezeBreached && '
        f'resource.freezeSensitive && resource.shakeTestApplicable && '
        f'context.shakeTestCompleted && context.shakeTestPassed }};',
    ),
]
