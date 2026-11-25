"""Lambda được kích hoạt bởi Amazon SQS khi có sự kiện về hồ sơ ứng tuyển.

Trả về `batchItemFailures` để SQS chỉ gửi lại các message bị lỗi
(cần bật ReportBatchItemFailures trên event source mapping). Message lỗi nhiều lần sẽ vào DLQ.
"""

import json
import logging
import os

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

SUPPORTED_EVENTS = {"ApplicationSubmitted", "ApplicationStatusChanged"}


def lambda_handler(event, context):
    failures = []
    for record in event.get("Records", []):
        try:
            message = json.loads(record["body"])
            process_event(message)
        except Exception:
            logger.exception("Khong xu ly duoc message %s", record.get("messageId"))
            failures.append({"itemIdentifier": record["messageId"]})
    return {"batchItemFailures": failures}


def process_event(message: dict) -> None:
    # Định dạng sự kiện: docs/events/*.schema.json
    event_type = message.get("event_type")
    if event_type not in SUPPORTED_EVENTS:
        raise ValueError(f"Loai su kien khong ho tro: {event_type}")

    # TODO (Đợt 3):
    #   1. Lưu thông báo vào bảng DynamoDB (biến môi trường NOTIFICATIONS_TABLE)
    #   2. Gửi email qua Amazon SES (biến môi trường SES_SENDER_EMAIL)
    logger.info("Da nhan su kien %s", event_type)
