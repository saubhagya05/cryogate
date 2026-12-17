"""Build the console as a static export and publish it to AWS Amplify Hosting (manual zip deploy).

Reads the API URL and Amplify app id from build/outputs.json (written by scripts/deploy.sh).
Run with the isolated AWS profile env vars set, from the repo root:
    python scripts/deploy_site.py
"""
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
import zipfile
from pathlib import Path

import boto3

ROOT = Path(__file__).resolve().parents[1]
FRONT = ROOT / "frontend"
out = json.loads((ROOT / "build" / "outputs.json").read_text())["CryoGate"]
api_url, app_id, console_url = out["ApiUrl"], out["ConsoleAppId"], out["ConsoleUrl"]

env = {**os.environ, "NEXT_PUBLIC_API_URL": api_url, "NEXT_TELEMETRY_DISABLED": "1"}
npm = shutil.which("npm") or "npm"
print(f"building console against {api_url}")
subprocess.run([npm, "run", "build"], cwd=FRONT, env=env, check=True, shell=sys.platform == "win32")

site = FRONT / "out"
zpath = ROOT / "build" / "site.zip"
zpath.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
    for f in site.rglob("*"):
        if f.is_file():
            z.write(f, f.relative_to(site).as_posix())
print(f"zipped {zpath.stat().st_size / 1e6:.1f} MB")

amp = boto3.client("amplify", region_name="ap-south-1")
for j in amp.list_jobs(appId=app_id, branchName="main", maxResults=5)["jobSummaries"]:
    if j["status"] in ("PENDING", "RUNNING"):
        amp.stop_job(appId=app_id, branchName="main", jobId=j["jobId"])
dep = amp.create_deployment(appId=app_id, branchName="main")
req = urllib.request.Request(dep["zipUploadUrl"], data=zpath.read_bytes(), method="PUT")
with urllib.request.urlopen(req) as r:
    assert r.status == 200, r.status
amp.start_deployment(appId=app_id, branchName="main", jobId=dep["jobId"])
for _ in range(60):
    status = amp.get_job(appId=app_id, branchName="main", jobId=dep["jobId"])["job"]["summary"]["status"]
    if status not in ("PENDING", "RUNNING"):
        break
    time.sleep(3)
print(f"amplify job {dep['jobId']}: {status}")
if status != "SUCCEED":
    sys.exit(1)
print(f"console live at {console_url}")
