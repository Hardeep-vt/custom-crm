"""Object storage health check used by the API health endpoint."""

import boto3

from app.config import get_settings


def check_storage_connection() -> None:
    settings = get_settings()
    client = boto3.client(
        "s3",
        endpoint_url=settings.aws_endpoint_url_s3,
        region_name=settings.aws_region,
        aws_access_key_id=settings.aws_access_key_id,
        aws_secret_access_key=settings.aws_secret_access_key,
    )
    client.head_bucket(Bucket=settings.storage_bucket)
