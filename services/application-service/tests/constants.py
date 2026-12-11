"""Hằng số dùng chung cho test (pytest khuyên không import trực tiếp từ conftest.py)."""

# Region cố định cho test (moto S3/SQS), không phụ thuộc AWS_REGION trong .env hay môi trường:
# với us-east-1, S3 từ chối CreateBucketConfiguration={"LocationConstraint": "us-east-1"}.
TEST_REGION = "ap-southeast-1"
