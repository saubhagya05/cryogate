"""Clear the console's shipment list (DynamoDB items only) so a demo starts clean.

Files already written to S3 stay where they are; CAPA reports under Object Lock cannot be deleted before their
retention date anyway. Uses the cryogate AWS profile from the environment (see scripts/deploy.sh).
"""
import boto3

STACK = "CryoGate"

cfn = boto3.client("cloudformation")
ddb = boto3.resource("dynamodb")
tables = [r["PhysicalResourceId"] for r in cfn.describe_stack_resources(StackName=STACK)["StackResources"]
          if r["ResourceType"] == "AWS::DynamoDB::Table"]
for name in tables:
    table = ddb.Table(name)
    keys = [k["AttributeName"] for k in table.key_schema]
    n = 0
    scan = {"ProjectionExpression": ", ".join(f"#k{i}" for i in range(len(keys))),
            "ExpressionAttributeNames": {f"#k{i}": k for i, k in enumerate(keys)}}
    with table.batch_writer() as batch:
        while True:
            page = table.scan(**scan)
            for item in page["Items"]:
                batch.delete_item(Key={k: item[k] for k in keys})
                n += 1
            if "LastEvaluatedKey" not in page:
                break
            scan["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    print(f"{name}: deleted {n} items")
