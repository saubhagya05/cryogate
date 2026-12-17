#!/usr/bin/env bash
# Build the Lambda asset and deploy with the isolated `cryogate` AWS profile only.
set -euo pipefail
cd "$(dirname "$0")/.."
export AWS_CONFIG_FILE="$HOME/.aws-cryogate/config" AWS_SHARED_CREDENTIALS_FILE="$HOME/.aws-cryogate/credentials"
export AWS_PROFILE=cryogate AWS_REGION=ap-south-1
./.venv/Scripts/python scripts/build_lambda.py
mkdir -p build/site && [ -f build/site/index.html ] || echo '<!doctype html><title>CryoGate</title>' > build/site/index.html
cd infra && npx cdk deploy --require-approval never --outputs-file ../build/outputs.json "$@"
