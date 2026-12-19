# CryoGate

**A vaccine that froze on the road looks exactly like one that didn't.** CryoGate helps the person at a district
vaccine store decide, the morning after a cold night, which vials are still good, which need a quick test, and which
have to go. It reads the cold box's temperature log, checks every vaccine against its own freeze limit, reads the
WHO Shake Test from a phone photo, and leaves the final call to a pharmacist. The AI in it is never allowed to release
a dose, and that rule is enforced in code, not just promised.

Built solo for WinterHacks 2026 (WeMakeDevs × AWS). It runs on AWS in Mumbai.

- **Try it:** https://main.d1njkuqw54d35y.amplifyapp.com
- **Watch the demo (3 min):** https://youtu.be/_41AVh-14s8
- **API health:** https://hcgpsksto5.execute-api.ap-south-1.amazonaws.com/health

![The overview page: totals across all checks and a list of what needs attention](docs/img/overview.jpg)

## Why this exists

Every winter, vaccines travel up hill roads in North India in cold boxes. On a long night halt on an open ridge,
the inside of the box can slip below 0 °C. Some vaccines don't care. Others are quietly ruined:

| Doesn't mind the cold | Might be damaged | Damaged, and you can't tell |
| --- | --- | --- |
| OPV, BCG, measles-rubella | Hep B, Pentavalent, DPT, TT, PCV. The WHO Shake Test can tell you. | IPV. No test shows it, so the lot has to go. |

Today the choice is usually all or nothing. Throw the whole box away and lose lakhs of rupees of good vaccine, or use
it all and risk giving children a shot that no longer protects them. The person making that call is a cold-chain
handler or pharmacist with a CSV file and very little time.

## What it does

**1. You give it the temperature log.** Upload the CSV from the box's data logger. If you don't have one, you can
simulate a night with two sliders (how cold, for how long) or use one of two sample routes.

**2. Every vaccine gets a plain answer.** Each lot is checked against its own freeze limit (for example −0.5 °C for
Hep B, 0 °C where WHO gives no number). You get one of: safe, needs a Shake Test, or destroy, with the reason in one
sentence. A destroyed lot sends an alert and orders a replacement.

![A check: what to do next, money by status, and each vaccine with its verdict](docs/img/check.jpg)

**3. The Shake Test is read from a photo.** For the "might be damaged" vaccines, a health worker freezes one vial on
purpose, shakes it next to a vial from the box, waits, and takes a photo. A frozen vaccine clumps and settles fast,
so its liquid goes clear. CryoGate measures how cloudy each one still is and compares them in the same photo:

- the box vial cleared like the frozen one: **fail**, destroy it
- the frozen one hasn't settled yet: **too early**, take another photo in a few minutes
- the box vial is clearly cloudier: **pass**, it goes to the pharmacist
- anything in between: **too close to call**, retake

It never guesses. An unclear photo changes nothing.

