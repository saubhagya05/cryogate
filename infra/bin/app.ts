#!/usr/bin/env node
import { App } from "aws-cdk-lib";
import { CryoGateStack } from "../lib/cryogate-stack";

const app = new App();
new CryoGateStack(app, "CryoGate", {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: "ap-south-1" },
  description: "CryoGate - winter vaccine cold-chain freeze triage (WinterHacks 2026)",
});
