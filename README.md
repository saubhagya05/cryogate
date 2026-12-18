# CryoGate

**Winter cold-chain freeze triage for vaccine shipments.** A frozen vaccine looks exactly like a good one.
CryoGate turns a cold box's data-logger file into a lot-by-lot verdict in minutes: physics decides what was
exposed, a camera reads the WHO Shake Test, Cedar policy decides what may be released, and only a human
pharmacist can release a vial. No AI can.

Built for WinterHacks 2026 (WeMakeDevs × AWS). Runs entirely on AWS in `ap-south-1` (Mumbai).

- **Live console:** https://main.d1njkuqw54d35y.amplifyapp.com
- **API:** https://hcgpsksto5.execute-api.ap-south-1.amazonaws.com/health

## The problem

In winter, cold boxes on hill routes in North India can slip below 0 °C overnight, for example during a halt
on an open ridge or when ice packs go in unconditioned. Vaccines react very differently:

| Freeze-tolerant | Freeze-sensitive, aluminium-adsorbed | Freeze-sensitive, not adsorbed |
| --- | --- | --- |
| OPV, BCG, MR: unharmed | Penta, DPT, Hep B, TT, PCV: may be damaged; the **WHO Shake Test** tells you | IPV: damage cannot be detected, so the lot must go |

The usual response to a cold excursion is all or nothing: throw the whole box away (lakhs of rupees of good vaccine
lost) or use it all (children get vaccine that no longer protects). The person deciding is a cold-chain handler or
pharmacist at a district store, at 7 a.m., with a CSV file.

## What CryoGate does

1. **Reads the logger.** Upload a logger CSV, run one of two example nights, or build your own night with two
   sliders (how cold, for how long) and your own vaccines and doses; the console marks built nights as modelled. A Python Lambda computes the mean kinetic temperature
   (USP <1079>), every continuous window below each vaccine's own freeze limit (15 min or more), and heat excursions
   above 8 °C (60 min or more).
2. **Decides each lot** in plain words, most urgent first, with per-vaccine rules: release-ready, Shake Test required, pooled Shake Test for single-dose
   vials, heat review, or destroy and reorder (SNS).
3. **Counts money only when it is decided.** Rupees move from *waiting for a test* to *safe, waiting for sign-off*
   to *released* as each step happens; nothing counts as saved before a pharmacist signs.
4. **Pauses for humans.** AWS Step Functions runs one branch per lot and stops on `waitForTaskToken` until a Shake Test
   photo or a pharmacist's sign-off arrives.
5. **Reads the Shake Test from a photo.** OpenCV in a container Lambda finds each glass (rim and base), measures how
   cloudy the middle of the liquid still is in the frozen control and in the vial from the box, and compares the two
   in the same frame, so room lighting cancels out. It returns PASS, FAIL, or "too early / too close, retake": an
   unclear photo never changes a verdict. It was tuned and tested on real phone photos of a stand-in Shake Test
   (chalk in water settles like a frozen vial, diluted milk stays cloudy like a good one), taken 0, 2, 5 and 10 minutes
   after shaking: all 8 read correctly, and so do 224 variations of them (darker, brighter, smaller, tilted, shifted,
   noisy, heavy JPEG), with no PASS/FAIL mix-ups. The photos are in `backend/tests/fixtures/shake`. Stand-ins are not
   vaccine; a trained health worker still does the real test and a pharmacist confirms it.
6. **Enforces the safety wall with Cedar.** Every release is a Cedar authorization. Two policies forbid any AI
   principal from releasing, whatever the context says. On every shipment CryoGate submits a release request as the
   investigator agent, with every flag in its favour, and the console shows Cedar's live `DENY`.
7. **Explains the night.** Real hourly weather for each route point (Open-Meteo archive, elevation-corrected) is
   matched to the freeze window. Google Gemini then writes the root cause, a pharmacist brief in English and Hindi,
   and corrective actions, from the engine's facts only. Code enforces it: an answer containing any number that is
   not in the facts, or a Hindi brief that does not match the English line for line, is rejected and the next model
   is tried; if none succeeds, a rules-engine brief (also in English and Hindi) is used. Answers are cached by a
   hash of the facts, so repeated runs are instant and a public URL cannot drain the quota. The AI cannot change a
   verdict.
