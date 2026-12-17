#!/usr/bin/env bash
# End-to-end check against the deployed API: run the Shimla-Kullu preset and print the lot split.
set -euo pipefail
API=$(python -c "import json;print(json.load(open('build/outputs.json'))['CryoGate']['ApiUrl'])")
SID=$(curl -s -X POST "$API/shipments" -H 'content-type: application/json' -d '{"preset_id":"shimla-kullu-dec2026"}' | python -c "import sys,json;print(json.load(sys.stdin)['shipment_id'])")
echo "shipment $SID"; sleep 25
curl -s "$API/shipments/$SID" | python -c "
import sys,json;d=json.load(sys.stdin)
for l in d['lots']: print(l['lot_id'], l['status'], 'waiting:', l.get('waiting_for'))
i=d.get('investigator') or {}; print('AI:', i.get('provider')); print(i.get('root_cause_en'))"
