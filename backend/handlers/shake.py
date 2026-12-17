"""Container Lambda: read a Shake Test photo from S3, measure it, write the annotated PNG back."""
import os

import boto3

from cryogate.shake_cv import analyze

_s3 = boto3.client("s3")


def handler(event, _ctx):
    if event.get("warm"):  # pre-warm ping sent when the Shake Test dialog opens
        return {"warm": True}
    bucket = os.environ["DATA_BUCKET"]
    img = _s3.get_object(Bucket=bucket, Key=event["image_key"])["Body"].read()
    reading, png = analyze(img, event.get("boxes"))
    out = reading.to_dict()
    if png:
        _s3.put_object(Bucket=bucket, Key=event["annotated_key"], Body=png, ContentType="image/png")
        out["annotated_key"] = event["annotated_key"]
    out["image_key"] = event["image_key"]
    return out
