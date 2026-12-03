# Thiết kế: docs/db/notification-db.md và docs/db/recommendation-db.md.
# Tên bảng, khóa, GSI và TTL phải khớp scripts/init_dynamodb.py (DynamoDB Local).

resource "aws_dynamodb_table" "notifications" {
  name         = "notifications"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "user_id"
  range_key    = "sk"

  attribute {
    name = "user_id"
    type = "S"
  }

  attribute {
    name = "sk"
    type = "S"
  }

  attribute {
    name = "unread_user_id"
    type = "S"
  }

  # Sparse index: chỉ chứa item còn thuộc tính unread_user_id, tức thông báo chưa đọc.
  global_secondary_index {
    name            = "unread-index"
    projection_type = "ALL"

    key_schema {
      attribute_name = "unread_user_id"
      key_type       = "HASH"
    }

    key_schema {
      attribute_name = "sk"
      key_type       = "RANGE"
    }
  }

  ttl {
    attribute_name = "expires_at"
    enabled        = true
  }
}

resource "aws_dynamodb_table" "recommendation_events" {
  name         = "recommendation-events"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "user_id"
  range_key    = "sk"

  attribute {
    name = "user_id"
    type = "S"
  }

  attribute {
    name = "sk"
    type = "S"
  }

  ttl {
    attribute_name = "expires_at"
    enabled        = true
  }
}
