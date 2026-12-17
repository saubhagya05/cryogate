import * as path from "path";
import { CfnOutput, Duration, RemovalPolicy, Stack, StackProps } from "aws-cdk-lib";
import { Construct } from "constructs";
import * as amplify from "aws-cdk-lib/aws-amplify";
import * as apigw from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as ddb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import * as secrets from "aws-cdk-lib/aws-secretsmanager";
import * as sns from "aws-cdk-lib/aws-sns";
import * as sfn from "aws-cdk-lib/aws-stepfunctions";
import * as tasks from "aws-cdk-lib/aws-stepfunctions-tasks";

const ROOT = path.join(__dirname, "..", "..");

export class CryoGateStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);
    const aiProvider = this.node.tryGetContext("aiProvider") ?? "none";
    const cedarBackend = this.node.tryGetContext("cedarBackend") ?? "local";
    const withCloudFront = String(this.node.tryGetContext("cloudFront") ?? "false") === "true";

    // ---------- storage ----------
    const data = new s3.Bucket(this, "DataBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });
    const shipments = new ddb.Table(this, "Shipments", {
      partitionKey: { name: "shipment_id", type: ddb.AttributeType.STRING },
      billingMode: ddb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const lots = new ddb.Table(this, "Lots", {
      partitionKey: { name: "shipment_id", type: ddb.AttributeType.STRING },
      sortKey: { name: "lot_id", type: ddb.AttributeType.STRING },
      billingMode: ddb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const alerts = new sns.Topic(this, "QuarantineAlerts", { displayName: "CryoGate quarantine and reorder" });
    // CAPA reports: write-once audit records. Object Lock (governance, 1 day by default) blocks silent
    // overwrites and deletes; RETAIN because locked objects cannot be auto-deleted on stack teardown.
    const reports = new s3.Bucket(this, "ReportBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: true,
      objectLockEnabled: true,
      objectLockDefaultRetention: s3.ObjectLockRetention.governance(Duration.days(1)),
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // ---------- lambdas ----------
    const code = lambda.Code.fromAsset(path.join(ROOT, "build", "lambda"));
    const env: Record<string, string> = {
      SHIPMENTS_TABLE: shipments.tableName,
      LOTS_TABLE: lots.tableName,
      DATA_BUCKET: data.bucketName,
      ALERT_TOPIC_ARN: alerts.topicArn,
      CEDAR_BACKEND: cedarBackend,
      AI_PROVIDER: aiProvider,
      BEDROCK_MODEL_ID: "global.amazon.nova-2-lite-v1:0",
    };
    const fn = (name: string, handler: string, timeout: number, memory = 512) => {
      const f = new lambda.Function(this, name, {
        runtime: lambda.Runtime.PYTHON_3_13,
        code,
        handler,
        timeout: Duration.seconds(timeout),
        memorySize: memory,
        environment: env,
        logGroup: new logs.LogGroup(this, `${name}Logs`, {
          retention: logs.RetentionDays.TWO_WEEKS,
          removalPolicy: RemovalPolicy.DESTROY,
        }),
      });
      shipments.grantReadWriteData(f);
      lots.grantReadWriteData(f);
      data.grantReadWrite(f);
      return f;
    };
    const thermalFn = fn("ThermalParseFn", "handlers.workflow.thermal_parse", 30);
    const waitFn = fn("WaitForHumanFn", "handlers.workflow.wait_for_task", 15, 256);
    const reorderFn = fn("DispatchReorderFn", "handlers.workflow.dispatch_reorder", 15, 256);
    const investigateFn = fn("InvestigatorFn", "handlers.workflow.investigate", 150);
    const completeFn = fn("CompleteFn", "handlers.workflow.complete", 15, 256);
    const apiFn = fn("ApiFn", "handlers.api.handler", 29);
    alerts.grantPublish(reorderFn);
    const shakeFn = new lambda.DockerImageFunction(this, "ShakeTestCvFn", {
      code: lambda.DockerImageCode.fromImageAsset(path.join(ROOT, "backend"), { file: "cv/Dockerfile" }),
      architecture: lambda.Architecture.X86_64,
      memorySize: 1536,
      timeout: Duration.seconds(30),
      environment: { DATA_BUCKET: data.bucketName },
      logGroup: new logs.LogGroup(this, "ShakeTestCvFnLogs", {
        retention: logs.RetentionDays.TWO_WEEKS,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
    });
    data.grantReadWrite(shakeFn);
    shakeFn.grantInvoke(apiFn);
    reports.grantReadWrite(apiFn);
    apiFn.addEnvironment("REPORT_BUCKET", reports.bucketName);
    apiFn.addEnvironment("SHAKE_CV_FN", shakeFn.functionName);
    // Gemini API key: CDK creates the secret with a throwaway value; the owner overwrites it from their own
    // terminal (never through code or chat). Only the investigator can read it.
    const geminiKey = new secrets.Secret(this, "GeminiApiKey", {
      secretName: "cryogate/gemini-api-key",
      description: "Google AI Studio API key for the CryoGate investigator (set by the owner)",
      generateSecretString: { passwordLength: 16, excludePunctuation: true },
      removalPolicy: RemovalPolicy.DESTROY,
    });
    geminiKey.grantRead(investigateFn);
    investigateFn.addEnvironment("GEMINI_SECRET_ID", geminiKey.secretName);
    investigateFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ["bedrock:InvokeModel", "bedrock:Converse"],
      resources: ["*"],
    }));

    // ---------- workflow ----------
    const invoke = (id: string, f: lambda.IFunction) =>
      new tasks.LambdaInvoke(this, id, { lambdaFunction: f, payloadResponseOnly: true, resultPath: sfn.JsonPath.DISCARD });
    const waitHuman = (id: string, kind: string) =>
      new tasks.LambdaInvoke(this, id, {
        lambdaFunction: waitFn,
        integrationPattern: sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
        payload: sfn.TaskInput.fromObject({
          shipment_id: sfn.JsonPath.stringAt("$.shipment_id"),
          lot_id: sfn.JsonPath.stringAt("$.lot_id"),
          kind,
          task_token: sfn.JsonPath.taskToken,
        }),
        resultPath: "$.result",
        taskTimeout: sfn.Timeout.duration(Duration.days(7)),
      });

    const parse = new tasks.LambdaInvoke(this, "ThermalPhysicsAndCedarSplit", {
      lambdaFunction: thermalFn, payloadResponseOnly: true, resultPath: "$.parsed",
    });
    const lotDone = new sfn.Succeed(this, "LotSettled");
    const reorder = invoke("QuarantineAndReorder", reorderFn).next(new sfn.Succeed(this, "LotDestroyed"));
    const waitApproval = waitHuman("WaitForPharmacistApproval", "approval").next(lotDone);
    const afterShake = new sfn.Choice(this, "ShakeTestVerdict")
      .when(sfn.Condition.stringEquals("$.result.status", "DESTROY"), reorder)
      .otherwise(waitApproval);
    const waitShake = waitHuman("WaitForShakeTest", "shake").next(afterShake);
    const route = new sfn.Choice(this, "CedarDisposition")
      .when(sfn.Condition.stringEquals("$.status", "DESTROY"), reorder)
      .when(sfn.Condition.or(
        sfn.Condition.stringEquals("$.status", "AWAITING_SHAKE_TEST"),
        sfn.Condition.stringEquals("$.status", "AWAITING_POOLED_SHAKE_TEST")), waitShake)
      .when(sfn.Condition.stringEquals("$.status", "AWAITING_PHARMACIST_APPROVAL"), waitApproval)
      .otherwise(new sfn.Succeed(this, "HeldForManualReview"));
    const perLot = new sfn.Map(this, "PerLotDisposition", {
      itemsPath: "$.parsed.lots",
      itemSelector: {
        shipment_id: sfn.JsonPath.stringAt("$.shipment_id"),
        lot_id: sfn.JsonPath.stringAt("$$.Map.Item.Value.lot_id"),
        status: sfn.JsonPath.stringAt("$$.Map.Item.Value.status"),
      },
      maxConcurrency: 12,
      resultPath: sfn.JsonPath.DISCARD,
    }).itemProcessor(route);
    const investigate = invoke("AIInvestigator", investigateFn);
    investigate.addCatch(new sfn.Pass(this, "InvestigatorUnavailable"), { resultPath: "$.investigatorError" });
    const parallel = new sfn.Parallel(this, "LotsAndInvestigation", { resultPath: sfn.JsonPath.DISCARD })
      .branch(perLot)
      .branch(investigate);
    const definition = parse.next(parallel).next(invoke("CompleteShipment", completeFn));
    const machine = new sfn.StateMachine(this, "CryoGateWorkflow", {
      definitionBody: sfn.DefinitionBody.fromChainable(definition),
      stateMachineType: sfn.StateMachineType.STANDARD,
      timeout: Duration.days(8),
      logs: {
        destination: new logs.LogGroup(this, "WorkflowLogs", {
          retention: logs.RetentionDays.TWO_WEEKS,
          removalPolicy: RemovalPolicy.DESTROY,
        }),
        level: sfn.LogLevel.ERROR,
      },
    });
    machine.grantStartExecution(apiFn);
    machine.grantTaskResponse(apiFn);
    machine.grantRead(apiFn); // execution history for the console's live activity feed
    apiFn.addEnvironment("STATE_MACHINE_ARN", machine.stateMachineArn);

    // ---------- API ----------
    // ---------- website: Amplify Hosting (manual zip deploys, see scripts/deploy_site.py) ----------
    const siteApp = new amplify.CfnApp(this, "ConsoleApp", {
      name: "cryogate-console",
      platform: "WEB",
      customHeaders: [
        "customHeaders:",
        "  - pattern: '**'",
        "    headers:",
        "      - key: Strict-Transport-Security",
        "        value: max-age=31536000",
        "      - key: X-Content-Type-Options",
        "        value: nosniff",
        "      - key: Referrer-Policy",
        "        value: same-origin",
        "      - key: Permissions-Policy",
        "        value: camera=(self)",
      ].join("\n"),
    });
    const siteBranch = new amplify.CfnBranch(this, "ConsoleMain", {
      appId: siteApp.attrAppId,
      branchName: "main",
      stage: "PRODUCTION",
    });
    const siteOrigin = `https://${siteBranch.branchName}.${siteApp.attrDefaultDomain}`;

    const api = new apigw.HttpApi(this, "CryoGateApi", {
      corsPreflight: {
        allowOrigins: [siteOrigin, "http://localhost:3000"],
        allowMethods: [apigw.CorsHttpMethod.GET, apigw.CorsHttpMethod.POST],
        allowHeaders: ["content-type"],
      },
    });
    api.addRoutes({
      path: "/{proxy+}",
      methods: [apigw.HttpMethod.GET, apigw.HttpMethod.POST],
      integration: new HttpLambdaIntegration("ApiIntegration", apiFn),
    });
    const stage = api.defaultStage!.node.defaultChild as apigw.CfnStage;
    stage.defaultRouteSettings = { throttlingBurstLimit: 20, throttlingRateLimit: 10 };

    // ---------- website ----------
    if (withCloudFront) {
    const site = new s3.Bucket(this, "SiteBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });
    const dist = new cloudfront.Distribution(this, "Site", {
      defaultRootObject: "index.html",
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(site),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      errorResponses: [{ httpStatus: 403, responseHttpStatus: 200, responsePagePath: "/index.html" }],
      priceClass: cloudfront.PriceClass.PRICE_CLASS_200,
    });
    new s3deploy.BucketDeployment(this, "DeploySite", {
      sources: [s3deploy.Source.asset(path.join(ROOT, "build", "site"))],
      destinationBucket: site,
      distribution: dist,
    });
    new CfnOutput(this, "SiteUrl", { value: `https://${dist.distributionDomainName}` });
    }

    new CfnOutput(this, "ConsoleUrl", { value: siteOrigin });
    new CfnOutput(this, "ConsoleAppId", { value: siteApp.attrAppId });
    new CfnOutput(this, "ApiUrl", { value: api.apiEndpoint });
    new CfnOutput(this, "StateMachineArn", { value: machine.stateMachineArn });
    new CfnOutput(this, "AlertTopicArn", { value: alerts.topicArn });
    new CfnOutput(this, "ReportBucketName", { value: reports.bucketName });
  }
}