8. **Shows its work.** Each shipment page streams that shipment's real AWS Step Functions event history (states
   entered, Lambda calls, pauses for a person), read through the API with `GetExecutionHistory`.

## Architecture

```
Console (Next.js, AWS Amplify Hosting)
   │  HTTPS
   ▼
Amazon API Gateway (HTTP API, throttled) ──► API Lambda ──► DynamoDB (shipments, lots, task tokens)
   │                                             │      └─► S3 (logger CSV, series, weather, photos)
   │                                             └─► Shake Test container Lambda (OpenCV)
   ▼
AWS Step Functions
   ├─ Thermal physics + Cedar split (Lambda)
   └─ Parallel
       ├─ Map: one branch per lot
       │    ├─ destroy → SNS quarantine alert + reorder
       │    ├─ Shake Test → waitForTaskToken → verdict
       │    └─ pharmacist approval → waitForTaskToken → Cedar release
       └─ Investigator (weather correlation + brief)
```

All infrastructure is AWS CDK v2 (TypeScript) in [`infra/`](infra/lib/cryogate-stack.ts).

| AWS service | Role |
| --- | --- |
| AWS Step Functions | Orchestration; Parallel, Map, Choice and `waitForTaskToken` human pauses |
| AWS Lambda (Python 3.13) | Physics engine, Cedar decisions, API, investigator |
| AWS Lambda (container image) | OpenCV Shake Test reader with annotated output |
| Amazon DynamoDB | Shipments and lots, parked task tokens |
| Amazon S3 | Raw logger files, derived series, weather, photos |
| Amazon SNS | Quarantine alerts and replacement orders |
| AWS Secrets Manager | Gemini API key, readable only by the investigator |
| Amazon API Gateway | HTTP API with throttling and CORS locked to the console |
| AWS Amplify Hosting | The console, over HTTPS (needed for the camera) |
| AWS CDK | Everything above as code |

Cedar policies live in [`backend/cryogate/cedar/`](backend/cryogate/cedar/) and are evaluated with the open-source
Cedar engine (`cedarpy`). An Amazon Verified Permissions backend is implemented in
[`gate.py`](backend/cryogate/gate.py) and switches on with `CEDAR_BACKEND=avp`.

## Run it yourself

Prerequisites: an AWS account bootstrapped for CDK in `ap-south-1`, Node 20+, Python 3.13, Docker.

```bash
python -m venv .venv && .venv/Scripts/pip install -r backend/requirements-dev.txt   # or bin/pip on Linux/macOS
.venv/Scripts/python -m pytest backend/tests        # physics, Cedar, narrative and CV tests
(cd infra && npm ci)
bash scripts/deploy.sh                              # builds the Lambda bundle and the CV image, deploys the stack
python scripts/deploy_site.py                       # builds the console and publishes it to Amplify
python scripts/shake_e2e.py                         # end-to-end check against the deployed API
```

## Honest notes

- **Demo data.** The two preset logger traces are modelled, not from a real shipment. The weather is real: the
  Shimla–Kullu night uses the Open-Meteo archive for 6–7 Dec 2026 at the Kufri ridge (2,620 m), where the outside air
  fell to about −3.5 °C during the freeze window. Lot costs are illustrative.
- **Thresholds** follow WHO guidance where WHO gives a number (for example Hep B at −0.5 °C) and use a conservative 0 °C
  elsewhere. This is a decision-support prototype, not a validated medical device.
- **AI model.** Amazon Bedrock access was not approved for this new account during the event, so the investigator
  uses Google Gemini (AI Studio API key); the Bedrock (Amazon Nova) path is implemented and switches on with
  `aiProvider: "bedrock"` in `infra/cdk.json`.
- **Built with AI assistance.** Code was written with Claude Code (Anthropic). The product idea, decisions and
  testing direction are the team's.

## License

MIT. See [LICENSE](LICENSE).