![The Shake Test reader's marked-up photo: the frozen vial has cleared, the box vial is still cloudy](docs/img/shake-test.jpg)

I tuned and tested the reader on real phone photos of a stand-in test: chalk in water settles like a frozen vaccine,
watered-down milk stays cloudy like a good one. Photos were taken 0, 2, 5 and 10 minutes after shaking. All 8 read
correctly, and so did 224 edited copies of them (darker, brighter, smaller, tilted, shifted, grainy, heavily
compressed), with no pass and fail mix-ups. The photos are in [`backend/tests/fixtures/shake`](backend/tests/fixtures/shake).

**4. A pharmacist signs off.** Nothing is released until a named person signs. Money only moves into "released"
when that happens. Before that, it's shown as on hold, so the numbers never look better than they are.

**5. It explains what happened.** CryoGate pulls that night's real weather along the route and lines it up with the
freeze. Then an AI model writes a short summary, in English and Hindi, of what went wrong and what to do next time.
The AI only gets the facts the engine already worked out. Its answer is checked before it is shown: if it mentions a
number that isn't in the facts, or the Hindi doesn't match the English line for line, it's thrown away and a plain
rules-based summary is used instead. The AI can't change any decision.

![The night's temperature against real outside weather, and the summary in English or Hindi](docs/img/night.jpg)

**6. The AI is locked out of releasing.** Every release goes through a set of written rules (Cedar policies). Two of
them say an AI can never release a vaccine, whatever reason it gives. To prove it, every check sends a release
request from the AI with everything in its favour, and the page shows the rules refusing it.

**7. You can see AWS doing the work.** Each check shows the real event history of its workflow on AWS: which step
ran, which function was called, and where it paused to wait for a person.

![Behind the scenes: the live event history from AWS Step Functions](docs/img/live-aws.jpg)

At the end you can download a PDF report. It is stored with a write-once lock (S3 Object Lock), so it can't be quietly
changed. In this demo the lock lasts one day and an account admin could still override it. A real rollout would use
the stricter compliance mode and keep reports for years.

## How it runs on AWS

![How CryoGate runs on AWS](docs/architecture.png)

| AWS service | What it does here |
| --- | --- |
| AWS Step Functions | Runs one workflow per shipment. Handles every vaccine lot at the same time, and pauses for hours if needed until a person uploads a photo or signs off. |
| AWS Lambda | The temperature checks, the release rules, the API, and the AI summary. |
| AWS Lambda (container image) | The Shake Test photo reader (OpenCV is too big for a normal Lambda). |
| Amazon DynamoDB | The state of every shipment and lot, and the "where to resume" token for each paused step. |
| Amazon S3 | Logger files, weather data, photos and marked-up photos. |
| S3 Object Lock | Protects the PDF reports from being changed or deleted while the lock is on (one day in this demo). |
| Amazon SNS | Alerts and replacement orders when a lot is destroyed. |
| AWS Secrets Manager | The AI API key, readable only by the one function that needs it. |
| Amazon API Gateway | The API. It has rate limits, and browsers can only call it from the CryoGate site. |
| AWS Amplify Hosting | The website, over HTTPS (phones only allow the camera on HTTPS). |
| AWS CDK | All of the above, written as code in [`infra/`](infra/lib/cryogate-stack.ts). |

The release rules are in [`backend/cryogate/cedar/`](backend/cryogate/cedar/) and run with the open-source Cedar
engine. The same rules can run on Amazon Verified Permissions instead; that's built in
[`gate.py`](backend/cryogate/gate.py) and turned on with `CEDAR_BACKEND=avp`.

## What's real and what isn't

- **The sample temperature logs are made up.** The weather is real: the Shimla to Kullu night uses archived weather
  for 6–7 Dec 2026 at the Kufri ridge (2,620 m), where the air dropped to about −3.5 °C during the freeze. Vaccine
  prices are rough figures.
- **Freeze limits** follow WHO guidance where WHO gives a number, and use a careful 0 °C everywhere else. This is a
  prototype to help people decide, not an approved medical device.
- **The Shake Test photos are a stand-in** (chalk and milk), not real vaccine. A trained health worker still does the
  real test, and a pharmacist confirms it.
- **The AI model is Google Gemini.** Amazon Bedrock access wasn't approved for this new AWS account during the event.
  The Bedrock version is written and switches on with `aiProvider: "bedrock"` in `infra/cdk.json`.

## Run it yourself

You need an AWS account set up for CDK in `ap-south-1`, Node 20+, Python 3.13 and Docker.

```bash
python -m venv .venv && .venv/Scripts/pip install -r backend/requirements-dev.txt   # bin/pip on Linux or macOS
.venv/Scripts/python -m pytest backend/tests        # temperature rules, release rules, AI checks, Shake Test photos
(cd infra && npm ci)
bash scripts/deploy.sh                              # builds the functions and the photo reader, deploys everything
python scripts/deploy_site.py                       # builds the website and publishes it
python scripts/shake_e2e.py                         # sends the real test photos to the live API and checks the results
```

## Built with AI assistance

I built this with Claude Code (Anthropic), which helped plan it and wrote most of the code. I directed the work, made
the product calls, took the Shake Test photos, and tested it.

## Credits

- Background video: a snowfall-at-night clip from [Pixabay](https://pixabay.com/videos/search/black%20snow/), used
  under the Pixabay Content License.
- Weather: [Open-Meteo](https://open-meteo.com/) historical weather archive.

## License

MIT. See [LICENSE](LICENSE).
